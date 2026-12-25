/** Computer-driven cars that follow a GPS route: race opponents and world-event targets. */
import * as THREE from "three";
import type { City } from "./city";
import type { Navigator } from "./nav";
import type { CarFactory, CarModel } from "./vehicles";
import type { BodyStyle } from "./types";

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

export class RailCar {
  model: CarModel;
  x = 0; y = 0; z = 0; yaw = 0; speed = 0; s = 0; vx = 0; vz = 0;
  bumpX = 0; bumpZ = 0;
  total = 0;
  done = false;
  private path: { x: number; z: number; s: number }[] = [];
  private lane: number;

  constructor(factory: CarFactory, private city: City, parent: THREE.Object3D, readonly name: string, body: BodyStyle, color: number, readonly top: number, lane = 1.75) {
    this.model = factory.build(body, color, { lod: true, beam: true, plate: name.toUpperCase().slice(0, 8) });
    this.model.root.rotation.order = "YXZ";
    this.lane = lane;
    parent.add(this.model.root);
  }

  /** Plans a route with the shared navigator and places the car at its start. */
  drive(nav: Navigator, from: { x: number; z: number; yaw: number }, to: { x: number; z: number }) {
    nav.clear();
    nav.update(1 / 60, from.x, from.z, from.yaw, 0, to, "", null);
    this.path = nav.route.map((p) => ({ x: p.x, z: p.z, s: p.s }));
    this.total = nav.total;
    this.s = 0;
    this.speed = 0;
    this.done = this.path.length < 2;
    this.place(0);
  }

  private point(s: number) {
    const r = this.path;
    let lo = 0, hi = r.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (r[m].s <= s) lo = m;
      else hi = m;
    }
    const a = r[lo], b = r[hi];
    const t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  private place(dt: number) {
    if (this.path.length < 2) return;
    const p = this.point(this.s);
    // smooth the heading through junctions
    const look = this.point(Math.min(this.total, this.s + 6)), back = this.point(Math.max(0, this.s - 3));
    const yaw = Math.hypot(look.x - back.x, look.z - back.z) > 1 ? Math.atan2(look.x - back.x, look.z - back.z) : p.yaw;
    this.yaw = dt ? this.yaw + wrap(yaw - this.yaw) * Math.min(1, dt * 9) : yaw;
    const k = Math.exp(-3 * dt);
    this.bumpX *= k;
    this.bumpZ *= k;
    const px = this.x, pz = this.z;
    this.x = p.x - Math.cos(this.yaw) * this.lane + this.bumpX;
    this.z = p.z + Math.sin(this.yaw) * this.lane + this.bumpZ;
    if (dt) {
      this.vx = (this.x - px) / dt;
      this.vz = (this.z - pz) / dt;
    }
    this.y = this.city.ground(this.x, this.z).y;
    const slope = this.city.ground(this.x + Math.sin(this.yaw) * 2, this.z + Math.cos(this.yaw) * 2).y - this.y;
    this.model.root.position.set(this.x, this.y, this.z);
    this.model.root.rotation.set(-Math.atan2(Math.max(-1, Math.min(1, slope)), 2), this.yaw, 0);
  }

  /** `pace` scales speed (used for gentle catch-up so races stay close). */
  update(dt: number, pace = 1) {
    if (this.path.length < 2) return;
    let want = this.done ? 0 : this.top * pace;
    // brake for the corners ahead, like a driver would
    const here = this.point(Math.min(this.total - 1, this.s + 2)).yaw;
    for (let d = 8; d <= 56 && this.s + d < this.total; d += 8) {
      const turn = Math.abs(wrap(this.point(this.s + d).yaw - here));
      if (turn > 0.45) {
        const corner = turn > 1.1 ? 11.5 : 18;
        want = Math.min(want, Math.sqrt(corner * corner + 2 * 14 * Math.max(0, d - 10)));
        break;
      }
    }
    this.speed += Math.max(-26 * dt, Math.min(9.5 * dt, want - this.speed));
    this.s = Math.min(this.total, this.s + this.speed * dt);
    if (this.s >= this.total - 0.5) this.done = true;
    this.place(dt);
    this.model.spin(this.speed * dt, 0);
    this.model.setBrake(want < this.speed - 2);
  }

  get remaining() {
    return Math.max(0, this.total - this.s);
  }

  dispose() {
    this.model.dispose();
  }
}
