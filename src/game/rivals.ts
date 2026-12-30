/** Physics-driven computer drivers for race opponents and world-event targets. */
import * as THREE from "three";
import type { City } from "./city";
import type { Navigator } from "./nav";
import { Player, NO_UPGRADES } from "./player";
import { CARS, type CarFactory, type CarModel } from "./vehicles";
import { performanceStats } from "./garage";
import type { BodyStyle, CarSpec, Difficulty, Input, RaceDifficulty, RivalPersonality } from "./types";
import { Tracker, type Track } from "./tracks";
import { assistedPace, clamp, personalityProfile, raceDifficultyProfile, wrapAngle, type PersonalityProfile } from "./race-ai";

const NO_INPUT: Input = { throttle: false, brake: false, left: false, right: false, nitro: false, handbrake: false };

export interface RivalPose {
  id: string; x: number; z: number; yaw: number; speed: number; vx: number; vz: number;
}
export interface RivalUpdateContext {
  /** Race time in milliseconds, used for authoritative-looking local finish records. */
  time?: number;
  player?: RivalPose | null;
  rivals?: readonly RivalPose[];
  wet?: number;
}
interface PathPoint { x: number; z: number; s: number }
interface Projected { s: number; d: number }

/**
 * A rival is a Player instance with a route-following driver. It never assigns a
 * race position or velocity to make a car faster. The legacy top value is treated
 * as a desired-pace hint and mapped onto the shipped car's actual specification.
 */
export class RailCar {
  readonly id: string;
  readonly name: string;
  readonly personality: RivalPersonality;
  readonly spec: CarSpec;
  /** Legacy desired pace in m/s; kept for diagnostics and old callers. */
  readonly top: number;
  laps = 1;

  x = 0; y = 0; z = 0; yaw = 0; speed = 0; s = 0; vx = 0; vz = 0;
  /** Physical collision impulses from the shared director; never a position offset. */
  bumpX = 0; bumpZ = 0;
  total = 0;
  done = false;
  retired = false;
  lap = 1;
  finishAt = 0;
  bestLap = 0;
  lastLap = 0;

  private driver: Player;
  private city: City;
  private path: PathPoint[] = [];
  private track: Track | null = null;
  private tracker: Tracker | null = null;
  private loop = false;
  private loopStart = 0;
  private baseLane: number;
  private difficulty: Difficulty | RaceDifficulty;
  private cruise: number;
  private decisionT = 0;
  private input: Input = { ...NO_INPUT };
  private elapsed = 0;
  private stuck = 0;
  private recovery = 0;
  private offT = 0;
  private wrongT = 0;
  private stranded = 0;
  private seed: number;
  /** Per-boss driving character (bosses.ts). Absent for legacy drivers, whose behaviour is unchanged. */
  private driveOverride?: Partial<PersonalityProfile>;

  constructor(factory: CarFactory, city: City, parent: THREE.Object3D, name: string, body: BodyStyle, color: number, top: number, lane = 1.75, personality: RivalPersonality = "balanced", difficulty: Difficulty | RaceDifficulty = "normal", routeId?: string, driveOverride?: Partial<PersonalityProfile>) {
    this.driveOverride = driveOverride;
    this.city = city;
    this.name = name;
    // Explicit ladder/roster ids win over the legacy name-derived id so
    // multi-word boss names still record against their boss profile.
    this.id = routeId ?? name.toLowerCase();
    this.personality = personality;
    this.difficulty = difficulty;
    this.spec = CARS.find((c) => c.body === body) ?? CARS[0];
    this.top = top;
    // Old callers supplied 47 * skill. Preserve that relative driver skill while
    // bounding it by the real vehicle's top speed; no spec is mutated.
    this.cruise = this.spec.topSpeed * clamp(top / 47, 0.55, 1);
    this.baseLane = lane;
    this.seed = [...this.id].reduce((a, c) => (a * 31 + c.charCodeAt(0)) >>> 0, 7) % 1000;
    this.driver = new Player(parent);
    const colorHex = `#${new THREE.Color(color).getHexString()}`;
    this.driver.setCar(factory, this.spec, colorHex, { ...NO_UPGRADES });
    if (this.driver.model) this.driver.model.root.rotation.order = "YXZ";
  }

  get model(): CarModel {
    return this.driver.model!;
  }

