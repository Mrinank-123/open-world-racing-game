import * as THREE from "three";
import { toCreasedNormals } from "three/examples/jsm/utils/BufferGeometryUtils.js";
import { MeshData, at, box, cyl, merge, paint, Batcher } from "./geo";
import { blobShadowTex, canvas2d, canvasTex, glowTex, plateTex, policeDecal, radialTex, tireTex } from "./textures";
import { defaultAppearance, normalizeAppearanceForBody } from "./garage";
import type { BodyModId, BodyStyle, CarAppearance, CarSpec, DecalId, PaintFinish, WheelFinish } from "./types";
import { disposeResources, materialTextures } from "./resources";

export { RIM_STYLES } from "./garage";

export const CARS: CarSpec[] = [
  // ---------------------------------------------------------- Street & starter
  { id: "vesper", name: "Vesper S6", tagline: "Balanced all-rounder", body: "coupe", cls: "street", topSpeed: 62, accel: 24, handling: 1.05, nitro: 0.9, brake: 1.0, mass: 1.0, grip: 1.0, drift: 1.0, color: "#c3102f", price: 0, level: 1 },
  { id: "kestrel", name: "Kestrel RS", tagline: "Grippy, darts into corners", body: "hatch", cls: "street", topSpeed: 57, accel: 26, handling: 1.25, nitro: 0.8, brake: 1.1, mass: 0.85, grip: 1.14, drift: 0.85, color: "#0b6fe0", price: 5500, level: 2 },
  { id: "cobalt", name: "Cobalt S", tagline: "Frugal hatch, friendly limits", body: "hatch", cls: "street", drive: "fwd", topSpeed: 56, accel: 25, handling: 1.18, nitro: 0.8, brake: 1.05, mass: 0.88, grip: 1.1, drift: 0.8, color: "#2a9d8f", price: 7500, level: 2 },
  { id: "driftline", name: "Driftline 240", tagline: "Tail-happy starter drift coupe", body: "coupe", cls: "street", drive: "rwd", topSpeed: 60, accel: 27, handling: 1.12, nitro: 0.9, brake: 1.0, mass: 0.95, grip: 0.98, drift: 1.45, color: "#e36414", price: 11500, level: 3 },
  // ---------------------------------------------------------- Muscle
  { id: "brutus", name: "Brutus V8", tagline: "Loose tail, born to drift", body: "muscle", cls: "muscle", topSpeed: 68, accel: 29, handling: 1.0, nitro: 1.1, brake: 0.9, mass: 1.25, grip: 0.9, drift: 1.35, color: "#f0a400", price: 9000, level: 4, unlockEvents: ["downtown-drift"] },
  { id: "copperhead", name: "Copperhead V8", tagline: "Big torque, bigger attitude", body: "muscle", cls: "muscle", drive: "rwd", topSpeed: 70, accel: 30, handling: 0.98, nitro: 1.05, brake: 0.92, mass: 1.22, grip: 0.92, drift: 1.38, color: "#b7410e", price: 19000, level: 5 },
  { id: "thunderline", name: "Thunderline GT500", tagline: "Long hood, longer burnouts", body: "muscle", cls: "muscle", drive: "rwd", topSpeed: 74, accel: 32, handling: 1.0, nitro: 1.15, brake: 0.95, mass: 1.28, grip: 0.94, drift: 1.3, color: "#37505c", price: 36000, level: 7 },
  { id: "outlaw", name: "Outlaw 440", tagline: "Untamed big-block bruiser", body: "muscle", cls: "muscle", drive: "rwd", topSpeed: 77, accel: 33, handling: 0.96, nitro: 1.2, brake: 0.9, mass: 1.3, grip: 0.9, drift: 1.42, color: "#191919", price: 54000, level: 8 },
  // ---------------------------------------------------------- Modern sports
  { id: "meridian", name: "Meridian R", tagline: "Composed, strong brakes", body: "sedan", cls: "sports", topSpeed: 64, accel: 25, handling: 1.12, nitro: 1.0, brake: 1.15, mass: 1.1, grip: 1.05, drift: 1.0, color: "#1e9e5a", price: 12000, level: 6, unlockRivals: ["vega"] },
  { id: "northwind", name: "Northwind S2000", tagline: "Featherweight roadster reflexes", body: "coupe", cls: "sports", drive: "rwd", topSpeed: 68, accel: 29, handling: 1.3, nitro: 0.95, brake: 1.1, mass: 0.82, grip: 1.12, drift: 1.15, color: "#e9c46a", price: 24000, level: 5 },
  { id: "solstice", name: "Solstice Cabrio", tagline: "Open-top momentum gambler", body: "coupe", cls: "sports", drive: "rwd", topSpeed: 69, accel: 30, handling: 1.26, nitro: 1.0, brake: 1.08, mass: 0.9, grip: 1.1, drift: 1.25, color: "#49b6ff", price: 28500, level: 6 },
  { id: "ackermann", name: "Ackermann M2", tagline: "Precision coupe, surgeon brakes", body: "coupe", cls: "sports", drive: "rwd", topSpeed: 72, accel: 31, handling: 1.22, nitro: 1.05, brake: 1.15, mass: 1.05, grip: 1.12, drift: 1.1, color: "#4a6fa5", price: 32000, level: 6 },
  { id: "kaiju", name: "Kaiju GT-A", tagline: "AWD hammer, launches like a catapult", body: "coupe", cls: "sports", drive: "awd", topSpeed: 73, accel: 33, handling: 1.1, nitro: 1.1, brake: 1.12, mass: 1.35, grip: 1.24, drift: 0.88, color: "#8d99ae", price: 49000, level: 7 },
  { id: "alpen", name: "Alpen C4S", tagline: "Rear-engine balance, alpine poise", body: "coupe", cls: "sports", drive: "awd", topSpeed: 74, accel: 32, handling: 1.28, nitro: 1.05, brake: 1.25, mass: 1.18, grip: 1.16, drift: 0.95, color: "#d00000", price: 61000, level: 8 },
  // ---------------------------------------------------------- High-performance
  { id: "halcyon", name: "Halcyon GT", tagline: "Fastest and very sharp", body: "super", cls: "highperf", topSpeed: 78, accel: 33, handling: 1.14, nitro: 1.2, brake: 1.1, mass: 0.95, grip: 1.18, drift: 0.9, color: "#e9edf3", price: 42000, level: 10, unlockRivals: ["sable"] },
  { id: "vantara", name: "Vantara RS", tagline: "Front-engine stormer, rear-drive purity", body: "super", cls: "highperf", drive: "rwd", topSpeed: 80, accel: 35, handling: 1.16, nitro: 1.15, brake: 1.12, mass: 1.0, grip: 1.14, drift: 1.0, color: "#ff7b00", price: 92000, level: 9 },
  { id: "okami", name: "Okami GT", tagline: "All-weather completeness, wolf hunger", body: "coupe", cls: "highperf", drive: "awd", topSpeed: 81, accel: 36, handling: 1.12, nitro: 1.15, brake: 1.15, mass: 1.22, grip: 1.24, drift: 0.9, color: "#e0e1dd", price: 108000, level: 9 },
  { id: "ferrante", name: "Ferrante F8", tagline: "Mid-engine exotic, opera at 8,000 rpm", body: "exotic", cls: "highperf", drive: "rwd", topSpeed: 84, accel: 38, handling: 1.2, nitro: 1.2, brake: 1.18, mass: 0.98, grip: 1.13, drift: 1.05, color: "#d90429", price: 148000, level: 10 },
  // ---------------------------------------------------------- Supercars
  { id: "velozza", name: "Velozza Torro", tagline: "Wedge exotic, telepathic steering", body: "exotic", cls: "supercar", drive: "rwd", topSpeed: 87, accel: 39, handling: 1.15, nitro: 1.2, brake: 1.2, mass: 1.05, grip: 1.16, drift: 1.02, color: "#2ec4b6", price: 185000, level: 10 },
  { id: "aerion", name: "Aerion 770S", tagline: "Featherweight scalpel, carbon everywhere", body: "exotic", cls: "supercar", drive: "rwd", topSpeed: 88, accel: 40, handling: 1.3, nitro: 1.15, brake: 1.22, mass: 0.88, grip: 1.2, drift: 1.08, color: "#4361ee", price: 209000, level: 10 },
  { id: "taurino", name: "Taurino EVO", tagline: "AWD exotic bruiser, all-weather violence", body: "exotic", cls: "supercar", drive: "awd", topSpeed: 89, accel: 41, handling: 1.12, nitro: 1.25, brake: 1.18, mass: 1.18, grip: 1.26, drift: 0.92, color: "#f77f00", price: 235000, level: 10 },
  // ---------------------------------------------------------- Hypercars
  { id: "regalis", name: "Regalis Veyra", tagline: "1,500-horsepower grand tourer royalty", body: "hyper", cls: "hypercar", drive: "awd", topSpeed: 95, accel: 43, handling: 1.1, nitro: 1.3, brake: 1.2, mass: 1.25, grip: 1.28, drift: 0.85, color: "#14213d", price: 449000, level: 10, unlockRivals: ["aurelian-cross"] },
  { id: "apex", name: "Apex One", tagline: "Rear-drive hypercar, respect not required", body: "hyper", cls: "hypercar", drive: "rwd", topSpeed: 97, accel: 44, handling: 1.18, nitro: 1.35, brake: 1.15, mass: 1.1, grip: 1.18, drift: 1.12, color: "#0b0b0f", price: 549000, level: 10, unlockRivals: ["kingmaker"] },
  // ---------------------------------------------------------- Special prestige
  { id: "bastion", name: "Bastion X", tagline: "Heavy, planted, shoves cops", body: "suv", cls: "prestige", topSpeed: 58, accel: 23, handling: 1.0, nitro: 0.9, brake: 1.2, mass: 1.6, grip: 0.95, drift: 0.72, color: "#7a3fd1", price: 15000, level: 8, unlockRivals: ["atlas"] },
  { id: "banks", name: "Banks Sleeper", tagline: "Looks like tax season. Drives like trouble.", body: "sedan", cls: "prestige", drive: "awd", topSpeed: 75, accel: 34, handling: 1.02, nitro: 1.1, brake: 1.1, mass: 1.2, grip: 1.18, drift: 0.9, color: "#6c757d", price: 47000, level: 6 },
  { id: "fennec", name: "Fennec Rally", tagline: "Desert-fox rally hatch, summit weapon", body: "hatch", cls: "prestige", drive: "awd", topSpeed: 66, accel: 30, handling: 1.2, nitro: 0.95, brake: 1.15, mass: 1.05, grip: 1.26, drift: 1.08, color: "#ffd60a", price: 44000, level: 7, unlockEvents: ["climb"] },
  { id: "nightjar", name: "Nightjar S", tagline: "Shadow-spec GT, silent until it is not", body: "super", cls: "prestige", drive: "rwd", topSpeed: 82, accel: 37, handling: 1.18, nitro: 1.2, brake: 1.14, mass: 0.96, grip: 1.15, drift: 1.0, color: "#212529", price: 135000, level: 10, unlockRivals: ["sable"] },
  { id: "heritage", name: "Meridian Heritage", tagline: "1960s grand-tourer soul, modern brakes", body: "coupe", cls: "prestige", drive: "rwd", topSpeed: 79, accel: 34, handling: 1.24, nitro: 1.05, brake: 1.08, mass: 1.02, grip: 1.1, drift: 1.22, color: "#588157", price: 189000, level: 10, unlockEvents: ["kingmaker"] },
];

