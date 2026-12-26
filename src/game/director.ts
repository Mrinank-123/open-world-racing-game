/** Runs destination missions, in-world start markers and random street events. */
import * as THREE from "three";
import type { City } from "./city";
import { vehicleContact, type Hit } from "./collision";
import type { Particles } from "./effects";
import { KIND_ICON, KIND_LABEL, MISSIONS, type Mission } from "./missions";
import { Navigator } from "./nav";
import type { Player } from "./player";
import type { Police } from "./police";
import type { Progress } from "./progress";
import { RailCar } from "./rivals";
import { glowTex } from "./textures";
import type { Traffic } from "./traffic";
import type { CarFactory } from "./vehicles";
import type { MissionHud, MissionResult, Tone } from "./types";
import { CAREER_RIVALS, careerMeta, eventUnlocked, rivalProfile, syncCareerProgress } from "./career";
import { DRIFT_ZONES } from "./activities";
import type { Track } from "./tracks";

export interface DirectorHost {
  city: City; factory: CarFactory; scene: THREE.Scene; player: Player; police: Police; traffic: Traffic;
  particles: Particles; progress: Progress;
  popup(title: string, sub?: string, tone?: Tone, big?: boolean): void;
  reward(title: string, sub: string): void;
  say(who: string, text: string): void;
  award(score: number, cash: number): void;
  chime(): void;
  impact(speed: number): void;
  finishMission(): void;
  takedowns(): number;
  score(): number;
  driftScore(): number;
}

interface Goal { x: number; z: number; name: string }
type EventKind = "drop" | "racer" | "courier";
interface WorldEvent { kind: EventKind; t: number; x: number; z: number; car: RailCar | null; meter: number; hits: number; cd: number; mesh: THREE.Object3D | null }

export const isUnlocked = (m: Mission, progress: Progress) => eventUnlocked(m, progress);

export class Director {
  mission: Mission | null = null;
  result: MissionResult | null = null;
  eventsEnabled = true;
  event: WorldEvent | null = null;
  prompt: Mission | null = null;
  private navigation: string | null = null;
  rivals: RailCar[] = [];
  private host: DirectorHost;
  private planner: Navigator;
  private markers = new Map<string, THREE.Group>();
  private spots = new Map<string, { start: { x: number; z: number; yaw: number }; finish: Goal }>();
  private elapsed = 0;
  private crate = 100;
  private driftBest = 0;
  private slow = 0;
  private lastHp = 100;
  private rivalsHome = 0;
  private position = 1;
  private lost = false;
  private eventTimer = 35;
  private hit: Hit = { nx: 0, nz: 0, pen: 0 };
  private glow = glowTex();

  constructor(host: DirectorHost) {
    this.host = host;
    this.planner = new Navigator(host.city.colliders, host.city.net);
    for (const m of MISSIONS) {
      const a = this.snap(m.start), b = this.snap(m.finish);
      this.planner.clear();
      this.planner.update(1 / 60, a.x, a.z, a.yaw, 0, b, "", null);
      const next = this.planner.route.length > 1 ? this.planner.pointAt(Math.min(14, this.planner.total)) : null;
      const yaw = next && Math.cos(Math.atan2(next.x - a.x, next.z - a.z) - a.yaw) < 0 ? a.yaw + Math.PI : a.yaw;
      this.spots.set(m.id, { start: { x: a.x, z: a.z, yaw }, finish: { x: b.x, z: b.z, name: host.city.junctionName(b.x, b.z) } });
      const g = new THREE.Group();
      const color = m.kind === "rival" ? 0xff3b6b : 0xb06bff;
      const beam = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 26, 20, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
      beam.position.y = 13;
      const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
      ring.position.y = 0.12;
      g.add(beam, ring);
      const road = host.city.net.under(a.x, a.z, 2);
      g.position.set(a.x - Math.cos(yaw) * 3.6, road?.y ?? 0, a.z + Math.sin(yaw) * 3.6);
      g.visible = false;
      host.scene.add(g);
      this.markers.set(m.id, g);
    }
  }

  private snap(p: [number, number]) {
    const q = this.host.city.net.nearest(p[0], p[1], 2000)!;
    // keep clear of the junction itself
    const s = Math.max(Math.min(14, q.e.len / 2), Math.min(q.e.len - Math.min(14, q.e.len / 2), q.s));
    return this.host.city.net.at(q.e, s);
  }

