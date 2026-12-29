import * as THREE from "three";
import type { CarFactory, CarModel } from "./vehicles";
import type { City, Surface } from "./city";
import type { CarAppearance, CarSpec, Input, Quality, Upgrades } from "./types";
import { defaultAppearance, normalizeAppearanceForBody, normalizeUpgrades, performanceStats } from "./garage";
import type { Hit } from "./collision";
import { radialTex } from "./textures";

export interface DriveEvents { impact: number; ix: number; iz: number; landed: number }
export interface RimLook { style: number; color: string }

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const WHEELBASE = 2.85;
const FIXED_STEP = 1 / 60;
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const NO_UPGRADES: Upgrades = { engine: 0, speed: 0, handling: 0, brakes: 0, nitro: 0, transmission: 0, suspension: 0, tyres: 0 };

/**
 * V2 arcade vehicle model.
 *  - Steering input is smoothed with a speed- and mass-aware rate so the wheel
 *    never snaps left/right; it returns to centre naturally and crosses over
 *    without a jerk when the driver flips direction.
 *  - Front-wheel angle shrinks progressively with speed (more authority at
 *    parking speeds, calm at highway speed).
 *  - Yaw follows the bicycle model, capped by tyre grip; yaw response is
 *    damped so the nose swings predictably instead of darting.
 *  - Lateral velocity is pulled toward the heading by grip that depends on
 *    the car's grip/mass/drift stats, surface and counter-steer. Traction
 *    loss is gradual (saturation), so normal turns grip and only deliberate
 *    handbrake input steps the tail out.
 *  - Throttle/brake are smoothed for weight feel; handbrake pivots are capped
 *    by grip so drifts are intentional and recoverable.
 */
export class Player {
  model: CarModel | null = null;
  spec!: CarSpec;
  upgrades: Upgrades = { ...NO_UPGRADES };
  x = 0; y = 0; z = 0; yaw = 0; vx = 0; vz = 0; vy = 0;
  forward = 0; steer = 0; wheel = 0; yawRate = 0; nitro = 100; health = 100; tires = 0; airTime = 0; lateral = 0;
  airborne = false; drifting = false; offroad = false; nitroOn = false; braking = false;
  surface: Surface = "road";

  private spinV = 0;
  private climb = 0;
  private pitch = 0;
  private roll = 0;
  private bounce = 0;
  private bounceV = 0;
  private accelSmooth = 0;
  private throttleS = 0;
  private brakeS = 0;
  private handbrakeS = 0;
  private handbrakeDown = false;
  private driftDirection = 0;
  private driftRecovery = false;
  private driftBlend = 0;
  private accumulator = 0;
  private hit: Hit = { nx: 0, nz: 0, pen: 0 };
  private headlight = new THREE.SpotLight(0xfff0d2, 0, 85, 0.5, 0.6, 1.15);
  private under: THREE.Mesh;
  private underMat: THREE.MeshBasicMaterial;
  private root: THREE.Object3D;

  constructor(parent: THREE.Object3D) {
    this.root = parent;
    parent.add(this.headlight, this.headlight.target);
    this.underMat = new THREE.MeshBasicMaterial({
      map: radialTex([[0, "rgba(255,255,255,1)"], [0.55, "rgba(255,255,255,0.45)"], [1, "rgba(255,255,255,0)"]]),
      transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -5,
    });
    this.under = new THREE.Mesh(new THREE.PlaneGeometry(4.2, 7).rotateX(-Math.PI / 2), this.underMat);
    this.under.renderOrder = 3;
    parent.add(this.under);
  }

