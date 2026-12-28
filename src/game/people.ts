import * as THREE from "three";
import { box, cyl, merge } from "./geo";
import { faceTex } from "./textures";
import type { City, PeopleSpot } from "./city";
import { districtAt } from "./roads";

type Mode = "walk" | "stand" | "sit" | "flee" | "approach" | "point";

export interface Person {
  x: number; z: number; y: number; yaw: number; phase: number; speed: number;
  mode: Mode; base: Mode; role: "civ" | "cop" | "worker"; scale: number; seed: number; baseSpeed: number;
  spot: PeopleSpot | null; s: number; dir: number; tx: number; tz: number; timer: number;
  fx: number; fz: number; active: boolean;
  skin: THREE.Color; shirt: THREE.Color; pants: THREE.Color; hair: THREE.Color; shoe: THREE.Color;
  longHair: boolean; bald: boolean; sleeves: boolean; shorts: boolean;
  hat: THREE.Color | null; vest: THREE.Color | null;
}

interface Dog {
  x: number; z: number; y: number; yaw: number; phase: number; speed: number; scale: number;
  mode: "follow" | "sit" | "wander" | "approach"; owner: Person | null;
  hx: number; hz: number; tx: number; tz: number; timer: number; bark: number;
  coat: THREE.Color; dark: THREE.Color; k9: boolean; active: boolean;
}

export interface Threat { x: number; z: number; vx: number; vz: number }

const pick = <T,>(a: T[]) => a[Math.floor(Math.random() * a.length)];
const SKIN = [0xf5d6ba, 0xe6b894, 0xcd9571, 0xa7714b, 0x7a5236, 0x573a27, 0xf0c8a4];
const SHIRT = [0xd94a4a, 0x2f6fb5, 0xf3f1ea, 0x26272d, 0xf2b12c, 0x44a06a, 0x8a5aa8, 0xe8795a, 0x7fb5a0, 0x4a6a8a, 0xf08ab0, 0x9aa3ad];
const PANTS = [0x2a3b5c, 0x1c1d22, 0x8d7d66, 0x3a4836, 0x54575f, 0x34507d, 0xc7b696, 0x6e2f34];
const HAIR = [0x17100c, 0x2e2016, 0x5c3d22, 0xa9773c, 0xd8bc80, 0x8c8c91, 0x7d2f14];

const lathe = (pts: number[][], seg: number) => new THREE.LatheGeometry(pts.map(([r, y]) => new THREE.Vector2(r, y)), seg);
const capsule = (r: number, len: number, drop: number) => new THREE.CapsuleGeometry(r, len, 3, 8).translate(0, -drop, 0);

const ONE = new THREE.Vector3(1, 1, 1);
const UP = new THREE.Vector3(0, 1, 0);

type PartName =
  | "torso" | "hips" | "neck" | "head" | "hairS" | "hairL" | "upper" | "fore" | "hand"
  | "thigh" | "shin" | "shoe" | "cap" | "vest" | "belt" | "badge";
const PERSON_INSTANCE_COUNT: Partial<Record<PartName, number>> = { upper: 2, fore: 2, hand: 2, thigh: 2, shin: 2, shoe: 2 };
type DogPart = "body" | "chest" | "saddle" | "neck" | "head" | "snout" | "nose" | "ear" | "leg" | "tail" | "collar" | "leash";

const MAX_PEOPLE = 140;
const MAX_DOGS = 28;

export class People {
  people: Person[] = [];
  dogs: Dog[] = [];
  onBark: ((dist: number) => void) | null = null;
  private parts = {} as Record<PartName, THREE.InstancedMesh>;
  private dparts = {} as Record<DogPart, THREE.InstancedMesh>;
  private root = new THREE.Matrix4();
  private pelvis = new THREE.Matrix4();
  private torso = new THREE.Matrix4();
  private a = new THREE.Matrix4();
  private b = new THREE.Matrix4();
  private c = new THREE.Matrix4();
  private tm = new THREE.Matrix4();
  private tq = new THREE.Quaternion();
  private te = new THREE.Euler();
  private tv = new THREE.Vector3();
  private tv2 = new THREE.Vector3();
  private ts = new THREE.Vector3();
  private fwd = new THREE.Vector3();
  private leashDir = new THREE.Vector3();
  private pedestrianBuffer: Person[] = [];
  private time = 0;
  private night = 0;
  private activity = 0.5;
  private ambience = false;

