import * as THREE from "three";
import type { CarFactory, CarModel } from "./vehicles";
import type { City } from "./city";
import type { People, Person } from "./people";
import type { Particles } from "./effects";
import type { Traffic } from "./traffic";
import type { Difficulty, Tone, PursuitState } from "./types";
import { vehicleContact, type Hit } from "./collision";
import { PursuitRouter, type RoutePoint } from "./pursuit-router";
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
  /** Kept for diagnostics and for compatibility with the existing debug hooks. */
  edge: number; goal: number;
  stuck: number; reverse: number; ram: number; age: number; id: number; hitCd: number; spin: number; role: number;
  route: RoutePoint[]; routeS: number; routeGoalX: number; routeGoalZ: number; routeAge: number;
  searchX: number; searchZ: number; searchT: number;
}
interface BlockadeCar { cop: Cop; x: number; z: number; yaw: number; arrived: boolean }
interface SpikeStrip { x: number; z: number; w: number; d: number; yaw: number; used: boolean }
interface Blockade {
  officers: Person[]; x: number; z: number; age: number; flares: THREE.Sprite[];
  cars: BlockadeCar[]; deploy: number; /** +1 is the driver's left lane. */ escapeSide: number; ready: boolean;
  spikes: SpikeStrip | null; edge: number; travel: number;
}

/** Heat thresholds are gameplay values, not just a visual star count. */
export const HEAT_THRESHOLDS = [0, 8, 28, 48, 68, 86] as const;
export const HEAT_PROFILES = [
  { name: "CLEAR", units: 2, speed: 24, sight: 60, search: 0, spawn: 4, roadblock: false, heli: false, spikes: false },
  { name: "PATROL", units: 2, speed: 34, sight: 78, search: 7, spawn: 3.2, roadblock: false, heli: false, spikes: false },
  { name: "INTERCEPTION", units: 4, speed: 41, sight: 88, search: 9, spawn: 2.7, roadblock: false, heli: false, spikes: false },
  { name: "ROADBLOCK", units: 6, speed: 47, sight: 96, search: 11, spawn: 2.3, roadblock: true, heli: false, spikes: false },
  { name: "COORDINATED", units: 8, speed: 53, sight: 108, search: 13, spawn: 1.9, roadblock: true, heli: true, spikes: true },
  { name: "HEAVY PURSUIT", units: 10, speed: 59, sight: 120, search: 15, spawn: 1.5, roadblock: true, heli: true, spikes: true },
] as const;

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const clamp = THREE.MathUtils.clamp;
export const heading = (vx: number, vz: number) =>
  Math.abs(vx) > Math.abs(vz) ? (vx > 0 ? "eastbound" : "westbound") : vz > 0 ? "southbound" : "northbound";

export class Police {
  cops: Cop[] = [];
  blockers: Cop[] = [];
  heat = 0;
  stars = 0;
  pursuit: PursuitState = "none";
  cooldown = 0;
  bounty = 0;
  heliOn = false;
  enabled = true;
  /** 0..1, grows with the player's level so late-game pursuits are harder. */
  skill = 0;
  /** Seconds of calm after an escape, during which patrols will not start a new chase. */
  grace = 0;
  hidden = false;
  inSafehouse = false;

  private roleShift = 0;
  private router: PursuitRouter;
  /** supplied by the game when the player has a GPS route, so roadblocks can be placed on it */
  planned: ((distance: number) => { e: import("./roads").Edge; s: number; x: number; y: number; z: number; yaw: number } | null) | null = null;
  heliPos = new THREE.Vector3(200, 60, 200);

  private unseen = 0;
  private spawnT = 0;
  private blockT = 14;
  private blockade: Blockade | null = null;
  private difficulty: Difficulty = "pro";
  private lastSeen = { x: 0, z: 0 };
  private memoryAge = 999;
  private memoryHeading = 0;
  private memorySpeed = 0;
  private searchTime = 0;
  private escapeT = 0;
  private announcedStars = 0;
  private radioCd = 0;
  private accumulator = 0;
  private playerPos = { x: 0, z: 0 };
  private hit: Hit = { nx: 0, nz: 0, pen: 0 };

