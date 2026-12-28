import * as THREE from "three";
import { box, cyl, merge, paint } from "./geo";

export type PropKind =
  | "lamp" | "cone" | "bin" | "bench" | "hydrant" | "newsbox"
  | "umbrella" | "barrier" | "cart" | "fence" | "crate" | "billboard" | "gate";

interface Def { geo: THREE.BufferGeometry; radius: number; keep: number; topple: boolean; minSpeed?: number }

export interface PropItem {
  kind: PropKind; idx: number;
  hx: number; hy: number; hz: number; rot: number;
  x: number; y: number; z: number;
  state: number; // 0 standing, 1 flying, 2 toppling, 3 down
  vx: number; vy: number; vz: number;
  spin: THREE.Vector3; q: THREE.Quaternion; axis: THREE.Vector3;
  tip: number; tipSpeed: number; rest: number;
}

const UP = new THREE.Vector3(0, 1, 0);
const CELL = 16;
const cellKey = (x: number, z: number) => (Math.floor(x / CELL) + 512) * 1024 + Math.floor(z / CELL) + 512;

function umbrellaGeo() {
  const cone = new THREE.ConeGeometry(1.35, 0.55, 12, 1, true).toNonIndexed();
  const pos = cone.attributes.position;
  const colors = new Float32Array(pos.count * 3);
  const a = new THREE.Color(0xe8433f), b = new THREE.Color(0xf6f2e8);
  for (let i = 0; i < pos.count; i += 3) {
    const cx = (pos.getX(i) + pos.getX(i + 1) + pos.getX(i + 2)) / 3;
    const cz = (pos.getZ(i) + pos.getZ(i + 1) + pos.getZ(i + 2)) / 3;
    const sector = Math.floor(((Math.atan2(cz, cx) + Math.PI) / (Math.PI * 2)) * 12);
    const c = sector % 2 ? a : b;
    for (let k = 0; k < 3; k++) c.toArray(colors, (i + k) * 3);
  }
  cone.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  cone.translate(0, 2.35, 0);
  const under = paint(new THREE.ConeGeometry(1.3, 0.5, 12, 1, true), 0x8a2a28);
  under.scale(-1, 1, 1);
  under.translate(0, 2.32, 0);
  return merge([cone, under, paint(cyl(0.03, 0.03, 2.4, 6, 0, 1.2, 0), 0xc8ccd2), paint(cyl(0.45, 0.45, 0.05, 14, 0, 0.78, 0), 0xf1efe8)]);
}