type Pt = [number, number];
interface Profile {
  top: Pt[]; // side outline [z, y] from tail to nose
  cabin: Pt[]; // glasshouse outline [z, y]
  yb: number; wf: number; wr: number; rad: number; width: number;
  headY: number; tailY: number; spoiler: "wing" | "roof" | "none"; cargo?: boolean;
}

const PROFILES: Record<BodyStyle, Profile> = {
  coupe: {
    top: [[-2.28, 0.76], [-2.2, 0.95], [-2.0, 1.0], [-1.45, 1.0], [-1.0, 1.01], [0.9, 0.95], [1.65, 0.86], [2.1, 0.75], [2.3, 0.64]],
    cabin: [[-1.5, 0.98], [-0.74, 1.34], [-0.2, 1.42], [0.3, 1.36], [1.1, 0.94]],
    yb: 0.26, wf: 1.42, wr: -1.38, rad: 0.36, width: 1.98, headY: 0.66, tailY: 0.84, spoiler: "wing",
  },
  hatch: {
    top: [[-2.02, 0.82], [-1.96, 1.03], [-1.8, 1.07], [0.75, 1.03], [1.45, 0.92], [1.92, 0.76], [2.08, 0.62]],
    cabin: [[-1.93, 1.02], [-1.66, 1.45], [-0.6, 1.53], [0.3, 1.46], [1.08, 0.98]],
    yb: 0.27, wf: 1.28, wr: -1.24, rad: 0.35, width: 1.9, headY: 0.68, tailY: 0.9, spoiler: "roof",
  },
  muscle: {
    top: [[-2.42, 0.82], [-2.36, 1.03], [-2.2, 1.08], [-1.35, 1.05], [0.4, 1.06], [2.15, 0.99], [2.36, 0.9], [2.43, 0.74]],
    cabin: [[-1.5, 1.03], [-0.86, 1.42], [-0.25, 1.46], [0.12, 1.42], [0.7, 1.03]],
    yb: 0.29, wf: 1.55, wr: -1.48, rad: 0.39, width: 2.04, headY: 0.76, tailY: 0.88, spoiler: "none",
  },
  super: {
    top: [[-2.3, 0.74], [-2.22, 0.95], [-2.0, 1.0], [-0.9, 0.98], [0.95, 0.9], [1.5, 0.86], [1.9, 0.72], [2.32, 0.52]],
    cabin: [[-1.18, 0.95], [-0.5, 1.19], [0.05, 1.23], [0.45, 1.16], [1.28, 0.83]],
    yb: 0.23, wf: 1.45, wr: -1.4, rad: 0.36, width: 2.08, headY: 0.54, tailY: 0.82, spoiler: "wing",
  },
  sedan: {
    top: [[-2.3, 0.8], [-2.23, 1.0], [-2.1, 1.04], [-1.45, 1.05], [0.95, 1.02], [1.75, 0.94], [2.2, 0.82], [2.34, 0.66]],
    cabin: [[-1.52, 1.02], [-1.0, 1.46], [-0.35, 1.52], [0.25, 1.47], [1.05, 1.0]],
    yb: 0.28, wf: 1.45, wr: -1.42, rad: 0.36, width: 1.92, headY: 0.7, tailY: 0.86, spoiler: "none",
  },
  suv: {
    top: [[-2.28, 1.02], [-2.23, 1.21], [-2.1, 1.24], [1.0, 1.23], [1.85, 1.13], [2.24, 0.99], [2.33, 0.8]],
    cabin: [[-2.18, 1.2], [-2.05, 1.8], [-0.9, 1.9], [0.45, 1.83], [1.24, 1.2]],
    yb: 0.36, wf: 1.46, wr: -1.4, rad: 0.41, width: 2.04, headY: 0.88, tailY: 1.02, spoiler: "none",
  },
  van: {
    top: [[-2.4, 1.14], [-2.34, 1.22], [1.55, 1.22], [2.2, 1.05], [2.34, 0.82]],
    cabin: [[0.64, 1.2], [0.68, 2.04], [0.95, 2.08], [1.25, 2.0], [1.9, 1.16]],
    yb: 0.36, wf: 1.5, wr: -1.5, rad: 0.4, width: 2.04, headY: 0.86, tailY: 0.98, spoiler: "none", cargo: true,
  },
  exotic: {
    // Mid-engine wedge: long tail deck, cab-forward glasshouse, low nose.
    top: [[-2.25, 0.78], [-2.2, 0.98], [-1.6, 1.0], [-0.8, 0.94], [0.9, 0.88], [1.7, 0.76], [2.15, 0.6], [2.3, 0.5]],
    cabin: [[-1.3, 0.95], [-0.75, 1.22], [-0.15, 1.27], [0.35, 1.2], [1.15, 0.85]],
    yb: 0.22, wf: 1.45, wr: -1.42, rad: 0.36, width: 2.12, headY: 0.5, tailY: 0.84, spoiler: "wing",
  },
  hyper: {
    // Long-tail hypercar: extreme width, big tail wing line, deep diffuser zone.
    top: [[-2.35, 0.8], [-2.3, 1.05], [-1.9, 1.06], [-1.0, 0.98], [0.8, 0.92], [1.8, 0.78], [2.25, 0.62], [2.4, 0.52]],
    cabin: [[-1.05, 0.95], [-0.55, 1.2], [0.0, 1.24], [0.4, 1.17], [1.25, 0.85]],
    yb: 0.2, wf: 1.5, wr: -1.46, rad: 0.37, width: 2.16, headY: 0.52, tailY: 0.9, spoiler: "wing",
  },
};