  private heli = new THREE.Group();
  private rotor = new THREE.Group();
  private tailRotor = new THREE.Group();
  private searchCone: THREE.Mesh;
  private searchLight = new THREE.SpotLight(0xfff4d0, 0, 110, 0.2, 0.8, 1);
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
    this.router = new PursuitRouter(city.net, city.colliders);
    const rimColors = ["#d8e1ea", "#9fb7c9", "#e6c36a", "#8fa3b8"];
    for (let i = 0; i < 12; i++) {
      const style = i % 3 === 2 ? "suv" : i % 5 === 4 ? "hatch" : "sedan";
      const model = factory.build(style, 0x10141d, {
        police: true, beam: i < 10, lod: i >= 10, plate: `CBPD ${20 + i}`,
        rimStyle: i % 4, rimColor: rimColors[i % rimColors.length],
      });
      model.root.visible = false;
      parent.add(model.root);
      const c: Cop = {
        model, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, speed: 0, hp: 100, active: false, down: false, chasing: false,
        edge: -1, goal: -1, stuck: 0, reverse: 0, ram: 0, age: 0, id: 11 + i, hitCd: 0, spin: 0, role: 0,
        route: [], routeS: 0, routeGoalX: 0, routeGoalZ: 0, routeAge: 0, searchX: 0, searchZ: 0, searchT: 0,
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
    const tailplane = new THREE.Mesh(box(2.2, 0.1, 0.55, 0, 0.35, -5.2), white);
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
    // Fresnel-faded cone shell: alpha peaks where the surface faces the
    // camera and falls to near-zero at the silhouette, so the beam reads as
    // a soft volume instead of a hard-edged wedge. Fades near the apex and
    // the ground rim hide the shell ends; the real spotlight does the rest.
    const coneMat = new THREE.ShaderMaterial({
      uniforms: { uColor: { value: new THREE.Color(0xfff1c0) }, uOpacity: { value: 0.08 } },
      vertexShader: `
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vAxial;
        void main() {
          vAxial = -position.y;
          vec4 mv = modelViewMatrix * vec4(position, 1.0);
          vNormal = normalize(normalMatrix * normal);
          vViewDir = normalize(-mv.xyz);
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: `
        uniform vec3 uColor;
        uniform float uOpacity;
        varying vec3 vNormal;
        varying vec3 vViewDir;
        varying float vAxial;
        void main() {
          float ndv = abs(dot(normalize(vNormal), normalize(vViewDir)));
          float edge = pow(ndv, 1.6);
          float apexFade = smoothstep(0.0, 0.25, vAxial);
          float baseFade = 1.0 - 0.65 * smoothstep(0.7, 1.0, vAxial);
          float a = uOpacity * (0.25 + 0.75 * edge) * (0.25 + 0.75 * apexFade) * baseFade;
          gl_FragColor = vec4(uColor, a);
        }`,
      transparent: true,
      blending: THREE.AdditiveBlending,
      depthWrite: false,
      side: THREE.DoubleSide,
    });
    return new THREE.Mesh(
      new THREE.ConeGeometry(4.6, 1, 28, 1, true).translate(0, -0.5, 0),
      coneMat,
    );
  }

  setDifficulty(d: Difficulty) { this.difficulty = d; }

  /** Position of the active roadblock, so the GPS can route around it. */
  get roadblock() { return this.blockade ? { x: this.blockade.x, z: this.blockade.z } : null; }
  get pursuitProgress() {
    if (this.pursuit === "searching") return clamp(this.searchTime / Math.max(1, this.searchDuration()), 0, 1);
    if (this.pursuit === "cooldown" || this.pursuit === "escape") return clamp(this.cooldown, 0, 1);
    return 0;
  }
  get heatProfile() { return HEAT_PROFILES[this.stars].name; }
  get lastKnown() { return { x: this.lastSeen.x, z: this.lastSeen.z, age: this.memoryAge, heading: this.memoryHeading, speed: this.memorySpeed }; }

  reset() {
    this.heat = this.stars = this.announcedStars = this.cooldown = this.bounty = this.unseen = 0;
    this.grace = 0;
    this.hidden = this.inSafehouse = false;
    this.pursuit = "none";
    this.searchTime = this.escapeT = 0;
    this.memoryAge = 999;
    this.lastSeen.x = this.lastSeen.z = 0;
    this.blockT = 14;
    this.spawnT = this.accumulator = this.radioCd = 0;
    this.removeBlockade(true);
    for (const c of [...this.cops, ...this.blockers]) this.deactivate(c);
    this.heliOn = false;
    this.heli.visible = this.searchCone.visible = false;
    this.searchLight.intensity = 0;
    this.heliPos.set(220, 60, 220);
  }

  private deactivate(c: Cop) {
    c.active = c.down = c.chasing = false;
    c.speed = c.vx = c.vz = 0;
    c.route = [];
    c.routeAge = 0;
    c.model.root.visible = false;
    c.model.setSiren(null);
  }

  /** Initial placement only. Once active, units are moved by the steering integrator. */
  activate(c: Cop, x: number, z: number, yaw: number, chasing: boolean) {
    Object.assign(c, {
      x, z, yaw, vx: 0, vz: 0, speed: chasing ? 12 : 7,
      hp: (c.id - 11) % 3 === 2 ? 170 : 100, active: true, down: false, chasing,
      stuck: 0, reverse: 0, age: 0, ram: -2, spin: 0, hitCd: 0,
      role: (c.id + this.roleShift) % 4, route: [], routeS: 0, routeAge: 0,
      routeGoalX: x, routeGoalZ: z, searchX: x, searchZ: z, searchT: 0,
    });
    c.edge = c.goal = -1;
    c.y = this.city.ground(x, z).y;
    c.model.root.visible = true;
    c.model.root.rotation.order = "YXZ";
    c.model.root.position.set(x, c.y, z);
    c.model.root.rotation.y = yaw;
    c.model.setSiren(null);
  }

  /** Spawn a pooled unit on a road, out of the player's face and preferably out of sight. */
  spawn(t: Target, chasing: boolean, min = 70, max = 170) {
    const free = this.cops.filter((q) => !q.active);
    if (!free.length) return false;
    const c = (this.stars >= 4 && free.find((q) => (q.id - 11) % 3 === 2)) || free[0];
    const net = this.city.net;
    const fx = Math.sin(t.yaw), fz = Math.cos(t.yaw);
    const lowest = Math.max(min, chasing ? 65 : 35);
    let best: { x: number; z: number; yaw: number; edge: number; score: number } | null = null;
    for (let k = 0; k < 70; k++) {
      const e = net.edges[Math.floor(Math.random() * net.edges.length)];
      if (!e || e.len < 42 || e.kind === "track") continue;
      const s = 14 + Math.random() * (e.len - 28);
      const p = net.at(e, s);
      const d = Math.hypot(p.x - t.x, p.z - t.z);
      if (d < lowest || d > max) continue;
      if (this.city.colliders.hit(p.x, p.z, 1.45, this.hit)) continue;
      if (this.cops.some((o) => o.active && Math.hypot(o.x - p.x, o.z - p.z) < 12)) continue;
      const visible = this.city.colliders.lineOfSight(t.x, t.z, p.x, p.z);
      if (visible && d < (chasing ? 150 : 75)) continue;
      const front = ((p.x - t.x) * fx + (p.z - t.z) * fz) / Math.max(1, d);
      const score = d + front * 55 + (visible ? 90 : 0) + Math.random() * 35;
      const bearing = Math.atan2(t.x - p.x, t.z - p.z);
      // Spawn facing along the road, not straight at the suspect. A perpendicular
      // spawn heading makes the first integrated step leave the roadway.
      const yaw = Math.cos(wrap(p.yaw - bearing)) >= 0 ? p.yaw : wrap(p.yaw + Math.PI);
      if (!best || score < best.score) best = { x: p.x, z: p.z, yaw, edge: e.id, score };
    }
    if (!best) return false;
    this.activate(c, best.x, best.z, best.yaw, chasing);
    c.edge = best.edge;
    return true;
  }

  addHeat(v: number) {
    if (this.grace > 0 && v > 0) v *= 0.25;
    this.heat = clamp(this.heat + v, 0, 100);
    this.stars = this.starsFor(this.heat);
  }

  /** Repair spots and other player actions can help an already-lost pursuit. */
  assistEscape(amount: number) {
    if (this.pursuit === "searching") this.searchTime += amount * this.searchDuration();
    else if (this.pursuit === "cooldown") this.cooldown = clamp(this.cooldown + amount, 0, 1);
  }

  private starsFor(h: number) {
    let s = 0;
    for (let i = 1; i <= 5; i++) if (h >= HEAT_THRESHOLDS[i]) s = i;
    return s;
  }
  private profile() { return HEAT_PROFILES[this.stars]; }
  private syncHeat() {
    this.stars = this.starsFor(this.heat);
    if (this.stars > this.announcedStars) {
      this.announcedStars = this.stars;
      this.events.heat(this.stars);
      if (this.pursuit !== "none") {
        this.roleShift = (this.roleShift + 1) % 4;
        this.assignRoles();
      }
    } else if (this.stars < this.announcedStars) this.announcedStars = this.stars;
  }

  private targetUnits() {
    const p = this.profile();
    if (this.pursuit === "none" && this.stars === 0) return 2;
    const m = this.difficulty === "rookie" ? 0.78 : this.difficulty === "legend" ? 1.15 : 1;
    return Math.min(10, Math.max(1, Math.round(p.units * m) + (this.pursuit !== "none" ? Math.round(this.skill) : 0)));
  }
  private searchDuration() {
    const m = this.difficulty === "rookie" ? 1.15 : this.difficulty === "legend" ? 0.88 : 1;
    return Math.max(4, this.profile().search * m);
  }
  private escapeDuration() { return 5 + this.stars * 1.25; }

  private say(who: string, text: string, force = false) {
    if (!force && this.radioCd > 0) return;
    this.events.radio(who, text);
    this.radioCd = 2.4;
  }
  private assignRoles() {
    for (const c of this.cops) {
      if (!c.active) continue;
      c.role = this.stars >= 2 ? (c.id + this.roleShift) % 4 : c.id % 2;
    }
  }

  private startPursuit(t: Target) {
    if (this.pursuit !== "none") return;
    this.pursuit = "chase";
    this.unseen = this.searchTime = this.cooldown = 0;
    this.lastSeen.x = t.x; this.lastSeen.z = t.z;
    this.memoryAge = 0; this.memoryHeading = t.yaw; this.memorySpeed = t.speed;
    this.events.popup("PURSUIT STARTED", `${this.profile().name} • ${this.city.streetName(t.x, t.z)}`, "red", true);
    this.say("DISPATCH", `All units: suspect fleeing ${heading(t.vx, t.vz)} on ${this.city.streetName(t.x, t.z)}.`, true);
    for (const c of this.cops) if (c.active) c.chasing = true;
    this.roleShift = (this.roleShift + 1) % 4;
    this.assignRoles();
    const initial = Math.min(3, this.profile().units);
    for (let i = 0; i < initial; i++) this.spawn(t, true, 65, 155);
    this.spawnT = this.profile().spawn;
    this.blockT = 14 + Math.random() * 5;
  }
  private enterSearching() {
    this.pursuit = "searching";
    this.searchTime = 0;
    this.cooldown = 0;
    this.events.popup("OUT OF SIGHT", "police are searching your last known position", "cyan");
    this.say("DISPATCH", `We lost visual near ${this.city.streetName(this.lastSeen.x, this.lastSeen.z)}. Search the area.`);
  }
  private reacquire() {
    const wasLost = this.pursuit !== "chase";
    this.pursuit = "chase";
    this.unseen = this.searchTime = this.cooldown = 0;
    if (wasLost) {
      this.events.popup("VISUAL CONTACT", "pursuit resumed", "red");
      this.say("DISPATCH", `Visual again! ${this.city.streetName(this.lastSeen.x, this.lastSeen.z)}, ${heading(Math.sin(this.memoryHeading), Math.cos(this.memoryHeading))}.`);
    }
  }
  private enterCooldown() {
    this.pursuit = "cooldown";
    this.cooldown = 0;
    this.events.popup("SEARCH ENDED", "break contact to reduce heat", "cyan");
    this.say("DISPATCH", "Search teams are standing down. Suspect is still at large.");
  }
  private completeEscape() {
    const b = Math.round(this.bounty);
    this.pursuit = "escape";
    this.cooldown = 1;
    this.escapeT = 2.4;
    this.heat = this.stars = this.announcedStars = this.bounty = 0;
    this.grace = 45;
    this.blockT = 20;
    for (const c of this.cops) c.chasing = false;
    this.removeBlockade();
    this.heliOn = false;
    this.events.radio("DISPATCH", "Suspect is gone. All units, stand down.");
    this.events.evaded(b);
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

  private canSee(c: Cop, t: Target) {
    const d = Math.hypot(c.x - t.x, c.z - t.z);
    if (d < 11 && (!this.hidden || d < 6)) return true;
    if (this.hidden && d > 14) return false;
    const sight = this.profile().sight * (this.pursuit === "searching" ? 0.82 : 1) * (this.hidden ? 0.35 : 1);
    return d < sight && this.city.colliders.lineOfSight(c.x, c.z, t.x, t.z);
  }

  /** A short, road-corridor-checked direct segment is useful for close contact. */
  private canDirect(c: Cop, gx: number, gz: number) {
    const d = Math.hypot(gx - c.x, gz - c.z);
    if (d > 46 || !this.city.colliders.lineOfSight(c.x, c.z, gx, gz)) return false;
    const net = this.city.net;
    const a = net.under(c.x, c.z, 1.5), b = net.under(gx, gz, 1.5);
    if (!a || !b || (a.e !== b.e && d > 20)) return false;
    for (let k = 1; k < 5; k++) {
      const f = k / 5;
      if (!net.under(c.x + (gx - c.x) * f, c.z + (gz - c.z) * f, 1.5)) return false;
    }
    return true;
  }

  private ensureRoute(c: Cop, gx: number, gz: number, dt: number) {
    c.routeAge -= dt;
    const moved = Math.hypot(gx - c.routeGoalX, gz - c.routeGoalZ) > 18;
    const total = c.route.length ? c.route[c.route.length - 1].s : 0;
    const finished = c.route.length > 1 && c.routeS >= total - 3;
    const needs = c.routeAge <= 0 || (c.route.length > 0 && (moved && c.routeAge < 0.45 || finished));
    if (!needs) return;
    const route = this.router.plan(c.x, c.z, c.yaw, Math.abs(c.speed), gx, gz);
    c.routeGoalX = gx; c.routeGoalZ = gz;
    c.routeAge = 1.15 + (c.id % 5) * 0.17;
    if (route.length) {
      c.route = route;
      c.routeS = 0;
      const q = this.city.net.under(c.x, c.z, 10) ?? this.city.net.nearest(c.x, c.z, 100);
      c.edge = q?.e.id ?? -1;
      c.goal = -1;
    } else {
      c.route = [];
      c.routeAge = 0.45;
    }
  }

  /** Return a road point when a unit has crossed the drivable corridor. */
  private roadRecovery(c: Cop) {
    const net = this.city.net;
    if (net.under(c.x, c.z, 0.75)) return null;
    const near = net.nearest(c.x, c.z, 80);
    if (!near || near.d <= near.e.half + 0.75) return null;
    return near;
  }

  /** Compute a road-following steering target and a safe corner speed. */
  private steer(c: Cop, gx: number, gz: number, dt: number, maxSpeed: number, allowDirect: boolean) {
    const recovery = this.roadRecovery(c);
    if (recovery) {
      c.route = [];
      c.routeAge = 0;
      const diff = wrap(Math.atan2(recovery.x - c.x, recovery.z - c.z) - c.yaw);
      const base = Math.min(maxSpeed, Math.abs(diff) > 1.1 ? 8 : Math.abs(diff) > 0.45 ? 14 : 22);
      return { tx: recovery.x, tz: recovery.z, base, cornerCap: base, diff, dist: Math.hypot(gx - c.x, gz - c.z), recovering: true };
    }
    let tx = gx, tz = gz, turnIn = 99, turnAngle = 0;
    let centerX = gx, centerZ = gz;
    const dist = Math.hypot(gx - c.x, gz - c.z);
    const goalDiff = wrap(Math.atan2(gx - c.x, gz - c.z) - c.yaw);
    const direct = allowDirect && Math.abs(goalDiff) < 1.15 && Math.abs(c.speed) < 32 && this.canDirect(c, gx, gz);
    if (!direct) {
      this.ensureRoute(c, gx, gz, dt);
      if (c.route.length) {
        const projection = this.router.project(c.route, c.x, c.z, c.routeS);
        c.routeS = projection.s;
        const total = c.route[c.route.length - 1].s;
        let look = clamp(7 + Math.abs(c.speed) * 0.25, 8, 20);
        // Find the next real turn before choosing a lookahead point. Looking
        // past a junction cuts across the inside corner and leaves the road.
        for (const q of c.route) {
          if (q.node < 0 || q.s < c.routeS - 0.5 || q.s > c.routeS + 80) continue;
          const before = this.router.pointAt(c.route, Math.max(0, q.s - 6));
          const after = this.router.pointAt(c.route, Math.min(total, q.s + 6));
          const angle = Math.abs(wrap(after.yaw - before.yaw));
          if (angle <= 0.35) continue;
          turnAngle = angle;
          turnIn = Math.max(0, q.s - c.routeS);
          break;
        }
        if (turnIn < 80 && turnAngle > 0.35) look = Math.min(look, Math.max(2, turnIn - 2));
        const p = this.router.pointAt(c.route, Math.min(total, c.routeS + look));
        centerX = p.x; centerZ = p.z;
        const off = Math.min(1.65 + (c.id % 3) * 0.35, Math.max(0.8, p.half - 1.3));
        tx = p.x - Math.cos(p.yaw) * off;
        tz = p.z + Math.sin(p.yaw) * off;
      } else {
        // If a route cannot be found, steer back toward the nearest reachable
        // road point. This is a steering target, never a position assignment.
        const recovery = this.router.snap(c.x, c.z, 90);
        if (recovery && Math.hypot(recovery.x - c.x, recovery.z - c.z) > 2) {
          tx = recovery.x; tz = recovery.z;
        }
      }
    }
    let base = maxSpeed;
    const diff = wrap(Math.atan2(tx - c.x, tz - c.z) - c.yaw);
    if (Math.abs(diff) > 1.1) base = Math.min(base, 10);
    else if (Math.abs(diff) > 0.45) base = Math.min(base, 20);
    // Keep a moving gap to the unit in front and add a small lateral avoid
    // vector. Collision response below remains the final authority.
    const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
    for (const o of this.cops) {
      if (o === c || !o.active || o.down) continue;
      const dx = o.x - c.x, dz = o.z - c.z;
      const d = Math.hypot(dx, dz);
      if (d > 11 || d < 0.01) continue;
      const ahead = dx * fx + dz * fz;
      const side = dx * fz - dz * fx;
      if (ahead > 0 && Math.abs(side) < 3.4) base = Math.min(base, Math.max(0, (ahead - 4) * 1.25));
      if (d < 7.5 && Math.abs(side) < 4) {
        const sign = side >= 0 ? 1 : -1;
        const push = (7.5 - d) * 0.45;
        tx += fz * sign * push;
        tz += -fx * sign * push;
      }
    }
    // Never let a crowd-avoidance vector become an off-road steering target.
    if (!this.city.net.under(tx, tz, 1.5)) { tx = centerX; tz = centerZ; }
    const finalDiff = wrap(Math.atan2(tx - c.x, tz - c.z) - c.yaw);
    const headingCap = Math.abs(finalDiff) > 1.1 ? 10 : Math.abs(finalDiff) > 0.45 ? 20 : maxSpeed;
    const turnCap = turnIn < 80 && turnAngle > 0.35
      ? Math.max(7, Math.sqrt(2 * 10 * Math.max(0, turnIn - 3)))
      : maxSpeed;
    const cornerCap = Math.min(headingCap, turnCap);
    base = Math.min(base, cornerCap);
    return { tx, tz, base, cornerCap, diff: finalDiff, dist };
  }

  /** Integrate one fixed step. No route projection or collision correction assigns a new world position. */
  private integrate(c: Cop, dt: number, time: number, base: number, diff: number, goalDist: number) {
    c.ram -= dt;
    if (c.reverse > 0) {
      c.reverse -= dt;
      base = -8;
    }
    const braking = Math.abs(diff) > 1.1 || base < 0 ? 55 : 34;
    c.speed += clamp(base - c.speed, -braking * dt, (14 + this.stars * 1.8) * dt);
    const rate = 2.9 - Math.min(1, Math.abs(c.speed) / 60);
    const steer = clamp(diff, -rate * dt, rate * dt) * clamp(Math.abs(c.speed) / 5, 0.15, 1);
    c.yaw += (c.reverse > 0 ? -steer : steer) + c.spin * dt;
    c.spin *= Math.exp(-3 * dt);
    const grip = Math.min(1, dt * 6.5);
    c.vx += (Math.sin(c.yaw) * c.speed - c.vx) * grip;
    c.vz += (Math.cos(c.yaw) * c.speed - c.vz) * grip;
    c.x += c.vx * dt;
    c.z += c.vz * dt;
    this.collideWorld(c);
    // A crowded junction can shove a unit sideways. Recover with velocity and
    // a fresh route, never by assigning the car to the nearest road point.
    const recovery = this.roadRecovery(c);
    if (recovery) {
      c.route = [];
      c.routeAge = 0;
      const d = Math.hypot(recovery.x - c.x, recovery.z - c.z);
      if (d > 0.1) {
        const pull = Math.min(10, d * 1.1) * dt;
        c.vx += ((recovery.x - c.x) / d) * pull;
        c.vz += ((recovery.z - c.z) / d) * pull;
      }
    }
    const g = this.city.ground(c.x, c.z).y;
    c.y += (g - c.y) * Math.min(1, dt * 12);
    const slope = this.city.ground(c.x + Math.sin(c.yaw) * 2, c.z + Math.cos(c.yaw) * 2).y - g;
    c.model.root.position.set(c.x, c.y, c.z);
    c.model.root.rotation.set(-Math.atan2(clamp(slope, -1, 1), 2), c.yaw, 0);
    c.model.spin(c.speed * dt, clamp(diff, -0.45, 0.45));
    c.model.setBrake(base < c.speed - 4 || c.reverse > 0);
    c.model.setSiren(c.chasing && this.stars > 0 && this.pursuit !== "escape" ? time + c.id * 0.37 : null);

    if (base > 4 && goalDist > 8 && Math.hypot(c.vx, c.vz) < 2.2 && c.reverse <= 0) c.stuck += dt;
    else c.stuck = Math.max(0, c.stuck - dt);
    if (c.stuck > 1.15) {
      c.reverse = 1.05;
      c.stuck = 0;
      c.route = [];
      c.routeAge = 0;
      c.edge = c.goal = -1;
    }
  }

  private move(c: Cop, dt: number, t: Target, time: number) {
    const dist = Math.hypot(t.x - c.x, t.z - c.z);
    const diffMul = this.difficulty === "rookie" ? 0.87 : this.difficulty === "legend" ? 1.08 : 1;
    let gx = t.x, gz = t.z, maxSpeed = 10, allowDirect = false;
    if (this.pursuit === "none" || !c.chasing) {
      // Patrols use the same router but roam between road points; they do not
      // turn normal driving into an automatic pursuit.
      c.searchT -= dt;
      if (c.searchT <= 0 || Math.hypot(c.searchX - c.x, c.searchZ - c.z) < 12) {
        const q = this.city.net.randomPoint(t.x, t.z, 45, 125, 24) ?? this.ahead(t, 65);
        c.searchX = q?.x ?? t.x; c.searchZ = q?.z ?? t.z;
        c.searchT = 7 + (c.id % 4) * 1.3;
      }
      gx = c.searchX; gz = c.searchZ;
    } else if (this.pursuit === "searching" || this.pursuit === "cooldown") {
      gx = this.lastSeen.x; gz = this.lastSeen.z;
      c.searchT -= dt;
      const atMemory = Math.hypot(gx - c.x, gz - c.z) < 24;
      if (c.searchT <= 0 || atMemory) {
        const q = this.city.net.randomPoint(this.lastSeen.x, this.lastSeen.z, 25, 90, 28)
          ?? this.ahead({ x: this.lastSeen.x, z: this.lastSeen.z, vx: 0, vz: 0, yaw: this.memoryHeading, speed: this.memorySpeed }, 45);
        c.searchX = q?.x ?? this.lastSeen.x; c.searchZ = q?.z ?? this.lastSeen.z;
        c.searchT = 4 + (c.id % 4) * 0.8;
        gx = c.searchX; gz = c.searchZ;
      }
      maxSpeed = Math.min(24, this.profile().speed * 0.55);
      allowDirect = true;
    } else {
      // Interceptors use a continuous velocity lead. Hopping between ahead()
      // roads every frame can switch junction branches and destabilize routing.
      // Flankers take a side target, which is snapped by the router below.
      if (c.role === 2 && t.speed > 5) {
        const lead = this.ahead(t, 35 + t.speed) ?? { x: t.x, z: t.z };
        const side = (c.id % 2 ? 1 : -1) * 12;
        const inv = 1 / Math.max(1, t.speed);
        gx = lead.x - t.vz * inv * side;
        gz = lead.z + t.vx * inv * side;
      } else {
        const lead = clamp(dist / 55, 0, 0.8);
        gx = t.x + t.vx * lead; gz = t.z + t.vz * lead;
      }
      maxSpeed = this.profile().speed * diffMul * (1 + this.skill * 0.06) * (c.role === 3 ? 1.06 : 1);
      allowDirect = true;
    }
    const s = this.steer(c, gx, gz, dt, maxSpeed, allowDirect);
    let base = s.base;
    let pursuitCap = maxSpeed;
    const targetAhead = Math.abs(wrap(Math.atan2(t.x - c.x, t.z - c.z) - c.yaw)) < 1.0;
    if (this.pursuit === "chase" && c.chasing) {
      if (dist < 16 && t.speed < 4) base = 0;
      // Match the suspect's speed on approach instead of overshooting them at
      // the profile's maximum speed. The cap tightens with remaining distance.
      if (dist < 80) pursuitCap = Math.min(pursuitCap, Math.max(6, t.speed + Math.sqrt(16 * Math.max(0, dist - 6))));
      if (dist > 100) base *= 1.08;
      c.ram -= dt;
      if (dist < 16 && c.ram < -3.5) c.ram = 1.2;
      if (dist < 12 && c.ram > 0 && this.stars >= 3 && targetAhead) base = Math.max(base, t.speed + (this.stars >= 5 ? 13 : 7));
    }
    // Pursuit/ram modifiers must not cancel a recovery or corner speed cap.
    base = Math.min(base, pursuitCap, s.cornerCap);
    this.integrate(c, dt, time, base, s.diff, s.dist);
    if (c.hp < 45 && Math.random() < dt * 10) this.particles.emit("smoke", c.x + Math.sin(c.yaw) * 1.7, 1, c.z + Math.cos(c.yaw) * 1.7, 0, 1.2, 0, 0.8);
  }

  private collideWorld(c: Cop) {
    for (const s of [-1.25, 1.25]) {
      const px = c.x + Math.sin(c.yaw) * s, pz = c.z + Math.cos(c.yaw) * s;
      if (!this.city.colliders.hit(px, pz, 1.0, this.hit)) continue;
      const { nx, nz, pen } = this.hit;
      const push = Math.min(pen, 0.35);
      // World contacts use the same on-road guard as unit contacts; never teleport
      // a pursuing car across a pavement or into a building.
      this.shiftVehicle(c, nx * push, nz * push);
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

  damage(c: Cop, amount: number) {
    if (c.down || !c.active) return;
    c.hp -= amount;
    // Damage is visible on the existing painted model as well as in particles.
    if (c.hp < 55) c.model.paintMat.color.setRGB(0.055 + c.hp / 1800, 0.065 + c.hp / 2200, 0.08 + c.hp / 2600);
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

  /** Fixed-step wrapper keeps AI behavior independent of render frame rate. */
  update(dt: number, time: number, t: Target, traffic: Traffic, active: boolean) {
    if (!this.enabled) return;
    this.playerPos.x = t.x; this.playerPos.z = t.z;
    this.accumulator = Math.min(0.2, this.accumulator + Math.max(0, dt));
    const step = 1 / 60;
    let count = 0;
    while (this.accumulator + 1e-7 >= step && count < 8) {
      this.step(step, time, t, traffic, active);
      this.accumulator -= step;
      count++;
    }
    if (count === 8) this.accumulator = 0;
  }

  private step(dt: number, time: number, t: Target, traffic: Traffic, active: boolean) {
    this.radioCd = Math.max(0, this.radioCd - dt);
    this.syncHeat();
    this.grace = Math.max(0, this.grace - dt);
    const safe = t.speed < 6 && this.city.safehouses.some((s) => Math.hypot(s.x - t.x, s.z - t.z) < 9);
    this.hidden = !!this.city.covered(t.x, t.z) || safe;
    this.inSafehouse = safe;

    if (active && this.pursuit === "none" && this.stars > 0 && this.grace <= 0) this.startPursuit(t);

    // Patrols can notice a speeder, but normal driving does not create heat.
    if (active && this.pursuit === "none" && this.stars === 0 && this.grace <= 0 && !this.hidden) {
      for (const c of this.cops) {
        if (!c.active || c.down) continue;
        const d = Math.hypot(c.x - t.x, c.z - t.z);
        if (d < 34 && t.speed > 30 && this.city.colliders.lineOfSight(c.x, c.z, t.x, t.z)) {
          this.addHeat(14 + this.stars * 2);
          c.chasing = true;
          this.events.radio(`UNIT ${c.id}`, `I've got a speeder on ${this.city.streetName(t.x, t.z)}. Going after them.`);
          this.startPursuit(t);
          break;
        }
      }
    }

    let seen = false;
    if (active && this.pursuit !== "none") {
      for (const c of this.cops) {
        if (!c.active || c.down) continue;
        if (this.canSee(c, t)) { seen = true; break; }
      }
      if (!seen && this.heliOn && (!this.hidden || Math.hypot(this.heliPos.x - t.x, this.heliPos.z - t.z) < 12)
        && Math.hypot(this.heliPos.x - t.x, this.heliPos.z - t.z) < 46) seen = true;
    }
    if (seen) {
      this.lastSeen.x = t.x; this.lastSeen.z = t.z;
      this.memoryAge = 0; this.memoryHeading = t.yaw; this.memorySpeed = t.speed;
      this.unseen = 0;
    } else {
      this.memoryAge += dt;
      if (active && this.pursuit !== "none") this.unseen += dt;
    }
    if (!active) {
      for (const c of this.cops) if (c.active && !c.down) c.chasing = false;
    } else if (this.pursuit === "none") {
      // Heat can be awarded by missions or crimes while no unit has visual.
      if (this.stars > 0 && this.grace <= 0) this.startPursuit(t);
    } else if (this.pursuit === "chase") {
      if (seen) {
        this.addHeat(0.12 * dt);
        this.bounty += dt * (12 + this.stars * this.stars * 9);
      } else if (this.unseen > 2.2) this.enterSearching();
    } else if (this.pursuit === "searching") {
      if (seen) this.reacquire();
      else {
        this.searchTime += dt * (this.inSafehouse ? 1.8 : this.hidden ? 1.25 : 1);
        if (this.searchTime >= this.searchDuration()) this.enterCooldown();
      }
    } else if (this.pursuit === "cooldown") {
      if (seen && !this.hidden) this.reacquire();
      else {
        const rate = (this.inSafehouse ? 2.2 : this.hidden ? 1.5 : 1) * (this.memoryAge > 12 ? 1.15 : 1);
        this.cooldown = clamp(this.cooldown + dt / this.escapeDuration() * rate, 0, 1);
        this.addHeat(-(8 + this.stars * 2) * dt * rate);
        if (this.cooldown >= 1) this.completeEscape();
      }
    } else if (this.pursuit === "escape") {
      this.escapeT -= dt;
      if (this.escapeT <= 0) {
        this.pursuit = "none";
        this.cooldown = 0;
        this.unseen = 0;
        for (const c of this.cops) c.chasing = false;
      }
    }

    // Reinforcements are bounded by the ten-unit pool and a per-heat timer.
    this.spawnT -= dt;
    let live = 0;
    for (const c of this.cops) if (c.active && !c.down) live++;
    if (active && this.pursuit !== "escape" && live < this.targetUnits() && this.spawnT <= 0) {
      const searching = this.pursuit === "searching" || this.pursuit === "cooldown";
      const spawnTarget = searching ? {
        x: this.lastSeen.x, z: this.lastSeen.z, vx: 0, vz: 0,
        yaw: this.memoryHeading, speed: this.memorySpeed,
      } : t;
      if (this.spawn(spawnTarget, this.stars > 0 && this.pursuit !== "none")) this.spawnT = this.profile().spawn;
      else this.spawnT = 0.8;
    }

    for (const c of this.cops) {
      if (!c.active) continue;
      const dist = Math.hypot(c.x - t.x, c.z - t.z);
      c.hitCd -= dt;
      c.age += dt;
      if (c.down) {
        const k = Math.exp(-1.4 * dt);
        c.vx *= k; c.vz *= k;
        c.yaw += c.spin * dt;
        c.spin *= k;
        c.x += c.vx * dt; c.z += c.vz * dt;
        this.collideWorld(c);
        const g = this.city.ground(c.x, c.z).y;
        c.y += (g - c.y) * Math.min(1, dt * 12);
        c.model.root.position.set(c.x, c.y, c.z);
        c.model.root.rotation.set(0, c.yaw, 0);
        if (Math.random() < dt * 9) this.particles.emit("smoke", c.x, 1.3, c.z, 0, 1.6, 0, 1.3);
        if (c.age < 5 && Math.random() < dt * 14) this.particles.emit("fire", c.x + Math.sin(c.yaw) * 1.6, 1, c.z + Math.cos(c.yaw) * 1.6, 0, 1, 0, 0.8);
        if (c.age > 14 && dist > 55) this.deactivate(c);
      } else {
        if (this.pursuit === "escape") {
          c.chasing = false;
          c.speed *= Math.exp(-2 * dt);
          c.vx *= Math.exp(-2 * dt); c.vz *= Math.exp(-2 * dt);
        } else this.move(c, dt, t, time);
        if (dist > 360 || (this.pursuit === "none" && dist > 240)) this.deactivate(c);
      }
      if (!c.down && c.active) for (const _ of this.city.props.hit(c.x, c.z, 1.35, c.vx, c.vz)) this.particles.burst("debris", c.x, 0.8, c.z, 4, 7);
    }

    this.resolveUnitCollisions();
    this.resolveTrafficCollisions(traffic);
    this.updateFreeBlockers(dt);
    this.updateBlockade(dt, time, t, active);
    this.updateHeli(dt, time, t);
  }