  setCar(factory: CarFactory, spec: CarSpec, color: string, upgrades: Upgrades, rim?: RimLook, appearance?: CarAppearance) {
    this.model?.dispose();
    this.spec = spec;
    this.upgrades = normalizeUpgrades({ ...NO_UPGRADES, ...upgrades });
    const safeColor = /^#[0-9a-f]{6}$/i.test(color) ? color : spec.color;
    const look = normalizeAppearanceForBody({
      ...defaultAppearance(spec), color: safeColor, rim: rim?.style ?? 0, rimColor: rim?.color ?? defaultAppearance(spec).rimColor,
      ...appearance,
    }, spec.body, { ...defaultAppearance(spec), color: safeColor });
    this.accumulator = 0;
    this.handbrakeS = 0;
    this.handbrakeDown = false;
    this.driftDirection = 0;
    this.driftRecovery = false;
    this.drifting = false;
    this.model = factory.build(spec.body, new THREE.Color(look.color).getHex(), { plate: "NO LIMIT", appearance: look });
    this.root.add(this.model.root);
    const neon = new THREE.Color(look.color);
    const hsl = { h: 0, s: 0, l: 0 };
    neon.getHSL(hsl);
    if (hsl.s < 0.25) neon.set(0x35d8ff);
    else neon.setHSL(hsl.h, 1, 0.55);
    this.underMat.color.copy(neon);
    this.place();
  }

  repaint(color: number) {
    this.model?.paintMat.color.set(color);
  }

  reset(x: number, z: number, yaw: number) {
    this.x = x;
    this.z = z;
    this.y = 0;
    this.yaw = yaw;
    this.nitro = this.health = 100;
    this.tires = 0;
    this.resetMotion();
  }

  /** Clear transient driving state without repairing or refuelling the car. */
  resetMotion() {
    this.vx = this.vz = this.vy = 0;
    this.forward = this.steer = this.wheel = this.yawRate = this.lateral = this.spinV = 0;
    this.throttleS = this.brakeS = this.handbrakeS = 0;
    this.handbrakeDown = false;
    this.driftDirection = 0;
    this.driftRecovery = false;
    this.driftBlend = 0;
    this.accumulator = 0;
    this.accelSmooth = 0;
    this.airTime = this.climb = this.pitch = this.roll = this.bounce = this.bounceV = 0;
    this.airborne = this.drifting = this.nitroOn = this.braking = false;
    this.place();
  }

  get speed() {
    return Math.hypot(this.vx, this.vz);
  }
  /** smoothed forward acceleration, m/s² (drives camera and body movement) */
  get accel() {
    return this.accelSmooth;
  }
  get topSpeed() {
    return performanceStats(this.spec, this.upgrades).topSpeed;
  }

  update(dt: number, input: Input, city: City, wet: number, controlled: boolean): DriveEvents {
    const ev: DriveEvents = { impact: 0, ix: 0, iz: 0, landed: 0 };
    if (!Number.isFinite(dt) || dt <= 0) return ev;
    // Run the vehicle at a fixed 60 Hz. The accumulator makes 30, 60 and
    // 144 Hz frame delivery consume the same amount of simulation time.
    // The engine bounds normal frame deltas; no second clamp is applied here.
    this.accumulator += dt;
    // The epsilon only absorbs floating-point error when a frame boundary
    // lands exactly on a fixed-step boundary.
    while (this.accumulator + 1e-9 >= FIXED_STEP) {
      const stepEv = this.step(FIXED_STEP, input, city, wet, controlled);
      if (stepEv.impact > ev.impact) {
        ev.impact = stepEv.impact;
        ev.ix = stepEv.ix;
        ev.iz = stepEv.iz;
      }
      ev.landed = Math.max(ev.landed, stepEv.landed);
      this.accumulator = Math.max(0, this.accumulator - FIXED_STEP);
    }
    if (this.accumulator < 1e-8) this.accumulator = 0;
    return ev;
  }

