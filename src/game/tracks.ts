/**
 * Racing circuits. Each one is a closed loop over roads that already exist in the world, so it is
 * drivable by construction. This file is pure data and maths (no rendering): the same code builds the
 * track for the game, for the host's lap validation and for automated tests.
 */
import { buildRoadNet, type Edge, type RoadNet } from "./roads";

export type TrackId = "downtown" | "coastal" | "mountain" | "neon";
export type TrackTheme = "city" | "coast" | "mountain" | "neon";
type Via = [number, number] | [number, number, string];
export interface TrackDef {
  id: TrackId; name: string; blurb: string; icon: string; theme: TrackTheme;
  /** sky phase: 0 day, 1 sunset, 2 night */
  phase: number;
  /** junctions the loop passes through, in racing order (optionally the road name used to reach it) */
  nodes: Via[];
  /** distance from the first junction to the start line */
  startAfter: number;
}

export const TRACK_DEFS: TrackDef[] = [
  {
    id: "downtown", name: "Downtown Circuit", icon: "🏙️", theme: "city", phase: 0, startAfter: 70,
    blurb: "Twelve right-angle corners between the towers, short straights and a blast through the Cedar Tunnel.",
    nodes: [[192, 192], [-64, 192], [-64, 64], [-128, 64], [-128, -64], [-64, -64], [-64, -128], [128, -128], [128, -64], [64, -64], [64, 64], [192, 64]],
  },
  {
    id: "coastal", name: "Coastal GP", icon: "🌊", theme: "coast", phase: 0, startAfter: 110,
    blurb: "Flat out along the seafront, over both spans and round the sweeping island loops.",
    nodes: [[320, 192], [320, -192], [480, -192, "North Span"], [670, 0, "Lighthouse Loop"], [480, 192, "Lagoon Loop"]],
  },
  {
    id: "mountain", name: "Mountain Run", icon: "⛰️", theme: "mountain", phase: 1, startAfter: 100,
    blurb: "Climb Summit Pass, crest the peak and drop through the Ridge Tunnel. Technical and unforgiving.",
    nodes: [[192, -320], [-192, -320], [-90, -560, "Summit Pass"], [40, -800, "Summit Pass"], [180, -600, "Ridge Road"]],
  },
  {
    id: "neon", name: "Neon Night GP", icon: "🌃", theme: "neon", phase: 2, startAfter: 90,
    blurb: "A floodlit street circuit through the Ironside yards, lined with neon from start to finish.",
    nodes: [[-576, 192], [-576, -192], [-448, -192], [-448, 64], [-320, 64], [-320, 192]],
  },
];

export interface TrackPoint { x: number; y: number; z: number; s: number }
const mod = (v: number, m: number) => ((v % m) + m) % m;

export class Track {
  readonly id: TrackId;
  readonly def: TrackDef;
  /** closed centre line; pts[0] is the start line and the last point repeats it */
  readonly pts: TrackPoint[] = [];
  readonly len: number;
  readonly half: number;
  /** distance along the lap of every checkpoint; checkpoint 0 is the start/finish line */
  readonly checkpoints: number[];
  /** how far from the centre line still counts as being on the circuit */
  readonly limit: number;

  constructor(def: TrackDef, net: RoadNet) {
    this.def = def;
    this.id = def.id;
    const nodeAt = (x: number, z: number) => {
      const i = net.nodes.findIndex((n) => n.x === x && n.z === z);
      if (i < 0) throw new Error(`Track ${def.id}: no junction at ${x},${z}`);
      return i;
    };
    // resolve every leg into a list of (road, direction)
    const legs: { e: Edge; fwd: boolean }[] = [];
    let half = Infinity;
    for (let k = 0; k < def.nodes.length; k++) {
      const from = def.nodes[k], to = def.nodes[(k + 1) % def.nodes.length];
      const a = nodeAt(from[0], from[1]), b = nodeAt(to[0], to[1]);
      const named = to[2] ? net.nodes[a].edges.map((id) => net.edges[id]).find((e) => e.name === to[2] && net.other(e, a) === b) : null;
      for (const leg of named ? [{ e: named, fwd: named.a === a }] : shortest(net, a, b)) {
        legs.push(leg);
        half = Math.min(half, leg.e.half);
      }
    }
    // stitch the road geometry into one loop
    const raw: { x: number; y: number; z: number }[] = [];
    for (const { e, fwd } of legs) {
      const list = fwd ? e.pts : [...e.pts].reverse();
      for (const p of list) {
        const last = raw[raw.length - 1];
        if (!last || Math.hypot(p.x - last.x, p.z - last.z) > 0.3) raw.push({ x: p.x, y: p.y, z: p.z });
      }
    }
    if (Math.hypot(raw[0].x - raw[raw.length - 1].x, raw[0].z - raw[raw.length - 1].z) < 0.3) raw.pop();
    // rotate so the loop begins on the start line
    let acc = 0, at = 0, cut = raw[0];
    for (let i = 0; i < raw.length; i++) {
      const a = raw[i], b = raw[(i + 1) % raw.length];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (acc + d >= def.startAfter) {
        const t = (def.startAfter - acc) / d;
        cut = { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t };
        at = i;
        break;
      }
      acc += d;
    }
    const order = [cut, ...raw.slice(at + 1), ...raw.slice(0, at + 1), cut];
    let s = 0;
    order.forEach((p, i) => {
      if (i) s += Math.hypot(p.x - order[i - 1].x, p.z - order[i - 1].z);
      this.pts.push({ ...p, s });
    });
    this.len = s;
    this.half = half;
    this.limit = half + 12;
    const n = Math.max(6, Math.round(this.len / 150));
    this.checkpoints = Array.from({ length: n }, (_, k) => (k * this.len) / n);
  }

