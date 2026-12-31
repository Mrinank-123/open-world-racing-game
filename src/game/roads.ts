/**
 * The road network: one description of every drivable road, shared by rendering, ground height,
 * GPS, traffic, police and the minimap. No rendering code lives here.
 */
export const CORE_HALF = 320;
export const WORLD = { minX: -780, maxX: 730, minZ: -900, maxZ: 620 };

export type RoadKind = "street" | "highway" | "industrial" | "mountain" | "track" | "bridge";
export type District = "downtown" | "midtown" | "industrial" | "commercial" | "residential" | "mountain" | "coast";
export const DISTRICT_NAMES: Record<District, string> = {
  downtown: "Downtown", midtown: "Old Town", industrial: "Ironside Industrial", commercial: "Westfield Commercial",
  residential: "Maple Heights", mountain: "Greyspine Mountains", coast: "Pelican Coast",
};

export interface RoadPoint { x: number; y: number; z: number; s: number }
export interface Edge { id: number; a: number; b: number; pts: RoadPoint[]; len: number; half: number; kind: RoadKind; name: string; core: boolean }
export interface Node { x: number; y: number; z: number; edges: number[] }
export interface Sample { x: number; y: number; z: number; yaw: number }
export interface Snap extends Sample { e: Edge; s: number; d: number }

const smooth = (a: number, b: number, v: number) => {
  const t = Math.max(0, Math.min(1, (v - a) / (b - a)));
  return t * t * (3 - 2 * t);
};

/** Natural terrain height. Flat everywhere except the northern mountains. */
export function terrainHeight(x: number, z: number) {
  if (z > -350) return 0;
  return smooth(-350, -500, z) * 36 * Math.exp(-(((x + 20) / 340) ** 2) - ((z + 730) / 210) ** 2);
}

export function districtAt(x: number, z: number): District {
  if (z < -340) return "mountain";
  if (x > 340) return "coast";
  if (x < -340) return z > 320 ? "commercial" : "industrial";
  if (z > 330) return "residential";
  return Math.abs(x) < 170 && Math.abs(z) < 170 ? "downtown" : "midtown";
}

/**
 * Predefined world-event slots: four anchor points per district. Generated
 * street offers are assigned the slot whose anchor is nearest their start,
 * so moving a spawn point or regenerating an offer inside the same logical
 * event keeps ONE saved identity (and therefore one reward history:
 * 100% first win, then 25%, then 0% — see Progress.worldRewardFactor).
 * This replaces coordinate-derived IDs, which minted a fresh full-price
 * identity on every random spawn.
 */
export const WORLD_DISTRICT_SLOTS: Record<District, readonly (readonly [number, number])[]> = {
  downtown: [[-85, -85], [85, -85], [-85, 85], [85, 85]],
  midtown: [[-255, -255], [255, -255], [-255, 255], [255, 255]],
  industrial: [[-480, -200], [-640, 0], [-480, 200], [-640, -280]],
  commercial: [[-480, 420], [-640, 560], [-480, 640], [-640, 380]],
  residential: [[-170, 480], [170, 480], [0, 640], [260, 420]],
  mountain: [[-300, -550], [300, -550], [0, -700], [-150, -450]],
  coast: [[480, -150], [640, 150], [480, 200], [620, -300]],
};

/** Stable logical identity for a generated world offer at (x, z). Pure: safe to unit-test. */
export function worldSlotId(kind: string, x: number, z: number): string {
  const district = districtAt(x, z);
  const anchors = WORLD_DISTRICT_SLOTS[district];
  let slot = 0, best = Number.POSITIVE_INFINITY;
  for (let i = 0; i < anchors.length; i++) {
    const dx = anchors[i][0] - x, dz = anchors[i][1] - z;
    const d = dx * dx + dz * dz;
    if (d < best) { best = d; slot = i; }
  }
  return `world:${kind}:${district}:${slot}`;
}

type XZ = readonly [number, number];
interface RoadOpts { kind?: RoadKind; name: string; via?: XZ[]; arch?: number; half?: number; core?: boolean }
const CELL = 40;
const cellKey = (i: number, j: number) => (i + 256) * 1024 + j + 256;

