import * as THREE from "three";
import type { CarFactory, CarModel } from "./vehicles";
import type { City } from "./city";
import type { People, Person } from "./people";
import type { Particles } from "./effects";
import type { Traffic } from "./traffic";
import type { Difficulty, Tone } from "./types";
import { vehicleContact, type Hit } from "./collision";
import { box, cyl, merge } from "./geo";
import { glowTex, policeDecal } from "./textures";

export interface PoliceEvents {
  radio(who: string, text: string): void;
  popup(title: string, sub: string, tone: Tone, big?: boolean): void;
  takedown(x: number, z: number): void;
  heat(stars: number): void;
  evaded(bounty: number): void;
}
export interface Target { x: number; z: number; vx: number; vz: number; yaw: number; speed: number }

export interface Cop {
  model: CarModel; x: number; z: number; y: number; yaw: number; vx: number; vz: number; speed: number;
  hp: number; active: boolean; down: boolean; chasing: boolean;
  edge: number; goal: number;
  stuck: number; reverse: number; ram: number; age: number; id: number; hitCd: number; spin: number; role: number;
}
interface Blockade {
  officers: Person[]; x: number; z: number; age: number; flares: THREE.Sprite[];
  spikes: { x: number; z: number; w: number; d: number; used: boolean } | null;
}

const STAR_AT = [0, 8, 28, 48, 68, 86];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
export const heading = (vx: number, vz: number) =>
  Math.abs(vx) > Math.abs(vz) ? (vx > 0 ? "eastbound" : "westbound") : vz > 0 ? "southbound" : "northbound";

export class Police {
  cops: Cop[] = [];
  blockers: Cop[] = [];
  heat = 0;
  stars = 0;
  pursuit: "none" | "chase" | "cooldown" = "none";
  cooldown = 0;
  bounty = 0;
  heliOn = false;
  enabled = true;
  /** 0..1, grows with the player's level so late-game pursuits are harder */
  skill = 0;
  /** seconds of calm after an escape, during which patrols will not start a new chase */
  grace = 0;
  hidden = false;
  inSafehouse = false;
  private roleShift = 0;
  private distCache = new Map<number, number[]>();
  /** supplied by the game when the player has a GPS route, so roadblocks can be placed on it */
  planned: ((distance: number) => { e: import("./roads").Edge; s: number; x: number; y: number; z: number; yaw: number } | null) | null = null;
  heliPos = new THREE.Vector3(200, 60, 200);
  private unseen = 0;
  private spawnT = 0;
  private blockT = 10;
  private blockade: Blockade | null = null;
  private difficulty: Difficulty = "pro";
  private lastSeen = { x: 0, z: 0 };
  private hit: Hit = { nx: 0, nz: 0, pen: 0 };

  private heli = new THREE.Group();
  private rotor = new THREE.Group();
  private tailRotor = new THREE.Group();
  private searchCone: THREE.Mesh;
  private searchLight = new THREE.SpotLight(0xfff4d0, 0, 110, 0.2, 0.55, 1);
  private beacon: THREE.Sprite;
  private spikeMesh = new THREE.Group();
  private glow = glowTex();

  private city: City;
  private people: People;
  private particles: Particles;
  private events: PoliceEvents;
  private root: THREE.Object3D;

