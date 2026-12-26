import * as THREE from "three";
import type { CarFactory, CarModel } from "./vehicles";
import { HALF, PITCH, type City } from "./city";
import { districtAt, type District, type Edge, type RoadKind } from "./roads";
import type { BodyStyle } from "./types";

interface Turn { ax: number; az: number; ay: number; bx: number; bz: number; by: number; cx: number; cz: number; t: number; len: number; e: Edge; dir: number; s: number }

export interface TrafficCar {
  model: CarModel; e: Edge; dir: number; s: number; lane: number; off: number;
  speed: number; cruise: number; x: number; z: number; y: number; yaw: number; pitch: number;
  state: "drive" | "turn" | "knocked"; turn: Turn | null;
  vx: number; vz: number; spin: number; timer: number; nearCd: number; decided: boolean; next: Edge | null; active: boolean;
  reactT: number; reactOff: number; reactSlow: number;
}

const STYLES: BodyStyle[] = ["sedan", "sedan", "hatch", "suv", "suv", "van", "coupe", "muscle"];
const COLORS = [0xd9dde3, 0x20242b, 0x8a1f2b, 0x1f3a6e, 0x6a7078, 0x2f6d55, 0xc7a24a, 0xf4f4f2, 0x3c2a63, 0xd86a2b, 0x9fb7c9, 0xf5c400];
/** How busy each district is (also used to scale how many cars exist around the player). */
export const TRAFFIC_DENSITY: Record<District, number> = { downtown: 1, midtown: 0.8, commercial: 0.75, industrial: 0.45, coast: 0.45, residential: 0.35, mountain: 0.2 };
/** Night shifts traffic toward offices, shops and the waterfront; quiet districts stay quiet. */
export function trafficDensityFor(district: District, night: number, activity: number) {
  const base = TRAFFIC_DENSITY[district];
  const time = district === "downtown" || district === "commercial" ? 1 + night * 0.35
    : district === "residential" || district === "coast" ? 1 - night * 0.28
    : district === "industrial" ? 1 + (1 - night) * 0.18 : 1;
  return Math.max(0.08, Math.min(1.35, base * time * (0.8 + activity * 0.45)));
}
const CRUISE: Record<RoadKind, [number, number]> = { street: [9, 6], industrial: [9, 4], highway: [21, 9], bridge: [17, 6], mountain: [10, 4], track: [7, 2] };
const cruiseFor = (e: Edge) => CRUISE[e.kind][0] + Math.random() * CRUISE[e.kind][1];
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class Traffic {
  cars: TrafficCar[] = [];
  onHonk: ((dist: number) => void) | null = null;
  private city: City;
  private honkCd = 0;
  private density = 0.5;
  private districtT = 0;
  private limit = 34;
  private night = 0;
  private activity = 0.5;
  private quality: "low" | "medium" | "high" = "high";
  private ambience = false;
  private px = 0;
  private pz = 0;
  enabled = true;
  /** how far away civilian cars are still drawn */
  view = 250;

  constructor(factory: CarFactory, city: City, parent: THREE.Object3D) {
    this.city = city;
    for (let i = 0; i < 34; i++) {
      const style = STYLES[i % STYLES.length];
      const taxi = i % 9 === 4;
      const color = taxi ? 0xffc400 : style === "van" && i % 2 ? 0xf4f4f2 : COLORS[(i * 7) % COLORS.length];
      const model = factory.build(taxi ? "sedan" : style, color, { beam: true, lod: true, plate: taxi ? "TAXI" : undefined });
      if (taxi) {
        const sign = new THREE.Mesh(model.own(new THREE.BoxGeometry(0.75, 0.22, 0.32)), model.own(new THREE.MeshBasicMaterial({ color: 0xfff2a0 })));
        sign.position.set(0, 1.66, -0.3);
        model.chassis.add(sign);
      }
      model.root.rotation.order = "YXZ";
      parent.add(model.root);
      this.cars.push({
        model, e: city.net.edges[0], dir: 0, s: 20, lane: i % 3 === 0 ? 1 : 0, off: 1.75, speed: 0, cruise: 12, x: 0, z: 0, y: 0, yaw: 0, pitch: 0,
        state: "drive", turn: null, vx: 0, vz: 0, spin: 0, timer: 0, nearCd: 0, decided: false, next: null, active: false,
        reactT: 0, reactOff: 0, reactSlow: 1,
      });
    }
  }

  setDensity(density: number, px: number, pz: number) {
    this.density = density;
    this.px = px; this.pz = pz;
    this.applyLimit(px, pz);
  }

  setAmbience(night: number, activity: number, enabled = true) {
    const changed = this.ambience !== enabled;
    this.night = night;
    this.activity = activity;
    this.ambience = enabled;
    if (changed) this.applyLimit(this.px, this.pz);
  }
  private densityFor(district: District) {
    return this.ambience ? trafficDensityFor(district, this.night, this.activity) : TRAFFIC_DENSITY[district];
  }
  setQuality(quality: "low" | "medium" | "high") {
    if (this.quality === quality) return;
    this.quality = quality;
    this.applyLimit(this.px, this.pz);
  }

  /** A horn, near miss or impact makes nearby drivers yield and brake briefly. */
  react(x: number, z: number, radius = 45) {
    for (const c of this.cars) {
      if (!c.active || c.state === "knocked" || Math.hypot(c.x - x, c.z - z) > radius) continue;
      c.reactT = 1.8 + Math.random() * 1.4;
      c.reactOff = c.off >= 0 ? -2.2 : 2.2;
      c.reactSlow = 0.62;
    }
  }

  private applyLimit(px: number, pz: number) {
    if (!this.enabled) return;
    const local = this.densityFor(districtAt(px, pz));
    const pool = this.ambience ? (this.quality === "low" ? 20 : this.quality === "medium" ? 28 : this.cars.length) : this.cars.length;
    this.limit = Math.min(pool, Math.round((6 + this.density * 28) * (0.3 + 0.7 * local)));
    let on = 0;
    for (const c of this.cars) if (c.active) on++;
    for (const c of this.cars) {
      if (on < this.limit && !c.active) {
        this.respawn(c, px, pz, 60, 240);
        c.active = true;
        c.model.root.visible = true;
        on++;
      } else if (on > this.limit && c.active && Math.hypot(c.x - px, c.z - pz) > 90) {
        c.active = false;
        c.model.root.visible = false;
        on--;
      }
    }
  }

  resetAll(px: number, pz: number) {
    this.applyLimit(px, pz);
    for (const c of this.cars) if (c.active) this.respawn(c, px, pz, 28, 240);
  }

  private pose(c: TrafficCar) {
    const along = c.dir ? c.e.len - c.s : c.s;
    const p = this.city.net.at(c.e, along);
    c.yaw = c.dir ? wrap(p.yaw + Math.PI) : p.yaw;
    const off = Math.min(c.off, c.e.half - 1.3);
    c.x = p.x - Math.cos(c.yaw) * off;
    c.z = p.z + Math.sin(c.yaw) * off;
    const ahead = this.city.net.at(c.e, c.dir ? Math.max(0, along - 3) : Math.min(c.e.len, along + 3));
    c.pitch = -Math.atan2(ahead.y - p.y, 3);
    c.y = p.y;
  }

  respawn(c: TrafficCar, px: number, pz: number, min: number, max: number) {
    for (let tries = 0; tries < 30; tries++) {
      const q = this.city.net.randomPoint(px, pz, min, max, 60);
      if (!q) continue;
      if (Math.random() > this.densityFor(districtAt(q.x, q.z)) + 0.15) continue;
      c.e = q.e;
      c.dir = Math.random() < 0.5 ? 1 : 0;
      c.s = c.dir ? q.e.len - q.s : q.s;
      c.off = c.lane && q.e.half >= 7 ? 5.25 : 1.75;
      this.pose(c);
      if (this.cars.some((o) => o !== c && o.active && Math.hypot(o.x - c.x, o.z - c.z) < 10)) continue;
      break;
    }
    this.pose(c);
    c.state = "drive";
    c.turn = null;
    c.cruise = cruiseFor(c.e);
    c.speed = c.cruise * 0.8;
    c.vx = c.vz = c.spin = c.timer = 0;
    c.decided = false;
    c.next = null;
    c.reactT = 0; c.reactOff = 0; c.reactSlow = 1;
  }

  knock(c: TrafficCar, vx: number, vz: number, spin: number) {
    if (c.state !== "knocked") {
      c.vx = Math.sin(c.yaw) * c.speed;
      c.vz = Math.cos(c.yaw) * c.speed;
    }
    c.state = "knocked";
    c.turn = null;
    c.vx += vx;
    c.vz += vz;
    c.spin += spin;
    c.timer = 0;
  }

  /** Pick where to go at the next junction and prepare a smooth arc into it. */
  private decide(c: TrafficCar) {
    c.decided = true;
    const net = this.city.net;
    const node = c.dir ? c.e.a : c.e.b;
    const inYaw = net.exitYaw(c.e, node) + Math.PI;
    let options = net.nodes[node].edges.map((id) => net.edges[id]).filter((e) => e.id !== c.e.id && e.kind !== "track");
    if (!options.length) options = [c.e];
    const weights = options.map((e) => (Math.abs(wrap(net.exitYaw(e, node) - inYaw)) < 0.5 ? 3 : 1));
    let roll = Math.random() * weights.reduce((a, b) => a + b, 0);
    c.next = options.find((_, i) => (roll -= weights[i]) <= 0) ?? options[0];
  }

  private startTurn(c: TrafficCar) {
    const net = this.city.net;
    const e = c.next!;
    const node = c.dir ? c.e.a : c.e.b;
    const dir = e.a === node ? 0 : 1;
    const s = 9;
    const p = net.at(e, dir ? e.len - s : s);
    const yaw = dir ? wrap(p.yaw + Math.PI) : p.yaw;
    const off = Math.min(c.lane && e.half >= 7 ? 5.25 : 1.75, e.half - 1.3);
    const bx = p.x - Math.cos(yaw) * off, bz = p.z + Math.sin(yaw) * off;
    // control point = where the incoming and outgoing lane lines meet
    const ax = c.x, az = c.z, d1x = Math.sin(c.yaw), d1z = Math.cos(c.yaw), d2x = Math.sin(yaw), d2z = Math.cos(yaw);
    const den = d1x * d2z - d1z * d2x;
    let cx = (ax + bx) / 2, cz = (az + bz) / 2;
    if (Math.abs(den) > 0.2) {
      const t = ((bx - ax) * d2z - (bz - az) * d2x) / den;
      if (t > 0 && t < 30) { cx = ax + d1x * t; cz = az + d1z * t; }
    }
    const len = Math.max(4, (Math.hypot(cx - ax, cz - az) + Math.hypot(bx - cx, bz - cz)) * 0.9);
    c.turn = { ax, az, ay: c.y, bx, bz, by: p.y, cx, cz, t: 0, len, e, dir, s };
    c.state = "turn";
  }

  update(dt: number, player: { x: number; z: number; speed: number; yaw: number }, siren: { x: number; z: number } | null, camera: THREE.Camera, braking = 0, pedestrians: readonly { x: number; z: number; active?: boolean }[] = []) {
    this.honkCd -= dt;
    this.px = player.x; this.pz = player.z;
    const city = this.city, net = city.net;
    if ((this.districtT -= dt) <= 0) {
      this.districtT = 1.5;
      this.applyLimit(player.x, player.z);
    }
    for (const c of this.cars) {
      if (!c.active) continue;
      c.nearCd -= dt;
      c.reactT = Math.max(0, c.reactT - dt);
      const pd = Math.hypot(c.x - player.x, c.z - player.z);
      if (pd > 290) this.respawn(c, player.x, player.z, 130, 240);
      let decel = false;
      if (c.state === "knocked") {
        c.timer += dt;
        c.x += c.vx * dt;
        c.z += c.vz * dt;
        const k = Math.exp(-1.5 * dt);
        c.vx *= k;
        c.vz *= k;
        c.yaw += c.spin * dt;
        c.spin *= k;
        const hit = { nx: 0, nz: 0, pen: 0 };
        if (city.colliders.hit(c.x, c.z, 1.3, hit)) {
          c.x += hit.nx * hit.pen;
          c.z += hit.nz * hit.pen;
          const vn = c.vx * hit.nx + c.vz * hit.nz;
          if (vn < 0) {
            c.vx -= hit.nx * vn * 1.4;
            c.vz -= hit.nz * vn * 1.4;
          }
        }
        c.y += (city.ground(c.x, c.z).y - c.y) * Math.min(1, dt * 12);
        c.speed = 0;
        decel = true;
        if (c.timer > 8 && pd > 80) this.respawn(c, player.x, player.z, 130, 240);
      } else if (c.state === "turn" && c.turn) {
        const t = c.turn;
        c.speed += THREE.MathUtils.clamp(Math.min(c.cruise, 7.5) - c.speed, -12 * dt, 4 * dt);
        t.t += (c.speed * dt) / t.len;
        const u = Math.min(1, t.t), v = 1 - u;
        c.x = v * v * t.ax + 2 * v * u * t.cx + u * u * t.bx;
        c.z = v * v * t.az + 2 * v * u * t.cz + u * u * t.bz;
        c.y = t.ay + (t.by - t.ay) * u;
        c.yaw = Math.atan2(v * (t.cx - t.ax) + u * (t.bx - t.cx), v * (t.cz - t.az) + u * (t.bz - t.cz));
        if (t.t >= 1) {
          c.e = t.e;
          c.dir = t.dir;
          c.s = t.s;
          c.off = c.lane && t.e.half >= 7 ? 5.25 : 1.75;
          c.cruise = cruiseFor(t.e);
          c.turn = null;
          c.state = "drive";
          c.decided = false;
          this.pose(c);
        }
      } else {
        let want = c.cruise * (this.ambience && this.night > 0.65 && districtAt(c.x, c.z) === "residential" ? 0.86 : 1);
        const dist = c.e.len - c.s;
        const node = net.nodes[c.dir ? c.e.a : c.e.b];
        // downtown traffic lights
        const i = Math.round((node.x + HALF) / PITCH), j = Math.round((node.z + HALF) / PITCH);
        if (c.e.core && city.hasSignal(i, j) && city.signal(Math.abs(Math.cos(c.yaw)) > 0.7 ? "z" : "x") !== "green") {
          const stop = dist - 13.8;
          if (stop > -1.2 && stop < 34) want = Math.min(want, stop < 0.4 ? 0 : Math.sqrt(9 * stop));
        }
        for (const o of this.cars) {
          if (o === c || !o.active || o.e !== c.e || o.dir !== c.dir || Math.abs(o.off - c.off) > 2) continue;
          const gap = o.s - c.s;
          if (gap > 0 && gap < 18) want = Math.min(want, Math.max(0, (gap - 7) * 1.1));
        }
        const fx = Math.sin(c.yaw), fz = Math.cos(c.yaw);
        const dx = player.x - c.x, dz = player.z - c.z;
        const ahead = dx * fx + dz * fz, side = Math.abs(dx * fz - dz * fx);
        if (ahead > 0 && ahead < 15 && side < 2.4) {
          want = Math.min(want, Math.max(0, (ahead - 6.5) * 1.1));
          if (this.honkCd <= 0 && c.speed > 4) {
            this.honkCd = 4;
            this.onHonk?.(ahead);
          }
        }
        // People on the roadway are a real obstacle, not just a visual crowd.
        for (const person of pedestrians) {
          if (person.active === false) continue;
          const px = person.x - c.x, pz = person.z - c.z;
          if (px * px + pz * pz > 70 * 70) continue;
          const pa = px * fx + pz * fz, ps = Math.abs(px * fz - pz * fx);
          if (pa > 0 && pa < 13 && ps < 2.8) { want = 0; decel = true; break; }
        }
        let targetOff = c.lane && c.e.half >= 7 ? 5.25 : 1.75;
        if (c.reactT > 0) {
          targetOff = THREE.MathUtils.clamp(targetOff + c.reactOff, -Math.max(1.2, c.e.half - 1.3), Math.max(1.2, c.e.half - 1.3));
          want *= c.reactSlow;
        }
        if (siren && Math.hypot(siren.x - c.x, siren.z - c.z) < 48) {
          want = Math.min(want, 3);
          targetOff = 6;
        }
        const before = c.speed;
        c.speed += THREE.MathUtils.clamp(want - c.speed, -15 * dt, 4.5 * dt);
        decel = c.speed < before - dt * 2 || c.speed < 0.5;
        c.off += THREE.MathUtils.clamp(targetOff - c.off, -1.8 * dt, 1.8 * dt);
        c.s += c.speed * dt;
        if (!c.decided && c.e.len - c.s < 22) this.decide(c);
        if (c.decided && c.next && c.s >= c.e.len - 9) this.startTurn(c);
        else this.pose(c);
      }
      const m = c.model;
      m.root.position.set(c.x, c.y, c.z);
      m.root.rotation.set(c.pitch, c.yaw, 0);
      const cam = camera.position;
      m.root.visible = (c.x - cam.x) ** 2 + (c.z - cam.z) ** 2 < this.view * this.view;
      if (m.root.visible) {
        m.spin(c.speed * dt, 0);
        m.setBrake(decel || braking > 0);
      }
    }
  }
}
