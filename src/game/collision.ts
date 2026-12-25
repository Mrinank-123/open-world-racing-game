export interface Box { minX: number; maxX: number; minZ: number; maxZ: number; h: number }
export interface Circle { x: number; z: number; r: number }
export interface Hit { nx: number; nz: number; pen: number }

const CELL = 32;
const key = (i: number, j: number) => (i + 512) * 1024 + (j + 512);
const clamp = (v: number, a: number, b: number) => (v < a ? a : v > b ? b : v);

export class ColliderGrid {
  enabled = true;
  /** terrain height, so hills block sight lines */
  height: ((x: number, z: number) => number) | null = null;
  private boxes = new Map<number, Box[]>();
  private circles = new Map<number, Circle[]>();
  private dyn = new Map<number, Circle[]>();

  private insert<T>(map: Map<number, T[]>, item: T, minX: number, maxX: number, minZ: number, maxZ: number) {
    for (let i = Math.floor(minX / CELL); i <= Math.floor(maxX / CELL); i++) {
      for (let j = Math.floor(minZ / CELL); j <= Math.floor(maxZ / CELL); j++) {
        const k = key(i, j);
        let list = map.get(k);
        if (!list) map.set(k, (list = []));
        list.push(item);
      }
    }
  }

  addBox(b: Box) {
    this.insert(this.boxes, b, b.minX, b.maxX, b.minZ, b.maxZ);
  }
  addRect(x: number, z: number, w: number, d: number, h = 10) {
    this.addBox({ minX: x - w / 2, maxX: x + w / 2, minZ: z - d / 2, maxZ: z + d / 2, h });
  }
  /** Temporary obstacles (race barriers). Replaces any previous set; pass [] to clear. */
  setDynamic(list: Circle[]) {
    this.dyn.clear();
    for (const c of list) this.insert(this.dyn, c, c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r);
  }
  addCircle(c: Circle) {
    this.insert(this.circles, c, c.x - c.r, c.x + c.r, c.z - c.r, c.z + c.r);
  }

  /** Deepest penetration of a circle against the static world. */
  hit(x: number, z: number, r: number, out: Hit): boolean {
    if (!this.enabled) return false;
    let best = 0;
    for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
      for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
        const k = key(i, j);
        const boxes = this.boxes.get(k);
        if (boxes) {
          for (const b of boxes) {
            const dx = x - clamp(x, b.minX, b.maxX);
            const dz = z - clamp(z, b.minZ, b.maxZ);
            const d2 = dx * dx + dz * dz;
            if (d2 >= r * r) continue;
            let pen: number, nx: number, nz: number;
            if (d2 > 1e-6) {
              const d = Math.sqrt(d2);
              pen = r - d;
              nx = dx / d;
              nz = dz / d;
            } else {
              const l = x - b.minX, rr = b.maxX - x, t = z - b.minZ, bb = b.maxZ - z;
              const m = Math.min(l, rr, t, bb);
              pen = m + r;
              nx = m === l ? -1 : m === rr ? 1 : 0;
              nz = nx !== 0 ? 0 : m === t ? -1 : 1;
            }
            if (pen > best) {
              best = pen;
              out.nx = nx;
              out.nz = nz;
              out.pen = pen;
            }
          }
        }
        const circles = this.circles.get(k);
        if (circles) {
          for (const c of circles) {
            const dx = x - c.x, dz = z - c.z;
            const d = Math.hypot(dx, dz);
            const pen = r + c.r - d;
            if (pen > best && d > 1e-4) {
              best = pen;
              out.nx = dx / d;
              out.nz = dz / d;
              out.pen = pen;
            }
          }
        }
      }
    }
    if (this.dyn.size) {
      for (let i = Math.floor((x - r) / CELL); i <= Math.floor((x + r) / CELL); i++) {
        for (let j = Math.floor((z - r) / CELL); j <= Math.floor((z + r) / CELL); j++) {
          const list = this.dyn.get(key(i, j));
          if (!list) continue;
          for (const c of list) {
            const dx = x - c.x, dz = z - c.z;
            const d = Math.hypot(dx, dz);
            const pen = r + c.r - d;
            if (pen > best && d > 1e-4) {
              best = pen;
              out.nx = dx / d;
              out.nz = dz / d;
              out.pen = pen;
            }
          }
        }
      }
    }
    return best > 0;
  }

  private insideTall(x: number, y: number, z: number, pad = 0) {
    const list = this.boxes.get(key(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return false;
    for (const b of list) {
      if (b.h > 3 && y < b.h && x > b.minX - pad && x < b.maxX + pad && z > b.minZ - pad && z < b.maxZ + pad) return true;
    }
    return false;
  }

  lineOfSight(ax: number, az: number, bx: number, bz: number) {
    const dx = bx - ax, dz = bz - az;
    const steps = Math.ceil(Math.hypot(dx, dz) / 2.5);
    const ha = this.height?.(ax, az) ?? 0, hb = this.height?.(bx, bz) ?? 0;
    for (let s = 1; s < steps; s++) {
      const t = s / steps;
      if (this.height && this.height(ax + dx * t, az + dz * t) > ha + (hb - ha) * t + 2.5) return false;
      if (this.insideTall(ax + dx * t, 1, az + dz * t)) return false;
    }
    return true;
  }

  /** Fraction (0..1] of the segment that is free of buildings — keeps the camera outside walls. */
  clipCamera(ax: number, ay: number, az: number, bx: number, by: number, bz: number) {
    const steps = 28;
    for (let s = 1; s <= steps; s++) {
      const t = s / steps;
      if (this.insideTall(ax + (bx - ax) * t, ay + (by - ay) * t, az + (bz - az) * t, 0.7)) {
        return Math.max(0.14, (s - 1) / steps);
      }
    }
    return 1;
  }
}

/** Two-circle vehicle vs vehicle test. Normal points from B to A. */
export function vehicleContact(
  ax: number, az: number, ayaw: number,
  bx: number, bz: number, byaw: number,
  out: Hit, r = 1.05, off = 1.25,
) {
  if (Math.abs(ax - bx) > 7 || Math.abs(az - bz) > 7) return false;
  let best = 0;
  const afx = Math.sin(ayaw) * off, afz = Math.cos(ayaw) * off;
  const bfx = Math.sin(byaw) * off, bfz = Math.cos(byaw) * off;
  for (const i of [-1, 1]) {
    for (const j of [-1, 1]) {
      const dx = ax + afx * i - (bx + bfx * j);
      const dz = az + afz * i - (bz + bfz * j);
      const d = Math.hypot(dx, dz);
      const pen = r * 2 - d;
      if (pen > best && d > 1e-4) {
        best = pen;
        out.nx = dx / d;
        out.nz = dz / d;
        out.pen = pen;
      }
    }
  }
  return best > 0;
}