  private shiftVehicle(c: Cop, dx: number, dz: number) {
    const ox = c.x, oz = c.z;
    c.x += dx; c.z += dz;
    // Collision response is not allowed to become an off-road teleport.
    if (!this.city.net.under(c.x, c.z, 0) && this.city.net.under(ox, oz, 0)) {
      c.x = ox; c.z = oz;
    }
  }

  private resolveUnitCollisions() {
    const all = [...this.cops, ...this.blockers];
    const parked = (c: Cop) => this.blockade?.cars.some((car) => car.cop === c && car.arrived) ?? false;
    for (let i = 0; i < all.length; i++) {
      const a = all[i];
      if (!a.active) continue;
      for (let j = i + 1; j < all.length; j++) {
        const b = all[j];
        if (!b.active || !vehicleContact(a.x, a.z, a.yaw, b.x, b.z, b.yaw, this.hit)) continue;
        const aParked = parked(a), bParked = parked(b);
        if (aParked && bParked) continue;
        const { nx, nz, pen } = this.hit;
        const push = Math.min(pen * 0.25, 0.1);
        if (!aParked) this.shiftVehicle(a, nx * push * (bParked ? 2 : 1), nz * push * (bParked ? 2 : 1));
        if (!bParked) this.shiftVehicle(b, -nx * push * (aParked ? 2 : 1), -nz * push * (aParked ? 2 : 1));
        const rv = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
        if (rv < 0) {
          const impulse = -rv * 0.32;
          if (!aParked) { a.vx += nx * impulse; a.vz += nz * impulse; }
          if (!bParked) { b.vx -= nx * impulse; b.vz -= nz * impulse; }
          if (-rv > 12 && a.hitCd <= 0) { a.hitCd = 0.6; this.damage(a, (-rv - 8) * 0.8); }
        }
      }
    }
  }