  private step(dt: number, input: Input, city: City, wet: number, controlled: boolean): DriveEvents {
    const ev: DriveEvents = { impact: 0, ix: 0, iz: 0, landed: 0 };
    const inp: Input = controlled ? input : { throttle: false, brake: false, left: false, right: false, nitro: false, handbrake: true };
    if (inp.handbrake && !this.handbrakeDown) this.driftRecovery = false;
    this.handbrakeDown = inp.handbrake;
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    let vF = this.vx * fx + this.vz * fz;
    let vR = this.vx * rx + this.vz * rz;
    const startF = vF;
    let longitudinalAccel = 0;
    let powerSlide = false;
    this.tires = Math.max(0, this.tires - dt);
    const flat = this.tires > 0;
    const up = this.upgrades;
    const stats = performanceStats(this.spec, up);
    const top = this.topSpeed * (flat ? 0.55 : 1) * (this.offroad ? 0.7 : 1);
    const accel = stats.accel;
    const brakePower = stats.brake;
    const handling = stats.handling;
    const surf = (1 - wet * 0.22) * (this.offroad ? 0.7 : 1) * (flat ? 0.6 : 1);
    this.nitroOn = inp.nitro && !inp.handbrake && this.nitro > 0.5 && !this.airborne && vF > -1;
    this.braking = inp.brake && vF > 1;
    const reverseRequested = inp.brake && !inp.throttle;
    const reverseAtStart = reverseRequested && startF <= 0;
    // Keep the legacy simultaneous handbrake/nitro path intact. Only the
    // ordinary brake-to-reverse path needs the drag/traction correction below.
    const reverseDrive = reverseAtStart && !inp.handbrake && !inp.nitro && !this.nitroOn;

    // Pedal and handbrake envelopes make input changes progressive without
    // introducing a delayed steering response.
    const throttleTarget = (inp.throttle || this.nitroOn) ? 1 : 0;
    this.throttleS += (throttleTarget - this.throttleS) * (1 - Math.exp(-5.2 * dt));
    const brakeTarget = inp.brake ? 1 : 0;
    this.brakeS += (brakeTarget - this.brakeS) * (1 - Math.exp(-7.5 * dt));
    const handbrakeTarget = inp.handbrake ? 1 : 0;
    const handbrakeRate = handbrakeTarget > this.handbrakeS ? 10 : 4.5;
    this.handbrakeS += (handbrakeTarget - this.handbrakeS) * (1 - Math.exp(-handbrakeRate * dt));

    if (!this.airborne) {
      // ------------------------------------------------------- longitudinal force
      // Engine, brake and drag act along the current body axis. Velocity is
      // rotated separately below, so cornering cannot be mistaken for engine
      // acceleration or used to create energy.
      const speedNow = Math.hypot(vF, vR);
      const cap = this.nitroOn ? top * 1.18 : top;
      const aLatNow = 26 * handling * surf * Math.sqrt(stats.grip) * (1 + 0.35 * Math.exp(-speedNow / 25));
      const used = clamp(Math.abs(this.yawRate * speedNow) / aLatNow, 0, 1);
      const traction = 1 - 0.55 * used * used * (1 - 0.45 * this.driftBlend);
      let reverseAccel = 0;
      if (inp.brake) {
        const brakeDelta = brakePower * this.brakeS * dt;
        if (vF > 0) vF = Math.max(0, vF - brakeDelta);
        else if (reverseAtStart) {
          if (reverseDrive) {
            // Ordinary reverse is integrated below, after drag is known.
            reverseAccel = accel * 0.45 * this.brakeS;
          } else {
            // Preserve the original torque/drag ordering for the legacy
            // simultaneous handbrake/nitro path.
            vF = Math.max(-12, vF - accel * 0.45 * this.brakeS * dt);
          }
        }
      } else if (inp.throttle || this.nitroOn) {
        if (vF < -0.5) {
          vF = Math.min(0, vF + brakePower * 0.7 * dt);
        } else {
          const speedRatio = clamp(Math.max(0, vF) / cap, 0, 1);
          const powerCurve = Math.max(0, 1 - speedRatio * speedRatio);
          const engineForce = accel * powerCurve * traction;
          const nitroForce = this.nitroOn ? (7 + 6 * this.spec.nitro + up.nitro * 1.5) * powerCurve : 0;
          const handbrakeAuthority = 1 - this.handbrakeS;
          vF += (engineForce + nitroForce) * this.throttleS * handbrakeAuthority * dt;
        }
      }
      let drag = (0.22 + vF * vF * 0.00032) * (inp.throttle ? 0.55 : 1.35) + (this.offroad ? 3.2 : 0);
      const handbrakeDrag = controlled ? lerp(5, 10, clamp(speedNow / 40, 0, 1)) : 18;
      drag += this.handbrakeS * handbrakeDrag;
      if (vF > cap) drag += (vF - cap) * 1.4;
      if (reverseDrive) {
        // Use net reverse torque, with a small engagement floor. Without it,
        // static/rolling drag can clamp a newly requested reverse velocity back
        // to zero on grass and dirt. Forward drag and braking are unchanged.
        const netReverseAccel = Math.max(reverseAccel - drag, 0.5 * this.brakeS);
        vF = Math.max(-12, vF - netReverseAccel * dt);
      } else {
        vF -= Math.sign(vF) * Math.min(Math.abs(vF), drag * dt);
      }
      // Gravity along the road slope; the existing ground query supplies it.
      if (Math.abs(vF) > 1) {
        const slope = city.ground(this.x + fx * 1.8, this.z + fz * 1.8).y - city.ground(this.x - fx * 1.8, this.z - fz * 1.8).y;
        if (Math.abs(slope) < 1.2 && this.surface !== "walk") vF -= (slope / 3.6) * 8 * dt;
      }
      // Slope gravity is integrated after the drivetrain cap; keep reverse
      // bounded on downhill grades as well as on flat ground.
      if (reverseAtStart && vF < 0) vF = Math.max(-12, vF);
      longitudinalAccel = (vF - startF) / dt;
      // Yaw rotation must not rotate the world velocity by itself. Save the
      // forced velocity now; it is decomposed in the new body frame below.
      this.vx = fx * vF + rx * vR;
      this.vz = fz * vF + rz * vR;

      // ------------------------------------------------------------- steering
      const steerSpeed = Math.max(Math.abs(vF), speedNow * 0.65);
      const target = (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
      const opposite = target !== 0 && this.steer !== 0 && Math.sign(target) !== Math.sign(this.steer);
      const massFactor = 1 / Math.sqrt(this.spec.mass);
      const speedT = clamp(steerSpeed / 65, 0, 1);
      const responseT = speedT * speedT * (3 - 2 * speedT);
      let rate = target === 0 ? 10 : lerp(11.5, 8.5, responseT);
      if (opposite) rate *= 1.28;
      rate *= massFactor;
      this.steer += (target - this.steer) * (1 - Math.exp(-rate * dt));
      const angleT = clamp(steerSpeed / 70, 0, 1);
      const maxAngle = lerp(0.64, 0.085, Math.pow(angleT, 0.65)) * clamp(0.9 + handling * 0.1, 0.95, 1.12);
      this.wheel = this.steer * maxAngle;

      const betaBefore = Math.atan2(vR, Math.max(Math.abs(vF), 1));
      const absBetaBefore = Math.abs(betaBefore);
      const counterBefore = (this.drifting || absBetaBefore > 0.25) && this.steer * betaBefore < 0;
      // Power slide is a continuation of an intentional drift, not a side
      // effect of ordinary cornering. Steering into the slide sustains it;
      // countersteering takes this branch out and lets traction recover.
      const slideDirection = this.drifting ? this.driftDirection : Math.sign(betaBefore);
      const sameSlideDirection = slideDirection === 0 || Math.sign(betaBefore) === slideDirection;
      powerSlide = controlled && inp.throttle && !inp.handbrake && speedNow > 10 && Math.abs(this.steer) > 0.25
        && absBetaBefore > 0.06 && this.steer * betaBefore > 0 && sameSlideDirection
        && !this.driftRecovery && (this.drifting || this.handbrakeS > 0.04);

      // ---------------------------------------------------------- yaw and drift
      const aLat = 26 * handling * surf * Math.sqrt(stats.grip) * (1 + 0.35 * Math.exp(-speedNow / 25));
      const yawLimit = aLat / Math.max(speedNow, 5);
      let wTarget = (vF / WHEELBASE) * Math.tan(this.wheel);
      wTarget = clamp(wTarget, -yawLimit, yawLimit);
      if (vF < -0.5) {
        // Steering in reverse follows the steering rack direction rather than
        // multiplying the forward-turning response into a high-speed spin.
        wTarget = clamp(wTarget * 0.5, -0.75, 0.75);
      }
      if (this.handbrakeS > 0.001 && speedNow > 8 && vF > 0) {
        // The handbrake removes rear lateral grip and applies a bounded yaw
        // moment only when the driver is steering. It cannot pivot a stationary
        // or straight-line car.
        const speedAuthority = clamp((speedNow - 8) / 18, 0, 1);
        const steerAuthority = clamp(Math.abs(this.steer) * 1.4, 0, 1);
        const driftMoment = this.steer * (0.65 + 0.35 * this.spec.drift) / Math.sqrt(this.spec.mass) * clamp((speedNow - 8) / 12, 0, 1);
        const driftCap = yawLimit * (1.05 + 0.25 * this.handbrakeS);
        wTarget = clamp(wTarget + this.handbrakeS * driftMoment * speedAuthority * steerAuthority, -driftCap, driftCap);
      }
      const driftAngleLimit = 0.55 + (this.spec.drift - 1) * 0.12;
      const overBefore = clamp((absBetaBefore - driftAngleLimit) / 0.35, 0, 1);
      const countering = counterBefore || (this.drifting && this.steer * betaBefore < 0);
      const intentionalDrift = !this.driftRecovery && (powerSlide || (this.handbrakeS > 0.15 && this.steer * betaBefore > 0) || (this.drifting && Math.abs(this.steer) > 0.12 && this.steer * betaBefore > 0));
      const driftDirectionNow = this.drifting ? this.driftDirection : Math.sign(betaBefore);
      const driftAuthority = (this.drifting ? Math.max(this.driftBlend, 0.35) : this.handbrakeS) * clamp((speedNow - 6) / 8, 0, 1);
      const targetMagnitude = (0.30 + 0.10 * this.spec.drift) * (0.72 + 0.28 * Math.abs(this.steer));
      const targetBeta = intentionalDrift && !countering && driftDirectionNow !== 0
        ? driftDirectionNow * targetMagnitude * driftAuthority : 0;
      // A slip-angle controller is the arcade equivalent of rear-tire yaw
      // moment: hold a useful angle while sliding, and return to zero when
      // the driver countersteers or releases the slide.
      const slideCorrection = intentionalDrift || countering || this.drifting || (this.driftRecovery && absBetaBefore > 0.12) || absBetaBefore > driftAngleLimit;
      if (vF > 0 && speedNow > 2 && slideCorrection) {
        const angleError = clamp(targetBeta - betaBefore, -0.65, 0.65);
        const alignment = countering ? 4.2 : intentionalDrift ? 2.4 : 2.8 + overBefore * 3;
        wTarget += angleError * alignment;
      }
      const yawCeiling = yawLimit * (1 + 0.35 * this.handbrakeS + (powerSlide ? 0.08 : 0));
      wTarget = clamp(wTarget, -yawCeiling, yawCeiling);
      if (vF > 0 && speedNow > 6 && intentionalDrift && !countering && driftAuthority > 0.01) {
        const slipGrip = powerSlide
          ? lerp((9 + 5 * stats.grip) / Math.sqrt(this.spec.mass) * surf, (1.35 / this.spec.drift) * surf, this.driftBlend)
          : lerp((9 + 5 * stats.grip) / Math.sqrt(this.spec.mass) * surf, (1.55 / this.spec.drift) * surf, this.handbrakeS);
        const slipYawTarget = slipGrip * betaBefore + (targetBeta - betaBefore) * 4.5;
        wTarget = lerp(wTarget, clamp(slipYawTarget, -yawCeiling, yawCeiling), driftAuthority);
      }
      wTarget *= clamp(speedNow / 3, 0, 1);
      const response = lerp(14, 8, clamp(speedNow / 65, 0, 1)) / Math.sqrt(this.spec.mass) * (counterBefore ? 1.15 : 1);
      const centering = Math.abs(this.steer) < 0.08 && !inp.handbrake ? 2 : 0;
      this.yawRate += (wTarget - this.yawRate) * (1 - Math.exp(-(response + centering) * dt));
      this.yawRate = clamp(this.yawRate, -yawCeiling, yawCeiling);
      this.yaw += (this.yawRate + this.spinV) * dt;
      this.spinV *= Math.exp(-6 * dt);

      // --------------------------------------------- grip and momentum alignment
      // Align the velocity heading toward the nose with a grip-limited rate.
      // Unlike merely deleting lateral velocity, this preserves forward
      // momentum during a drift. Explicit scrub always removes speed; alignment
      // itself can never add energy.
      const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
      const nrx = -nfz, nrz = nfx;
      const speedBefore = Math.hypot(this.vx, this.vz);
      const travelDirection = vF < -0.5 ? -1 : 1;
      const desiredHeading = this.yaw + (travelDirection < 0 ? Math.PI : 0);
      const currentHeading = Math.atan2(this.vx, this.vz);
      const headingError = wrapAngle(desiredHeading - currentHeading);
      const absError = Math.abs(headingError);
      const gripBase = (9 + 5 * stats.grip) / Math.sqrt(this.spec.mass);
      const normalGrip = gripBase * surf;
      let grip = normalGrip;
      if (this.handbrakeS > 0.001) grip = lerp(grip, (1.55 / this.spec.drift) * surf, this.handbrakeS);
      if (powerSlide) grip = lerp(grip, (1.35 / this.spec.drift) * surf, this.driftBlend);
      if (!controlled) grip = 8;
      // Only angles beyond a genuine spin threshold receive extra grip. The
      // normal drift band is controlled by the yaw target above.
      const spinAngle = 0.85 + (this.spec.drift - 1) * 0.08;
      const over = clamp((absError - spinAngle) / 0.35, 0, 1);
      if (over > 0) grip *= 1 + over * 2;
      if (countering && absError > 0.3) {
        const recovery = clamp((absError - 0.3) / 0.35, 0, 1);
        grip = lerp(grip, normalGrip * 1.2, recovery * 0.65);
      }
      if (speedBefore > 1.5) {
        const alignedHeading = currentHeading + headingError * (1 - Math.exp(-grip * dt));
        const scrubRate = (0.32 * absError * absError) * (inp.handbrake ? 1.35 : 1) * (this.offroad ? 1.5 : 1);
        const speedAfter = speedBefore * Math.exp(-scrubRate * dt);
        const alignedX = Math.sin(alignedHeading) * speedAfter;
        const alignedZ = Math.cos(alignedHeading) * speedAfter;
        // A car with almost no forward velocity must not turn a sideways
        // impact into a forward launch. Fade alignment out as forward motion
        // disappears; ordinary cornering and drifts retain full authority.
        const forwardAuthority = clamp((Math.abs(vF) - 1) / 5, 0, 1);
        const slideAuthority = clamp((absError - 0.08) / 0.22, 0, 1);
        const directBlend = (1 - forwardAuthority) * slideAuthority;
        const directDecay = Math.exp(-(grip * 0.35 + (1 - forwardAuthority) * 8) * dt);
        const directX = this.vx * directDecay;
        const directZ = this.vz * directDecay;
        this.vx = lerp(alignedX, directX, directBlend);
        this.vz = lerp(alignedZ, directZ, directBlend);
      } else if (!reverseDrive) {
        // Passive low-speed settling must not oppose an active reverse request;
        // on high-drag surfaces it can otherwise trap the car just below the
        // alignment threshold forever.
        this.vx *= Math.exp(-1.2 * dt);
        this.vz *= Math.exp(-1.2 * dt);
      }
      vF = this.vx * nfx + this.vz * nfz;
      vR = this.vx * nrx + this.vz * nrz;
    } else {
      this.yaw += (((inp.left ? 1 : 0) - (inp.right ? 1 : 0)) * 0.55 + this.spinV) * dt;
      this.spinV *= Math.exp(-3 * dt);
      const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
      vF = this.vx * nfx + this.vz * nfz;
      vR = this.vx * -nfz + this.vz * nfx;
    }
    this.forward = vF;
    this.lateral = vR;
    // Drift state has explicit enter/exit hysteresis. Ordinary cornering does
    // not qualify; handbrake and deliberate power-slide input do. The blend is
    // smoothed for grip and camera transitions rather than used as a hard switch.
    const finalBeta = Math.atan2(vR, Math.max(Math.abs(vF), 1));
    const driftEnter = !this.airborne && !this.driftRecovery && this.speed > 9 && Math.abs(finalBeta) > 0.18 && Math.abs(vR) > 2.2 && (this.handbrakeS > 0.15 || powerSlide);
    const directionChanged = this.drifting && this.driftDirection !== 0 && Math.sign(vR) !== 0 && Math.sign(vR) !== this.driftDirection;
    const driftExit = this.airborne || this.speed < 6 || Math.abs(finalBeta) < 0.07 || Math.abs(vR) < 1.2 || vF < 0 || directionChanged;
    if (!this.drifting) {
      this.drifting = driftEnter;
      if (this.drifting) this.driftDirection = Math.sign(vR) || Math.sign(this.steer) || 1;
    } else if (driftExit) {
      this.drifting = false;
      this.driftRecovery = true;
      this.driftDirection = 0;
    }
    this.driftBlend += ((this.drifting ? 1 : 0) - this.driftBlend) * (1 - Math.exp(-dt * (this.drifting ? 4 : 2.2)));

    if (this.nitroOn) this.nitro = Math.max(0, this.nitro - (27 - up.nitro * 2.5) * dt);
    else this.nitro = Math.min(100, this.nitro + (this.drifting ? 13 : 3.5) * dt);

    const px = this.x, pz = this.z;
    this.x += this.vx * dt;
    this.z += this.vz * dt;

    // --- static world collisions
    // only a car that is airborne (well above the road, wherever that road is) clears obstacles
    if (this.y - city.ground(this.x, this.z).y < 3) {
      for (const s of [1.3, -1.3]) {
        const cx = this.x + Math.sin(this.yaw) * s, cz = this.z + Math.cos(this.yaw) * s;
        if (!city.colliders.hit(cx, cz, 1.02, this.hit)) continue;
        const { nx, nz, pen } = this.hit;
        this.x += nx * pen;
        this.z += nz * pen;
        const vn = this.vx * nx + this.vz * nz;
        if (vn < 0) {
          const impact = -vn;
          const graze = impact / Math.max(this.speed, 0.01) < 0.3; // shallow angle: slide along the wall
          const bounce = graze ? 1 : 1.22;
          this.vx -= nx * vn * bounce;
          this.vz -= nz * vn * bounce;
          if (impact > ev.impact) {
            ev.impact = impact;
            ev.ix = cx - nx;
            ev.iz = cz - nz;
          }
          const scrub = graze ? 1 - impact * 0.003 : Math.max(0.78, 1 - impact * 0.006);
          this.vx *= scrub;
          this.vz *= scrub;
          // small, short-lived spin so hits feel physical without hijacking the steering
          if (!graze && impact > 5) this.spinV = clamp(this.spinV + s * (Math.cos(this.yaw) * nx - Math.sin(this.yaw) * nz) * impact * 0.035, -1.2, 1.2);
        }
      }
    }

    // --- ground, ramps and airtime
    let g = city.ground(this.x, this.z);
    if (!this.airborne && g.y - this.y > 0.62) {
      // ran into the tall end of a ramp
      this.x = px;
      this.z = pz;
      ev.impact = Math.max(ev.impact, this.speed * 0.7);
      ev.ix = this.x;
      ev.iz = this.z;
      this.vx *= -0.25;
      this.vz *= -0.25;
      g = city.ground(this.x, this.z);
    }
    this.surface = g.surface;
    this.offroad = g.surface === "grass" || g.surface === "dirt" || g.surface === "sand";
    if (!this.airborne) {
      if (g.y < this.y - 0.5 && this.speed > 8) {
        this.airborne = true;
        this.vy = clamp(this.climb, 0, 15);
        this.airTime = 0;
      } else {
        const rate = clamp((g.y - this.y) / Math.max(dt, 1e-3), -18, 18);
        if (Math.abs(g.y - this.y) > 0.07) this.bounceV += clamp(g.y - this.y, -0.2, 0.2) * 3.5;
        this.climb = this.climb * 0.6 + rate * 0.4;
        this.y = g.y;
      }
    }
    if (this.airborne) {
      this.vy -= 19 * dt;
      this.y += this.vy * dt;
      this.airTime += dt;
      if (this.y <= g.y) {
        this.y = g.y;
        this.airborne = false;
        ev.landed = this.airTime;
        this.bounceV -= Math.min(3, -this.vy * 0.18);
        this.vy = 0;
        this.climb = 0;
        // landing stability: bleed off lateral slide and yaw so the car settles instead of skating
        const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
        const nrx = -nfz, nrz = nfx;
        let lvF = this.vx * nfx + this.vz * nfz;
        let lvR = this.vx * nrx + this.vz * nrz;
        lvR *= 0.5;
        this.yawRate *= 0.55;
        this.spinV *= 0.4;
        this.vx = nfx * lvF + nrx * lvR;
        this.vz = nfz * lvF + nrz * lvR;
        vF = lvF;
        vR = lvR;
        this.forward = vF;
        this.lateral = vR;
      }
    }

    // --- body dynamics (weight transfer, roll, suspension)
    // Use longitudinal force, not the rotational projection of velocity, so
    // cornering does not produce false acceleration pitch in the camera.
    this.accelSmooth += (longitudinalAccel - this.accelSmooth) * (1 - Math.exp(-7 * dt));
    const weightTransfer = 1 / Math.sqrt(this.spec.mass);
    const tPitch = this.airborne ? clamp(-this.vy * 0.018, -0.25, 0.2)
      : clamp(-this.accelSmooth * 0.0020 * weightTransfer, -0.04, 0.05) - (this.y > 0.2 ? Math.atan2(this.climb, Math.max(8, this.speed)) : 0);
    const tRoll = this.airborne ? 0 : clamp(this.yawRate * vF * 0.0019 * weightTransfer, -0.085, 0.085);
    this.pitch += (tPitch - this.pitch) * (1 - Math.exp(-9 * dt));
    this.roll += (tRoll - this.roll) * (1 - Math.exp(-8 * dt));
    this.bounceV += (-this.bounce * 130 - this.bounceV * 11) * dt;
    this.bounce = clamp(this.bounce + this.bounceV * dt, -0.12, 0.12);
    this.place();
    this.model!.spin(vF * dt, clamp(this.wheel, -0.55, 0.55));
    this.model!.setBrake(inp.brake || (controlled && inp.handbrake));
    return ev;
  }

  /** Release the model, headlight, target and underglow owned by this player. */
  dispose() {
    this.model?.dispose();
    this.model = null;
    this.root.remove(this.headlight, this.headlight.target, this.under);
    this.headlight.dispose();
    this.under.geometry.dispose();
    this.underMat.dispose();
  }

  /** Restore the gameplay transform after a showroom or preview temporarily reparents the model. */
  syncModel() {
    this.place();
  }

  private place() {
    const m = this.model;
    if (!m) return;
    m.root.position.set(this.x, this.y, this.z);
    m.root.rotation.y = this.yaw;
    m.chassis.rotation.set(this.pitch, 0, this.roll);
    m.chassis.position.y = this.bounce;
    this.under.position.set(this.x, this.y + 0.06, this.z);
    this.under.rotation.y = this.yaw;
  }

  lights(night: number, quality: Quality = "high") {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.model?.setNight(night);
    this.headlight.position.set(this.x + fx * 1.9, this.y + 1.05, this.z + fz * 1.9);
    this.headlight.target.position.set(this.x + fx * 24, this.y - 0.4, this.z + fz * 24);
    // Low retains emissive lamps and the ground pool but skips the real spotlight.
    // Medium uses a softer pool; High/Ultra keep the established lighting response.
    this.headlight.visible = quality !== "low" && night > 0.02;
    this.headlight.intensity = quality === "low" ? 0 : night * (quality === "ultra" ? 140 : quality === "high" ? 120 : 85);
    this.underMat.opacity = Math.max(0, night - 0.45) * (quality === "low" ? 0.68 : 1.05);
    this.under.visible = night > 0.45 && !this.airborne;
  }
}