  constructor(factory: CarFactory, city: City, people: People, particles: Particles, parent: THREE.Object3D, events: PoliceEvents) {
    this.city = city;
    this.people = people;
    this.particles = particles;
    this.events = events;
    this.root = parent;
    for (let i = 0; i < 12; i++) {
      const model = factory.build(i % 3 === 2 ? "suv" : "sedan", 0x10141d, { police: true, beam: i < 10, plate: `CBPD ${20 + i}` });
      model.root.visible = false;
      parent.add(model.root);
      const c: Cop = {
        model, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, speed: 0, hp: 100, active: false, down: false, chasing: false,
        edge: -1, goal: -1, stuck: 0, reverse: 0, ram: 0, age: 0, id: 11 + i, hitCd: 0, spin: 0, role: 0,
      };
      if (i < 10) this.cops.push(c);
      else this.blockers.push(c);
    }
    this.searchCone = this.buildHeli();
    this.beacon = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff2030, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
    this.beacon.scale.set(2.4, 2.4, 1);
    this.beacon.position.set(0, -1.3, 0);
    this.heli.add(this.beacon);
    parent.add(this.heli, this.searchCone, this.searchLight, this.searchLight.target);
    this.heli.visible = this.searchCone.visible = false;

    const strip = new THREE.MeshStandardMaterial({ color: 0x1c1f26, roughness: 0.8 });
    const steel = new THREE.MeshStandardMaterial({ color: 0xffc93a, metalness: 0.9, roughness: 0.3, emissive: 0x664400 });
    this.spikeMesh.add(new THREE.Mesh(box(3.2, 0.08, 0.9, 0, 0.05, 0), strip));
    const spikes: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 24; i++) spikes.push(new THREE.ConeGeometry(0.07, 0.26, 5).translate(-1.45 + (i % 12) * 0.264, 0.2, i < 12 ? -0.22 : 0.22));
    this.spikeMesh.add(new THREE.Mesh(merge(spikes), steel));
    this.spikeMesh.visible = false;
    parent.add(this.spikeMesh);
  }

  private buildHeli() {
    const paintMat = new THREE.MeshStandardMaterial({ color: 0x16233f, metalness: 0.6, roughness: 0.32 });
    const white = new THREE.MeshStandardMaterial({ color: 0xe8ebf0, metalness: 0.4, roughness: 0.35 });
    const glass = new THREE.MeshStandardMaterial({ color: 0x6fa8d8, metalness: 0.95, roughness: 0.06 });
    const dark = new THREE.MeshStandardMaterial({ color: 0x17181c, roughness: 0.5, metalness: 0.6 });
    const body = new THREE.Mesh(new THREE.SphereGeometry(1.35, 22, 16).scale(0.95, 0.92, 1.75), paintMat);
    const nose = new THREE.Mesh(new THREE.SphereGeometry(1.14, 20, 14).scale(0.98, 0.86, 1.3), glass);
    nose.position.set(0, 0.06, 1.05);
    const belly = new THREE.Mesh(new THREE.SphereGeometry(1.36, 20, 12).scale(0.96, 0.35, 1.72), white);
    belly.position.y = -0.62;
    const boom = new THREE.Mesh(cyl(0.18, 0.46, 4.8, 12, 0, 0.3, -4, 0, -Math.PI / 2), paintMat);
    const fin = new THREE.Mesh(box(0.14, 1.6, 0.8, 0, 0.9, -6.2, 0, -0.3), white);
    const tailplane = new THREE.Mesh(box(2.2, 0.1, 0.55, 0, 0.35, -5.2), paintMat);
    const mast = new THREE.Mesh(cyl(0.14, 0.18, 0.7, 10, 0, 1.45, 0), dark);
    const skids = new THREE.Mesh(merge([
      box(0.13, 0.13, 4, -1.05, -1.8, 0.2), box(0.13, 0.13, 4, 1.05, -1.8, 0.2),
      box(0.1, 0.9, 0.1, -0.9, -1.35, 1, 0, 0, -0.35), box(0.1, 0.9, 0.1, 0.9, -1.35, 1, 0, 0, 0.35),
      box(0.1, 0.9, 0.1, -0.9, -1.35, -0.7, 0, 0, -0.35), box(0.1, 0.9, 0.1, 0.9, -1.35, -0.7, 0, 0, 0.35),
    ]), dark);
    const blades = new THREE.Mesh(merge([box(12, 0.05, 0.34), box(0.34, 0.05, 12)]), dark);
    const disc = new THREE.Mesh(new THREE.CircleGeometry(6, 40).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color: 0x9aa4b4, transparent: true, opacity: 0.09, depthWrite: false, side: THREE.DoubleSide }));
    this.rotor.add(blades, disc);
    this.rotor.position.y = 1.82;
    this.tailRotor.add(new THREE.Mesh(merge([box(0.05, 1.9, 0.16), box(0.05, 0.16, 1.9)]), dark));
    this.tailRotor.position.set(0.24, 0.5, -6.3);
    this.heli.add(body, nose, belly, boom, fin, tailplane, mast, skids, this.rotor, this.tailRotor);
    const decal = new THREE.MeshStandardMaterial({ map: policeDecal(), transparent: true, emissive: 0x222222 });
    for (const s of [-1, 1]) {
      const d = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), new THREE.MeshBasicMaterial({ color: 0xffffff }));
      d.position.set(s * 1.29, -0.05, -0.55);
      d.rotation.y = (s * Math.PI) / 2;
      const t = new THREE.Mesh(new THREE.PlaneGeometry(2.6, 0.65), decal);
      t.position.set(s * 1.3, -0.05, -0.55);
      t.rotation.y = (s * Math.PI) / 2;
      this.heli.add(d, t);
    }
    return new THREE.Mesh(
      new THREE.ConeGeometry(4.6, 1, 28, 1, true).translate(0, -0.5, 0),
      new THREE.MeshBasicMaterial({ color: 0xfff1c0, transparent: true, opacity: 0.07, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
  }

  setDifficulty(d: Difficulty) {
    this.difficulty = d;
  }

  /** Position of the active roadblock, so the GPS can route around it. */
  get roadblock() {
    return this.blockade ? { x: this.blockade.x, z: this.blockade.z } : null;
  }

  reset() {
    this.heat = this.stars = this.cooldown = this.bounty = this.unseen = 0;
    this.grace = 0;
    this.hidden = false;
    this.pursuit = "none";
    this.blockT = 10;
    this.spawnT = 0;
    this.removeBlockade();
    for (const c of this.cops) this.deactivate(c);
    this.heliOn = false;
    this.heli.visible = this.searchCone.visible = false;
    this.searchLight.intensity = 0;
    this.heliPos.set(220, 60, 220);
  }

  private deactivate(c: Cop) {
    c.active = c.down = c.chasing = false;
    c.model.root.visible = false;
    c.model.setSiren(null);
  }

  activate(c: Cop, x: number, z: number, yaw: number, chasing: boolean) {
    Object.assign(c, { x, z, yaw, vx: 0, vz: 0, speed: chasing ? 14 : 8, hp: (c.id - 11) % 3 === 2 ? 170 : 100, active: true, down: false, chasing, stuck: 0, reverse: 0, age: 0, ram: -2, spin: 0, role: (c.id + this.roleShift) % 4 });
    c.edge = c.goal = -1;
    c.y = this.city.ground(x, z).y;
    c.model.root.visible = true;
    c.model.root.rotation.order = "YXZ";
    c.model.root.position.set(x, c.y, z);
    c.model.root.rotation.y = yaw;
  }

  /** Put a unit on a junction near the player, preferably behind them. */
  spawn(t: Target, chasing: boolean, min = 60, max = 150) {
    const free = this.cops.filter((q) => !q.active);
    // from heat 4 the heavy SUVs are sent first
    const c = (this.stars >= 4 && free.find((q) => (q.id - 11) % 3 === 2)) || free[0];
    if (!c) return false;
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    let best: { x: number; z: number; score: number } | null = null;
    for (const n of this.city.net.nodes) {
      const d = Math.hypot(n.x - t.x, n.z - t.z);
      if (d < min || d > max || this.cops.some((o) => o.active && Math.hypot(o.x - n.x, o.z - n.z) < 10)) continue;
      const front = ((n.x - t.x) * fx + (n.z - t.z) * fz) / d;
      const score = d + front * 45 + Math.random() * 40;
      if (!best || score < best.score) best = { x: n.x, z: n.z, score };
    }
    if (!best) {
      // long mountain roads have few junctions: use any stretch of road out of the player's face
      for (let k = 0; k < 6 && !best; k++) {
        const q = this.city.net.randomPoint(t.x, t.z, min, max + 60, 80);
        if (q && q.e.kind !== "track" && ((q.x - t.x) * fx + (q.z - t.z) * fz < 30 || k > 3) && !this.cops.some((o) => o.active && Math.hypot(o.x - q.x, o.z - q.z) < 10)) best = { x: q.x, z: q.z, score: 0 };
      }
    }
    if (!best) return false;
    this.activate(c, best.x, best.z, Math.atan2(t.x - best.x, t.z - best.z), chasing);
    return true;
  }

  addHeat(v: number) {
    if (this.grace > 0 && v > 0) v *= 0.25;
    this.heat = THREE.MathUtils.clamp(this.heat + v, 0, 100);
  }

  private starsFor(h: number) {
    let s = 0;
    for (let i = 1; i <= 5; i++) if (h >= STAR_AT[i]) s = i;
    return s;
  }

  private targetUnits() {
    if (this.stars === 0) return 2;
    const m = this.difficulty === "rookie" ? 0.7 : this.difficulty === "legend" ? 1.3 : 1;
    return Math.min(10, Math.round([0, 2, 3, 5, 6, 8][this.stars] * m) + (this.stars > 0 ? Math.round(this.skill * 2) : 0));
  }

  /** Junction distances to a target junction (cached; units share it). */
  private distances(goal: number) {
    let d = this.distCache.get(goal);
    if (d) return d;
    const net = this.city.net;
    d = new Array<number>(net.nodes.length).fill(Infinity);
    d[goal] = 0;
    const open = [goal];
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (d[open[i]] < d[open[bi]]) bi = i;
      const n = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      for (const id of net.nodes[n].edges) {
        const e = net.edges[id], m = net.other(e, n);
        if (d[n] + e.len < d[m]) {
          d[m] = d[n] + e.len;
          if (!open.includes(m)) open.push(m);
        }
      }
    }
    if (this.distCache.size > 24) this.distCache.clear();
    this.distCache.set(goal, d);
    return d;
  }

  private nearestNode(x: number, z: number) {
    let best = 0, bd = Infinity;
    this.city.net.nodes.forEach((n, i) => {
      const d = (n.x - x) ** 2 + (n.z - z) ** 2;
      if (d < bd) { bd = d; best = i; }
    });
    return best;
  }

  /** Where the player is likely to be: follow the straightest road ahead of them. */
  private ahead(t: Target, distance: number) {
    const net = this.city.net;
    const q = net.under(t.x, t.z, 4);
    if (!q) return null;
    let e = q.e;
    let forward = Math.cos(q.yaw - t.yaw) >= 0;
    let left = distance, s = q.s;
    for (let hop = 0; hop < 6; hop++) {
      const rest = forward ? e.len - s : s;
      if (rest >= left) {
        const along = forward ? s + left : s - left;
        const p = net.at(e, along);
        return { e, s: along, x: p.x, y: p.y, z: p.z, yaw: forward ? p.yaw : wrap(p.yaw + Math.PI) };
      }
      left -= rest;
      const node = forward ? e.b : e.a;
      const inYaw = net.exitYaw(e, node) + Math.PI;
      let best = -1, score = Infinity;
      for (const id of net.nodes[node].edges) {
        if (id === e.id) continue;
        const a = Math.abs(wrap(net.exitYaw(net.edges[id], node) - inYaw));
        if (a < score) { score = a; best = id; }
      }
      if (best < 0) return null;
      e = net.edges[best];
      forward = e.a === node;
      s = forward ? 0 : e.len;
    }
    return null;
  }

  /** Steering point for a unit that has no direct line to the player: stay on the road network. */
  private roadTarget(c: Cop, goalX: number, goalZ: number, random: boolean) {
    const net = this.city.net;
    const there = net.under(goalX, goalZ, 12) ?? net.nearest(goalX, goalZ, 300);
    let e = c.edge >= 0 ? net.edges[c.edge] : null;
    let along = 0, d = Infinity;
    if (e) {
      for (let k = 0; k < e.pts.length; k++) {
        const dd = Math.hypot(e.pts[k].x - c.x, e.pts[k].z - c.z);
        if (dd < d) { d = dd; along = e.pts[k].s; }
      }
    }
    if (!e || d > 16) {
      const n = net.under(c.x, c.z, 8) ?? net.nearest(c.x, c.z, 200);
      if (!n) return { x: goalX, z: goalZ, turnIn: 99 };
      e = n.e;
      c.edge = e.id;
      c.goal = -1;
      along = n.s;
    }
    // already on the right road: drive straight along it to the target
    if (there && there.e === e && !random) {
      c.goal = there.s >= along ? e.b : e.a;
      const look = there.s >= along ? Math.min(there.s, along + 17) : Math.max(there.s, along - 17);
      const q = net.at(e, look);
      return { x: q.x, z: q.z, turnIn: 99 };
    }
    // road distance from every junction to the target, via either end of its road
    const viaA = this.distances(there ? there.e.a : this.nearestNode(goalX, goalZ));
    const viaB = there ? this.distances(there.e.b) : viaA;
    const toA = there ? there.s : 0, toB = there ? there.e.len - there.s : 0;
    const dist = (n: number) => Math.min(viaA[n] + toA, viaB[n] + toB);
    if (c.goal !== e.a && c.goal !== e.b) c.goal = dist(e.a) + along < dist(e.b) + (e.len - along) ? e.a : e.b;
    const forward = c.goal === e.b;
    const rest = forward ? e.len - along : along;
    if (rest < 11) {
      // choose the next road at this junction
      const opts = net.nodes[c.goal].edges.filter((id) => id !== e!.id);
      if (opts.length) {
        let pickId = opts[0], best = Infinity;
        for (const id of opts) {
          const f = net.edges[id];
          const score = random ? Math.random() : (there && f === there.e ? toA : f.len + dist(net.other(f, c.goal))) + Math.random() * 8;
          if (score < best) { best = score; pickId = id; }
        }
        const f = net.edges[pickId];
        c.edge = f.id;
        c.goal = net.other(f, c.goal);
        e = f;
        const p = net.at(f, f.b === c.goal ? Math.min(f.len, 15) : Math.max(0, f.len - 15));
        return { x: p.x, z: p.z, turnIn: rest };
      }
      c.goal = net.other(e, c.goal);
    }
    const look = c.goal === e.b ? Math.min(e.len, along + 17) : Math.max(0, along - 17);
    const p = net.at(e, look);
    const off = (((c.id % 3) - 1) * 2 + (c.chasing ? 0 : 1)) * (c.goal === e.b ? 1 : -1);
    return { x: p.x - Math.cos(p.yaw) * off, z: p.z + Math.sin(p.yaw) * off, turnIn: rest };
  }

  damage(c: Cop, amount: number) {
    if (c.down || !c.active) return;
    c.hp -= amount;
    if (c.hp <= 0) {
      c.down = true;
      c.chasing = false;
      c.age = 0;
      c.spin += (Math.random() - 0.5) * 5;
      c.model.setSiren(null);
      this.particles.burst("fire", c.x, 1, c.z, 14, 5);
      this.particles.burst("debris", c.x, 1, c.z, 24, 12);
      this.events.takedown(c.x, c.z);
      this.events.radio("DISPATCH", `Unit ${c.id} is down! Someone get to Unit ${c.id}.`);
    }
  }

  private move(c: Cop, dt: number, t: Target, time: number) {
    const city = this.city;
    const dist = Math.hypot(t.x - c.x, t.z - c.z);
    const diffMul = this.difficulty === "rookie" ? 0.87 : this.difficulty === "legend" ? 1.08 : 1;
    let tx: number, tz: number, base: number;
    let turnIn = 99;
    const searching = this.pursuit === "cooldown";
    const sight = this.hidden ? 14 : searching ? 30 : 85;
    const direct = c.chasing && dist < sight && city.colliders.lineOfSight(c.x, c.z, t.x, t.z);
    if (direct) {
      // each unit has a job: chase, cut the player off, box in from the side, or ram
      const lead = THREE.MathUtils.clamp(dist / (c.role === 1 ? 30 : 55), 0, c.role === 1 ? 2.4 : 0.85);
      tx = t.x + t.vx * lead;
      tz = t.z + t.vz * lead;
      if (c.role === 2 && t.speed > 4 && dist < 55) {
        const side = c.id % 2 ? 1 : -1;
        tx += (-t.vz / t.speed) * 5.5 * side;
        tz += (t.vx / t.speed) * 5.5 * side;
      }
    } else {
      // interceptors head for where the player is going; the rest head for the player (or last sighting)
      const lead = !searching && c.role === 1 ? this.ahead(t, 70 + t.speed * 1.5) : null;
      const gx = searching ? this.lastSeen.x : lead ? lead.x : t.x, gz = searching ? this.lastSeen.z : lead ? lead.z : t.z;
      const atGoal = Math.hypot(gx - c.x, gz - c.z) < 30;
      const aim = this.roadTarget(c, gx, gz, !c.chasing || (searching && (atGoal || Math.random() < 0.02)));
      tx = aim.x;
      tz = aim.z;
      turnIn = aim.turnIn;
    }
    const diff = wrap(Math.atan2(tx - c.x, tz - c.z) - c.yaw);
    if (!c.chasing) base = 10;
    else if (this.stars === 0) base = 0;
    else base = [0, 36, 42, 48, 53, 58][this.stars] * diffMul * (1 + 0.06 * this.skill) * (c.role === 3 ? 1.05 : 1);
    if (Math.abs(diff) > 1.1) base = Math.min(base, 11);
    else if (Math.abs(diff) > 0.45) base = Math.min(base, 20);
    if (c.chasing && !direct && turnIn < 24 && Math.abs(diff) > 0.12) base = Math.min(base, searching ? 14 : 22);
    if (searching && !direct) base = Math.min(base, 22);
    c.ram -= dt;
    if (direct) {
      const front = ((c.x - t.x) * t.vx + (c.z - t.z) * t.vz) / Math.max(1, t.speed);
      if (dist < 12) base = t.speed + (c.ram > 0 ? (this.stars >= 5 ? 16 : this.stars >= 3 ? 11 : 6) : 2.5);
      if (front > 3 && dist < 28 && this.stars >= 2 && t.speed > 8) base = t.speed * 0.72;
      base = Math.max(t.speed < 4 && dist < 9 ? 0 : 12, Math.min(base, t.speed + 19));
      if (dist < 16 && c.ram < -3.5) c.ram = 1.2;
    }
    if (dist > 95 && c.chasing) base *= 1.12;
    if (c.reverse > 0) {
      c.reverse -= dt;
      base = -9;
    }
    c.speed += THREE.MathUtils.clamp(base - c.speed, -34 * dt, (14 + this.stars * 1.8) * dt);
    const rate = 2.9 - Math.min(1, Math.abs(c.speed) / 60);
    const steer = THREE.MathUtils.clamp(diff, -rate * dt, rate * dt) * THREE.MathUtils.clamp(Math.abs(c.speed) / 5, 0.15, 1);
    c.yaw += (c.reverse > 0 ? -steer : steer) + c.spin * dt;
    c.spin *= Math.exp(-3 * dt);
    const grip = Math.min(1, dt * 6.5);
    c.vx += (Math.sin(c.yaw) * c.speed - c.vx) * grip;
    c.vz += (Math.cos(c.yaw) * c.speed - c.vz) * grip;
    model: {
      const m = c.model;
      m.spin(c.speed * dt, THREE.MathUtils.clamp(diff, -0.45, 0.45));
      m.setBrake(base < c.speed - 4);
      m.setSiren(c.chasing && this.stars > 0 ? time + c.id * 0.37 : null);
      break model;
    }
    if (c.chasing && c.reverse <= 0 && Math.hypot(c.vx, c.vz) < 2.5 && dist > 8 && this.stars > 0) c.stuck += dt;
    else c.stuck = Math.max(0, c.stuck - dt);
    if (c.stuck > 1.1) {
      c.reverse = 1.1;
      c.stuck = 0;
      c.edge = c.goal = -1;
    }
  }

  private collideWorld(c: Cop) {
    for (const s of [-1.25, 1.25]) {
      const px = c.x + Math.sin(c.yaw) * s, pz = c.z + Math.cos(c.yaw) * s;
      if (!this.city.colliders.hit(px, pz, 1.0, this.hit)) continue;
      const { nx, nz, pen } = this.hit;
      c.x += nx * pen;
      c.z += nz * pen;
      const vn = c.vx * nx + c.vz * nz;
      if (vn < 0) {
        c.vx -= nx * vn * 1.3;
        c.vz -= nz * vn * 1.3;
        const impact = -vn;
        c.speed *= Math.max(0.35, 1 - impact * 0.03);
        c.spin += (Math.sin(c.yaw) * nz - Math.cos(c.yaw) * nx) * s * impact * 0.03;
        if (impact > 6) this.particles.burst("spark", px, 0.8, pz, 8, 9);
        if (impact > 17 && c.chasing) this.damage(c, (impact - 11) * 3);
      }
    }
  }

  update(dt: number, time: number, t: Target, traffic: Traffic, active: boolean) {
    if (!this.enabled) return;
    const city = this.city;
    const prev = this.stars;
    this.stars = this.starsFor(this.heat);
    if (this.stars > prev && this.stars > 0) this.events.heat(this.stars);
    this.grace = Math.max(0, this.grace - dt);
    // tunnels, car parks and safehouses (when you're crawling or stopped) all hide you
    const safe = t.speed < 6 && city.safehouses.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < 9);
    this.hidden = !!city.covered(t.x, t.z) || safe;
    this.inSafehouse = safe;

    // ---- visibility and pursuit state (a roof hides you from anyone who is not right next to you)
    let seen = !this.hidden && this.heliOn && Math.hypot(this.heliPos.x - t.x, this.heliPos.z - t.z) < 46;
    for (const c of this.cops) {
      if (!c.active || c.down || seen) continue;
      const d = Math.hypot(c.x - t.x, c.z - t.z);
      if (this.hidden && d > 14) continue;
      if (d < 22 || (d < 100 && city.colliders.lineOfSight(c.x, c.z, t.x, t.z))) {
        if (this.stars > 0) c.chasing = true;
        if (c.chasing) seen = true;
        else if (d < 34 && t.speed > 36 && active && this.grace <= 0) {
          this.addHeat(14);
          c.chasing = true;
          this.events.radio(`UNIT ${c.id}`, `I've got a speeder on ${city.streetName(t.x, t.z)}. Going after them.`);
        }
      }
    }
    if (seen) {
      this.lastSeen.x = t.x;
      this.lastSeen.z = t.z;
    }
    if (!active) seen = true;
    if (this.pursuit === "none") {
      if (this.stars > 0) {
        this.pursuit = "chase";
        this.unseen = 0;
        this.events.radio("DISPATCH", `All units: suspect fleeing ${heading(t.vx, t.vz)} on ${city.streetName(t.x, t.z)}.`);
        for (const c of this.cops) if (c.active) c.chasing = true;
        // make the opening moment tense: a fresh unit right on your tail
        this.roleShift = (this.roleShift + 1) % 4;
        for (const c of this.cops) c.role = (c.id + this.roleShift) % 4;
        this.spawn(t, true, 45, 95);
        if (this.difficulty !== "rookie") this.spawn(t, true, 90, 160);
      }
    } else if (this.pursuit === "chase") {
      this.unseen = seen ? 0 : this.unseen + dt;
      if (active) {
        this.addHeat((seen ? 0.32 : 0) * dt);
        this.bounty += dt * (12 + this.stars * this.stars * 9);
      }
      if (this.unseen > 3.5) {
        this.pursuit = "cooldown";
        this.cooldown = 0;
        this.events.popup("OUT OF SIGHT", "stay hidden to shake them", "cyan");
        this.events.radio("DISPATCH", `We lost visual near ${city.streetName(t.x, t.z)}. Start searching.`);
      }
    } else {
      if (seen) {
        this.pursuit = "chase";
        this.unseen = 0;
        this.cooldown = 0;
        this.events.radio("DISPATCH", `Visual again! ${city.streetName(t.x, t.z)}, ${heading(t.vx, t.vz)}.`);
      } else {
        this.cooldown += (dt / (9 + this.stars * 2.6)) * (this.inSafehouse ? 3 : 1);
        if (this.cooldown >= 1) {
          const b = Math.round(this.bounty);
          this.pursuit = "none";
          this.heat = this.stars = this.bounty = this.cooldown = 0;
          for (const c of this.cops) c.chasing = false;
          this.removeBlockade();
          this.events.radio("DISPATCH", "Suspect is gone. All units, stand down.");
          this.events.evaded(b);
          this.grace = 45;
        }
      }
    }

    // ---- reinforcements
    this.spawnT -= dt;
    const live = this.cops.filter((c) => c.active && !c.down);
    if (active && live.length < this.targetUnits() && this.spawnT <= 0) {
      this.spawn(t, this.stars > 0);
      this.spawnT = this.stars >= 4 ? 1.4 : 2.4;
    }

    for (const c of this.cops) {
      if (!c.active) continue;
      const dist = Math.hypot(c.x - t.x, c.z - t.z);
      c.hitCd -= dt;
      if (c.down) {
        c.age += dt;
        const k = Math.exp(-1.4 * dt);
        c.vx *= k;
        c.vz *= k;
        c.yaw += c.spin * dt;
        c.spin *= k;
        if (Math.random() < dt * 9) this.particles.emit("smoke", c.x, 1.3, c.z, 0, 1.6, 0, 1.3);
        if (c.age < 5 && Math.random() < dt * 14) this.particles.emit("fire", c.x + Math.sin(c.yaw) * 1.6, 1, c.z + Math.cos(c.yaw) * 1.6, 0, 1, 0, 0.8);
        if (c.age > 14 && dist > 55) this.deactivate(c);
      } else {
        this.move(c, dt, t, time);
        if (c.hp < 45 && Math.random() < dt * 10) this.particles.emit("smoke", c.x + Math.sin(c.yaw) * 1.7, 1, c.z + Math.cos(c.yaw) * 1.7, 0, 1.2, 0, 0.8);
        if (dist > 270 || (!c.chasing && this.stars === 0 && dist > 200)) this.deactivate(c);
      }
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      this.collideWorld(c);
      if (!c.down) {
        for (const _ of city.props.hit(c.x, c.z, 1.35, c.vx, c.vz)) this.particles.burst("debris", c.x, 0.8, c.z, 4, 7);
      }
      const g = city.ground(c.x, c.z).y;
      c.y += (g - c.y) * Math.min(1, dt * 12);
      const slope = this.city.ground(c.x + Math.sin(c.yaw) * 2, c.z + Math.cos(c.yaw) * 2).y - g;
      c.model.root.position.set(c.x, c.y, c.z);
      c.model.root.rotation.set(-Math.atan2(THREE.MathUtils.clamp(slope, -1, 1), 2), c.yaw, 0);
    }

    // ---- units vs units / traffic
    for (let i = 0; i < this.cops.length; i++) {
      const a = this.cops[i];
      if (!a.active) continue;
      for (let j = i + 1; j < this.cops.length; j++) {
        const b = this.cops[j];
        if (!b.active || !vehicleContact(a.x, a.z, a.yaw, b.x, b.z, b.yaw, this.hit)) continue;
        const { nx, nz, pen } = this.hit;
        a.x += nx * pen * 0.5;
        a.z += nz * pen * 0.5;
        b.x -= nx * pen * 0.5;
        b.z -= nz * pen * 0.5;
      }
      for (const car of traffic.cars) {
        if (!car.active || !vehicleContact(a.x, a.z, a.yaw, car.x, car.z, car.yaw, this.hit)) continue;
        const sp = Math.hypot(a.vx, a.vz);
        a.x += this.hit.nx * this.hit.pen * 0.5;
        a.z += this.hit.nz * this.hit.pen * 0.5;
        traffic.knock(car, -this.hit.nx * (2 + sp * 0.3), -this.hit.nz * (2 + sp * 0.3), (Math.random() - 0.5) * 3);
        if (sp > 15) {
          a.speed *= 0.82;
          this.damage(a, sp * 0.3);
          this.particles.burst("spark", car.x, 0.8, car.z, 10, 9);
        }
      }
    }

    this.updateBlockade(dt, time, t, active);
    this.updateHeli(dt, time, t);
  }

  // ------------------------------------------------------------------ roadblocks
  private updateBlockade(dt: number, time: number, t: Target, active: boolean) {
    const b = this.blockade;
    if (!b) {
      if (active && this.stars >= 3 && this.pursuit === "chase") {
        this.blockT -= dt;
        if (this.blockT <= 0) this.blockT = this.tryBlockade(t) ? (this.stars >= 5 ? 13 : 19) : 1.5;
      }
      return;
    }
    b.age += dt;
    for (const c of this.blockers) {
      if (!c.active) continue;
      c.x += c.vx * dt;
      c.z += c.vz * dt;
      c.yaw += c.spin * dt;
      const k = Math.exp(-1.6 * dt);
      c.vx *= k;
      c.vz *= k;
      c.spin *= k;
      if (Math.hypot(c.vx, c.vz) > 1) this.collideWorld(c);
      c.y = this.city.ground(c.x, c.z).y;
      c.model.root.position.set(c.x, c.y, c.z);
      c.model.root.rotation.set(0, c.yaw, 0);
      c.model.setSiren(time + c.id * 0.21);
    }
    b.flares.forEach((f, i) => f.scale.setScalar(1.1 + Math.sin(time * 23 + i * 2.3) * 0.25));
    if (Math.random() < dt * 16) {
      const f = b.flares[Math.floor(Math.random() * b.flares.length)];
      this.particles.emit("smoke", f.position.x, 0.4, f.position.z, 0, 0.8, 0, 0.55);
    }
    const d = Math.hypot(b.x - t.x, b.z - t.z);
    if (b.age > 40 || d > 165 || (b.age > 8 && d > 100) || this.stars < 3) this.removeBlockade();
  }

  private tryBlockade(t: Target) {
    // ahead on the planned route when there is one, otherwise ahead along the road
    const spot = this.planned?.(110) ?? this.ahead(t, 110);
    if (!spot || spot.e.kind === "track" || Math.hypot(spot.x - t.x, spot.z - t.z) < 65) return false;
    const net = this.city.net;
    const along = THREE.MathUtils.clamp(spot.s, 14, spot.e.len - 14);
    if (spot.e.len < 34) return false;
    const c0 = net.at(spot.e, along);
    const travel = Math.cos(c0.yaw - spot.yaw) >= 0 ? c0.yaw : wrap(c0.yaw + Math.PI);
    // off = sideways from the centre line (positive = left of travel), ds = further along
    const P = (off: number, ds: number) => ({ x: c0.x + Math.cos(travel) * off + Math.sin(travel) * ds, z: c0.z - Math.sin(travel) * off + Math.cos(travel) * ds });
    const side = Math.random() < 0.5 ? 1 : -1;
    [[-side * 4.2, 0, 0.18], [side * 0.9, 1.4, -0.22]].forEach(([off, ds, tilt], k) => {
      const p = P(off, ds);
      this.activate(this.blockers[k], p.x, p.z, travel + Math.PI / 2 + tilt, false);
      this.blockers[k].speed = 0;
    });
    const face = wrap(travel + Math.PI);
    const officers: Person[] = [];
    for (const [off, ds] of [[-side * 5, 3.6], [-side * 1.6, 4.4], [side * 1.8, 5]]) {
      const p = P(off, ds);
      const o = this.people.spawnOfficer(p.x, p.z, face);
      if (o) {
        o.mode = o.base = "point";
        officers.push(o);
      }
    }
    const flares: THREE.Sprite[] = [];
    for (let k = -2; k <= 2; k++) {
      const p = P(k * 2.4, -15);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff3a20, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(p.x, c0.y + 0.25, p.z);
      this.root.add(sp);
      flares.push(sp);
    }
    let spikes: Blockade["spikes"] = null;
    if (this.stars >= 4) {
      const p = P(side * 4.3, -2.2);
      const across = Math.abs(Math.cos(travel)) > 0.7;
      spikes = { x: p.x, z: p.z, w: across ? 3.2 : 0.9, d: across ? 0.9 : 3.2, used: false };
      this.spikeMesh.position.set(p.x, c0.y + 0.01, p.z);
      this.spikeMesh.rotation.y = travel;
      this.spikeMesh.visible = true;
    }
    this.blockade = { officers, x: c0.x, z: c0.z, age: 0, flares, spikes };
    this.events.popup("ROADBLOCK AHEAD", spikes ? "spike strip deployed" : "find the gap or smash through", "red");
    this.events.radio("DISPATCH", `Roadblock is set on ${this.city.streetName(c0.x, c0.z)}. Box them in.`);
    return true;
  }

  private removeBlockade() {
    const b = this.blockade;
    if (!b) return;
    for (const c of this.blockers) this.deactivate(c);
    b.officers.forEach((o) => this.people.releaseOfficer(o));
    b.flares.forEach((f) => {
      f.removeFromParent();
      f.material.dispose();
    });
    this.spikeMesh.visible = false;
    this.blockade = null;
  }

  /** True once when a vehicle drives over an armed spike strip. */
  spikeCheck(x: number, z: number) {
    const s = this.blockade?.spikes;
    if (!s || s.used || Math.abs(x - s.x) > s.w / 2 + 0.7 || Math.abs(z - s.z) > s.d / 2 + 0.7) return false;
    s.used = true;
    this.spikeMesh.visible = false;
    return true;
  }

  // ------------------------------------------------------------------ helicopter
  private updateHeli(dt: number, time: number, t: Target) {
    const want = this.stars >= 4 && this.pursuit !== "none";
    if (want && !this.heliOn) {
      this.heliOn = true;
      this.heliPos.set(t.x + 150, 55, t.z + 90);
      this.events.radio("AIR-1", "Air-1 on station. I have the suspect vehicle in my light.");
    }
    if (!want && this.heliOn && this.heliPos.distanceTo(new THREE.Vector3(t.x, 40, t.z)) > 190) this.heliOn = false;
    this.heli.visible = this.heliOn;
    this.searchCone.visible = this.heliOn && want;
    if (!this.heliOn) {
      this.searchLight.intensity = 0;
      return;
    }
    const orbit = this.pursuit === "cooldown" ? 45 : 17;
    const goal = new THREE.Vector3(t.x + Math.sin(time * 0.23) * orbit, this.city.ground(t.x, t.z).y + 33 + Math.sin(time * 0.7) * 1.5, t.z + Math.cos(time * 0.23) * orbit);
    if (!want) goal.set(this.heliPos.x + 80, 80, this.heliPos.z + 80);
    const prev = this.heliPos.clone();
    const step = goal.sub(this.heliPos).multiplyScalar(1 - Math.exp(-dt * 0.9));
    const maxStep = 52 * dt;
    if (step.length() > maxStep) step.setLength(maxStep);
    this.heliPos.add(step);
    this.heli.position.copy(this.heliPos);
    const spd = this.heliPos.distanceTo(prev) / Math.max(dt, 1e-4);
    this.heli.rotation.set(Math.min(0.22, spd * 0.006), Math.atan2(t.x - this.heliPos.x, t.z - this.heliPos.z), 0, "YXZ");
    this.rotor.rotation.y += dt * 31;
    this.tailRotor.rotation.x += dt * 44;
    this.beacon.visible = time % 0.9 < 0.15;
    const aim = new THREE.Vector3(t.x + Math.sin(time * 1.7) * 1.4, this.city.ground(t.x, t.z).y, t.z + Math.cos(time * 1.3) * 1.4);
    if (this.pursuit === "cooldown") aim.set(this.heliPos.x + Math.sin(time * 0.9) * 18, 0, this.heliPos.z + Math.cos(time * 0.9) * 18);
    const from = this.heliPos.clone().add(new THREE.Vector3(0, -1.4, 0));
    const dir = aim.clone().sub(from);
    const len = dir.length();
    this.searchCone.position.copy(from);
    this.searchCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    this.searchCone.scale.set(1, len, 1);
    this.searchLight.position.copy(from);
    this.searchLight.target.position.copy(aim);
    this.searchLight.intensity = want ? 190 : 0;
  }

  nearest(x: number, z: number) {
    let best: { x: number; z: number; d: number } | null = null;
    for (const c of this.cops) {
      if (!c.active || c.down || !c.chasing) continue;
      const d = Math.hypot(c.x - x, c.z - z);
      if (!best || d < best.d) best = { x: c.x, z: c.z, d };
    }
    return best;
  }

  /** Officers leave their cars and walk up to the stopped suspect. */
  startArrest(t: Target) {
    this.pursuit = "none";
    this.heliOn = false;
    this.heli.visible = this.searchCone.visible = false;
    this.searchLight.intensity = 0;
    const near = this.cops.filter((c) => c.active && !c.down).sort((a, b) => Math.hypot(a.x - t.x, a.z - t.z) - Math.hypot(b.x - t.x, b.z - t.z));
    for (const c of near.slice(0, 4)) {
      c.speed = c.vx = c.vz = 0;
      c.chasing = false;
    }
    const rx = -Math.cos(t.yaw), rz = Math.sin(t.yaw), fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    [[1.9, 0.2], [-1.9, 0], [1.5, -3.4]].forEach(([side, ahead], i) => {
      const gx = t.x + rx * side + fx * ahead, gz = t.z + rz * side + fz * ahead;
      const car = near[i % Math.max(1, near.length)];
      let sx = car ? car.x : gx + rx * side * 3, sz = car ? car.z : gz + rz * side * 3;
      const d = Math.hypot(sx - gx, sz - gz) || 1;
      const reach = Math.min(8.5, Math.max(4, d));
      sx = gx + ((sx - gx) / d) * reach;
      sz = gz + ((sz - gz) / d) * reach;
      const o = this.people.spawnOfficer(sx, sz, Math.atan2(t.x - sx, t.z - sz));
      if (!o) return;
      Object.assign(o, { mode: "approach", base: "stand", speed: 2.3, tx: gx, tz: gz, fx: t.x, fz: t.z });
      if (i === 2) this.people.spawnK9(sx + 0.9, sz, o);
    });
    this.events.radio(`UNIT ${near[0]?.id ?? 11}`, "Suspect in custody. Nice work, everyone.");
  }

  sirenOnly(dt: number, time: number) {
    void dt;
    for (const c of this.cops) if (c.active && !c.down) c.model.setSiren(time + c.id * 0.37);
  }

  removeAll() {
    this.removeBlockade();
  }
}