function makeDefs(): Record<PropKind, Def> {
  const wood = 0x8a5a35, dark = 0x2c2f35;
  return {
    lamp: {
      radius: 0.3, keep: 0.86, topple: true,
      geo: merge([
        paint(cyl(0.22, 0.28, 0.18, 12, 0, 0.09, 0), dark),
        paint(cyl(0.12, 0.19, 0.42, 10, 0, 0.34, 0), 0x454952),
        paint(cyl(0.07, 0.12, 5.75, 10, 0, 3.28, 0), 0x454952),
        paint(cyl(0.09, 0.07, 0.52, 8, 0, 6.08, 0), 0x454952),
        paint(box(1.75, 0.09, 0.09, 0.87, 6.38, 0), 0x454952),
        paint(box(0.72, 0.07, 0.12, 0.92, 6.08, 0, 0, 0, -0.58), 0x454952),
        paint(box(0.62, 0.17, 0.34, 1.75, 6.33, 0), dark),
        paint(box(0.68, 0.055, 0.38, 1.75, 6.22, 0), 0x171b20),
        paint(box(0.48, 0.025, 0.25, 1.75, 6.19, 0), 0xffe0a0),
        ...[-1, 1].map((s) => paint(cyl(0.035, 0.035, 0.04, 6, s * 0.16, 0.2, 0), 0x9aa2a8)),
      ]),
    },
    cone: {
      radius: 0.3, keep: 0.99, topple: false,
      geo: merge([
        paint(cyl(0.04, 0.22, 0.72, 12, 0, 0.41, 0), 0xff6a13),
        paint(cyl(0.11, 0.14, 0.13, 12, 0, 0.43, 0), 0xf2f2f2),
        paint(box(0.48, 0.05, 0.48, 0, 0.025, 0), 0x202020),
      ]),
    },
    bin: {
      radius: 0.36, keep: 0.95, topple: false,
      geo: merge([
        paint(cyl(0.32, 0.27, 0.95, 12, 0, 0.48, 0), 0x2f5d46),
        paint(cyl(0.35, 0.35, 0.1, 12, 0, 1.0, 0), 0x1d3b2c),
        paint(cyl(0.325, 0.325, 0.06, 12, 0, 0.72, 0), 0x9a9da1),
      ]),
    },
    bench: {
      radius: 0.75, keep: 0.93, topple: false,
      geo: merge([
        ...[-0.17, 0, 0.17].map((z) => paint(box(1.8, 0.05, 0.14, 0, 0.46, z), wood)),
        paint(box(1.8, 0.14, 0.05, 0, 0.7, -0.27), wood),
        paint(box(1.8, 0.14, 0.05, 0, 0.9, -0.29), wood),
        paint(box(0.07, 0.46, 0.46, -0.75, 0.23, 0), dark),
        paint(box(0.07, 0.46, 0.46, 0.75, 0.23, 0), dark),
        paint(box(0.07, 0.5, 0.06, -0.75, 0.72, -0.27), dark),
        paint(box(0.07, 0.5, 0.06, 0.75, 0.72, -0.27), dark),
      ]),
    },
    hydrant: {
      radius: 0.24, keep: 0.9, topple: false,
      geo: merge([
        paint(cyl(0.14, 0.17, 0.62, 10, 0, 0.33, 0), 0xd62f26),
        paint(new THREE.SphereGeometry(0.15, 10, 6).translate(0, 0.66, 0), 0xd62f26),
        paint(cyl(0.065, 0.065, 0.46, 8, 0, 0.45, 0, 0, 0, Math.PI / 2), 0xf2c230),
        paint(cyl(0.2, 0.2, 0.08, 10, 0, 0.04, 0), 0x8f1d18),
      ]),
    },
    newsbox: {
      radius: 0.36, keep: 0.96, topple: false,
      geo: merge([
        paint(box(0.55, 1.0, 0.45, 0, 0.55, 0), 0x1c5fb8),
        paint(box(0.42, 0.34, 0.02, 0, 0.78, 0.23), 0x0e1a2a),
        paint(box(0.44, 0.1, 0.04, 0, 0.5, 0.23), 0xe8e8e8),
      ]),
    },
    umbrella: { radius: 0.45, keep: 0.97, topple: false, geo: umbrellaGeo() },
    barrier: {
      radius: 0.85, keep: 0.93, topple: false,
      geo: merge([
        paint(box(0.62, 0.62, 0.24, -0.62, 0.52, 0), 0xff6a13),
        paint(box(0.62, 0.62, 0.24, 0, 0.52, 0), 0xf4f4f4),
        paint(box(0.62, 0.62, 0.24, 0.62, 0.52, 0), 0xff6a13),
        paint(box(0.12, 0.22, 0.55, -0.7, 0.11, 0), 0x222222),
        paint(box(0.12, 0.22, 0.55, 0.7, 0.11, 0), 0x222222),
      ]),
    },
    cart: {
      radius: 1.0, keep: 0.86, topple: false,
      geo: merge([
        paint(box(1.7, 0.8, 0.95, 0, 0.86, 0), 0xd93a32),
        paint(box(1.8, 0.07, 1.05, 0, 1.3, 0), 0xc9ccd0),
        paint(box(0.06, 1.0, 0.06, -0.8, 1.8, 0), 0xc9ccd0),
        paint(box(0.06, 1.0, 0.06, 0.8, 1.8, 0), 0xc9ccd0),
        paint(box(2.0, 0.09, 1.25, 0, 2.32, 0), 0xf5c542),
        paint(box(2.02, 0.14, 0.04, 0, 2.22, 0.63), 0xf4f4f4),
        paint(cyl(0.34, 0.34, 0.09, 14, -0.45, 0.34, 0.52, 0, Math.PI / 2), 0x1a1a1a),
        paint(cyl(0.34, 0.34, 0.09, 14, -0.45, 0.34, -0.52, 0, Math.PI / 2), 0x1a1a1a),
        paint(box(0.1, 0.45, 0.6, 0.7, 0.23, 0), 0x222222),
      ]),
    },
    fence: {
      radius: 0.85, keep: 0.97, topple: false,
      geo: merge([
        paint(box(2, 0.08, 0.05, 0, 0.35, 0), 0xeeeae0),
        paint(box(2, 0.08, 0.05, 0, 0.72, 0), 0xeeeae0),
        ...Array.from({ length: 9 }, (_, i) => paint(box(0.11, 0.92, 0.04, -0.94 + i * 0.235, 0.47, 0.03), 0xf7f4ec)),
      ]),
    },
    billboard: {
      radius: 2.3, keep: 0.9, topple: false,
      geo: merge([
        paint(box(0.2, 3.4, 0.2, -1.7, 1.7, 0), 0x3a3d45),
        paint(box(0.2, 3.4, 0.2, 1.7, 1.7, 0), 0x3a3d45),
        paint(box(4.6, 2.3, 0.18, 0, 3.5, 0), 0xff2d6f),
        paint(box(4.6, 0.46, 0.2, 0, 2.72, 0), 0x1b1d2a),
        paint(box(2.6, 0.34, 0.22, -0.8, 3.98, 0), 0xffffff),
        paint(box(1.4, 0.34, 0.22, 1.4, 3.98, 0), 0xffd23f),
        paint(box(1.1, 0.9, 0.22, -1.7, 3.3, 0), 0x2ee6d6),
        paint(box(4.8, 0.12, 0.26, 0, 4.72, 0), 0x2c2f38),
      ]),
    },
    gate: {
      radius: 3.1, keep: 0.9, topple: false, minSpeed: 13,
      geo: merge([
        paint(box(0.3, 2.7, 0.3, -3, 1.35, 0), 0x2c2f38),
        paint(box(0.3, 2.7, 0.3, 3, 1.35, 0), 0x2c2f38),
        paint(box(6.2, 0.55, 0.22, 0, 2.2, 0), 0xffc21a),
        ...[-2.4, -0.8, 0.8, 2.4].map((x) => paint(box(0.8, 0.56, 0.24, x, 2.2, 0, 0, 0, 0.5), 0x15161a)),
        paint(box(6.0, 0.9, 0.12, 0, 0.9, 0), 0xe5e7ea),
        paint(box(5.6, 0.14, 0.14, 0, 0.9, 0.04), 0xd62f26),
      ]),
    },
    crate: {
      radius: 0.5, keep: 0.95, topple: false,
      geo: merge([
        paint(box(0.8, 0.8, 0.8, 0, 0.4, 0), 0xa8763e),
        paint(box(0.84, 0.1, 0.84, 0, 0.08, 0), 0x6f4a24),
        paint(box(0.84, 0.1, 0.84, 0, 0.72, 0), 0x6f4a24),
      ]),
    },
  };
}