  /** Plans a route with the shared navigator and places the car at its start. */
  drive(nav: Navigator, from: { x: number; z: number; yaw: number }, to: { x: number; z: number }) {
    this.loop = false;
    this.track = null;
    this.tracker = null;
    nav.clear();
    nav.update(1 / 60, from.x, from.z, from.yaw, 0, to, "", null);
    this.path = nav.route.map((p) => ({ x: p.x, z: p.z, s: p.s }));
    this.total = nav.total;
    this.laps = 1;
    this.resetProgress();
    this.place(from.x, from.z, from.yaw);
  }

  /** Follow the validated circuit with the same physics and collision world as the player. */
  driveLoop(track: Track, grid: { s: number }, laps: number) {
    this.loop = true;
    this.track = track;
    this.path = [];
    this.loopStart = grid.s;
    this.laps = Math.max(1, Math.floor(laps));
    this.total = this.laps * track.len - grid.s;
    this.tracker = new Tracker(track, grid.s, this.laps);
    const p = track.at(grid.s);
    const x = p.x - Math.cos(p.yaw) * this.baseLane;
    const z = p.z + Math.sin(p.yaw) * this.baseLane;
    this.resetProgress();
    this.place(x, z, p.yaw);
  }

  private resetProgress() {
    this.s = 0;
    this.speed = 0;
    this.vx = this.vz = 0;
    this.lap = 1;
    this.finishAt = 0;
    this.bestLap = 0;
    this.lastLap = 0;
    this.done = false;
    this.retired = false;
    this.elapsed = this.stuck = this.recovery = this.offT = this.wrongT = this.stranded = 0;
    this.decisionT = 0;
    this.input = { ...NO_INPUT };
    this.bumpX = this.bumpZ = 0;
  }

  private place(x: number, z: number, yaw: number) {
    this.driver.reset(x, z, yaw);
    this.driver.y = this.city.ground(x, z).y + 0.34;
    this.driver.resetMotion();
    this.sync();
  }

  private sync() {
    const p = this.driver;
    this.x = p.x; this.y = p.y; this.z = p.z; this.yaw = p.yaw;
    this.vx = p.vx; this.vz = p.vz; this.speed = p.speed;
  }