  /** Point and heading at distance s along the lap (wraps round). */
  at(s: number) {
    const p = this.pts, v = mod(s, this.len);
    let lo = 0, hi = p.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (p[m].s <= v) lo = m;
      else hi = m;
    }
    const a = p[lo], b = p[hi];
    const t = Math.max(0, Math.min(1, (v - a.s) / (b.s - a.s || 1)));
    return { x: a.x + (b.x - a.x) * t, y: a.y + (b.y - a.y) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  /** Signed shortest way round the lap from a to b. */
  delta(a: number, b: number) {
    return mod(b - a + this.len / 2, this.len) - this.len / 2;
  }

  /** Nearest point on the centre line, searched only from `back` behind to `ahead` in front of `around`. */
  project(x: number, z: number, around: number, back: number, ahead: number) {
    const p = this.pts;
    let best = { s: mod(around, this.len), d: Infinity };
    for (let i = 0; i + 1 < p.length; i++) {
      const a = p[i], b = p[i + 1];
      const seg = b.s - a.s;
      const rel = this.delta(around, a.s);
      if (rel > ahead || rel + seg < -back) continue;
      const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (seg * seg || 1)));
      const d = Math.hypot(x - a.x - (b.x - a.x) * t, z - a.z - (b.z - a.z) * t);
      const at = a.s + seg * t;
      const r = this.delta(around, at);
      if (r > ahead || r < -back) continue;
      if (d < best.d) best = { s: at, d };
    }
    return best;
  }

  /** Starting position for grid slot 0..4: two columns, staggered, behind the line. */
  grid(slot: number) {
    const p = this.at(-(8 + slot * 6.5));
    const side = slot % 2 === 0 ? -2.5 : 2.5;
    return { x: p.x - Math.cos(p.yaw) * side, y: p.y, z: p.z + Math.sin(p.yaw) * side, yaw: p.yaw, s: -(8 + slot * 6.5) };
  }

  /** The two barrier lines that fence the circuit in (also closing every side road). */
  walls(offset = this.half + 0.9) {
    const out: TrackPoint[][] = [];
    const p = this.pts, n = p.length - 1;
    for (const side of [-1, 1]) {
      const line: TrackPoint[] = [];
      for (let i = 0; i < n; i++) {
        const a = p[i], b = p[i + 1], prev = p[(i - 1 + n) % n];
        const len = b.s - a.s;
        if (len < 1e-3) continue;
        const dx = (b.x - a.x) / len, dz = (b.z - a.z) / len;
        const ang = Math.atan2(-dx * side, dz * side); // direction of the outward normal
        const pl = Math.hypot(a.x - prev.x, a.z - prev.z) || 1;
        const pang = Math.atan2((-(a.x - prev.x) / pl) * side, ((a.z - prev.z) / pl) * side);
        const turn = Math.atan2(Math.sin(ang - pang), Math.cos(ang - pang));
        // round the outside of sharp corners so there is no gap to escape through
        if (Math.abs(turn) > 0.3) for (let k = 1; k <= 4; k++) line.push({ x: a.x + Math.cos(pang + (turn * k) / 5) * offset, y: a.y, z: a.z + Math.sin(pang + (turn * k) / 5) * offset, s: a.s });
        for (let d = 0; d < len; d += 2) line.push({ x: a.x + dx * d + Math.cos(ang) * offset, y: a.y + ((b.y - a.y) * d) / len, z: a.z + dz * d + Math.sin(ang) * offset, s: a.s + d });
      }
      // drop anything that would stand on the racing surface (the inside of corners)
      out.push(line.filter((q) => this.project(q.x, q.z, q.s, 70, 70).d >= offset - 0.4));
    }
    return out;
  }

  /** Simplified outline for drawing a track map. */
  outline(step = 12) {
    const out: [number, number][] = [];
    for (let s = 0; s < this.len; s += step) {
      const p = this.at(s);
      out.push([p.x, p.z]);
    }
    return out;
  }
}