function interp(pts: Pt[], z: number) {
  if (z <= pts[0][0]) return pts[0][1];
  for (let i = 1; i < pts.length; i++) {
    if (z <= pts[i][0]) {
      const [z0, y0] = pts[i - 1], [z1, y1] = pts[i];
      return y0 + ((y1 - y0) * (z - z0)) / Math.max(1e-4, z1 - z0);
    }
  }
  return pts[pts.length - 1][1];
}

const ends = (p: Profile) => ({ zr: p.top[0][0], zf: p.top[p.top.length - 1][0] });

function halfWidth(p: Profile, z: number) {
  const { zr, zf } = ends(p);
  const L = Math.max(zf, -zr);
  const t = THREE.MathUtils.smoothstep(Math.abs(z), L * 0.48, L);
  return (p.width / 2) * (1 - t * t * 0.15);
}

/** 0 along the body, easing to 1 at the very tip — rounds off the bumpers. */
function tip(p: Profile, z: number) {
  const { zr, zf } = ends(p);
  const e = Math.max(0, 1 - Math.min(z - zr, zf - z) / 0.24);
  return 1 - Math.sqrt(Math.max(0, 1 - e * e));
}

interface Ring { z: number; half: Pt[] } // half section [x, y], bottom centre -> top centre

/** Skin a list of cross-sections into smooth geometry, split into material groups. */
function loft(rings: Ring[], groups: number, pick: (edge: number, z: number) => number) {
  const out = Array.from({ length: groups }, () => new MeshData());
  type P = [number, number, number];
  const uv = (p: P): [number, number] => [(p[0] + p[2]) * 0.75, p[2] * 0.55 + p[1] * 0.35];
  const n = rings[0].half.length;
  const full = (r: Ring) => {
    const pts: P[] = r.half.map(([x, y]) => [x, y, r.z]);
    for (let i = n - 2; i > 0; i--) pts.push([-r.half[i][0], r.half[i][1], r.z]);
    return pts;
  };
  let prev = full(rings[0]);
  for (let s = 1; s < rings.length; s++) {
    const cur = full(rings[s]);
    const zm = (rings[s].z + rings[s - 1].z) / 2;
    const m = prev.length;
    for (let k = 0; k < m; k++) {
      const k2 = (k + 1) % m;
      out[pick(k < n - 1 ? k : m - 1 - k, zm)].quad(
        prev[k], prev[k2], cur[k2], cur[k], uv(prev[k]), uv(prev[k2]), uv(cur[k2]), uv(cur[k]),
      );
    }
    prev = cur;
  }
  const cap = (r: Ring, front: boolean) => {
    const ring = full(r);
    const c: P = [0, (r.half[0][1] + r.half[n - 1][1]) / 2, r.z];
    const g = out[pick(-1, r.z)];
    for (let k = 0; k < ring.length; k++) {
      const a = ring[k], b = ring[(k + 1) % ring.length];
      if (front) g.tri(c, a, b, uv(c), uv(a), uv(b));
      else g.tri(c, b, a, uv(c), uv(b), uv(a));
    }
  };
  cap(rings[0], false);
  cap(rings[rings.length - 1], true);
  return out.map((g) => (g.pos.length ? toCreasedNormals(g.build(), Math.PI / 3.3) : new THREE.BufferGeometry()));
}

function samples(from: number, to: number, step: number, extra: number[]) {
  const all = [from, to, ...extra];
  for (let z = from + step; z < to; z += step) all.push(z);
  all.sort((a, b) => a - b);
  const out: number[] = [];
  for (const z of all) {
    if (z < from - 1e-4 || z > to + 1e-4) continue;
    if (!out.length || z - out[out.length - 1] > 0.014) out.push(z);
  }
  if (to - out[out.length - 1] > 1e-4) out[out.length - 1] = to;
  return out;
}

function bodyRings(p: Profile, lo: boolean, cuts: number[] = []): Ring[] {
  const { zr, zf } = ends(p);
  const R = p.rad + 0.075;
  const extra: number[] = [...p.top.map((t) => t[0]), ...cuts];
  for (const e of lo ? [0.04, 0.14] : [0.015, 0.05, 0.1, 0.17]) extra.push(zr + e, zf - e);
  const steps = lo ? 5 : 12;
  for (const w of [p.wf, p.wr]) for (let i = 0; i <= steps; i++) extra.push(w + Math.cos((i / steps) * Math.PI) * R * 0.999);
  return samples(zr, zf, lo ? 0.34 : 0.12, extra).map((z) => {
    const k = tip(p, z);
    const hw = halfWidth(p, z) * (1 - k * 0.16);
    const yt = interp(p.top, z) - k * 0.09;
    const yb = p.yb + k * 0.13;
    let arch = yb;
    for (const w of [p.wf, p.wr]) {
      const d = z - w;
      if (Math.abs(d) < R) arch = Math.max(arch, p.rad + Math.sqrt(R * R - d * d));
    }
    const sh = yt - 0.13;
    const a = Math.min(arch, sh - 0.05);
    const open = a > yb + 0.015;
    return {
      z,
      half: [
        [0, yb], [hw * 0.66, yb], [hw * 0.68, open ? a : yb + 0.002], [hw * 0.978, open ? a : yb + 0.085],
        [hw, a + (sh - a) * 0.46 + 0.02], [hw * 0.982, sh], [hw * 0.918, yt - 0.042], [hw * 0.74, yt - 0.004], [0, yt + 0.024],
      ],
    };
  });
}