export class Breakables {
  private defs = makeDefs();
  private items: PropItem[] = [];
  private byKind = new Map<PropKind, PropItem[]>();
  private grid = new Map<number, PropItem[]>();
  private meshes = new Map<PropKind, THREE.InstancedMesh>();
  private glow: THREE.InstancedMesh | null = null;
  private pools: THREE.InstancedMesh | null = null;
  private moving = new Set<PropItem>();
  private down = new Set<PropItem>();
  private glowMat = new THREE.MeshBasicMaterial({ color: 0xffd9a0, toneMapped: false });
  private poolMat: THREE.MeshBasicMaterial | null = null;
  private m = new THREE.Matrix4();
  private v = new THREE.Vector3();
  private s = new THREE.Vector3(1, 1, 1);
  private tq = new THREE.Quaternion();

  add(kind: PropKind, x: number, z: number, rot = 0, y = 0.14) {
    let list = this.byKind.get(kind);
    if (!list) this.byKind.set(kind, (list = []));
    const it: PropItem = {
      kind, idx: list.length, hx: x, hy: y, hz: z, rot, x, y, z, state: 0, vx: 0, vy: 0, vz: 0,
      spin: new THREE.Vector3(), q: new THREE.Quaternion().setFromAxisAngle(UP, rot),
      axis: new THREE.Vector3(1, 0, 0), tip: 0, tipSpeed: 0, rest: 0,
    };
    list.push(it);
    this.items.push(it);
    const k = cellKey(x, z);
    let cell = this.grid.get(k);
    if (!cell) this.grid.set(k, (cell = []));
    cell.push(it);
  }