export class RoadNet {
  nodes: Node[] = [];
  edges: Edge[] = [];
  private index = new Map<string, number>();
  private cells = new Map<number, { e: number; i: number }[]>();

  node(x: number, z: number) {
    const k = `${x},${z}`;
    let n = this.index.get(k);
    if (n === undefined) {
      n = this.nodes.length;
      this.nodes.push({ x, z, y: terrainHeight(x, z), edges: [] });
      this.index.set(k, n);
    }
    return n;
  }

  road(from: XZ, to: XZ, o: RoadOpts) {
    const a = this.node(from[0], from[1]), b = this.node(to[0], to[1]);
    const ctrl: XZ[] = [from, ...(o.via ?? []), to];
    const flat: XZ[] = [];
    for (let k = 0; k + 1 < ctrl.length; k++) {
      const p0 = ctrl[Math.max(0, k - 1)], p1 = ctrl[k], p2 = ctrl[k + 1], p3 = ctrl[Math.min(ctrl.length - 1, k + 2)];
      const n = Math.max(1, Math.ceil(Math.hypot(p2[0] - p1[0], p2[1] - p1[1]) / 6));
      for (let i = 0; i < n; i++) {
        const t = i / n, t2 = t * t, t3 = t2 * t;
        const c = (j: 0 | 1) => ctrl.length === 2 ? p1[j] + (p2[j] - p1[j]) * t
          : 0.5 * (2 * p1[j] + (p2[j] - p0[j]) * t + (2 * p0[j] - 5 * p1[j] + 4 * p2[j] - p3[j]) * t2 + (3 * p1[j] - p0[j] - 3 * p2[j] + p3[j]) * t3);
        flat.push([c(0), c(1)]);
      }
    }
    flat.push(to);
    const pts: RoadPoint[] = [];
    let s = 0;
    for (let i = 0; i < flat.length; i++) {
      if (i) s += Math.hypot(flat[i][0] - flat[i - 1][0], flat[i][1] - flat[i - 1][1]);
      pts.push({ x: flat[i][0], z: flat[i][1], y: 0, s });
    }
    for (const p of pts) p.y = terrainHeight(p.x, p.z) + (o.arch ? o.arch * Math.sin(Math.PI * (p.s / s)) ** 2 : 0);
    const kind = o.kind ?? "street";
    const e: Edge = { id: this.edges.length, a, b, pts, len: s, half: o.half ?? (kind === "track" ? 4.5 : kind === "mountain" ? 6.5 : 7), kind, name: o.name, core: !!o.core };
    this.edges.push(e);
    this.nodes[a].edges.push(e.id);
    this.nodes[b].edges.push(e.id);
    for (let i = 0; i + 1 < pts.length; i++) {
      const p = pts[i], q = pts[i + 1];
      for (let ci = Math.floor((Math.min(p.x, q.x) - e.half) / CELL); ci <= Math.floor((Math.max(p.x, q.x) + e.half) / CELL); ci++) {
        for (let cj = Math.floor((Math.min(p.z, q.z) - e.half) / CELL); cj <= Math.floor((Math.max(p.z, q.z) + e.half) / CELL); cj++) {
          const k = cellKey(ci, cj);
          let list = this.cells.get(k);
          if (!list) this.cells.set(k, (list = []));
          list.push({ e: e.id, i });
        }
      }
    }
    return e;
  }