  private resolveTrafficCollisions(traffic: Traffic) {
    for (const a of this.cops) {
      if (!a.active || a.down) continue;
      for (const car of traffic.cars) {
        if (!car.active || !vehicleContact(a.x, a.z, a.yaw, car.x, car.z, car.yaw, this.hit)) continue;
        const sp = Math.hypot(a.vx, a.vz);
        const push = Math.min(this.hit.pen * 0.25, 0.12);
        this.shiftVehicle(a, this.hit.nx * push, this.hit.nz * push);
        traffic.knock(car, -this.hit.nx * (2 + sp * 0.3), -this.hit.nz * (2 + sp * 0.3), (Math.random() - 0.5) * 3);
        if (sp > 15 && a.hitCd <= 0) {
          a.hitCd = 0.45;
          a.speed *= 0.82;
          this.damage(a, sp * 0.22);
          this.particles.burst("spark", car.x, 0.8, car.z, 10, 9);
        }
      }
    }
  }

  // ------------------------------------------------------------------ roadblocks
  private updateFreeBlockers(dt: number) {
    const assigned = this.blockade?.cars.map((c) => c.cop) ?? [];
    for (const c of this.blockers) {
      if (!c.active || assigned.includes(c)) continue;
      c.age += dt;
      c.x += c.vx * dt; c.z += c.vz * dt;
      const k = Math.exp(-1.6 * dt);
      c.vx *= k; c.vz *= k; c.spin *= k;
      c.yaw += c.spin * dt;
      if (Math.hypot(c.vx, c.vz) > 1) this.collideWorld(c);
      const g = this.city.ground(c.x, c.z).y;
      c.y += (g - c.y) * Math.min(1, dt * 12);
      c.model.root.position.set(c.x, c.y, c.z);
      c.model.root.rotation.set(0, c.yaw, 0);
      c.model.setSiren(null);
      if (c.age > 18 && Math.hypot(c.x - this.playerPos.x, c.z - this.playerPos.z) > 100) this.deactivate(c);
    }
  }