function shortest(net: RoadNet, a: number, b: number) {
  const dist = new Array<number>(net.nodes.length).fill(Infinity), via = new Array<number>(net.nodes.length).fill(-1);
  dist[a] = 0;
  const open = [a];
  while (open.length) {
    let bi = 0;
    for (let i = 1; i < open.length; i++) if (dist[open[i]] < dist[open[bi]]) bi = i;
    const n = open.splice(bi, 1)[0];
    if (n === b) break;
    for (const id of net.nodes[n].edges) {
      const e = net.edges[id], m = net.other(e, n);
      if (e.kind !== "track" && dist[n] + e.len < dist[m]) {
        dist[m] = dist[n] + e.len;
        via[m] = id;
        if (!open.includes(m)) open.push(m);
      }
    }
  }
  const legs: { e: Edge; fwd: boolean }[] = [];
  for (let n = b; n !== a; ) {
    const e = net.edges[via[n]];
    const from = net.other(e, n);
    legs.unshift({ e, fwd: e.a === from });
    n = from;
  }
  return legs;
}

/**
 * Follows one car round the circuit from a stream of positions. Progress only counts when the car is
 * actually on the circuit, moving through it in order, at a believable speed — so laps cannot be
 * claimed by cutting across, teleporting or skipping part of the lap.
 */
export class Tracker {
  /** where the car is now, in metres since the start line (negative on the grid) */
  cur: number;
  /** furthest validated point reached */
  best: number;
  /** completed laps */
  lap = 0;
  bestLap = 0;
  lastLap = 0;
  /** race time (ms) at which the final lap was completed; 0 while still racing */
  finish = 0;
  off = false;
  private lastT = 0;
  private bestT = 0;
  private lapStart = 0;

  constructor(readonly track: Track, start: number, readonly laps: number) {
    this.cur = this.best = start;
  }

  get checkpoint() {
    const n = this.track.checkpoints.length;
    return this.best < 0 ? 0 : Math.floor((mod(this.best, this.track.len) / this.track.len) * n) % n;
  }

  /** `t` is race time in ms (0 = GO). Returns true when a lap was completed by this update. */
  update(x: number, z: number, t: number) {
    if (this.finish) return false;
    const tr = this.track;
    const q = tr.project(x, z, this.cur, 45, 170);
    if (q.d > tr.limit) {
      this.off = true;
      return false;
    }
    this.off = false;
    const step = tr.delta(mod(this.cur, tr.len), q.s);
    const dt = Math.max(0.03, (t - this.lastT) / 1000);
    if (step > 0 && step / dt > 140) return false; // faster than any car: ignore
    this.cur += step;
    this.lastT = t;
    if (this.cur <= this.best) return false;
    const prev = this.best, prevT = this.bestT;
    this.best = this.cur;
    this.bestT = t;
    let lapped = false;
    while (this.best >= (this.lap + 1) * tr.len) {
      const line = (this.lap + 1) * tr.len;
      // the line was crossed somewhere between the last two samples
      const at = prevT + ((line - prev) / (this.best - prev || 1)) * (t - prevT);
      this.lastLap = Math.max(1, Math.round(at - this.lapStart));
      this.bestLap = this.bestLap ? Math.min(this.bestLap, this.lastLap) : this.lastLap;
      this.lapStart = at;
      this.lap++;
      lapped = true;
      if (this.lap >= this.laps) {
        this.finish = Math.round(at);
        break;
      }
    }
    return lapped;
  }
}

let cache: Map<string, Track> | null = null;
/** All circuits, built once from the road network. */
export function getTracks() {
  if (!cache) {
    const net = buildRoadNet();
    cache = new Map(TRACK_DEFS.map((d) => [d.id, new Track(d, net)]));
  }
  return cache;
}