const beltOf = (p: Profile) => Math.min(p.cabin[0][1], p.cabin[p.cabin.length - 1][1]);
const cabinWidthAt = (p: Profile, y: number, z: number) =>
  ((p.width * 0.86) / 2) * (1 - Math.max(0, y - beltOf(p)) * 0.33) * (halfWidth(p, z) / (p.width / 2));

const pillarZ = (p: Profile) => (p.cabin[1][0] + p.cabin[p.cabin.length - 2][0]) / 2 - 0.1;

function cabinRings(p: Profile, lo: boolean): Ring[] {
  const c = p.cabin;
  const zb = pillarZ(p);
  return samples(c[0][0], c[c.length - 1][0], lo ? 0.5 : 0.14, [...c.map((q) => q[0]), zb - 0.05, zb + 0.05]).map((z) => {
    const yt = interp(c, z);
    const base = Math.min(interp(p.top, z) - 0.035, yt - 0.012);
    const mid = (base + yt) / 2;
    return {
      z,
      half: [
        [0, base - 0.02], [cabinWidthAt(p, base, z), base], [cabinWidthAt(p, mid, z) * 1.012, mid],
        [cabinWidthAt(p, yt - 0.06, z), Math.max(base, yt - 0.052)], [cabinWidthAt(p, yt, z) * 0.82, yt - 0.006], [0, yt + 0.026],
      ],
    };
  });
}

function roofRings(p: Profile): Ring[] {
  const c = p.cabin;
  const from = c[1][0] - 0.03, to = c[c.length - 2][0] + 0.03;
  return samples(from, to, 0.2, c.map((q) => q[0])).map((z) => {
    const yt = interp(c, z);
    return {
      z,
      half: [[0, yt - 0.03], [cabinWidthAt(p, yt - 0.06, z) * 1.02, yt - 0.062], [cabinWidthAt(p, yt, z) * 0.88, yt + 0.008], [0, yt + 0.044]],
    };
  });
}

export interface StyleGeo {
  prof: Profile; paint: THREE.BufferGeometry; doors: THREE.BufferGeometry; glass: THREE.BufferGeometry;
  trim: THREE.BufferGeometry; chrome: THREE.BufferGeometry; head: THREE.BufferGeometry; tail: THREE.BufferGeometry; brake: THREE.BufferGeometry;
  front: number; rear: number; roofY: number; halfW: number; track: [number, number];
}

function buildStyle(style: BodyStyle, lo: boolean): StyleGeo {
  const p = PROFILES[style];
  const { zr, zf } = ends(p);
  const halfW = p.width / 2;
  const belt = beltOf(p);
  const roofY = Math.max(...p.cabin.map((q) => q[1]));
  const n = p.cabin.length;

  // nose / tail positions where the bodywork is tall enough to carry a lamp
  let nose = zf, butt = zr;
  while (nose > 1 && interp(p.top, nose) - tip(p, nose) * 0.09 < p.headY + 0.04) nose -= 0.01;
  while (butt < -1 && interp(p.top, butt) - tip(p, butt) * 0.09 < p.tailY + 0.04) butt += 0.01;

  // 0 = paint, 1 = door panels, 2 = black cladding and wheel wells, 3 = headlamps
  const lamps = [nose - 0.23, nose + 0.05];
  const [body, doors, cladding, headSkin] = loft(bodyRings(p, lo, lamps), 4, (edge, z) => {
    if (edge >= 0 && edge < 3) return 2;
    if (edge === 5 && z > lamps[0] && z < lamps[1]) return 3;
    return (edge === 3 || edge === 4) && z > -1.0 && z < 0.95 ? 1 : 0;
  });
  // windscreen and side windows; the painted A, B and C pillars follow the same skin
  const zb = pillarZ(p);
  const [glass, frames] = loft(cabinRings(p, lo), 2, (edge, z) => {
    if (edge === 3) return 1;
    const side = edge === 1 || edge === 2;
    return side && (z < p.cabin[1][0] - 0.04 || (style !== "van" && Math.abs(z - zb) < 0.05)) ? 1 : 0;
  });
  const paintList = [body, frames, headSkin, loft(roofRings(p), 1, () => 0)[0]];
  if (p.cargo) {
    const sec = (z: number, s: number): Ring => ({
      z, half: [[0, 1.14], [halfW * 0.95 * s, 1.15], [halfW * 0.975 * s, 1.9], [halfW * 0.9 * s, 2.13], [halfW * 0.55 * s, 2.21], [0, 2.22]],
    });
    paintList.push(loft([sec(zr + 0.02, 0.93), sec(zr + 0.12, 1), sec(0.58, 1), sec(0.7, 0.94)], 1, () => 0)[0]);
  }
  for (const s of [-1, 1]) {
    paintList.push(at(new THREE.SphereGeometry(0.1, 12, 8).scale(1.0, 0.58, 0.62), s * (halfW + 0.035), belt + 0.085, p.cabin[n - 1][0] - 0.24));
  }
  if (p.spoiler === "wing") {
    const deck = interp(p.top, zr + 0.35);
    paintList.push(box(p.width * 0.8, 0.032, 0.28, 0, deck + 0.16, zr + 0.3, 0, -0.1));
    for (const s of [-1, 1]) paintList.push(box(0.045, 0.18, 0.12, s * 0.54, deck + 0.075, zr + 0.34, 0, 0.2));
  } else if (p.spoiler === "roof") {
    paintList.push(box(p.width * 0.66, 0.045, 0.3, 0, p.cabin[1][1] + 0.035, p.cabin[1][0] - 0.12, 0, -0.08));
  }

  const noseW = halfWidth(p, zf) * 0.84;
  const trimList = [
    cladding,
    box(noseW * 1.75, 0.05, 0.24, 0, p.yb + 0.1, zf - 0.14),
    box(p.width * 0.64, 0.12, 0.2, 0, p.yb + 0.15, zr + 0.1),
    box(p.width * 0.52, 0.2, zf - zr - 0.9, 0, p.yb + 0.13, (zf + zr) / 2),
    box(noseW * 1.1, 0.085, 0.05, 0, p.yb + 0.22, zf - 0.008),
    box(noseW * 1.12, 0.18, 0.045, 0, p.headY - 0.12, zf - 0.018),
    box(p.width * 0.72, 0.07, 0.16, 0, p.yb + 0.08, zr - 0.02),
  ];
  for (const s of [-1, 1]) {
    trimList.push(box(0.24, 0.03, 0.07, s * (halfW - 0.11), belt + 0.06, p.cabin[n - 1][0] - 0.24));
    // Door handles, side rub strips and shut lines are geometry, not a decal
    // that disappears at chase-camera distance.
    for (const z of [-0.72, 0.58]) {
      const x = s * (halfWidth(p, z) + 0.012);
      trimList.push(box(0.018, 0.54, 0.025, x, belt - 0.24, z));
    }
    const x = s * (halfWidth(p, -0.05) + 0.012);
    trimList.push(box(0.018, 0.025, 1.3, x, belt - 0.51, -0.05));
  }
  trimList.push(box(p.width * 0.68, 0.018, 0.025, 0, interp(p.top, 0.78) + 0.032, 0.78));
  trimList.push(box(p.width * 0.68, 0.018, 0.025, 0, interp(p.top, zr + 0.58) + 0.032, zr + 0.58));

  const chromeList: THREE.BufferGeometry[] = [box(0.12, 0.03, 0.02, 0, p.tailY + 0.06, butt - 0.02)];
  if (!lo) {
    for (const s of [-1, 1]) {
      chromeList.push(cyl(0.062, 0.062, 0.14, 12, s * 0.45, p.yb + 0.17, zr + 0.065, 0, Math.PI / 2));
      chromeList.push(box(0.014, 0.028, 0.17, s * (halfW * 0.995 + 0.004), belt - 0.14, -0.28));
    }
    for (let k = -2; k <= 2; k++) chromeList.push(box(0.025, 0.12, 0.025, k * noseW * 0.18, p.headY - 0.12, zf - 0.045));
  }

  // Daytime running strips and a separate brake-light element keep the lamps
  // readable without making the whole tail glow in daylight.
  const lipY = interp(p.top, zf) - 0.135;
  const headList: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    headList.push(box(noseW * 0.28, 0.052, 0.045, s * noseW * 0.55, p.headY + 0.015, zf + 0.006, s * 0.12));
    headList.push(box(noseW * 0.25, 0.018, 0.05, s * noseW * 0.55, lipY, zf + 0.012, s * 0.12));
  }
  const tailW = halfWidth(p, zr) * 0.84;
  const barY = interp(p.top, zr) - 0.15;
  const tailList: THREE.BufferGeometry[] = [box(tailW * 1.7, 0.042, 0.05, 0, barY, zr + 0.004)];
  const brakeList: THREE.BufferGeometry[] = [];
  for (const s of [-1, 1]) {
    tailList.push(box(tailW * 0.5, 0.1, 0.06, s * tailW * 0.66, barY, zr + 0.01, -s * 0.08));
    brakeList.push(box(tailW * 0.36, 0.065, 0.065, s * tailW * 0.66, barY, zr - 0.018, -s * 0.08));
  }

  return {
    prof: p, paint: merge(paintList), doors, glass, trim: merge(trimList), chrome: merge(chromeList),
    head: merge(headList), tail: merge(tailList), brake: merge(brakeList), front: zf, rear: zr, roofY, halfW,
    track: [halfWidth(p, p.wf) * 0.86, halfWidth(p, p.wr) * 0.86],
  };
}

