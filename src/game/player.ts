import * as THREE from "three";
import type { CarFactory, CarModel } from "./vehicles";
import type { City, Surface } from "./city";
import type { CarSpec, Input, Upgrades } from "./types";
import type { Hit } from "./collision";
import { radialTex } from "./textures";

export interface DriveEvents { impact: number; ix: number; iz: number; landed: number }
export interface RimLook { style: number; color: string }

const clamp = THREE.MathUtils.clamp;
const lerp = THREE.MathUtils.lerp;
const WHEELBASE = 2.85;
const FIXED_STEP = 1 / 60;
const wrapAngle = (angle: number) => Math.atan2(Math.sin(angle), Math.cos(angle));
export const NO_UPGRADES: Upgrades = { engine: 0, speed: 0, handling: 0, brakes: 0, nitro: 0 };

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

  setCar(factory: CarFactory, spec: CarSpec, color: string, upgrades: Upgrades, rim?: RimLook) {
    this.model?.dispose();
    this.spec = spec;
    this.upgrades = { ...NO_UPGRADES, ...upgrades };
    this.accumulator = 0;
    this.model = factory.build(spec.body, new THREE.Color(color).getHex(), { plate: "NO LIMIT", rimStyle: rim?.style, rimColor: rim?.color });
    this.root.add(this.model.root);
    const neon = new THREE.Color(color);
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
    this.vx = this.vz = this.vy = this.forward = this.steer = this.wheel = this.yawRate = this.lateral = this.spinV = 0;
    this.nitro = this.health = 100;
    this.tires = this.airTime = this.climb = this.pitch = this.roll = this.bounce = this.bounceV = 0;
    this.throttleS = this.brakeS = this.driftBlend = this.accumulator = 0;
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
    return this.spec.topSpeed * (1 + this.upgrades.speed * 0.035);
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
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    const rx = -fz, rz = fx;
    let vF = this.vx * fx + this.vz * fz;
    let vR = this.vx * rx + this.vz * rz;
    const startF = vF;
    this.tires = Math.max(0, this.tires - dt);
    const flat = this.tires > 0;
    const up = this.upgrades;
    const top = this.topSpeed * (flat ? 0.55 : 1) * (this.offroad ? 0.7 : 1);
    const accel = this.spec.accel * 0.5 * (1 + up.engine * 0.06);
    const brakePower = 36 * this.spec.brake * (1 + up.brakes * 0.08);
    const handling = this.spec.handling * (1 + up.handling * 0.05);
    const surf = (1 - wet * 0.22) * (this.offroad ? 0.7 : 1) * (flat ? 0.6 : 1);
    this.nitroOn = inp.nitro && this.nitro > 0.5 && !this.airborne && vF > -1;
    this.braking = inp.brake && vF > 1;

    // smoothed pedal inputs: weight feel, no instant torque jumps
    const throttleTarget = (inp.throttle || this.nitroOn) ? 1 : 0;
    this.throttleS += (throttleTarget - this.throttleS) * (1 - Math.exp(-3.4 * dt));
    const brakeTarget = inp.brake ? 1 : 0;
    this.brakeS += (brakeTarget - this.brakeS) * (1 - Math.exp(-6.5 * dt));

    if (!this.airborne) {
      // ---------------------------------------------------------- longitudinal
      const cap = this.nitroOn ? top * 1.2 : top;
      // traction budget: the harder the tyres are working to corner, the less is left to accelerate
      const aLatNow = 32 * handling * surf * (1 + 0.6 * Math.exp(-Math.abs(vF) / 22));
      const used = clamp(Math.abs(this.yawRate * vF) / aLatNow, 0, 1);
      const traction = 1 - 0.75 * used * used;
      if (inp.throttle || this.nitroOn) {
        if (vF < -1) vF += brakePower * this.brakeS * dt;
        else if (vF < cap) {
          const k = Math.max(0, 1 - (Math.max(0, vF) / cap) ** 2);
          const boost = this.nitroOn ? 1 + this.spec.nitro * (0.75 + up.nitro * 0.1) : 1;
          vF += accel * boost * (0.25 + 0.75 * k) * (this.nitroOn ? Math.max(traction, 0.45) : traction) * this.throttleS * dt;
        }
      }
      if (inp.brake) {
        if (vF > 1) vF -= brakePower * this.brakeS * dt;
        else if (!inp.throttle) vF = Math.max(-14, vF - accel * 0.6 * this.throttleS * dt);
      }
      let drag = (0.35 + vF * vF * 0.00045) * (inp.throttle ? 0.45 : 1.5) + (this.offroad ? 3.4 : 0);
      if (inp.handbrake) drag += controlled ? 4 : 22;
      if (vF > cap) drag += (vF - cap) * 0.9;
      // steering hard at speed bleeds speed (tyre scrub) so junction turns stay possible when you hold W
      const sp0 = Math.abs(vF);
      const sw = clamp((sp0 - 14) / 18, 0, 1);
      if (!inp.handbrake) drag += Math.abs(this.steer) * sw * sw * (3 - 2 * sw) * 9;
      vF -= Math.sign(vF) * Math.min(Math.abs(vF), drag * dt);
      // hills: gravity slows climbs and speeds descents (only when already rolling)
      if (Math.abs(vF) > 1) {
        const slope = city.ground(this.x + fx * 1.8, this.z + fz * 1.8).y - city.ground(this.x - fx * 1.8, this.z - fz * 1.8).y;
        if (Math.abs(slope) < 1.2 && this.surface !== "walk") vF -= (slope / 3.6) * 8 * dt;
      }

      // ---------------------------------------------------------- steering input -> wheel angle (V2)
      const sp = Math.abs(vF);
      const target = (inp.left ? 1 : 0) - (inp.right ? 1 : 0);
      const opposite = target !== 0 && this.steer !== 0 && Math.sign(target) !== Math.sign(this.steer);
      // rate: responsive at low speed, calm at high speed; heavier cars turn slower.
      // opposite input is a little quicker so you can catch a slide, but never a snap.
      const massFactor = 1 / (0.82 + 0.28 * this.spec.mass);
      const speedT = clamp(sp / 55, 0, 1);
      const responseT = speedT * speedT * (3 - 2 * speedT);
      let rate: number;
      if (target === 0) rate = 6.6;
      else if (opposite) rate = lerp(8.6, 5.2, responseT);
      else rate = lerp(8.4, 4.4, responseT);
      rate *= massFactor;
      this.steer += (target - this.steer) * (1 - Math.exp(-rate * dt));
      // progressive wheel angle: generous at parking speeds, restrained at speed
      const t = clamp((sp - 4) / 52, 0, 1);
      const smooth = t * t * (3 - 2 * t);
      let maxAngle = lerp(0.62, 0.105, Math.pow(smooth, 0.75)) * clamp(0.82 + handling * 0.18, 0.9, 1.15);
      if (sp < 6) maxAngle += 0.06 * (1 - sp / 6); // extra lock for tight turns
      this.wheel = this.steer * maxAngle;

      // Keep the world-space velocity while the nose rotates. Longitudinal
      // forces above are expressed in the old body frame; after yaw changes,
      // decompose the same world velocity in the new frame before applying grip.
      this.vx = fx * vF + rx * vR;
      this.vz = fz * vF + rz * vR;

      // ---------------------------------------------------------- yaw from the bicycle model, limited by grip
      let wTarget = (vF / WHEELBASE) * Math.tan(this.wheel);
      wTarget *= 1 + 0.18 * (1 - clamp(sp / 8, 0, 1)); // a touch snappier at parking speeds
      const slipLimit = 0.72 + (this.spec.drift - 1) * 0.14;
      const slipAngleBefore = Math.atan2(Math.abs(vR), Math.max(Math.abs(vF), 1));
      const slipOverBefore = clamp((slipAngleBefore - slipLimit) / 0.35, 0, 1);
      const velocityYaw = this.speed > 2 ? Math.atan2(this.vx, this.vz) : this.yaw;
      const headingSlip = wrapAngle(velocityYaw - this.yaw);
      const aLat = 32 * handling * surf * Math.sqrt(this.spec.grip) * (1 + 0.55 * Math.exp(-sp / 22));
      // Use total speed for the yaw limit. When forward speed collapses during
      // a slide, a forward-speed-only cap would otherwise allow the pivot to
      // keep growing and spin the car.
      const yawSpeed = Math.max(this.speed, 4);
      const wCap = aLat / yawSpeed;
      wTarget = clamp(wTarget, -wCap, wCap);
      if (inp.handbrake && sp > 9 && vF > 0) {
        // Handbrake pivot: the steering ramp controls initiation, while total
        // speed and grip limit the slide instead of letting it run away.
        const driftSpeed = Math.max(this.speed, 6);
        const pivot = this.steer * clamp(2.2 - driftSpeed * 0.02, 0.7, 2.2) * Math.sqrt(this.spec.drift) * (1.15 / Math.sqrt(this.spec.mass));
        const pivotCap = (aLat * 1.2) / driftSpeed;
        const p = clamp(pivot, -pivotCap, pivotCap);
        if (Math.abs(p) > Math.abs(wTarget)) wTarget = p;
      }
      // Self-aligning torque prevents a slide from becoming a spin. During a
      // handbrake it only fades in near the slip limit; after release it also
      // assists ordinary drift recovery. Counter-steering still has priority.
      if ((slipOverBefore > 0 || (!inp.handbrake && this.drifting)) && vF > 0 && this.speed > 6) {
        const alignment = slipOverBefore > 0 ? 2.2 + slipOverBefore * 3 : 2.2;
        wTarget = clamp(wTarget + clamp(headingSlip, -0.65, 0.65) * alignment, -wCap, wCap);
      }
      // Yaw response is a damped approach to the bicycle-model target. Centring
      // adds damping to that same approach instead of applying a second,
      // frame-dependent decay after it.
      const response = lerp(9, 5.5, clamp(sp / 60, 0, 1)) / Math.sqrt(this.spec.mass) * (inp.handbrake ? 0.75 : 1);
      const centering = Math.abs(this.steer) < 0.08 && !inp.handbrake ? 1.4 : 0;
      this.yawRate += (wTarget - this.yawRate) * (1 - Math.exp(-(response + centering) * dt));
      this.yaw += (this.yawRate + this.spinV) * dt;
      this.spinV *= Math.exp(-6 * dt);

      // Re-decompose after rotation. This is what makes the slip angle and the
      // counter-steer test describe the current heading, not the previous one.
      const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
      const nrx = -nfz, nrz = nfx;
      vF = this.vx * nfx + this.vz * nfz;
      vR = this.vx * nrx + this.vz * nrz;

      // ---------------------------------------------------------- lateral grip: velocity follows the nose
      // each car has its own tyres: grip scales with spec.grip and mass; drift stat loosens the tail on handbrake
      const gripBase = (10.5 * this.spec.grip) / Math.pow(this.spec.mass, 0.25);
      let grip = (inp.handbrake ? 1.2 / this.spec.drift : gripBase) * surf;
      if (!controlled) grip = 8;
      // Tyre saturation: very large slip angles lose grip gradually (never fully — no ice).
      const slip = Math.abs(vR);
      if (slip > 6) grip *= Math.max(0.55, 1 - (slip - 6) * 0.03);
      // Progressive slip limiting is deliberately separate from normal grip.
      // It only becomes strong near the drift limit, leaving ordinary cornering
      // and the initial handbrake breakaway untouched. The drift stat changes
      // the limit modestly so the muscle car can hang out more than the SUV.
      const slipAngle = Math.atan2(slip, Math.max(Math.abs(vF), 1));
      const slipOver = clamp((slipAngle - slipLimit) / 0.35, 0, 1);
      if (slipOver > 0) {
        grip *= 1 + slipOver * 2.5;
        this.yawRate *= Math.exp(-slipOver * 2.4 * dt);
      }
      // Counter-steer is evaluated after saturation so recovery remains
      // effective at large slip angles. Opposite signs of steer and vR are the
      // recovery direction with this right-hand vector.
      const counterSteer = this.steer !== 0 && Math.sign(this.steer) !== Math.sign(vR) && (this.drifting || slipAngle > 0.3);
      if (counterSteer) grip *= 1.55;
      const slipBefore = vR;
      vR *= Math.exp(-grip * dt);
      // Return part of the lateral energy to forward motion for gentle corner
      // scrub, but only while the slip is smaller than forward motion. A large
      // sideways slide must lose energy rather than launch the car forward.
      // The energy cap also prevents the low-forward-speed denominator from
      // creating speed out of a slide.
      if (!inp.handbrake && vF > 0 && Math.abs(slipBefore) <= Math.abs(vF)) {
        const lost = (slipBefore * slipBefore - vR * vR) / (2 * Math.max(Math.abs(vF), 2));
        const maxGain = Math.max(0, Math.sqrt(Math.max(0, vF * vF + slipBefore * slipBefore - vR * vR)) - vF);
        vF += Math.min(lost * 0.6, maxGain);
      }
      this.vx = nfx * vF + nrx * vR;
      this.vz = nfz * vF + nrz * vR;
    } else {
      this.yaw += (((inp.left ? 1 : 0) - (inp.right ? 1 : 0)) * 0.55 + this.spinV) * dt;
      this.spinV *= Math.exp(-3 * dt);
      // Airborne velocity is not grip-controlled, but its body-frame readout
      // should still use the updated heading.
      const nfx = Math.sin(this.yaw), nfz = Math.cos(this.yaw);
      vF = this.vx * nfx + this.vz * nfz;
      vR = this.vx * -nfz + this.vz * nfx;
    }
    this.forward = vF;
    this.lateral = vR;
    // Drift: intentional only — needs real slip angle and speed. The blended
    // state supplies enter/exit hysteresis without frame-rate-dependent lerps.
    const isDrift = !this.airborne && this.speed > 11 && Math.abs(vR) > 4.2 && Math.abs(vR) > 0.26 * Math.abs(vF);
    this.driftBlend += ((isDrift ? 1 : 0) - this.driftBlend) * (1 - Math.exp(-dt * (isDrift ? 6 : 4)));
    this.drifting = this.driftBlend > 0.35;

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
    const instantaneousAccel = (vF - startF) / Math.max(dt, 1e-6);
    this.accelSmooth += (instantaneousAccel - this.accelSmooth) * (1 - Math.exp(-6 * dt));
    const tPitch = this.airborne ? clamp(-this.vy * 0.018, -0.25, 0.2)
      : clamp(-this.accelSmooth * 0.0018, -0.035, 0.045) - (this.y > 0.2 ? Math.atan2(this.climb, Math.max(8, this.speed)) : 0);
    const tRoll = this.airborne ? 0 : clamp(this.yawRate * vF * 0.0017 / Math.sqrt(this.spec.mass), -0.075, 0.075);
    this.pitch += (tPitch - this.pitch) * (1 - Math.exp(-9 * dt));
    this.roll += (tRoll - this.roll) * (1 - Math.exp(-8 * dt));
    this.bounceV += (-this.bounce * 130 - this.bounceV * 11) * dt;
    this.bounce = clamp(this.bounce + this.bounceV * dt, -0.12, 0.12);
    this.place();
    this.model!.spin(vF * dt, clamp(this.wheel, -0.55, 0.55));
    this.model!.setBrake(inp.brake || (controlled && inp.handbrake));
    return ev;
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

  lights(night: number) {
    const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
    this.headlight.position.set(this.x + fx * 1.9, this.y + 1.05, this.z + fz * 1.9);
    this.headlight.target.position.set(this.x + fx * 24, this.y - 0.4, this.z + fz * 24);
    this.headlight.intensity = night * 120;
    this.underMat.opacity = Math.max(0, night - 0.45) * 1.05;
    this.under.visible = night > 0.45 && !this.airborne;
  }
}