  spot(id: string) {
    return this.spots.get(id)!;
  }
  navigate(id: string) {
    const mission = MISSIONS.find((m) => m.id === id);
    if (mission && eventUnlocked(mission, this.host.progress)) this.navigation = id;
  }
  clearNavigation() { this.navigation = null; }
  startMarkers() {
    return MISSIONS.filter((m) => isUnlocked(m, this.host.progress)).map((m) => ({ ...this.markers.get(m.id)!.position, rival: m.kind === "rival" }));
  }

  reset() {
    this.rivals.forEach((r) => r.dispose());
    this.rivals = [];
    this.endEvent();
    this.mission = this.result = this.prompt = null;
    this.navigation = null;
    this.elapsed = this.rivalsHome = this.slow = 0;
    this.crate = 100;
    this.driftBest = 0;
    this.position = 1;
    this.lost = false;
    this.eventTimer = 35;
    this.markers.forEach((m) => (m.visible = false));
  }

  /** Called while the countdown is set up: lines the rivals up beside the player. */
  begin(m: Mission, difficulty: "rookie" | "pro" | "legend" = "pro") {
    const skill = difficulty === "rookie" ? 0.88 : difficulty === "legend" ? 1.1 : 1;
    this.mission = m;
    this.navigation = null;
    const { start, finish } = this.spots.get(m.id)!;
    this.lastHp = this.host.player.health;
    (m.rivals ?? []).forEach((r, i) => {
      const profile = rivalProfile(r);
      const body = profile?.body ?? r.body, color = profile?.color ?? r.color;
      const rivalSkill = profile?.skill ?? r.skill, personality = profile?.personality ?? "balanced";
      // Use the shipped vehicle body associated with each named rival.
      const car = new RailCar(this.host.factory, this.host.city, this.host.scene, r.name, body, color, 47 * rivalSkill * skill, i % 2 ? 1.75 : -1.9, personality);
      // grid: first rival alongside in the other lane, the next one a car length ahead of you
      const lead = i === 0 ? 1 : 11;
      car.drive(this.planner, { x: start.x + Math.sin(start.yaw) * lead, z: start.z + Math.cos(start.yaw) * lead, yaw: start.yaw }, finish);
      this.rivals.push(car);
    });
  }

  /** Solo career grid on a validated closed circuit. Multiplayer never calls this path. */
  beginCircuit(m: Mission, track: Track, grid: { s: number }, laps: number, difficulty: "rookie" | "pro" | "legend" = "pro") {
    const skill = difficulty === "rookie" ? 0.88 : difficulty === "legend" ? 1.1 : 1;
    this.mission = m;
    this.result = null;
    this.elapsed = this.rivalsHome = this.slow = this.driftBest = 0;
    this.position = 1;
    this.lastHp = this.host.player.health;
    (m.rivals ?? []).forEach((r, i) => {
      const profile = rivalProfile(r);
      const car = new RailCar(this.host.factory, this.host.city, this.host.scene, r.name, profile?.body ?? r.body, profile?.color ?? r.color, 47 * (profile?.skill ?? r.skill) * skill, i % 2 ? 2.4 : -2.4, profile?.personality ?? "balanced");
      car.driveLoop(track, grid, laps);
      this.rivals.push(car);
    });
  }

  /** Called by the engine only after the local Tracker validates the final lap. */
  finishCircuit(position: number, time: number) {
    if (!this.mission || this.result) return;
    this.position = position;
    this.elapsed = time;
    const won = position === 1;
    this.end(won, won ? "You won the career circuit" : `Finished ${position}${position === 2 ? "nd" : position === 3 ? "rd" : "th"}`);
  }

  /** Police setup once the countdown ends. */
  go() {
    const m = this.mission;
    if (!m) return;
    if (m.heat) this.host.police.addHeat(m.heat);
    else if (m.kind === "pursuit" || m.kind === "escape") this.host.police.addHeat(30);
    else if (this.host.progress.data.prefs.policeRaces && careerMeta(m).police !== false && (m.kind === "sprint" || m.kind === "rival")) this.host.police.addHeat(18);
    const sub = m.kind === "pursuit" ? `disable ${m.takedowns} police units` : m.kind === "escape" ? "lose them first, then deliver" : m.kind === "highspeed" ? `hold ${m.minKmh}+ km/h` : m.kind === "drift" ? `score ${careerMeta(m).target} drift points in ${careerMeta(m).location}` : m.kind === "circuit" ? "follow the circuit gates" : "follow the GPS to the finish";
    this.host.popup(m.name.toUpperCase(), sub, "gold", true);
  }