  private updateBlockade(dt: number, time: number, t: Target, active: boolean) {
    const b = this.blockade;
    if (!b) {
      if (active && this.stars >= 3 && this.pursuit === "chase") {
        this.blockT -= dt;
        if (this.blockT <= 0) this.blockT = this.tryBlockade(t) ? 22 + Math.random() * 9 : 2.5;
      }
      return;
    }
    b.age += dt;
    b.deploy = Math.max(0, b.deploy - dt);
    const d = Math.hypot(b.x - t.x, b.z - t.z);
    // If the player arrives before the team is ready, do not deploy spikes or
    // officers on top of them. Close cars are released, not hidden/teleported.
    if (!b.ready && d < 65) { this.removeBlockade(); return; }
    let arrived = 0;
    for (const car of b.cars) {
      const c = car.cop;
      if (!c.active) continue;
      const cd = Math.hypot(car.x - c.x, car.z - c.z);
      if (!car.arrived && cd < 1.25) {
        car.arrived = true;
        c.speed = c.vx = c.vz = 0;
      }
      if (!car.arrived) {
        const s = this.steer(c, car.x, car.z, dt, 20, cd < 25);
        this.integrate(c, dt, time, s.base, s.diff, s.dist);
      } else {
        c.speed = c.vx = c.vz = 0;
        c.yaw += wrap(car.yaw - c.yaw) * Math.min(1, dt * 5);
        c.model.root.position.set(c.x, c.y, c.z);
        c.model.root.rotation.set(0, c.yaw, 0);
      }
      c.model.setSiren(time + c.id * 0.21);
      if (car.arrived) arrived++;
    }
    if (!b.ready && b.deploy <= 0 && arrived === b.cars.length && d > 70) {
      b.ready = true;
      this.deployBlockade(b, t);
    }
    b.flares.forEach((f, i) => f.scale.setScalar(1.1 + Math.sin(time * 23 + i * 2.3) * 0.25));
    if (b.flares.length && Math.random() < dt * 16) {
      const f = b.flares[Math.floor(Math.random() * b.flares.length)];
      this.particles.emit("smoke", f.position.x, 0.4, f.position.z, 0, 0.8, 0, 0.55);
    }
    if (b.age > 45 || (b.ready && (d > 190 || (b.age > 12 && d > 130))) || this.stars < 3) this.removeBlockade();
  }