  constructor(city: City, parent: THREE.Object3D) {
    this.buildPeopleMeshes(parent);
    this.buildDogMeshes(parent);
    for (const spot of city.people) this.people.push(this.make(spot, spot.role));
    // dogs on leashes
    for (const p of this.people) if (p.spot?.dog) this.dogs.push(this.makeDog(p.x, p.z, p, p.role === "cop"));
    for (const d of city.dogs) {
      const dog = this.makeDog(d.x, d.z, null, d.k9);
      dog.yaw = d.yaw;
      dog.mode = d.k9 ? "sit" : "wander";
      this.dogs.push(dog);
    }
    // pools for roadblocks and arrests
    for (let i = 0; i < 16; i++) {
      const p = this.make(null, "cop");
      p.active = false;
      this.people.push(p);
    }
    for (let i = 0; i < 3; i++) {
      const d = this.makeDog(0, 0, null, true);
      d.active = false;
      this.dogs.push(d);
    }
  }

  private make(spot: PeopleSpot | null, role: Person["role"]): Person {
    const cop = role === "cop", worker = role === "worker";
    const female = Math.random() < 0.46;
    const p: Person = {
      x: spot?.x ?? 0, z: spot?.z ?? 0, y: 0.15, yaw: spot?.yaw ?? 0, phase: Math.random() * 6,
      speed: 0, baseSpeed: cop ? 1.2 : 1.35, mode: "stand", base: "stand", role, scale: (female ? 0.93 : 1) * (0.95 + Math.random() * 0.1),
      seed: Math.random() * 100, spot, s: Math.random() * 1000, dir: Math.random() < 0.5 ? 1 : -1,
      tx: 0, tz: 0, timer: Math.random() * 3, fx: 0, fz: 0, active: true,
      skin: new THREE.Color(pick(SKIN)),
      shirt: new THREE.Color(cop ? 0x1b2c55 : worker ? 0x5a6470 : pick(SHIRT)),
      pants: new THREE.Color(cop ? 0x111a33 : worker ? 0x35435a : pick(PANTS)),
      hair: new THREE.Color(pick(HAIR)),
      shoe: new THREE.Color(cop ? 0x0a0a0c : pick([0x17171a, 0xf0f0ee, 0x6b4a32, 0xb8352f])),
      longHair: female && !cop && !worker && Math.random() < 0.75, bald: !female && Math.random() < 0.08,
      sleeves: cop || worker || Math.random() < 0.45, shorts: !cop && !worker && Math.random() < 0.18,
      hat: cop ? new THREE.Color(0x101b3a) : worker ? new THREE.Color(0xffc81a) : Math.random() < 0.12 ? new THREE.Color(pick(SHIRT)) : null,
      vest: worker ? new THREE.Color(0xd5ff2e) : null,
    };
    if (spot) {
      p.base = p.mode = spot.kind === "loop" || spot.kind === "wander" ? "walk" : spot.kind;
      p.speed = spot.role === "cop" ? 1.2 : 1.05 + Math.random() * 0.6;
      p.baseSpeed = p.speed;
      if (spot.kind === "loop") this.loopPoint(p, p);
      if (spot.kind === "wander") {
        p.x = spot.x + (Math.random() - 0.5) * spot.w;
        p.z = spot.z + (Math.random() - 0.5) * spot.d;
        p.tx = p.x;
        p.tz = p.z;
      }
    }
    return p;
  }

  private makeDog(x: number, z: number, owner: Person | null, k9: boolean): Dog {
    const coat = k9 ? 0xb07a3c : pick([0xd8b27a, 0x8a5a32, 0x2a2522, 0xeeeae2, 0xc48a4a, 0x6a6a70]);
    return {
      x: x + 0.8, z, y: 0.15, yaw: 0, phase: Math.random() * 6, speed: 0,
      scale: k9 ? 1.08 : 0.72 + Math.random() * 0.34, mode: owner ? "follow" : "wander", owner,
      hx: x, hz: z, tx: x, tz: z, timer: 0, bark: Math.random() * 3,
      coat: new THREE.Color(coat), dark: new THREE.Color(k9 ? 0x1c1612 : coat).multiplyScalar(k9 ? 1 : 0.7),
      k9, active: true,
    };
  }