  /** Where the GPS should lead right now. */
  goal(): Goal | null {
    const m = this.mission;
    if (m) {
      // Circuits are guided by their trackside gates and race HUD, not a
      // destination-mission beacon at the grid.
      if (m.kind === "pursuit" || m.kind === "circuit") return null;
      if (m.kind === "drift") {
        const zone = DRIFT_ZONES.find((z) => z.id === careerMeta(m).zone);
        if (zone) return { x: zone.x, z: zone.z, name: zone.name };
      }
      return this.spots.get(m.id)!.finish;
    }
    if (this.navigation) {
      const mission = MISSIONS.find((m) => m.id === this.navigation);
      if (mission) {
        const start = this.spots.get(mission.id)!.start;
        return { x: start.x, z: start.z, name: `${mission.name} start` };
      }
    }
    if (this.event?.kind === "drop") return { x: this.event.x, z: this.event.z, name: "Supply drop" };
    return null;
  }

  private end(won: boolean, detail: string) {
    const m = this.mission;
    if (!m || this.result) return;
    const pr = this.host.progress, meta = careerMeta(m), key = `mission:${m.id}`;
    const rivalIds = this.rivals.map((r) => r.id);
    const defeated = this.rivals.filter((r) => !r.done).map((r) => r.id);
    const beforeMilestones = new Set(pr.data.career.milestones);
    const outcome = pr.completeEvent(m.id, won, this.elapsed, this.position, rivalIds, won ? defeated : [], m.kind === "drift" ? this.driftBest : this.host.score());
    const newNamedRivals = outcome.newRivals.filter((id) => CAREER_RIVALS.some((r) => r.id === id));
    let cash = 0, reputation = 0, rivalCash = 0, newBest = false;
    if (won) {
      cash = outcome.firstWin ? m.cash : Math.round(m.cash * 0.3);
      // Only the five named career rivals grant the one-time invitation bonus.
      rivalCash = newNamedRivals.length * 750;
      reputation = (outcome.firstWin ? meta.reputation : 0) + newNamedRivals.length * 50;
      newBest = m.kind === "drift" ? pr.record(`mission:${m.id}:score`, this.driftBest) : pr.record(key, +Math.max(0.1, this.elapsed).toFixed(1), false);
      this.host.award(cash * 1.5 + rivalCash * 1.5 + reputation * 4, cash + rivalCash);
      pr.addReputation(reputation);
      pr.discover(`event:${m.id}`);
      pr.stat("missions", 1);
      const namedRivals = outcome.newRivals.filter((id) => CAREER_RIVALS.some((r) => r.id === id)).length;
      if (namedRivals) pr.stat("rivals", namedRivals);
    }
    if (newNamedRivals.length) this.host.reward("RIVAL DEFEATED", newNamedRivals.map((id) => rivalProfile(id)?.name ?? id).join(", "));
    if (outcome.newCars.length) this.host.reward("GARAGE UNLOCK", outcome.newCars.map((id) => id[0].toUpperCase() + id.slice(1)).join(", "));
    if (reputation) this.host.reward("CAREER REPUTATION", `+${reputation} rep`);
    syncCareerProgress(pr);
    const milestones = pr.data.career.milestones.filter((id) => !beforeMilestones.has(id));
    this.result = {
      id: m.id, name: m.name, kind: KIND_LABEL[m.kind], won, detail, cash: cash + rivalCash, time: this.elapsed,
      best: m.kind === "drift" ? pr.best(`mission:${m.id}:score`) ?? null : pr.best(key) ?? null, newBest,
      first: outcome.firstWin, reputation, position: this.position, rivalDefeated: won ? defeated : [],
      unlockedCar: outcome.newCars[0], milestones,
    };
    this.host.finishMission();
  }