  /** Point and heading at distance s along an edge (measured from node a). */
  at(e: Edge, s: number): Sample {
    const p = e.pts;
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (p[m].s <= s) lo = m;
      else hi = m;
    }
    const a = p[lo], b = p[hi];
    const t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)));
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  private project(e: Edge, i: number, x: number, z: number) {
    const a = e.pts[i], b = e.pts[i + 1];
    const dx = b.x - a.x, dz = b.z - a.z;
    const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / (dx * dx + dz * dz || 1)));
    return { s: a.s + (b.s - a.s) * t, d: Math.hypot(x - a.x - dx * t, z - a.z - dz * t) };
  }

  /** The road under (or within `half` of) a point, using the spatial hash. */
  under(x: number, z: number, margin = 0): Snap | null {
    const list = this.cells.get(cellKey(Math.floor(x / CELL), Math.floor(z / CELL)));
    if (!list) return null;
    let best: { e: Edge; s: number; d: number } | null = null;
    for (const c of list) {
      const e = this.edges[c.e];
      const q = this.project(e, c.i, x, z);
      if (q.d <= e.half + margin && (!best || q.d < best.d)) best = { e, ...q };
    }
    return best && { ...best, ...this.at(best.e, best.s), d: best.d, s: best.s };
  }

  /** Closest road points, nearest first (searches the whole network). */
  closest(x: number, z: number, max = 160) {
    const out: { e: Edge; s: number; d: number }[] = [];
    for (const e of this.edges) {
      let best = { s: 0, d: Infinity };
      for (let i = 0; i + 1 < e.pts.length; i++) {
        const q = this.project(e, i, x, z);
        if (q.d < best.d) best = q;
      }
      if (best.d < max) out.push({ e, ...best });
    }
    return out.sort((a, b) => a.d - b.d);
  }

  nearest(x: number, z: number, max = 400): Snap | null {
    const c = this.closest(x, z, max)[0];
    return c ? { ...this.at(c.e, c.s), e: c.e, s: c.s, d: c.d } : null;
  }

  /** Heading when leaving `node` along edge e. */
  exitYaw(e: Edge, node: number) {
    const p = this.at(e, e.a === node ? Math.min(9, e.len) : Math.max(0, e.len - 9));
    const n = this.nodes[node];
    return Math.atan2(p.x - n.x, p.z - n.z);
  }
  other(e: Edge, node: number) {
    return e.a === node ? e.b : e.a;
  }

  /** A random drivable point within a radius band around (x, z). */
  randomPoint(x: number, z: number, min: number, max: number, tries = 40) {
    for (let t = 0; t < tries; t++) {
      const e = this.edges[Math.floor(Math.random() * this.edges.length)];
      if (e.len < 36) continue;
      const s = 16 + Math.random() * (e.len - 32);
      const p = this.at(e, s);
      const d = Math.hypot(p.x - x, p.z - z);
      if (d >= min && d <= max) return { e, s, ...p };
    }
    return null;
  }
}

// ------------------------------------------------------------------ the map
const NS = ["Westgate Rd", "Cedar St", "Juniper Ave", "Marlow Blvd", "Union St", "Central Ave", "Beacon St", "Foundry Rd", "Lantern Way", "Harbor Drive", "Ocean Parade"];
const EW = ["Northridge Ln", "Quarry St", "Linden Ave", "Summit St", "Copper Rd", "Market St", "Rosewood Ave", "Chapel St", "Kingfisher Way", "Dockside Rd", "Southfield Ln"];