function wheelGeo(rad: number, lo: boolean, style = 0) {
  const seg = lo ? 14 : 30;
  const rr = rad * 0.66;
  const profile: Pt[] = lo
    ? [[rr, -0.11], [rad - 0.035, -0.128], [rad, -0.075], [rad, 0.075], [rad - 0.035, 0.128], [rr, 0.11]]
    : [[rr, -0.105], [rr + 0.03, -0.128], [rad - 0.04, -0.128], [rad - 0.008, -0.1], [rad, -0.062], [rad, 0.062], [rad - 0.008, 0.1], [rad - 0.04, 0.128], [rr + 0.03, 0.128], [rr, 0.105]];
  const tire = new THREE.LatheGeometry(profile.map(([r, y]) => new THREE.Vector2(r, y)), seg).rotateZ(Math.PI / 2);
  const tireParts: THREE.BufferGeometry[] = [tire];
  if (!lo) {
    // Tread and sidewall rings are cached with the wheel, so close-up detail
    // does not add per-frame objects or draw calls.
    for (let k = 0; k < 20; k++) {
      const a = (k / 20) * Math.PI * 2;
      tireParts.push(box(0.205, 0.035, 0.12, 0, Math.cos(a) * rad, Math.sin(a) * rad, 0, a));
    }
    for (const x of [-0.129, 0.129]) tireParts.push(new THREE.TorusGeometry(rad * 0.86, 0.012, 4, seg).rotateY(Math.PI / 2).translate(x, 0, 0));
  }
  const disc = cyl(rr * 0.82, rr * 0.82, 0.04, seg, 0, 0, 0, 0, 0, Math.PI / 2);
  const rim: THREE.BufferGeometry[] = [
    paint(cyl(0.07, 0.075, 0.25, lo ? 8 : 14, 0, 0, 0, 0, 0, Math.PI / 2), 0xd5dce3),
    paint(disc, 0x454b52),
    paint(box(0.08, 0.18, 0.12, 0.08, rr * 0.55, 0), 0x8a2529),
  ];
  for (const x of [-0.104, 0.104]) {
    if (lo) rim.push(paint(new THREE.RingGeometry(rr - 0.035, rr, seg).rotateY(Math.sign(x) * (Math.PI / 2)).translate(x, 0, 0), 0xd5dce3));
    else rim.push(paint(new THREE.TorusGeometry(rr - 0.012, 0.017, 6, seg).rotateY(Math.PI / 2).translate(x, 0, 0), 0xd5dce3));
    const n = [5, 10, 7, 0][style] ?? 5;
    const sw = [0.062, 0.03, 0.046][style] ?? 0.05;
    for (let k = 0; k < n; k++) {
      if (lo && x < 0) break;
      const spoke = new THREE.BoxGeometry(lo ? 0.2 : 0.026, rr - 0.05, sw);
      spoke.translate(0, rr / 2, 0);
      spoke.rotateX((k / n) * Math.PI * 2 + (style === 2 ? 0.2 : 0));
      spoke.translate(lo ? 0 : x * 0.94, 0, 0);
      rim.push(paint(spoke, 0xd5dce3));
    }
    if (style === 3 && !lo) rim.push(paint(cyl(rr * 0.97, rr * 0.97, 0.014, seg, x * 0.97, 0, 0, 0, 0, Math.PI / 2), 0xd5dce3));
  }
  return { tire: merge(tireParts), rim: merge(rim) };
}

export class CarModel {
  root = new THREE.Group();
  chassis = new THREE.Group();
  spinners: THREE.Object3D[] = [];
  steerers: THREE.Object3D[] = [];
  paintMat!: THREE.MeshPhysicalMaterial;
  tailMat!: THREE.MeshStandardMaterial;
  brakeMat!: THREE.MeshStandardMaterial;
  siren: { red: THREE.MeshStandardMaterial; blue: THREE.MeshStandardMaterial; glowR: THREE.Sprite; glowB: THREE.Sprite } | null = null;
  front = 2.3;
  rear = -2.3;
  wheelRadius = 0.36;
  private owned: { dispose(): void }[] = [];
  private night = 0;
  private braking = false;
  private onDispose: ((model: CarModel) => void) | null;