  private updateMission(dt: number, remaining: number) {
    const m = this.mission!, p = this.host.player;
    this.elapsed += dt;
    if (m.kind === "drift") this.driftBest = Math.max(this.driftBest, this.host.driftScore());
    const lostHp = Math.max(0, this.lastHp - p.health);
    this.lastHp = p.health;
    const { finish } = this.spots.get(m.id)!;
    const there = m.kind !== "pursuit" && this.planner.arrived(p.x, p.y, p.z, finish, 10);

    for (const r of this.rivals) {
      // gentle catch-up so a race stays a race without cheating near the line
      const gap = remaining - r.remaining;
      const pace = r.remaining < 90 ? 1 : gap > 70 ? 0.86 : gap < -90 ? 1.1 : 1;
      const was = r.done;
      r.update(dt, pace);
      if (r.done && !was) {
        this.rivalsHome++;
        this.host.say("RADIO", `${r.name} has crossed the line.`);
      }
    }
    this.position = 1 + this.rivals.filter((r) => r.done || r.remaining < remaining).length;

    switch (m.kind) {
      case "sprint":
      case "rival": {
        if (there) this.end(this.rivalsHome === 0, this.rivalsHome === 0 ? "You crossed the line first" : `Finished ${this.rivalsHome + 1}${["st", "nd", "rd"][this.rivalsHome] ?? "th"}`);
        else if (this.rivalsHome >= this.rivals.length) this.end(false, "Everyone else has finished");
        break;
      }
      case "timetrial":
        if (there) this.end(true, `Finished with ${(m.time! - this.elapsed).toFixed(1)} s to spare`);
        else if (this.elapsed >= m.time!) this.end(false, "Out of time");
        break;
      case "delivery":
        this.crate = Math.max(0, this.crate - lostHp * 4);
        if (this.crate <= 0) this.end(false, "The cargo was destroyed");
        else if (there) this.end(true, `Delivered in ${this.crate >= 99 ? "perfect" : `${Math.round(this.crate)}%`} condition`);
        else if (this.elapsed >= m.time!) this.end(false, "The delivery was late");
        break;
      case "escape":
        if (!this.lost && this.elapsed > 3 && this.host.police.pursuit === "none") {
          this.lost = true;
          this.host.popup("HEAT LOST", "now reach the safehouse", "green", true);
        }
        if (there && this.host.police.pursuit === "none") this.end(true, "Goods delivered, no tail");
        break;
      case "pursuit": {
        const n = this.host.takedowns();
        if (n >= m.takedowns!) this.end(true, `${n} units disabled`);
        else if (this.elapsed >= m.time!) this.end(false, `Only ${n} of ${m.takedowns} disabled`);
        break;
      }
      case "drift": {
        const target = careerMeta(m).target ?? 1200;
        if (this.driftBest >= target) this.end(true, `${this.driftBest.toLocaleString()} drift points banked`);
        else if (this.elapsed >= (m.time ?? careerMeta(m).time ?? 75)) this.end(false, `${this.driftBest.toLocaleString()} of ${target} points`);
        break;
      }
      case "highspeed": {
        const slow = this.elapsed > 9 && p.speed * 3.6 < m.minKmh!;
        this.slow = slow ? this.slow + dt : Math.max(0, this.slow - dt * 0.5);
        if (this.slow > 5) this.end(false, "Speed dropped for too long");
        else if (there) this.end(true, "Held the pace all the way");
        break;
      }
    }
  }