  private buildPeopleMeshes(parent: THREE.Object3D) {
    const cloth = new THREE.MeshStandardMaterial({ roughness: 0.78 });
    const headMat = new THREE.MeshStandardMaterial({ map: faceTex(), roughness: 0.62 });
    const gold = new THREE.MeshStandardMaterial({ color: 0xffcc55, metalness: 0.9, roughness: 0.25 });
    const hairCap = () => new THREE.SphereGeometry(0.123, 18, 10, 0, Math.PI * 2, 0, Math.PI * 0.53)
      .scale(0.97, 1.13, 1.04).rotateX(-0.45).translate(0, 0.014, -0.006);
    const hairBack = new THREE.CylinderGeometry(0.118, 0.135, 0.23, 14, 1, true, Math.PI * 0.45, Math.PI * 1.1).translate(0, -0.08, -0.008);
    const defs: [PartName, THREE.BufferGeometry, number, THREE.Material, boolean][] = [
      ["torso", lathe([[0.001, 0], [0.128, 0], [0.134, 0.1], [0.158, 0.28], [0.19, 0.44], [0.172, 0.535], [0.068, 0.6], [0.001, 0.6]], 14).scale(1, 1, 0.64), 1, cloth, true],
      ["hips", lathe([[0.001, -0.12], [0.11, -0.11], [0.142, -0.02], [0.132, 0.07], [0.001, 0.085]], 12).scale(1, 1, 0.68), 1, cloth, true],
      ["neck", cyl(0.05, 0.058, 0.11, 10), 1, cloth, false],
      ["head", new THREE.SphereGeometry(0.113, 16, 12).scale(0.95, 1.13, 1), 1, headMat, true],
      ["hairS", hairCap(), 1, cloth, false],
      ["hairL", merge([hairCap(), hairBack]), 1, cloth, false],
      ["upper", capsule(0.052, 0.24, 0.145), 2, cloth, true],
      ["fore", capsule(0.04, 0.225, 0.132), 2, cloth, false],
      ["hand", new THREE.SphereGeometry(0.043, 8, 6).scale(0.8, 1.25, 0.62).translate(0, -0.028, 0), 2, cloth, false],
      ["thigh", capsule(0.076, 0.34, 0.204), 2, cloth, true],
      ["shin", capsule(0.056, 0.35, 0.208), 2, cloth, true],
      ["shoe", box(0.11, 0.085, 0.25, 0, 0, 0.03), 2, cloth, false],
      ["cap", merge([cyl(0.124, 0.12, 0.075, 16, 0, 0.098, 0), box(0.15, 0.015, 0.085, 0, 0.066, 0.133)]), 1, cloth, false],
      ["vest", lathe([[0.14, 0.07], [0.167, 0.28], [0.199, 0.44], [0.181, 0.53], [0.12, 0.57]], 14).scale(1, 1, 0.68), 1, cloth, false],
      ["belt", cyl(0.145, 0.145, 0.075, 14, 0, 0.03, 0).scale(1, 1, 0.68), 1, cloth, false],
      ["badge", box(0.048, 0.062, 0.02, 0.07, 0.4, 0.118), 1, gold, false],
    ];
    const white = new THREE.Color(0xffffff);
    for (const [name, geo, per, mat, shadow] of defs) {
      const im = new THREE.InstancedMesh(geo, mat, MAX_PEOPLE * per);
      for (let i = 0; i < MAX_PEOPLE * per; i++) im.setColorAt(i, white);
      im.frustumCulled = false;
      im.castShadow = shadow;
      im.receiveShadow = true;
      im.count = 0;
      this.parts[name] = im;
      parent.add(im);
    }
  }

  private buildDogMeshes(parent: THREE.Object3D) {
    const fur = new THREE.MeshStandardMaterial({ roughness: 0.92 });
    const black = new THREE.MeshStandardMaterial({ color: 0x0c0c0c, roughness: 0.4 });
    const red = new THREE.MeshStandardMaterial({ color: 0xc2222c, roughness: 0.5 });
    const leather = new THREE.MeshStandardMaterial({ color: 0x3a2416, roughness: 0.6 });
    const defs: [DogPart, THREE.BufferGeometry, number, THREE.Material][] = [
      ["body", new THREE.CapsuleGeometry(0.15, 0.34, 4, 10).rotateX(Math.PI / 2), 1, fur],
      ["chest", new THREE.SphereGeometry(0.17, 12, 10).scale(0.95, 1.05, 1), 1, fur],
      ["saddle", new THREE.CapsuleGeometry(0.156, 0.26, 4, 10).rotateX(Math.PI / 2).scale(1.03, 0.78, 1), 1, fur],
      ["neck", new THREE.CapsuleGeometry(0.075, 0.15, 3, 8), 1, fur],
      ["head", new THREE.SphereGeometry(0.108, 12, 10).scale(0.95, 0.9, 1.05), 1, fur],
      ["snout", new THREE.CapsuleGeometry(0.047, 0.09, 3, 8).rotateX(Math.PI / 2), 1, fur],
      ["nose", new THREE.SphereGeometry(0.028, 8, 6), 1, black],
      ["ear", new THREE.ConeGeometry(0.045, 0.12, 6), 2, fur],
      ["leg", capsule(0.042, 0.3, 0.17), 4, fur],
      ["tail", capsule(0.033, 0.25, 0.14), 1, fur],
      ["collar", new THREE.TorusGeometry(0.084, 0.017, 6, 16).rotateX(Math.PI / 2), 1, red],
      ["leash", new THREE.CylinderGeometry(0.008, 0.008, 1, 5), 1, leather],
    ];
    const white = new THREE.Color(0xffffff);
    for (const [name, geo, per, mat] of defs) {
      const im = new THREE.InstancedMesh(geo, mat, MAX_DOGS * per);
      if (mat === fur) for (let i = 0; i < MAX_DOGS * per; i++) im.setColorAt(i, white);
      im.frustumCulled = false;
      im.castShadow = name === "body" || name === "leg" || name === "head";
      im.count = 0;
      this.dparts[name] = im;
      parent.add(im);
    }
  }