  constructor(onDispose?: (model: CarModel) => void) {
    this.root.add(this.chassis);
    this.onDispose = onDispose ?? null;
  }
  own<T extends { dispose(): void }>(x: T) {
    this.owned.push(x);
    return x;
  }
  setBrake(on: boolean) {
    if (this.braking === on) return;
    this.braking = on;
    this.updateLamps();
  }
  setNight(night: number) {
    this.night = THREE.MathUtils.clamp(night, 0, 1);
    this.updateLamps();
  }
  private updateLamps() {
    if (!this.tailMat || !this.brakeMat) return;
    const tail = 0.32 + this.night * 0.75;
    this.tailMat.emissiveIntensity = this.braking ? tail + 0.9 : tail;
    this.brakeMat.emissiveIntensity = this.braking ? 4.2 + this.night * 1.1 : 0.08 + this.night * 0.12;
  }
  spin(dist: number, steer: number) {
    for (const s of this.spinners) s.rotation.x += dist / this.wheelRadius;
    for (const s of this.steerers) s.rotation.y += (steer - s.rotation.y) * 0.3;
  }
  setSiren(t: number | null) {
    if (!this.siren) return;
    const { red, blue, glowR, glowB } = this.siren;
    const on = t !== null;
    const phase = on ? Math.floor((t as number) * 7) % 4 : -1;
    const r = on && (phase === 0 || phase === 1);
    const b = on && (phase === 2 || phase === 3);
    red.emissiveIntensity = r ? 6 : 0.15;
    blue.emissiveIntensity = b ? 6 : 0.15;
    glowR.visible = r;
    glowB.visible = b;
  }
  dispose() {
    this.onDispose?.(this);
    this.onDispose = null;
    this.root.removeFromParent();
    this.owned.forEach((o) => o.dispose());
  }
}

export class CarFactory {
  private styles = new Map<string, StyleGeo>();
  private wheels = new Map<string, { tire: THREE.BufferGeometry; rim: THREE.BufferGeometry }>();
  readonly glass = new THREE.MeshPhysicalMaterial({
    color: 0x172633, metalness: 0.18, roughness: 0.055, clearcoat: 1, clearcoatRoughness: 0.035,
    ior: 1.5, specularIntensity: 1, specularColor: 0xbcd4e8, envMapIntensity: 2.1,
  });
  readonly trim = new THREE.MeshStandardMaterial({ color: 0x0d1014, roughness: 0.68, metalness: 0.2, envMapIntensity: 0.65 });
  readonly chrome = new THREE.MeshStandardMaterial({ color: 0xe2e7ed, roughness: 0.1, metalness: 1, envMapIntensity: 1.55 });
  readonly rubber = new THREE.MeshStandardMaterial({
    color: 0x17181b, roughness: 0.86, metalness: 0.02, bumpMap: tireTex(), bumpScale: 0.024, envMapIntensity: 0.4,
  });
  readonly rim = new THREE.MeshStandardMaterial({ color: 0xffffff, vertexColors: true, roughness: 0.18, metalness: 0.96, envMapIntensity: 1.6 });
  readonly head = new THREE.MeshStandardMaterial({
    color: 0xb8c9d8, emissive: 0xfff0cc, emissiveIntensity: 0.12, roughness: 0.14, metalness: 0.28, envMapIntensity: 1.15,
  });
  private shadow = new THREE.MeshBasicMaterial({
    map: blobShadowTex(), transparent: true, depthWrite: false, opacity: 0.75, polygonOffset: true, polygonOffsetFactor: -3,
  });
  private beamMat = new THREE.MeshBasicMaterial({
    map: radialTex([[0, "rgba(255,240,200,0.9)"], [0.5, "rgba(255,230,180,0.35)"], [1, "rgba(255,220,160,0)"]]),
    transparent: true, depthWrite: false, opacity: 0, blending: THREE.AdditiveBlending, polygonOffset: true, polygonOffsetFactor: -4,
  });
  private decal = new THREE.MeshStandardMaterial({ map: policeDecal(), transparent: true, roughness: 0.4, polygonOffset: true, polygonOffsetFactor: -2 });
  private glow = glowTex();
  private shadowGeo = new THREE.PlaneGeometry(2.9, 5.7).rotateX(-Math.PI / 2);
  private beamGeo = new THREE.PlaneGeometry(8, 13).rotateX(-Math.PI / 2);
  private batchMaterials: THREE.Material[] = [];
  private batchTail: THREE.MeshStandardMaterial | null = null;
  private models = new Set<CarModel>();
  private night = 0;
  private modGeometries = new Map<string, THREE.BufferGeometry>();
  private decalGeometry = new THREE.PlaneGeometry(1, 1);
  private decalMaterials = new Map<DecalId, THREE.MeshStandardMaterial>();

  /** Cached, body-fitted parts. They are shared by every instance of a style. */
  private bodyMod(style: BodyStyle, id: BodyModId): THREE.BufferGeometry {
    if (id === "stock") return new THREE.BufferGeometry();
    const key = `${style}:${id}`;
    const cached = this.modGeometries.get(key);
    if (cached) return cached;
    const g = this.style(style), p = g.prof;
    const parts: THREE.BufferGeometry[] = [];
    if (id === "splitter") {
      parts.push(box(g.halfW * 1.62, 0.045, 0.32, 0, p.yb + 0.065, g.front + 0.08));
    } else if (id === "skirts") {
      const z = (p.wf + p.wr) / 2, length = Math.max(1.1, (p.wf - p.wr) * 0.72);
      for (const side of [-1, 1]) parts.push(box(0.07, 0.14, length, side * (halfWidth(p, z) + 0.012), p.yb + 0.14, z));
    } else if (id === "wing") {
      const deck = interp(p.top, g.rear + 0.35), z = g.rear + 0.28;
      parts.push(box(g.halfW * 1.55, 0.045, 0.32, 0, deck + 0.32, z));
      for (const side of [-1, 1]) parts.push(box(0.05, 0.32, 0.08, side * g.halfW * 0.62, deck + 0.16, z));
    }
    const geometry = parts.length ? merge(parts) : new THREE.BufferGeometry();
    parts.forEach((part) => part.dispose());
    this.modGeometries.set(key, geometry);
    return geometry;
  }

  private decalMaterial(id: DecalId): THREE.MeshStandardMaterial {
    const cached = this.decalMaterials.get(id);
    if (cached) return cached;
    const [canvas, ctx] = canvas2d(512, 256);
    ctx.clearRect(0, 0, 512, 256);
    if (id === "stripe") {
      ctx.fillStyle = "#f4f4f4";
      ctx.fillRect(150, 0, 54, 256);
      ctx.fillRect(300, 0, 54, 256);
      ctx.fillStyle = "#d6a935";
      ctx.fillRect(214, 0, 12, 256);
      ctx.fillRect(364, 0, 12, 256);
    } else if (id === "flame") {
      const flame = (x: number, y: number, s: number) => {
        ctx.beginPath(); ctx.moveTo(x, y + 100 * s);
        ctx.bezierCurveTo(x + 20 * s, y + 30 * s, x + 100 * s, y + 70 * s, x + 150 * s, y);
        ctx.bezierCurveTo(x + 125 * s, y + 105 * s, x + 65 * s, y + 150 * s, x, y + 100 * s);
        ctx.fill();
      };
      ctx.fillStyle = "#ff5a1f"; flame(70, 45, 1.25);
      ctx.fillStyle = "#f0a400"; flame(125, 75, 0.9);
      ctx.fillStyle = "#fff0a0"; flame(175, 105, 0.55);
    } else if (id === "number") {
      ctx.fillStyle = "#f4f4f4"; ctx.beginPath(); ctx.arc(256, 128, 105, 0, Math.PI * 2); ctx.fill();
      ctx.strokeStyle = "#15171c"; ctx.lineWidth = 12; ctx.stroke();
      ctx.fillStyle = "#15171c"; ctx.font = "900 142px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText("07", 256, 137);
    }
    const texture = canvasTex(canvas);
    const material = new THREE.MeshStandardMaterial({ map: texture, transparent: true, depthWrite: false, roughness: 0.42, metalness: 0.08, polygonOffset: true, polygonOffsetFactor: -4 });
    this.decalMaterials.set(id, material);
    return material;
  }