  // ------------------------------------------------------------------ random street events
  private endEvent() {
    const e = this.event;
    if (!e) return;
    e.car?.dispose();
    if (e.mesh) {
      e.mesh.removeFromParent();
      e.mesh.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose();
      });
    }
    this.event = null;
    this.eventTimer = 55 + Math.random() * 45;
  }

  startEvent(kind: EventKind) {
    this.endEvent();
    const { city, player: p, factory, scene } = this.host;
    const q = city.net.randomPoint(p.x, p.z, kind === "drop" ? 140 : 50, kind === "drop" ? 330 : 110, 80);
    if (!q || (kind !== "drop" && q.e.kind === "track")) return false;
    const e: WorldEvent = { kind, t: kind === "drop" ? 70 : 60, x: q.x, z: q.z, car: null, meter: 0, hits: 0, cd: 0, mesh: null };
    if (kind === "drop") {
      const g = new THREE.Group();
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ color: 0xffc83a, emissive: 0xff9a1a, emissiveIntensity: 0.9, metalness: 0.7, roughness: 0.3 }));
      box.position.y = 1.2;
      const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xffc83a, transparent: true, opacity: 0.8, blending: THREE.AdditiveBlending, depthWrite: false }));
      beam.scale.set(4, 40, 1);
      beam.position.y = 18;
      g.add(box, beam);
      g.position.set(q.x, q.y, q.z);
      scene.add(g);
      e.mesh = g;
      this.host.popup("SUPPLY DROP", "follow the GPS before it's gone", "gold", true);
    } else {
      const car = new RailCar(factory, city, scene, kind === "racer" ? "Blur" : "Courier", kind === "racer" ? "super" : "van", kind === "racer" ? 0xff7a00 : 0x2b2b33, kind === "racer" ? 36 : 22);
      const far = city.net.randomPoint(q.x, q.z, 350, 900, 120);
      if (!far) {
        car.dispose();
        return false;
      }
      car.drive(this.planner, { x: q.x, z: q.z, yaw: q.yaw }, far);
      e.car = car;
      if (kind === "racer") this.host.popup("STREET CHALLENGE", "stick with the orange racer", "cyan", true);
      else this.host.popup("RUNAWAY COURIER", "ram the black van three times", "red", true);
    }
    this.event = e;
    return true;
  }

  private updateEvent(dt: number) {
    const e = this.event!, p = this.host.player;
    e.t -= dt;
    e.cd -= dt;
    if (e.kind === "drop") {
      if (e.mesh) e.mesh.children[0].rotation.y += dt * 2;
      if (Math.hypot(p.x - e.x, p.z - e.z) < 4.5) {
        this.host.award(1200, 1200);
        p.health = Math.min(100, p.health + 40);
        p.nitro = 100;
        this.host.popup("DROP SECURED", "+$1,200 • repair • nitro", "gold", true);
        this.host.progress.stat("events", 1);
        this.host.chime();
        this.endEvent();
        return;
      }
    } else if (e.car) {
      const car = e.car;
      car.update(dt);
      e.x = car.x;
      e.z = car.z;
      const d = Math.hypot(p.x - car.x, p.z - car.z);
      if (e.kind === "racer") {
        e.meter = d < 30 ? e.meter + dt : Math.max(0, e.meter - dt);
        if (e.meter >= 7) {
          this.host.award(1500, 1500);
          this.host.popup("CHALLENGE WON", "+$1,500", "cyan", true);
          this.host.progress.stat("events", 1);
          this.host.chime();
          this.endEvent();
          return;
        }
      } else if (d < 6 && e.cd <= 0 && vehicleContact(p.x, p.z, p.yaw, car.x, car.z, car.yaw, this.hit) && p.speed > 8) {
        e.cd = 1.2;
        e.hits++;
        this.host.impact(p.speed);
        this.host.particles.burst("spark", (p.x + car.x) / 2, car.y + 1, (p.z + car.z) / 2, 16, 10);
        this.host.police.addHeat(5);
        if (e.hits >= 3) {
          this.host.award(2000, 2000);
          this.host.particles.burst("debris", car.x, car.y + 1, car.z, 30, 12);
          this.host.popup("COURIER STOPPED", "+$2,000", "gold", true);
          this.host.progress.stat("events", 1);
          this.endEvent();
          return;
        }
        this.host.popup(`HIT ${e.hits}/3`, "", "red");
      }
    }
    if (e.t <= 0 || (e.car && (e.car.done || Math.hypot(e.x - p.x, e.z - p.z) > 420))) {
      this.host.popup("EVENT MISSED", "", "white");
      this.endEvent();
    }
  }

  // ------------------------------------------------------------------ per frame
  /** `active` = the player is in control. */
  update(dt: number, active: boolean, freeroam: boolean, events: boolean, remaining: number) {
    const p = this.host.player;
    this.prompt = null;
    for (const [id, marker] of this.markers) {
      const m = MISSIONS.find((q) => q.id === id)!;
      marker.visible = freeroam && active && !this.mission && isUnlocked(m, this.host.progress) && Math.hypot(marker.position.x - p.x, marker.position.z - p.z) < 320;
      if (!marker.visible) continue;
      if (Math.hypot(marker.position.x - p.x, marker.position.z - p.z) < 8 && p.speed < 9 && this.host.police.stars === 0) this.prompt = m;
    }
    if (!active) return;
    if (this.mission?.kind === "circuit" && !this.result) this.elapsed += dt;
    if (this.mission && this.mission.kind !== "circuit" && !this.result) this.updateMission(dt, remaining);
    if (events && this.eventsEnabled && !this.mission) {
      if (this.event) this.updateEvent(dt);
      else if ((this.eventTimer -= dt) <= 0) {
        this.eventTimer = 20;
        if (this.host.police.stars === 0) this.startEvent((["drop", "racer", "courier"] as const)[Math.floor(Math.random() * 3)]);
      }
    }
    // rival and event cars are solid
    for (const car of [...this.rivals, ...(this.event?.car ? [this.event.car] : [])]) {
      if (!vehicleContact(p.x, p.z, p.yaw, car.x, car.z, car.yaw, this.hit)) continue;
      const { nx, nz, pen } = this.hit;
      const rel = (p.vx - car.vx) * nx + (p.vz - car.vz) * nz;
      p.x += nx * pen * 0.6;
      p.z += nz * pen * 0.6;
      car.bumpX -= nx * pen * 0.4;
      car.bumpZ -= nz * pen * 0.4;
      if (rel < -0.5) {
        p.vx += nx * -rel * 0.4;
        p.vz += nz * -rel * 0.4;
        car.speed *= 0.97;
      }
    }
    // and traffic gets shoved aside by rivals
    for (const car of this.rivals) {
      for (const t of this.host.traffic.cars) {
        if (t.active && t.state !== "knocked" && vehicleContact(car.x, car.z, car.yaw, t.x, t.z, t.yaw, this.hit)) {
          this.host.traffic.knock(t, -this.hit.nx * 7, -this.hit.nz * 7, (Math.random() - 0.5) * 2);
          car.speed *= 0.8;
        }
      }
    }
  }

  hud(): MissionHud | null {
    const m = this.mission;
    if (!m) {
      const e = this.event;
      if (!e) return null;
      return {
        brief: "", kind: "Street event",
        title: e.kind === "drop" ? "SUPPLY DROP" : e.kind === "racer" ? "STREET CHALLENGE" : "RUNAWAY COURIER", icon: e.kind === "drop" ? "📦" : e.kind === "racer" ? "🏎️" : "🚐",
        line: e.kind === "drop" ? "Reach the crate" : e.kind === "racer" ? `Stay within 30 m` : `Ram the van (${e.hits}/3)`,
        value: `${Math.max(0, e.t).toFixed(0)}s`, bar: e.kind === "racer" ? e.meter / 7 : null, danger: e.t < 10,
      };
    }
    const base = { brief: m.brief, kind: KIND_LABEL[m.kind], title: m.name.toUpperCase(), icon: KIND_ICON[m.kind], bar: null as number | null, danger: false };
    const clock = m.time ? Math.max(0, m.time - this.elapsed) : null;
    switch (m.kind) {
      case "sprint":
      case "rival":
        return { ...base, line: `Position ${this.position} of ${this.rivals.length + 1}`, value: `${this.elapsed.toFixed(1)}s` };
      case "timetrial":
        return { ...base, line: "Beat the clock", value: `${clock!.toFixed(1)}s`, danger: clock! < 10 };
      case "delivery":
        return { ...base, line: `Cargo ${Math.round(this.crate)}%`, value: `${clock!.toFixed(1)}s`, bar: this.crate / 100, danger: this.crate < 35 || clock! < 12 };
      case "escape":
        return { ...base, line: this.lost ? "Reach the safehouse" : "Lose the police", value: `${this.elapsed.toFixed(0)}s` };
      case "pursuit":
        return { ...base, line: `Takedowns ${this.host.takedowns()}/${m.takedowns}`, value: `${clock!.toFixed(0)}s`, danger: clock! < 20 };
      case "highspeed":
        return { ...base, line: this.slow > 0.2 ? "TOO SLOW!" : `Hold ${m.minKmh}+ km/h`, value: `${this.elapsed.toFixed(1)}s`, bar: 1 - this.slow / 5, danger: this.slow > 0.2 };
      case "drift": {
        const target = careerMeta(m).target ?? 1200, clock = Math.max(0, (m.time ?? 75) - this.elapsed);
        return { ...base, line: `Bank ${target} points in ${careerMeta(m).location}`, value: `${this.driftBest.toLocaleString()} pts`, bar: this.driftBest / target, danger: clock < 10 };
      }
      case "circuit":
        return { ...base, line: "Follow the circuit gates", value: `${this.elapsed.toFixed(1)}s` };
    }
  }
}