  private tryBlockade(t: Target) {
    if (this.blockade || this.stars < 3 || !this.profile().roadblock) return false;
    if (!this.blockers.every((c) => !c.active)) return false;
    const net = this.city.net;
    for (const distance of [140, 170, 110, 200]) {
      const spot = this.planned?.(distance) ?? this.ahead(t, distance);
      if (!spot || spot.e.kind === "track" || spot.e.len < 54) continue;
      const along = clamp(spot.s, 24, spot.e.len - 24);
      if (along <= 23 || spot.e.len - along <= 23) continue;
      const c0 = net.at(spot.e, along);
      const travel = Math.cos(c0.yaw - spot.yaw) >= 0 ? c0.yaw : wrap(c0.yaw + Math.PI);
      const d = Math.hypot(c0.x - t.x, c0.z - t.z);
      if (d < 105 || d > 240) continue;
      // Positive off is the driver's left; the engine's right vector is
      // (-cos(travel), sin(travel)). Keep the HUD lane name in that convention.
      const P = (off: number, ds: number) => ({
        x: c0.x + Math.cos(travel) * off + Math.sin(travel) * ds,
        z: c0.z - Math.sin(travel) * off + Math.cos(travel) * ds,
      });
      const side = Math.random() < 0.5 ? 1 : -1;
      // Both cars and the spike strip stay on the closed side. The opposite
      // side remains a real, readable escape lane.
      const placements = [[-side * 4.2, 0, 0.18], [-side * 1.0, 1.4, -0.22]];
      let clear = true;
      for (const [off, ds] of placements) {
        const p = P(off, ds);
        if (this.city.colliders.hit(p.x, p.z, 1.3, this.hit) || Math.hypot(p.x - t.x, p.z - t.z) < 80) { clear = false; break; }
      }
      if (!clear) continue;
      const openLane = P(side * 4.5, 0);
      const openRoad = net.under(openLane.x, openLane.z, 1) ?? net.nearest(openLane.x, openLane.z, 30);
      if (!openRoad || openRoad.d > openRoad.e.half + 1 || this.city.colliders.hit(openLane.x, openLane.z, 1.4, this.hit)) continue;
      // If the destination is beyond this edge, require a real alternate road
      // route. The open lane is still validated by the placement geometry.
      const beyond = this.ahead(t, Math.min(230, d + 70));
      if (beyond && beyond.e.id !== spot.e.id) {
        const alternate = this.router.plan(t.x, t.z, t.yaw, t.speed, beyond.x, beyond.z, spot.e.id, true);
        if (!alternate.length) continue;
      }
      const b: Blockade = {
        officers: [], x: c0.x, z: c0.z, age: 0, flares: [], cars: [], deploy: 2.2,
        escapeSide: side, ready: false, spikes: null, edge: spot.e.id, travel,
      };
      for (let k = 0; k < placements.length; k++) {
        const [off, ds, tilt] = placements[k];
        const p = P(off, ds);
        // Stage beyond the blockade on the same road, then drive into place.
        // If that would be too close to the player, stage on the other side.
        let stageS = clamp(along + 45 + k * 15, 12, spot.e.len - 12);
        let stage = net.at(spot.e, stageS);
        if (Math.hypot(stage.x - t.x, stage.z - t.z) < 80) {
          stageS = clamp(along - 45 - k * 15, 12, spot.e.len - 12);
          stage = net.at(spot.e, stageS);
        }
        const cop = this.blockers[k];
        const toward = Math.atan2(c0.x - stage.x, c0.z - stage.z);
        const stageYaw = Math.cos(wrap(stage.yaw - toward)) >= 0 ? stage.yaw : wrap(stage.yaw + Math.PI);
        this.activate(cop, stage.x, stage.z, stageYaw, false);
        cop.speed = 14;
        b.cars.push({ cop, x: p.x, z: p.z, yaw: travel + Math.PI / 2 + tilt, arrived: false });
      }
      this.blockade = b;
      this.events.popup("ROADBLOCK FORMING", `${Math.round(d)} m ahead • leave an escape lane`, "red");
      this.say("DISPATCH", `Roadblock team moving into position on ${this.city.streetName(c0.x, c0.z)}.`);
      return true;
    }
    return false;
  }