  style(s: BodyStyle, lo = false) {
    const key = `${s}-${lo}`;
    let g = this.styles.get(key);
    if (!g) this.styles.set(key, (g = buildStyle(s, lo)));
    return g;
  }
  private wheel(rad: number, lo: boolean, style = 0) {
    const key = `${rad}-${lo}-${style}`;
    let w = this.wheels.get(key);
    if (!w) this.wheels.set(key, (w = wheelGeo(rad, lo, style)));
    return w;
  }

  setNight(n: number) {
    this.night = THREE.MathUtils.clamp(n, 0, 1);
    this.head.emissiveIntensity = 0.12 + this.night * this.night * 3.4;
    this.beamMat.opacity = this.night * 0.24;
    this.beamMat.visible = this.night > 0.05;
    if (this.batchTail) this.batchTail.emissiveIntensity = 0.32 + this.night * 0.75;
    // Keep every pooled, remote and player model on the same environment clock.
    // CarModel unregisters itself when disposed so car changes do not retain it.
    for (const model of this.models) model.setNight(this.night);
  }

  build(style: BodyStyle, color: THREE.ColorRepresentation, opts: { police?: boolean; beam?: boolean; plate?: string; lod?: boolean; rimStyle?: number; rimColor?: string; appearance?: CarAppearance } = {}) {
    const lo = !!opts.lod;
    const g = this.style(style, lo);
    const m = new CarModel((model) => this.models.delete(model));
    m.front = g.front;
    m.rear = g.rear;
    m.wheelRadius = g.prof.rad;
    const colorHex = `#${new THREE.Color(color).getHexString()}`;
    const fallback = { ...defaultAppearance(), color: colorHex };
    const legacy: CarAppearance = { ...fallback, rim: opts.rimStyle ?? 0, rimColor: opts.rimColor ?? fallback.rimColor };
    const look = normalizeAppearanceForBody({ ...legacy, ...opts.appearance }, style, fallback);
    m.root.userData.appearance = { ...look };
    const finish: PaintFinish = look.finish;
    const paintMat = m.own(new THREE.MeshPhysicalMaterial({
      color: opts.police ? 0x10141d : look.color,
      metalness: opts.police ? 0.42 : finish === "metallic" ? 0.78 : finish === "matte" ? 0.08 : 0.42,
      roughness: opts.police ? 0.24 : finish === "matte" ? 0.78 : finish === "metallic" ? 0.2 : finish === "pearl" ? 0.16 : 0.24,
      clearcoat: finish === "matte" ? 0.08 : finish === "solid" ? 0.92 : 1, clearcoatRoughness: finish === "matte" ? 0.65 : finish === "solid" ? 0.075 : 0.045, envMapIntensity: finish === "matte" ? 0.65 : 1.6, specularIntensity: 1,
    }));
    paintMat.userData.finish = finish;
    if (finish === "pearl") { paintMat.iridescence = 0.35; paintMat.iridescenceIOR = 1.3; }
    const tailMat = m.own(new THREE.MeshStandardMaterial({
      color: 0x650b0b, emissive: 0xff160e, emissiveIntensity: 0.32, roughness: 0.18, metalness: 0.12, envMapIntensity: 1.1,
    }));
    const brakeMat = m.own(new THREE.MeshStandardMaterial({
      color: 0x3a0505, emissive: 0xff0805, emissiveIntensity: 0.08, roughness: 0.16, metalness: 0.08, envMapIntensity: 1.2,
    }));
    m.paintMat = paintMat;
    m.tailMat = tailMat;
    m.brakeMat = brakeMat;
    const add = (geo: THREE.BufferGeometry, mat: THREE.Material, cast = false) => {
      const mesh = new THREE.Mesh(geo, mat);
      mesh.castShadow = cast;
      mesh.receiveShadow = true;
      m.chassis.add(mesh);
      return mesh;
    };
    add(g.paint, paintMat, true);
    const white = opts.police ? m.own(new THREE.MeshPhysicalMaterial({
      color: 0xeef0f3, metalness: 0.28, roughness: 0.24, clearcoat: 0.9, clearcoatRoughness: 0.08, envMapIntensity: 1.3,
    })) : null;
    add(g.doors, white ?? paintMat, true);
    add(g.glass, this.glass, true);
    add(g.trim, this.trim, true);
    add(g.chrome, this.chrome);
    add(g.head, this.head);
    add(g.tail, tailMat);
    add(g.brake, brakeMat);
    if (look.bodyMod !== "stock") add(this.bodyMod(style, look.bodyMod), look.bodyMod === "wing" ? this.trim : paintMat, true);
    if (look.decal !== "none") {
      const material = this.decalMaterial(look.decal);
      for (const side of [-1, 1]) {
        const decal = add(this.decalGeometry, material);
        decal.scale.set(1.35, 0.5, 1);
        decal.position.set(side * (halfWidth(g.prof, -0.05) + 0.014), beltOf(g.prof) - 0.25, -0.05);
        decal.rotation.y = side * Math.PI / 2;
      }
    }

    const letters = "ABCDEFGHJKLMNPRSTVWXYZ";
    const rl = () => letters[Math.floor(Math.random() * letters.length)];
    const text = opts.plate ?? `${rl()}${rl()}${rl()} ${Math.floor(100 + Math.random() * 900)}`;
    const plateMat = m.own(new THREE.MeshStandardMaterial({ map: m.own(plateTex(text)), roughness: 0.45 }));
    const plateGeo = m.own(new THREE.PlaneGeometry(0.52, 0.16));
    const rp = add(plateGeo, plateMat);
    rp.position.set(0, g.prof.yb + 0.24, g.rear - 0.014);
    rp.rotation.y = Math.PI;
    const fp = add(plateGeo, plateMat);
    fp.position.set(0, g.prof.yb + 0.22, g.front + 0.035);

    if (opts.police) {
      const decalGeo = m.own(new THREE.PlaneGeometry(1.55, 0.39));
      for (const s of [-1, 1]) {
        const d = add(decalGeo, this.decal);
        d.position.set(s * (g.halfW + 0.014), 0.72, -0.02);
        d.rotation.y = (s * Math.PI) / 2;
      }
      const roofZ = (g.prof.cabin[1][0] + g.prof.cabin[g.prof.cabin.length - 2][0]) / 2;
      const y = g.roofY + 0.08;
      add(m.own(box(1.26, 0.07, 0.34, 0, y, roofZ)), this.trim, true);
      const red = m.own(new THREE.MeshStandardMaterial({ color: 0x701015, emissive: 0xff1420, emissiveIntensity: 0.2, roughness: 0.2 }));
      const blue = m.own(new THREE.MeshStandardMaterial({ color: 0x0c2170, emissive: 0x1b55ff, emissiveIntensity: 0.2, roughness: 0.2 }));
      add(m.own(box(0.5, 0.14, 0.3, 0.35, y + 0.1, roofZ)), red);
      add(m.own(box(0.5, 0.14, 0.3, -0.35, y + 0.1, roofZ)), blue);
      add(m.own(box(0.16, 0.12, 0.28, 0, y + 0.09, roofZ)), this.chrome);
      add(m.own(merge([
        box(1.2, 0.08, 0.08, 0, 0.64, g.front + 0.14), box(1.2, 0.08, 0.08, 0, 0.44, g.front + 0.14),
        box(0.08, 0.42, 0.08, -0.45, 0.52, g.front + 0.12), box(0.08, 0.42, 0.08, 0.45, 0.52, g.front + 0.12),
        cyl(0.012, 0.012, 0.7, 6, -0.6, g.prof.tailY + 0.55, g.rear + 0.5),
      ])), this.trim);
      const sprite = (col: number, x: number) => {
        const s = new THREE.Sprite(m.own(new THREE.SpriteMaterial({ map: this.glow, color: col, blending: THREE.AdditiveBlending, depthWrite: false, transparent: true, opacity: 0.8 })));
        s.scale.set(2.8, 1.75, 1);
        s.position.set(x, y + 0.14, roofZ);
        s.visible = false;
        m.chassis.add(s);
        return s;
      };
      m.siren = { red, blue, glowR: sprite(0xff2030, 0.42), glowB: sprite(0x2a66ff, -0.42) };
    }

    const wg = this.wheel(g.prof.rad, lo, look.rim);
    const rimFinish: WheelFinish = look.rimFinish;
    const rimMat = opts.appearance || opts.rimColor || opts.rimStyle !== undefined ? m.own(new THREE.MeshStandardMaterial({
      color: look.rimColor, vertexColors: true,
      metalness: rimFinish === "black" ? 0.72 : rimFinish === "satin" ? 0.68 : rimFinish === "gold" ? 0.9 : 0.95,
      roughness: rimFinish === "chrome" ? 0.18 : rimFinish === "satin" ? 0.34 : 0.24,
      envMapIntensity: rimFinish === "chrome" ? 1.6 : 1.4,
    })) : this.rim;
    rimMat.userData.finish = rimFinish;
    const [tf, tr] = g.track;
    for (const [x, z, isFront] of [[-tf, g.prof.wf, 1], [tf, g.prof.wf, 1], [-tr, g.prof.wr, 0], [tr, g.prof.wr, 0]] as const) {
      const pivot = new THREE.Group();
      pivot.position.set(x, g.prof.rad, z);
      const spinner = new THREE.Group();
      const tire = new THREE.Mesh(wg.tire, this.rubber);
      tire.castShadow = true;
      spinner.add(tire, new THREE.Mesh(wg.rim, rimMat));
      pivot.add(spinner);
      m.root.add(pivot);
      m.spinners.push(spinner);
      if (isFront) m.steerers.push(pivot);
    }
    const shadow = new THREE.Mesh(this.shadowGeo, this.shadow);
    shadow.position.y = 0.035;
    m.root.add(shadow);
    if (opts.beam) {
      const pool = new THREE.Mesh(this.beamGeo, this.beamMat);
      pool.position.set(0, 0.07, g.front + 7);
      m.root.add(pool);
    }
    this.models.add(m);
    m.setNight(this.night);
    return m;
  }