  private point(distance: number): { x: number; z: number; yaw: number } {
    if (this.loop && this.track) {
      const p = this.track.at(this.loopStart + distance);
      return { x: p.x, z: p.z, yaw: p.yaw };
    }
    const r = this.path;
    if (r.length < 2) return { x: this.x, z: this.z, yaw: this.yaw };
    const s = clamp(distance, 0, this.total);
    let lo = 0, hi = r.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (r[m].s <= s) lo = m;
      else hi = m;
    }
    const a = r[lo], b = r[hi];
    const t = clamp((s - a.s) / (b.s - a.s || 1), 0, 1);
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  private projectOpen(x: number, z: number): Projected {
    const r = this.path;
    if (r.length < 2) return { s: this.s, d: Infinity };
    let best = { s: this.s, d: Infinity };
    for (let i = 0; i + 1 < r.length; i++) {
      const a = r[i], b = r[i + 1], seg = b.s - a.s || 1;
      if (b.s < this.s - 45 || a.s > this.s + 150) continue;
      const t = clamp(((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (seg * seg), 0, 1);
      const d = Math.hypot(x - a.x - (b.x - a.x) * t, z - a.z - (b.z - a.z) * t);
      const s = a.s + seg * t;
      if (s < this.s - 45 || s > this.s + 150) continue;
      if (d < best.d) best = { s, d };
    }
    return best;
  }

  /** Shared personality table, with a boss's own character layered on when present. */
  private driveProfile(): PersonalityProfile {
    return this.driveOverride
      ? { ...personalityProfile(this.personality), ...this.driveOverride }
      : personalityProfile(this.personality);
  }

  private laneTarget(context: RivalUpdateContext, distance: number, corner: number) {
    const personality = this.driveProfile();
    const difficulty = raceDifficultyProfile(this.difficulty);
    const variation = Math.sin((distance + this.elapsed * 7) * 0.035 + this.seed) * 0.55 * personality.variation;
    let lane = this.baseLane + variation;
    // Boss-character lane wander: only bosses with a drive profile weave on their line.
    if (this.driveOverride) lane += Math.sin(distance * 0.021 + this.seed * 2.3) * personality.lane * 0.7;
    // Technical drivers use a little of the inside of the upcoming corner;
    // other personalities keep their own line instead of copying the pack.
    const before = this.point(distance - 7), after = this.point(distance + 9);
    const turn = wrapAngle(after.yaw - before.yaw);
    if (this.personality === "technical") lane += Math.sign(turn) * 0.85 * personality.corner;
    else if (this.personality === "aggressive") lane -= Math.sign(turn) * 0.35;

    const others: RivalPose[] = [];
    if (context.player) others.push(context.player);
    if (context.rivals) for (const r of context.rivals) if (r.id !== this.id) others.push(r);
    let closest: RivalPose | null = null, closestD = Infinity;
    let blocking = false;
    for (const other of others) {
      const dx = other.x - this.x, dz = other.z - this.z;
      const d = Math.hypot(dx, dz);
      if (d < closestD) { closest = other; closestD = d; }
      if (d > 18 || d < 0.01) continue;
      const fx = Math.sin(this.yaw), fz = Math.cos(this.yaw);
      const ahead = dx * fx + dz * fz;
      const side = dx * -fz + dz * fx; // same sign convention as the lane offset
      if (ahead > 0 && ahead < 15 && Math.abs(side) < 3.4) {
        // Bosses with a drive profile commit to passes from their overtake value;
        // legacy drivers keep the established personality-type rule.
        const canPass = this.driveOverride
          ? this.speed > other.speed + clamp(1.9 - personality.overtake, 0.5, 1.5) && personality.overtake >= 0.95
          : this.speed > other.speed + 1 && (this.personality === "aggressive" || this.personality === "opportunistic");
        if (canPass) lane = side >= 0 ? 3.1 : -3.1;
        else if (this.personality === "defensive" && ahead < 9) lane = side * 0.45 + (side >= 0 ? 1.1 : -1.1);
        else lane = side >= 0 ? -2.8 : 2.8;
        // Brake only if the chosen lane is still blocked. A clear passing lane
        // must not turn into a permanent low-speed follow behind a stationary car.
        if (ahead < 10 && Math.abs(side) < 2.2 && Math.abs(lane - side) < 2.4) blocking = true;
      } else if (this.personality === "defensive" && ahead < 0 && ahead > -9 && Math.abs(side) < 3.2) {
        // Defend only a reasonable side-by-side line, with a bounded offset.
        lane += clamp(side, -1.4, 1.4) * personality.defence * 0.35;
      }
    }
    // Keep the target inside the physical road/track corridor.
    const limit = this.loop && this.track ? Math.max(1.2, this.track.half - 1.25) : 3.4;
    lane = clamp(lane, -limit, limit);
    if (this.recovery > 0) lane = this.baseLane;
    return { lane: lane + (1 - difficulty.precision) * Math.sin(this.elapsed * 2 + this.seed) * 0.18, closest, closestD, corner, blocking };
  }

  private recoveryAim(): { x: number; z: number; yaw: number } | null {
    if (this.loop && this.track) {
      let best = { s: this.tracker?.cur ?? this.loopStart, d: Infinity };
      for (const p of this.track.pts) {
        const d = Math.hypot(this.x - p.x, this.z - p.z);
        if (d < best.d) best = { s: p.s, d };
      }
      const ahead = best.d < 4 ? 8 : 0;
      return this.track.at(best.s + ahead);
    }
    if (this.path.length > 1) {
      const q = this.projectOpen(this.x, this.z);
      const p = this.point(Math.min(this.total, q.s + (q.d < 4 ? 6 : 0)));
      return p;
    }
    return null;
  }

  private decide(_dt: number, pace: number, context: RivalUpdateContext): Input {
    const profile = raceDifficultyProfile(this.difficulty);
    const personality = this.driveProfile();
    const stats = performanceStats(this.spec, NO_UPGRADES);
    const speed = this.driver.speed;
    // Path points use distance relative to this car's grid slot. The loop
    // start is added inside point(), so do not add it a second time here.
    const current = this.s;
    let look = clamp(8 + speed * 0.32, 8, 27) * (0.9 + profile.precision * 0.1);
    let desired = this.cruise * profile.targetPace * personality.straight;
    let cornerAhead = 0;

    // Sample the actual route geometry. The allowed speed at each sample is
    // derived from grip and braking distance, so AI brakes before corners.
    for (const d of [12, 24, 40, 60, 85]) {
      const a = this.point(current + d - 5), b = this.point(current + d + 5);
      const turn = Math.abs(wrapAngle(b.yaw - a.yaw));
      if (turn < 0.16) continue;
      cornerAhead = Math.max(cornerAhead, turn);
      const radius = Math.max(6, (d + 5) / Math.max(turn, 0.16));
      const lateral = 24 * stats.handling * Math.sqrt(stats.grip) * personality.corner * (0.72 + profile.precision * 0.28);
      const corner = Math.sqrt(lateral * radius);
      const allowed = Math.sqrt(corner * corner + 2 * stats.brake * Math.max(0, d - 5));
      desired = Math.min(desired, allowed);
    }
    // A small, smooth target-only assistance term. It cannot exceed the real
    // vehicle specification even when the race director requests catch-up.
    desired = Math.min(this.spec.topSpeed, desired * clamp(pace, 1 - 0.045, 1 + 0.045));
    if (cornerAhead > 0.65) desired = Math.min(desired, 16);

    const recovering = this.recovery > 0 || this.offT > 0.25 || this.wrongT > 0.35;
    const recoveryAim = recovering ? this.recoveryAim() : null;
    const target = recoveryAim ?? this.point(current + look);
    const laneInfo = recoveryAim
      ? { lane: 0, closest: null, closestD: Infinity, corner: cornerAhead, blocking: false }
      : this.laneTarget(context, current + look, cornerAhead);
    const tx = recoveryAim ? target.x : target.x - Math.cos(target.yaw) * laneInfo.lane;
    const tz = recoveryAim ? target.z : target.z + Math.sin(target.yaw) * laneInfo.lane;
    let diff = wrapAngle(Math.atan2(tx - this.x, tz - this.z) - this.yaw);

    // If a collision has pushed the driver off the route, aim at the nearest
    // route point and reverse rather than snapping back onto the racing line.
    if (this.recovery <= 0 && (this.offT > 0.7 || this.wrongT > 0.9 || Math.abs(diff) > 2.15 || (Math.abs(diff) > 1.05 && speed < 6))) {
      this.recovery = Math.max(this.recovery, 1.1 * profile.recovery);
      // Recompute the target on the triggering decision too; otherwise the first
      // recovery input can still steer toward the old, off-route target.
      const aim = this.recoveryAim();
      if (aim) diff = wrapAngle(Math.atan2(aim.x - this.x, aim.z - this.z) - this.yaw);
      // Reverse is a deliberate recovery maneuver, not evidence of wrong-way
      // driving. Clear the timers so it cannot immediately restart itself.
      this.offT = 0;
      this.wrongT = 0;
    }
    if (this.recovery > 0) {
      // Recovery time is advanced by the fixed physics update, not by the
      // lower-frequency decision callback.
      // If the centreline is ahead, drive forward toward it. Reverse only for
      // a large heading error; blindly reversing around a barrier can wedge a car.
      if (this.driver.forward < -0.5) {
        // In Player physics, throttle brakes a reverse-moving car; brake would
        // instead feed more reverse. Stop that motion before choosing a direction.
        return { throttle: true, brake: false, left: false, right: false, nitro: false, handbrake: false };
      }
      if (Math.abs(diff) < 0.85) {
        return { throttle: true, brake: false, left: diff > 0.04, right: diff < -0.04, nitro: false, handbrake: false };
      }
      const reverseSteer = diff > 0 ? "right" : "left";
      return { throttle: false, brake: true, left: reverseSteer === "left", right: reverseSteer === "right", nitro: false, handbrake: false };
    }

    if (Math.abs(diff) > 1.15 && speed > 12) desired = Math.min(desired, 10);
    else if (Math.abs(diff) > 0.45 && speed > 20) desired = Math.min(desired, 18);
    if (laneInfo.blocking && laneInfo.closest && laneInfo.closestD < 8) desired = Math.min(desired, Math.max(3, laneInfo.closest.speed - 1));

    const input: Input = {
      throttle: speed < desired - 0.4 && Math.abs(diff) < 1.05,
      brake: speed > desired + 1.4 || (Math.abs(diff) > 0.8 && speed > 18),
      left: diff > 0.035,
      right: diff < -0.035,
      nitro: profile.nitro && Math.abs(pace - 1) < 0.008 && speed > 15 && Math.abs(diff) < 0.12 && desired > speed + 8 && this.driver.nitro > 25,
      handbrake: false,
    };
    return input;
  }

  pose(): RivalPose {
    return { id: this.id, x: this.x, z: this.z, yaw: this.yaw, speed: this.speed, vx: this.vx, vz: this.vz };
  }

  /** Resolve a contact as a small physical penetration correction plus an impulse. */
  resolveContact(nx: number, nz: number, pen: number, relativeSpeed: number) {
    const correction = Math.min(0.35, Math.max(0, pen) * 0.35);
    this.driver.x += nx * correction;
    this.driver.z += nz * correction;
    if (relativeSpeed < -0.5) {
      const impulse = -relativeSpeed * 0.28;
      this.driver.vx += nx * impulse;
      this.driver.vz += nz * impulse;
    }
    this.sync();
  }

  /** Advance the shared vehicle physics; `pace` is only a bounded driver target. */
  update(dt: number, pace = 1, context: RivalUpdateContext = {}) {
    if (!Number.isFinite(dt) || dt <= 0) return;
    const wet = context.wet ?? 0;
    if (this.bumpX || this.bumpZ) {
      this.driver.vx += this.bumpX;
      this.driver.vz += this.bumpZ;
      this.bumpX = this.bumpZ = 0;
    }
    if (this.done || this.retired || (!this.loop && this.path.length < 2) || (this.loop && !this.track)) {
      this.driver.update(dt, { ...NO_INPUT, brake: true }, this.city, wet, true);
      this.sync();
      return;
    }

    this.elapsed += dt;
    this.decisionT -= dt;
    if (this.decisionT <= 0) {
      this.input = this.decide(dt, pace, context);
      this.decisionT = raceDifficultyProfile(this.difficulty).reaction;
    }
    this.driver.update(dt, this.input, this.city, wet, true);
    this.sync();

    // These timers belong to the physics update. `decide()` runs at the
    // difficulty's reaction interval, so advancing them there made stuck and
    // recovery last several times longer than intended on slow frames.
    this.recovery = Math.max(0, this.recovery - dt);
    if (this.speed < 1.1 && this.input.throttle) this.stuck += dt;
    else this.stuck = Math.max(0, this.stuck - dt * 1.8);
    if (this.stuck > 1.8) {
      this.stuck = 0;
      const recovery = 1.25 * raceDifficultyProfile(this.difficulty).recovery;
      this.recovery = Math.max(this.recovery, recovery);
      this.input = { ...this.input, throttle: false, brake: true, nitro: false };
    }

    const time = context.time ?? this.elapsed * 1000;
    if (this.loop && this.track && this.tracker) {
      this.tracker.update(this.x, this.z, time);
      this.s = Math.max(0, this.tracker.best - this.loopStart);
      this.lap = Math.min(this.laps, this.tracker.lap + 1);
      this.bestLap = this.tracker.bestLap;
      this.lastLap = this.tracker.lastLap;
      const recovering = this.recovery > 0;
      this.offT = recovering ? Math.max(0, this.offT - dt * 3) : this.tracker.off ? this.offT + dt : Math.max(0, this.offT - dt * 2);
      const here = this.track.at(this.tracker.cur);
      const against = !recovering && this.speed > 4 && Math.cos(here.yaw - Math.atan2(this.vx, this.vz)) < -0.3;
      this.wrongT = recovering ? Math.max(0, this.wrongT - dt * 3) : against ? this.wrongT + dt : Math.max(0, this.wrongT - dt * 2);
      if (this.tracker.finish) {
        this.done = true;
        this.finishAt = this.tracker.finish;
      }
    } else {
      const q = this.projectOpen(this.x, this.z);
      const recovering = this.recovery > 0;
      this.offT = recovering ? Math.max(0, this.offT - dt * 3) : q.d > 16 ? this.offT + dt : Math.max(0, this.offT - dt * 2);
      if (q.d <= 18 && q.s >= this.s - 8) this.s = Math.max(this.s, Math.min(this.total, q.s));
      const here = this.point(this.s);
      const against = !recovering && this.speed > 4 && Math.cos(here.yaw - Math.atan2(this.vx, this.vz)) < -0.3;
      this.wrongT = recovering ? Math.max(0, this.wrongT - dt * 3) : against ? this.wrongT + dt : Math.max(0, this.wrongT - dt * 2);
      const end = this.path[this.path.length - 1];
      if (end && this.s >= this.total - 2 && Math.hypot(this.x - end.x, this.z - end.z) < 10) {
        this.done = true;
        this.finishAt = Math.max(1, Math.round(time));
        this.lap = 1;
      }
    }
    if (!this.done && this.speed < 0.7 && this.elapsed > 3) this.stranded += dt;
    else this.stranded = Math.max(0, this.stranded - dt * 2);
    if (this.stranded > 9) this.retired = true;
  }

  get remaining() {
    if (this.loop && this.track && this.tracker) return Math.max(0, this.laps * this.track.len - this.tracker.best);
    return Math.max(0, this.total - this.s);
  }
  get progress() {
    return this.total > 0 ? clamp(this.s / this.total, 0, 1) : 0;
  }
  get status() {
    return this.retired ? "dnf" : this.done ? "finished" : "racing";
  }

  /** Exposed for the race director's transparent assistance telemetry. */
  assistance(gapMetres: number, current: number, dt: number) {
    return assistedPace(gapMetres, current, dt);
  }

  dispose() {
    this.driver.dispose();
  }
}