  build(parent: THREE.Object3D, poolTex: THREE.Texture) {
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.65, metalness: 0.15 });
    for (const [kind, list] of this.byKind) {
      const im = new THREE.InstancedMesh(this.defs[kind].geo, mat, list.length);
      im.castShadow = true;
      im.receiveShadow = true;
      im.frustumCulled = false;
      this.meshes.set(kind, im);
      parent.add(im);
    }
    const lamps = this.byKind.get("lamp")?.length ?? 0;
    if (lamps) {
      this.glow = new THREE.InstancedMesh(box(0.46, 0.06, 0.24, 1.75, 6.22, 0), this.glowMat, lamps);
      this.glow.frustumCulled = false;
      this.poolMat = new THREE.MeshBasicMaterial({
        map: poolTex, color: 0xffa54a, transparent: true, opacity: 0.3,
        blending: THREE.AdditiveBlending, depthWrite: false, polygonOffset: true, polygonOffsetFactor: -2,
      });
      this.pools = new THREE.InstancedMesh(new THREE.PlaneGeometry(13, 13).rotateX(-Math.PI / 2), this.poolMat, lamps);
      this.pools.frustumCulled = false;
      this.pools.renderOrder = 2;
      parent.add(this.glow, this.pools);
    }
    for (const it of this.items) this.write(it);
  }

  private write(it: PropItem) {
    const im = this.meshes.get(it.kind);
    if (!im) return;
    this.m.compose(this.v.set(it.x, it.y, it.z), it.q, this.s);
    im.setMatrixAt(it.idx, this.m);
    im.instanceMatrix.needsUpdate = true;
    if (it.kind === "lamp" && this.glow && this.pools) {
      this.glow.setMatrixAt(it.idx, this.m);
      this.glow.instanceMatrix.needsUpdate = true;
      const on = it.state === 0;
      this.m.makeTranslation(it.hx + Math.cos(it.rot) * 1.75, 0.175, it.hz - Math.sin(it.rot) * 1.75);
      if (!on) this.m.scale(this.v.set(0, 0, 0));
      this.pools.setMatrixAt(it.idx, this.m);
      this.pools.instanceMatrix.needsUpdate = true;
    }
  }

  setNight(n: number) {
    if (this.glow) this.glow.visible = n > 0.05;
    this.glowMat.color.set(0xffd9a0).multiplyScalar(0.2 + n * 1.8);
    if (this.poolMat) {
      this.poolMat.opacity = n * 0.34;
      if (this.pools) this.pools.visible = n > 0.05;
    }
  }

  /** Smash anything standing within reach of a moving vehicle. Returns what was hit. */
  hit(x: number, z: number, r: number, vx: number, vz: number) {
    const out: { item: PropItem; keep: number }[] = [];
    const speed = Math.hypot(vx, vz);
    for (let i = -1; i <= 1; i++) {
      for (let j = -1; j <= 1; j++) {
        const cell = this.grid.get(cellKey(x + i * CELL, z + j * CELL));
        if (!cell) continue;
        for (const it of cell) {
          if (it.state !== 0) continue;
          const def = this.defs[it.kind];
          if (Math.hypot(it.hx - x, it.hz - z) > r + def.radius) continue;
          if (def.minSpeed && speed < def.minSpeed) continue;
          const dx = speed > 0.1 ? vx / speed : 1, dz = speed > 0.1 ? vz / speed : 0;
          if (def.topple) {
            it.state = 2;
            it.axis.set(dz, 0, -dx).normalize();
            it.tip = 0;
            it.tipSpeed = 1 + speed * 0.1;
          } else {
            it.state = 1;
            it.vx = vx * 0.85 + (Math.random() - 0.5) * 6;
            it.vz = vz * 0.85 + (Math.random() - 0.5) * 6;
            it.vy = 3 + speed * 0.14 + Math.random() * 2;
            it.spin.set((Math.random() - 0.5) * 12, (Math.random() - 0.5) * 8, (Math.random() - 0.5) * 12);
          }
          this.moving.add(it);
          this.write(it);
          out.push({ item: it, keep: def.keep });
        }
      }
    }
    return out;
  }

  update(dt: number, fx: number, fz: number) {
    for (const it of this.moving) {
      if (it.state === 1) {
        it.vy -= 22 * dt;
        it.x += it.vx * dt;
        it.y += it.vy * dt;
        it.z += it.vz * dt;
        const len = it.spin.length();
        if (len > 0.01) it.q.premultiply(this.tq.setFromAxisAngle(this.v.copy(it.spin).divideScalar(len), len * dt));
        if (it.y < 0.25) {
          it.y = 0.25;
          it.vy *= -0.32;
          it.vx *= 0.6;
          it.vz *= 0.6;
          it.spin.multiplyScalar(0.55);
          if (Math.abs(it.vy) < 1.2 && Math.hypot(it.vx, it.vz) < 1.2) {
            it.state = 3;
            it.rest = 0;
          }
        }
      } else if (it.state === 2) {
        it.tipSpeed += 7 * Math.sin(it.tip + 0.12) * dt;
        it.tip += it.tipSpeed * dt;
        if (it.tip >= 1.5) {
          it.tip = 1.5;
          it.state = 3;
          it.rest = 0;
        }
        it.q.setFromAxisAngle(it.axis, it.tip).multiply(this.tq.setFromAxisAngle(UP, it.rot));
      }
      this.write(it);
      if (it.state === 3) {
        this.moving.delete(it);
        this.down.add(it);
      }
    }
    for (const it of this.down) {
      it.rest += dt;
      if (it.rest > 25 && Math.hypot(it.hx - fx, it.hz - fz) > 110) this.restore(it);
    }
  }

  private restore(it: PropItem) {
    it.state = 0;
    it.x = it.hx;
    it.y = it.hy;
    it.z = it.hz;
    it.q.setFromAxisAngle(UP, it.rot);
    this.down.delete(it);
    this.moving.delete(it);
    this.write(it);
  }

  reset() {
    for (const it of [...this.moving, ...this.down]) this.restore(it);
  }

  /** Nearest standing lamp heads — used to place real lights around the player. */
  nearestLamps(x: number, z: number, n: number) {
    const lamps = this.byKind.get("lamp") ?? [];
    const best: { d: number; x: number; z: number }[] = [];
    for (const it of lamps) {
      if (it.state !== 0) continue;
      const hx = it.hx + Math.cos(it.rot) * 1.75, hz = it.hz - Math.sin(it.rot) * 1.75;
      const d = (hx - x) ** 2 + (hz - z) ** 2;
      if (best.length < n) best.push({ d, x: hx, z: hz });
      else if (d < best[n - 1].d) best[n - 1] = { d, x: hx, z: hz };
      else continue;
      best.sort((a, b) => a.d - b.d);
    }
    return best;
  }
}