  defineBatches(b: Batcher) {
    const define = <T extends THREE.Material>(key: string, mat: T, cast = true, receive = true) => {
      this.batchMaterials.push(mat);
      b.define(key, mat, cast, receive);
    };
    define("car-paint", new THREE.MeshPhysicalMaterial({
      vertexColors: true, metalness: 0.42, roughness: 0.24, clearcoat: 0.92, clearcoatRoughness: 0.075, envMapIntensity: 1.35,
    }));
    define("car-glass", this.glass);
    define("car-trim", this.trim);
    define("car-chrome", this.chrome, false);
    define("car-rim", this.rim, false);
    define("car-head", this.head, false);
    const tail = new THREE.MeshStandardMaterial({
      color: 0x650b0b, emissive: 0xff160e, emissiveIntensity: 0.32, roughness: 0.18, metalness: 0.12, envMapIntensity: 1.1,
    });
    this.batchTail = tail;
    define("car-tail", tail, false);
    define("car-decal", this.decal, false);
  }

  /** Bake a parked (static) car into the world batches. */
  bake(b: Batcher, style: BodyStyle, x: number, y: number, z: number, yaw: number, color: THREE.ColorRepresentation, police = false) {
    const g = this.style(style, true);
    b.add("car-paint", g.paint, x, y, z, yaw, police ? 0x10141d : color);
    b.add("car-paint", g.doors, x, y, z, yaw, police ? 0xeef0f3 : color);
    b.add("car-glass", g.glass, x, y, z, yaw);
    b.add("car-trim", g.trim, x, y, z, yaw);
    b.add("car-chrome", g.chrome, x, y, z, yaw);
    b.add("car-head", g.head, x, y, z, yaw);
    b.add("car-tail", g.tail, x, y, z, yaw);
    b.add("car-tail", g.brake, x, y, z, yaw);
    if (police) {
      for (const s of [-1, 1]) {
        const d = new THREE.PlaneGeometry(1.55, 0.39);
        at(d, s * (g.halfW + 0.014), 0.72, -0.02, (s * Math.PI) / 2);
        b.add("car-decal", d, x, y, z, yaw);
      }
      const roofZ = (g.prof.cabin[1][0] + g.prof.cabin[g.prof.cabin.length - 2][0]) / 2;
      b.add("car-paint", merge([
        paint(box(0.5, 0.14, 0.3, 0.35, g.roofY + 0.18, roofZ), 0xd4202c),
        paint(box(0.5, 0.14, 0.3, -0.35, g.roofY + 0.18, roofZ), 0x1d4fe0),
      ]), x, y, z, yaw);
    }
    const wg = this.wheel(g.prof.rad, true);
    const c = Math.cos(yaw), s = Math.sin(yaw);
    const [tf, tr] = g.track;
    for (const [lx, lz] of [[-tf, g.prof.wf], [tf, g.prof.wf], [-tr, g.prof.wr], [tr, g.prof.wr]]) {
      const wx = x + lx * c + lz * s, wz = z - lx * s + lz * c;
      b.add("car-trim", wg.tire, wx, y + g.prof.rad, wz, yaw);
      b.add("car-rim", wg.rim, wx, y + g.prof.rad, wz, yaw);
    }
  }

  /** Release cached LOD geometry and shared materials when the engine is torn down. */
  dispose() {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const textures = new Set<THREE.Texture>();
    const addMaterial = (m: THREE.Material) => {
      materials.add(m);
      materialTextures(m).forEach((t) => textures.add(t));
    };
    for (const g of this.styles.values()) {
      [g.paint, g.doors, g.glass, g.trim, g.chrome, g.head, g.tail, g.brake].forEach((geo) => geometries.add(geo));
    }
    for (const w of this.wheels.values()) {
      geometries.add(w.tire);
      geometries.add(w.rim);
    }
    geometries.add(this.shadowGeo);
    geometries.add(this.beamGeo);
    geometries.add(this.decalGeometry);
    this.modGeometries.forEach((geo) => geometries.add(geo));
    [this.glass, this.trim, this.chrome, this.rubber, this.rim, this.head, this.shadow, this.beamMat, this.decal, ...this.batchMaterials].forEach(addMaterial);
    this.decalMaterials.forEach(addMaterial);
    textures.add(this.glow);
    disposeResources(geometries, materials, textures);
    this.styles.clear();
    this.wheels.clear();
    this.modGeometries.clear();
    this.decalMaterials.clear();
    this.batchMaterials = [];
    this.batchTail = null;
    this.models.clear();
  }
}