  // ------------------------------------------------------------------ officers / K9 pool
  spawnOfficer(x: number, z: number, yaw: number) {
    const p = this.people.find((q) => !q.active && !q.spot);
    if (!p) return null;
    Object.assign(p, { x, z, yaw, active: true, mode: "stand" as Mode, base: "stand" as Mode, speed: 0, y: 0 });
    return p;
  }
  spawnK9(x: number, z: number, owner: Person) {
    const d = this.dogs.find((q) => !q.active);
    if (!d) return null;
    Object.assign(d, { x, z, owner, mode: "follow", active: true });
    return d;
  }
  releaseOfficer(p: Person) {
    p.active = false;
    for (const d of this.dogs) if (d.owner === p && !d.owner.spot) {
      d.active = false;
      d.owner = null;
    }
  }
  releasePool() {
    for (const p of this.people) if (!p.spot) this.releaseOfficer(p);
  }
  reset() {
    this.releasePool();
    for (const p of this.people) if (p.spot) {
      p.mode = p.base;
      p.speed = p.baseSpeed;
    }
  }

  /** Recent driving activity and time of day change the civilian crowd, never officers. */
  setAmbience(night: number, activity: number, enabled = true) {
    this.night = Math.max(0, Math.min(1, night));
    this.activity = Math.max(0, Math.min(1, activity));
    this.ambience = enabled;
  }

  /** Visible people who are not hidden by the ambience layer are traffic obstacles. */
  pedestrians() {
    // Traffic consumes this synchronously. Reuse the result buffer instead of
    // allocating and retaining a new filtered array on every world update.
    const out = this.pedestrianBuffer;
    out.length = 0;
    for (const p of this.people) if (p.active && this.crowdVisible(p)) out.push(p);
    return out;
  }

  /** Nearby civilians react to a horn, near miss or impact. */
  alert(x: number, z: number, radius = 40) {
    for (const p of this.people) {
      if (!p.active || !p.spot || p.role === "cop") continue;
      const dx = p.x - x, dz = p.z - z, d = Math.hypot(dx, dz);
      if (d > radius) continue;
      const a = d > 0.01 ? Math.atan2(dx, dz) : Math.random() * Math.PI * 2;
      p.mode = "flee";
      p.fx = Math.sin(a); p.fz = Math.cos(a);
      p.timer = 1.2 + Math.random() * 1.8;
    }
  }

  private crowdSpeed(p: Person) {
    if (!this.ambience || p.role !== "civ") return p.speed;
    const district = districtAt(p.x, p.z);
    const quiet = district === "residential" || district === "coast" || district === "mountain";
    const busy = district === "downtown" || district === "commercial";
    const time = quiet ? 1 - this.night * 0.42 : busy ? 1 + this.night * 0.16 : 1;
    return p.baseSpeed * time * (0.78 + this.activity * 0.42);
  }

  private crowdVisible(p: Person) {
    if (!this.ambience || p.role !== "civ" || this.night <= 0) return true;
    const district = districtAt(p.x, p.z);
    const quiet = district === "residential" || district === "coast" || district === "mountain";
    return !quiet || p.seed % 1 >= this.night * 0.55;
  }