  private deployBlockade(b: Blockade, t: Target) {
    const net = this.city.net;
    const q = net.under(b.x, b.z, 8) ?? net.nearest(b.x, b.z, 30);
    const travel = b.travel;
    const P = (off: number, ds: number) => ({
      x: b.x + Math.cos(travel) * off + Math.sin(travel) * ds,
      z: b.z - Math.sin(travel) * off + Math.cos(travel) * ds,
    });
    const face = wrap(travel + Math.PI);
    for (const [off, ds] of [[-b.escapeSide * 5, 3.6], [-b.escapeSide * 2.2, 4.4], [-b.escapeSide * 0.6, 5]]) {
      const p = P(off, ds);
      const o = this.people.spawnOfficer(p.x, p.z, face);
      if (o) { o.mode = o.base = "point"; b.officers.push(o); }
    }
    for (let k = -2; k <= 2; k++) {
      const p = P(k * 2.4, -15);
      const sp = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color: 0xff3a20, transparent: true, depthWrite: false, blending: THREE.AdditiveBlending }));
      sp.position.set(p.x, (q?.y ?? this.city.ground(p.x, p.z).y) + 0.25, p.z);
      this.root.add(sp);
      b.flares.push(sp);
    }
    if (this.stars >= 4 && this.profile().spikes) {
      const p = P(-b.escapeSide * 4.3, -2.2);
      b.spikes = { x: p.x, z: p.z, w: 3.2, d: 0.9, yaw: travel, used: false };
      this.spikeMesh.position.set(p.x, (q?.y ?? this.city.ground(p.x, p.z).y) + 0.01, p.z);
      this.spikeMesh.rotation.y = travel;
      this.spikeMesh.visible = true;
    }
    const d = Math.round(Math.hypot(b.x - t.x, b.z - t.z));
    const lane = b.escapeSide > 0 ? "left" : "right";
    this.events.popup("ROADBLOCK AHEAD", `${d} m • open ${lane} lane`, "red", true);
    this.say("DISPATCH", `Roadblock is set on ${this.city.streetName(b.x, b.z)}. ${lane === "left" ? "Left" : "Right"} lane is open.`);
  }

  private removeBlockade(force = false) {
    const b = this.blockade;
    if (!b) return;
    for (const car of b.cars) {
      const c = car.cop;
      const near = Math.hypot(c.x - this.playerPos.x, c.z - this.playerPos.z) < 80;
      if (force || !near) this.deactivate(c);
      else { c.chasing = false; c.speed = 0; c.route = []; c.routeAge = 0; }
    }
    b.officers.forEach((o) => this.people.releaseOfficer(o));
    b.flares.forEach((f) => { f.removeFromParent(); f.material.dispose(); });
    this.spikeMesh.visible = false;
    this.blockade = null;
  }

  /** True once when a vehicle drives over an armed, oriented spike strip. */
  spikeCheck(x: number, z: number) {
    const s = this.blockade?.spikes;
    if (!s || s.used || !this.blockade?.ready) return false;
    const dx = x - s.x, dz = z - s.z;
    const lx = dx * Math.cos(s.yaw) - dz * Math.sin(s.yaw);
    const lz = dx * Math.sin(s.yaw) + dz * Math.cos(s.yaw);
    if (Math.abs(lx) > s.w / 2 + 0.7 || Math.abs(lz) > s.d / 2 + 0.7) return false;
    s.used = true;
    this.spikeMesh.visible = false;
    return true;
  }

  // ------------------------------------------------------------------ helicopter
  private updateHeli(dt: number, time: number, t: Target) {
    const want = this.stars >= 4 && this.profile().heli && (this.pursuit === "chase" || this.pursuit === "searching" || this.pursuit === "cooldown");
    if (want && !this.heliOn) {
      this.heliOn = true;
      this.heliPos.set(t.x + 150, 55, t.z + 90);
      this.say("AIR-1", "Air-1 on station. I have the suspect vehicle in my light.");
    }
    if (!want) {
      this.heliOn = false;
      this.heli.visible = this.searchCone.visible = false;
      this.searchLight.intensity = 0;
      return;
    }
    this.heli.visible = this.searchCone.visible = true;
    const focus = this.pursuit === "chase" ? t : { x: this.lastSeen.x, z: this.lastSeen.z };
    const orbit = this.pursuit === "chase" ? 17 : 45;
    const goal = new THREE.Vector3(focus.x + Math.sin(time * 0.23) * orbit, this.city.ground(focus.x, focus.z).y + 33 + Math.sin(time * 0.7) * 1.5, focus.z + Math.cos(time * 0.23) * orbit);
    const prev = this.heliPos.clone();
    const step = goal.sub(this.heliPos).multiplyScalar(1 - Math.exp(-dt * 0.9));
    const maxStep = 52 * dt;
    if (step.length() > maxStep) step.setLength(maxStep);
    this.heliPos.add(step);
    this.heli.position.copy(this.heliPos);
    const spd = this.heliPos.distanceTo(prev) / Math.max(dt, 1e-4);
    this.heli.rotation.set(Math.min(0.22, spd * 0.006), Math.atan2(focus.x - this.heliPos.x, focus.z - this.heliPos.z), 0, "YXZ");
    this.rotor.rotation.y += dt * 31;
    this.tailRotor.rotation.x += dt * 44;
    this.beacon.visible = time % 0.9 < 0.15;
    const aim = new THREE.Vector3(focus.x + Math.sin(time * 1.7) * 1.4, this.city.ground(focus.x, focus.z).y, focus.z + Math.cos(time * 1.3) * 1.4);
    const from = this.heliPos.clone().add(new THREE.Vector3(0, -1.4, 0));
    const dir = aim.clone().sub(from);
    const len = dir.length();
    this.searchCone.position.copy(from);
    this.searchCone.quaternion.setFromUnitVectors(new THREE.Vector3(0, -1, 0), dir.normalize());
    this.searchCone.scale.set(1, len, 1);
    this.searchLight.position.copy(from);
    this.searchLight.target.position.copy(aim);
    this.searchLight.intensity = 125;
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
    this.heat = this.stars = this.announcedStars = this.cooldown = this.bounty = 0;
    this.heliOn = false;
    this.heli.visible = this.searchCone.visible = false;
    this.searchLight.intensity = 0;
    this.removeBlockade(true);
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
    for (const c of [...this.cops, ...this.blockers]) {
      if (c.active && !c.down) c.model.setSiren((c.chasing || this.stars > 0) && this.pursuit !== "escape" ? time + c.id * 0.37 : null);
    }
  }

  removeAll() { this.removeBlockade(true); }
}