export function buildRoadNet() {
  const n = new RoadNet();
  const line = (i: number) => -CORE_HALF + i * 64;
  // ---- the original downtown grid
  for (let i = 0; i <= 10; i++) {
    for (let j = 0; j < 10; j++) {
      const ring = i === 0 || i === 10;
      n.road([line(i), line(j)], [line(i), line(j + 1)], { name: ring ? "Coastal Highway" : NS[i], kind: ring ? "highway" : "street", core: true });
      n.road([line(j), line(i)], [line(j + 1), line(i)], { name: ring ? "Ring Highway" : EW[i], kind: ring ? "highway" : "street", core: true });
    }
  }
  const chain = (pts: XZ[], name: string, kind: RoadKind = "street") => {
    for (let k = 0; k + 1 < pts.length; k++) n.road(pts[k], pts[k + 1], { name, kind });
  };
  const rows = (x: number[], z: number): XZ[] => x.map((v) => [v, z]);
  const cols = (x: number, z: number[]): XZ[] => z.map((v) => [x, v]);

  // ---- western expressway and the industrial district
  chain(cols(-720, [-192, -64, 64, 192, 320, 448, 576]), "West Expressway", "highway");
  chain(rows([-720, -576, -448, -320], -192), "Smelter Rd", "industrial");
  chain(rows([-720, -576, -448, -320], -64), "Ironworks Ave", "industrial");
  chain(rows([-720, -576], 64), "Depot St", "industrial");
  chain(rows([-448, -320], 64), "Depot St", "industrial");
  chain(rows([-720, -576, -448, -320], 192), "Foundry Gate", "industrial");
  chain(rows([-720, -576, -448, -320], 320), "Cargo Rd", "industrial");
  chain(cols(-576, [-192, -64, 64, 192, 320, 448, 576]), "Gantry St", "industrial");
  chain(cols(-448, [-192, -64, 64]), "Piston Way", "industrial");
  chain(cols(-448, [192, 320, 448]), "Piston Way", "industrial");
  n.road([-576, 64], [-448, 192], { name: "Rail Yard Cut", kind: "track", via: [[-540, 120], [-480, 140]] });
  // ---- commercial district
  chain(rows([-720, -576, -448, -320], 448), "Westfield Avenue");
  chain(rows([-720, -576, -448, -320], 576), "Southern Expressway", "highway");
  chain(cols(-320, [320, 448, 576]), "Mall Drive");
  // ---- residential district
  chain(rows([-320, -192, -64, 64, 192, 320], 448), "Maple Street");
  chain(rows([-320, -192, -64, 64, 192, 320], 576), "Southern Expressway", "highway");
  chain(cols(-192, [320, 448, 576]), "Birch Road");
  chain(cols(-64, [320, 448]), "Elm Road");
  chain(cols(64, [320, 448, 576]), "Aspen Road");
  chain(cols(192, [448, 576]), "Hazel Road");
  chain(cols(320, [320, 448, 576]), "Seaview Road");
  n.road([-192, 448], [-64, 448], { name: "Maple Crescent", via: [[-166, 505], [-128, 525], [-90, 505]] });
  n.road([-64, 448], [64, 576], { name: "Orchard Lane", via: [[-30, 500], [20, 520]] });
  n.road([64, 448], [192, 448], { name: "Willow Loop", via: [[100, 388], [156, 388]] });
  // ---- coast: Pelican Key and its three links
  n.road([320, -192], [480, -192], { name: "North Span", kind: "bridge", arch: 7 });
  n.road([320, 192], [480, 192], { name: "South Span", kind: "bridge", arch: 7 });
  n.road([320, 576], [480, 192], { name: "Pelican Causeway", kind: "bridge", arch: 4, via: [[390, 562], [462, 480], [498, 380], [492, 290], [480, 236]] });
  chain(cols(480, [-192, 0, 192]), "Shoreline Drive");
  n.road([480, -192], [670, 0], { name: "Lighthouse Loop", kind: "highway", via: [[540, -232], [620, -212], [664, -130]] });
  n.road([670, 0], [480, 192], { name: "Lagoon Loop", kind: "highway", via: [[664, 130], [620, 212], [540, 232]] });
  n.road([480, 0], [670, 0], { name: "Pelican Avenue" });
  // ---- mountains
  const m = (from: XZ, to: XZ, name: string, via: XZ[]) => n.road(from, to, { name, kind: "mountain", via });
  m([-192, -320], [-90, -560], "Summit Pass", [[-192, -390], [-250, -462], [-214, -538]]);
  m([-90, -560], [40, -800], "Summit Pass", [[-60, -640], [-158, -700], [-112, -782], [-30, -792]]);
  m([40, -800], [180, -600], "Ridge Road", [[150, -794], [232, -716], [224, -642]]);
  m([180, -600], [192, -320], "Ridge Road", [[192, -540], [192, -480], [192, -440], [192, -400], [192, -360]]);
  n.road([-90, -560], [180, -600], { name: "Goat Track", kind: "track", via: [[-10, -596], [90, -570]] });
  m([-720, -192], [-520, -500], "Valley Run", [[-720, -300], [-680, -420], [-600, -490]]);
  m([-520, -500], [40, -800], "Valley Run", [[-430, -570], [-330, -640], [-260, -740], [-160, -850], [-40, -856]]);
  m([-320, -320], [-520, -500], "Foothill Link", [[-352, -390], [-430, -480]]);
  return n;
}