  // ------------------------------------------------------------------ behaviour
  private loopPoint(p: Person, out: { x: number; z: number }) {
    const { x, z, w, d } = p.spot!;
    const per = 2 * (w + d);
    const s = ((p.s % per) + per) % per;
    if (s < w) { out.x = x - w / 2 + s; out.z = z - d / 2; }
    else if (s < w + d) { out.x = x + w / 2; out.z = z - d / 2 + (s - w); }
    else if (s < 2 * w + d) { out.x = x + w / 2 - (s - w - d); out.z = z + d / 2; }
    else { out.x = x - w / 2; out.z = z + d / 2 - (s - 2 * w - d); }
  }

  private turn(p: { yaw: number }, target: number, rate: number) {
    let d = target - p.yaw;
    d = Math.atan2(Math.sin(d), Math.cos(d));
    p.yaw += d * Math.min(1, rate);
  }

  private behave(p: Person, dt: number, threats: Threat[]) {
    for (const th of threats) {
      const dx = p.x - th.x, dz = p.z - th.z;
      const d2 = dx * dx + dz * dz;
      if (d2 > 400) continue;
      const d = Math.sqrt(d2) || 0.01;
      const sp = Math.hypot(th.vx, th.vz);
      if (sp > 5 && d < 5 + sp * 0.42 && (dx * th.vx + dz * th.vz) / (d * sp) > 0.72) {
        let px = -th.vz / sp, pz = th.vx / sp;
        if (px * dx + pz * dz < 0) { px = -px; pz = -pz; }
        p.mode = "flee";
        p.timer = 0.9 + Math.random() * 0.7;
        p.fx = px;
        p.fz = pz;
        if (p.base === "sit") p.base = "stand";
      }
      if (d < 2.4) {
        p.x = th.x + (dx / d) * 2.4;
        p.z = th.z + (dz / d) * 2.4;
      }
    }
    switch (p.mode) {
      case "flee":
        p.x += p.fx * 6.4 * dt;
        p.z += p.fz * 6.4 * dt;
        this.turn(p, Math.atan2(p.fx, p.fz), dt * 14);
        p.phase += 6.4 * dt * 3;
        p.timer -= dt;
        if (p.timer <= 0) p.mode = p.base;
        break;
      case "walk": {
        const spot = p.spot!;
        const walkSpeed = this.crowdSpeed(p);
        let gx = 0, gz = 0;
        if (spot.kind === "loop") {
          p.s += walkSpeed * p.dir * dt;
          const t = { x: 0, z: 0 };
          this.loopPoint(p, t);
          gx = t.x;
          gz = t.z;
        } else {
          if (p.timer > 0) {
            p.timer -= dt;
            break;
          }
          if (Math.hypot(p.tx - p.x, p.tz - p.z) < 0.5) {
            p.tx = spot.x + (Math.random() - 0.5) * spot.w;
            p.tz = spot.z + (Math.random() - 0.5) * spot.d;
            p.timer = Math.random() < 0.4 ? 2 + Math.random() * 5 : 0;
          }
          gx = p.tx;
          gz = p.tz;
        }
        const dx = gx - p.x, dz = gz - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.02) {
          const step = Math.min(d, walkSpeed * (d > 1 ? 1.5 : 1.02) * dt);
          p.x += (dx / d) * step;
          p.z += (dz / d) * step;
          this.turn(p, Math.atan2(dx, dz), dt * 7);
          p.phase += step * 4.1;
        }
        // keep plaza strollers out of the fountain
        if (spot.kind === "wander" && spot.w >= 40) {
          const ox = p.x - spot.x, oz = p.z - spot.z, od = Math.hypot(ox, oz);
          if (od < 7.4 && od > 0.01) {
            p.x = spot.x + (ox / od) * 7.4;
            p.z = spot.z + (oz / od) * 7.4;
          }
        }
        break;
      }
      case "approach": {
        const dx = p.tx - p.x, dz = p.tz - p.z;
        const d = Math.hypot(dx, dz);
        if (d > 0.35) {
          const step = Math.min(d, p.speed * dt);
          p.x += (dx / d) * step;
          p.z += (dz / d) * step;
          this.turn(p, Math.atan2(dx, dz), dt * 8);
          p.phase += step * 4.1;
        } else {
          this.turn(p, Math.atan2(p.fx - p.x, p.fz - p.z), dt * 6);
          p.mode = "point";
        }
        break;
      }
    }
  }

  private child(out: THREE.Matrix4, parent: THREE.Matrix4, x: number, y: number, z: number, rx = 0, ry = 0, rz = 0) {
    this.tq.setFromEuler(this.te.set(rx, ry, rz));
    this.tm.compose(this.tv.set(x, y, z), this.tq, ONE);
    return out.multiplyMatrices(parent, this.tm);
  }

  private put(name: PartName, i: number, m: THREE.Matrix4, color: THREE.Color) {
    const im = this.parts[name];
    im.setMatrixAt(i, m);
    im.setColorAt(i, color);
  }

  private pose(p: Person, n: number, ground: number) {
    const t = this.time + p.seed;
    let legL = 0, legR = 0, kneeL = 0.02, kneeR = 0.02, armL = 0.04, armR = 0.04, elL = -0.15, elR = -0.15;
    let lean = 0, hipY = 0.92, headYaw = 0;
    const moving = p.mode === "flee" || ((p.mode === "walk" && p.timer <= 0) || p.mode === "approach") || (p.mode === "walk" && p.spot?.kind === "loop");
    if (moving) {
      const run = p.mode === "flee";
      const A = run ? 0.95 : 0.5;
      const s = Math.sin(p.phase), c = Math.cos(p.phase);
      legL = -s * A; legR = s * A;
      kneeL = Math.max(0, c) * A * 1.5 + 0.05; kneeR = Math.max(0, -c) * A * 1.5 + 0.05;
      armL = s * A * 0.8; armR = -s * A * 0.8;
      elL = run ? -1.4 : -0.25 - Math.max(0, -armL) * 0.6;
      elR = run ? -1.4 : -0.25 - Math.max(0, -armR) * 0.6;
      hipY += Math.abs(c) * (run ? 0.08 : 0.04) - (run ? 0.05 : 0.015);
      lean = run ? 0.3 : 0.04;
    } else if (p.mode === "sit") {
      hipY = 0.56;
      legL = legR = -1.52;
      kneeL = 1.45; kneeR = 1.55;
      armL = armR = -0.4;
      elL = elR = -0.75;
      lean = -0.06;
      headYaw = Math.sin(t * 0.4) * 0.6;
    } else {
      lean = Math.sin(t * 1.3) * 0.015;
      headYaw = Math.sin(t * 0.5) * 0.45;
      armL = 0.03 + Math.sin(t * 1.1) * 0.03;
      if (p.mode === "point") {
        armR = -1.45;
        elR = -0.08;
        headYaw = 0;
      } else if (p.seed % 3 < 1) {
        armR = -0.25 + Math.sin(t * 2.6) * 0.18;
        elR = -1.15 + Math.sin(t * 3.1) * 0.3;
      }
    }

    const sc = p.scale;
    this.tq.setFromAxisAngle(UP, p.yaw);
    this.root.compose(this.tv.set(p.x, ground, p.z), this.tq, this.ts.set(sc, sc, sc));
    this.child(this.pelvis, this.root, 0, hipY, 0);
    this.put("hips", n, this.pelvis, p.pants);
    this.child(this.torso, this.pelvis, 0, 0.035, 0, lean);
    this.put("torso", n, this.torso, p.shirt);
    this.child(this.a, this.torso, 0, 0.62, 0.004);
    this.put("neck", n, this.a, p.skin);
    this.child(this.a, this.torso, 0, 0.755, 0.012, 0, headYaw);
    this.put("head", n, this.a, p.skin);
    const hidden = this.tm.makeScale(0, 0, 0);
    if (p.bald || p.longHair) this.put("hairS", n, hidden, p.hair);
    else this.put("hairS", n, this.a, p.hair);
    if (p.longHair) this.put("hairL", n, this.a, p.hair);
    else this.put("hairL", n, this.tm.makeScale(0, 0, 0), p.hair);
    if (p.hat) this.put("cap", n, this.a, p.hat);
    else this.put("cap", n, this.tm.makeScale(0, 0, 0), p.shirt);
    if (p.vest) this.put("vest", n, this.torso, p.vest);
    else this.put("vest", n, this.tm.makeScale(0, 0, 0), p.shirt);
    const cop = p.role === "cop";
    this.put("belt", n, this.torso, cop ? BLACK : p.pants);
    this.put("badge", n, cop ? this.torso : this.tm.makeScale(0, 0, 0), WHITE);

    for (let k = 0; k < 2; k++) {
      const side = k === 0 ? 1 : -1;
      const arm = k === 0 ? armL : armR, el = k === 0 ? elL : elR;
      this.child(this.a, this.torso, side * 0.21, 0.5, 0, arm, 0, side * 0.09);
      this.put("upper", n * 2 + k, this.a, p.shirt);
      this.child(this.b, this.a, 0, -0.29, 0, el);
      this.put("fore", n * 2 + k, this.b, p.sleeves ? p.shirt : p.skin);
      this.child(this.c, this.b, 0, -0.27, 0);
      this.put("hand", n * 2 + k, this.c, p.skin);
      const leg = k === 0 ? legL : legR, knee = k === 0 ? kneeL : kneeR;
      this.child(this.a, this.pelvis, side * 0.085, -0.03, 0, leg);
      this.put("thigh", n * 2 + k, this.a, p.pants);
      this.child(this.b, this.a, 0, -0.43, 0, knee);
      this.put("shin", n * 2 + k, this.b, p.shorts ? p.skin : p.pants);
      this.child(this.c, this.b, 0, -0.43, 0.02, -(leg + knee));
      this.put("shoe", n * 2 + k, this.c, p.shoe);
    }
  }

  private updateDog(d: Dog, dt: number, threats: Threat[], focus: THREE.Vector3) {
    let gx = d.x, gz = d.z, max = 0;
    const o = d.owner;
    if (d.mode === "follow" && o) {
      const rx = -Math.cos(o.yaw), rz = Math.sin(o.yaw);
      gx = o.x + rx * 0.85 + Math.sin(o.yaw) * 0.35;
      gz = o.z + rz * 0.85 + Math.cos(o.yaw) * 0.35;
      max = o.mode === "flee" ? 8 : 2.6;
    } else if (d.mode === "wander") {
      d.timer -= dt;
      if (d.timer <= 0) {
        d.timer = 2 + Math.random() * 5;
        d.tx = d.hx + (Math.random() - 0.5) * 14;
        d.tz = d.hz + (Math.random() - 0.5) * 14;
      }
      gx = d.tx;
      gz = d.tz;
      max = 1.7;
    } else if (d.mode === "approach") {
      gx = d.tx;
      gz = d.tz;
      max = 3;
    }
    const dx = gx - d.x, dz = gz - d.z;
    const dist = Math.hypot(dx, dz);
    const step = Math.min(dist, max * dt);
    if (dist > 0.12 && step > 0) {
      d.x += (dx / dist) * step;
      d.z += (dz / dist) * step;
      this.turn(d, Math.atan2(dx, dz), dt * 9);
      d.phase += step * 7;
    } else if (o && d.mode === "follow") this.turn(d, o.yaw, dt * 4);
    d.speed = step / Math.max(dt, 1e-4);
    for (const th of threats) {
      const tx = d.x - th.x, tz = d.z - th.z, td = Math.hypot(tx, tz);
      if (td < 2.4 && td > 0.01) {
        d.x = th.x + (tx / td) * 2.4;
        d.z = th.z + (tz / td) * 2.4;
      }
    }
    d.bark -= dt;
    const fd = Math.hypot(d.x - focus.x, d.z - focus.z);
    if (d.bark <= 0 && fd < 16) {
      d.bark = 1.6 + Math.random() * 4;
      this.onBark?.(fd);
    }
  }

  private putDog(name: DogPart, i: number, m: THREE.Matrix4, color?: THREE.Color) {
    this.dparts[name].setMatrixAt(i, m);
    if (color) this.dparts[name].setColorAt(i, color);
  }

  private poseDog(d: Dog, n: number, ground: number) {
    const sit = d.mode === "sit";
    const trot = d.speed > 0.2 ? Math.sin(d.phase) * 0.6 : 0;
    const t = this.time + d.bark;
    this.tq.setFromAxisAngle(UP, d.yaw);
    this.root.compose(this.tv.set(d.x, ground, d.z), this.tq, this.ts.set(d.scale, d.scale, d.scale));
    // pitch around the hips when sitting
    if (sit) {
      this.child(this.pelvis, this.root, 0, 0.2, -0.22, -0.55);
      this.child(this.torso, this.pelvis, 0, -0.2, 0.22);
    } else this.child(this.torso, this.root, 0, Math.abs(trot) * 0.02, 0);
    const B = this.torso;
    this.putDog("body", n, this.child(this.a, B, 0, 0.45, 0), d.coat);
    this.putDog("chest", n, this.child(this.a, B, 0, 0.47, 0.17), d.coat);
    this.putDog("saddle", n, this.child(this.a, B, 0, 0.5, -0.03), d.dark);
    this.putDog("neck", n, this.child(this.a, B, 0, 0.58, 0.27, 0.7), d.coat);
    const headTilt = sit ? 0.5 : Math.sin(t * 1.3) * 0.08;
    this.child(this.b, B, 0, 0.7, 0.36, headTilt, Math.sin(t * 0.7) * 0.25);
    this.putDog("head", n, this.b, d.coat);
    this.putDog("snout", n, this.child(this.a, this.b, 0, -0.025, 0.12), d.dark);
    this.putDog("nose", n, this.child(this.a, this.b, 0, -0.01, 0.215));
    this.putDog("collar", n, this.child(this.a, B, 0, 0.615, 0.305, 0.7));
    for (let k = 0; k < 2; k++) {
      const s = k ? -1 : 1;
      this.putDog("ear", n * 2 + k, this.child(this.a, this.b, s * 0.062, 0.115, -0.02, -0.1, 0, -s * 0.22), d.dark);
    }
    for (let k = 0; k < 4; k++) {
      const front = k < 2, s = k % 2 ? -1 : 1;
      const phase = (k === 0 || k === 3 ? 1 : -1) * trot;
      if (sit) {
        if (front) this.child(this.a, B, s * 0.09, 0.42, 0.2, 0.55);
        else this.child(this.a, this.root, s * 0.12, 0.17, -0.2, -1.35);
        if (front) this.a.multiply(this.tm.makeScale(1, 1.3, 1));
      } else this.child(this.a, B, s * 0.095, 0.4, front ? 0.2 : -0.2, phase);
      this.putDog("leg", n * 4 + k, this.a, d.coat);
    }
    this.putDog("tail", n, this.child(this.a, B, 0, 0.52, -0.3, 2.25, Math.sin(t * 9) * 0.55), d.coat);
    const o = d.owner;
    if (o && d.mode === "follow" && o.active) {
      const hand = this.tv2.set(o.x - Math.cos(o.yaw) * 0.26, ground + 0.86 * o.scale, o.z + Math.sin(o.yaw) * 0.26);
      const neck = this.fwd.set(d.x + Math.sin(d.yaw) * 0.3 * d.scale, ground + 0.62 * d.scale, d.z + Math.cos(d.yaw) * 0.3 * d.scale);
      const dir = this.leashDir.copy(hand).sub(neck);
      const len = dir.length();
      if (len < 3) {
        this.tq.setFromUnitVectors(UP, dir.normalize());
        this.tm.compose(neck.add(hand).multiplyScalar(0.5), this.tq, this.ts.set(1, len, 1));
      } else this.tm.makeScale(0, 0, 0);
    } else this.tm.makeScale(0, 0, 0);
    this.putDog("leash", n, this.tm);
  }

  update(dt: number, camera: THREE.Camera, focus: THREE.Vector3, threats: Threat[], city: City) {
    this.time += dt;
    camera.getWorldDirection(this.fwd);
    const fx = this.fwd.x, fz = this.fwd.z;
    const cx = camera.position.x, cz = camera.position.z;
    const visible = (x: number, z: number) => {
      const dx = x - cx, dz = z - cz;
      return dx * dx + dz * dz < 125 * 125 && dx * fx + dz * fz > -14;
    };
    let n = 0;
    for (const p of this.people) {
      if (!p.active) continue;
      const dx = p.x - focus.x, dz = p.z - focus.z;
      if (dx * dx + dz * dz > 190 * 190) continue;
      this.behave(p, dt, threats);
      if (!this.crowdVisible(p) || n >= MAX_PEOPLE || !visible(p.x, p.z)) continue;
      let ground = city.ground(p.x, p.z).y;
      if (p.mode === "sit") ground = 0.17;
      p.y += (ground - p.y) * Math.min(1, dt * 14);
      this.pose(p, n, p.y);
      n++;
    }
    for (const key in this.parts) {
      const part = key as PartName, im = this.parts[part];
      im.count = n * (PERSON_INSTANCE_COUNT[part] ?? 1);
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
    let m = 0;
    for (const d of this.dogs) {
      if (!d.active) continue;
      if (d.owner && !d.owner.active) continue;
      const dx = d.x - focus.x, dz = d.z - focus.z;
      if (dx * dx + dz * dz > 190 * 190) continue;
      this.updateDog(d, dt, threats, focus);
      if (m >= MAX_DOGS || !visible(d.x, d.z)) continue;
      const ground = city.ground(d.x, d.z).y;
      d.y += (ground - d.y) * Math.min(1, dt * 14);
      this.poseDog(d, m, d.y);
      m++;
    }
    for (const key in this.dparts) {
      const part = key as DogPart, im = this.dparts[part];
      im.count = m * (part === "ear" ? 2 : part === "leg" ? 4 : 1);
      im.instanceMatrix.needsUpdate = true;
      if (im.instanceColor) im.instanceColor.needsUpdate = true;
    }
  }
}

const BLACK = new THREE.Color(0x07070a);
const WHITE = new THREE.Color(0xffffff);
