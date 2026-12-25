/**
 * Road GPS over the shared RoadNet. Routes are found with A* over directed road segments (so turns
 * and U-turns have a cost) and guidance is read back from the route's own geometry, never from the
 * bearing to the destination.
 */
import type { ColliderGrid, Hit } from "./collision";
import type { Edge, RoadNet } from "./roads";

export interface Pt { x: number; z: number }
export interface RoutePoint extends Pt { node: number; s: number } // node = junction index, or -1
export type Maneuver = "straight" | "left" | "right" | "uturn" | "arrive" | "return";
export interface Guidance { maneuver: Maneuver; text: string; hint: string; turnDist: number; remaining: number; destination: string; eta: number }
export interface Turn { s: number; k: number; side: "left" | "right" | "uturn" | "keep left" | "keep right" }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const TURN_COST = 12;

export class Navigator {
  route: RoutePoint[] = [];
  progress = 0;
  total = 0;
  off = 0;
  reroutes = 0;
  readonly blocked = new Set<number>();
  private colliders: ColliderGrid;
  private net: RoadNet;
  private dest: Pt | null = null;
  private destName = "";
  private offT = 0;
  private wrongT = 0;
  private cool = 0;
  private laneT = 0;
  private speedAvg = 16;
  private avoid: number | null = null;
  private guidance: Guidance | null = null;

  constructor(colliders: ColliderGrid, net: RoadNet) {
    this.colliders = colliders;
    this.net = net;
    // drop any road that is physically obstructed by static geometry
    const hit: Hit = { nx: 0, nz: 0, pen: 0 };
    for (const e of net.edges) {
      for (let s = 0; s <= e.len; s += 2) {
        const p = net.at(e, s);
        if (colliders.hit(p.x, p.z, 1.6, hit)) {
          this.blocked.add(e.id);
          break;
        }
      }
    }
  }

  clear() {
    this.route = [];
    this.dest = null;
    this.guidance = null;
    this.avoid = null;
    this.progress = this.total = this.off = this.offT = this.wrongT = this.cool = this.laneT = this.reroutes = 0;
    this.speedAvg = 16;
  }

  get destination() {
    return this.dest;
  }
  get info() {
    return this.guidance;
  }

  // ------------------------------------------------------------------ route search
  /** Nearest road the car can actually get to (not one on the far side of a building). */
  private snap(x: number, z: number) {
    const found = this.net.closest(x, z, 120).filter((f) => !this.blocked.has(f.e.id));
    return found.find((f) => {
      if (f.d < f.e.half + 1) return true;
      const p = this.net.at(f.e, f.s);
      return this.colliders.lineOfSight(x, z, p.x, p.z);
    }) ?? found[0] ?? this.net.closest(x, z, 2000)[0];
  }

  private search(x: number, z: number, yaw: number, speed: number) {
    const net = this.net, dest = this.dest!;
    const q = this.snap(x, z), goal = this.net.closest(dest.x, dest.z, 2000)[0];
    if (!q || !goal) return;
    const uTurn = speed > 4 ? 220 : 60;
    const old = new Set<number>();
    for (const p of this.route) if (p.node >= 0) for (const id of net.nodes[p.node].edges) old.add(id);

    // state = edge * 2 + direction (0: a→b, 1: b→a); g = distance to the END of that directed edge
    const N = net.edges.length * 2;
    const g = new Float64Array(N).fill(Infinity), parent = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    const open: number[] = [];
    const endNode = (st: number) => (st & 1 ? net.edges[st >> 1].a : net.edges[st >> 1].b);
    const h = (st: number) => Math.hypot(net.nodes[endNode(st)].x - goal.e.pts[0].x, net.nodes[endNode(st)].z - goal.e.pts[0].z) * 0.5;
    let best = Infinity, bestFrom = -1, bestState = -1;
    const push = (st: number, cost: number, from: number) => {
      if (cost >= g[st] || done[st]) return;
      g[st] = cost;
      parent[st] = from;
      if (!open.includes(st)) open.push(st);
    };
    const facing = (s: number, dir: number) => Math.cos(wrap(net.at(q.e, s).yaw + (dir ? Math.PI : 0) - yaw));
    for (const dir of [0, 1]) {
      const rest = dir ? q.s : q.e.len - q.s;
      const back = facing(q.s, dir) < -0.25 && rest > 4 ? uTurn : 0;
      push(q.e.id * 2 + dir, rest + back, -1);
      // destination further along the very same road
      if (goal.e === q.e && (dir ? goal.s <= q.s : goal.s >= q.s)) {
        const c = Math.abs(goal.s - q.s) + back;
        if (c < best) { best = c; bestFrom = -1; bestState = q.e.id * 2 + dir; }
      }
    }
    while (open.length) {
      let bi = 0;
      for (let i = 1; i < open.length; i++) if (g[open[i]] + h(open[i]) < g[open[bi]] + h(open[bi])) bi = i;
      const cur = open[bi];
      open[bi] = open[open.length - 1];
      open.pop();
      done[cur] = 1;
      if (g[cur] >= best) continue;
      const node = endNode(cur), e = net.edges[cur >> 1];
      const inYaw = net.exitYaw(e, node) + Math.PI;
      for (const id of net.nodes[node].edges) {
        if (this.blocked.has(id)) continue;
        const f: Edge = net.edges[id];
        const dir = f.a === node ? 0 : 1;
        let penalty = id === this.avoid ? 260 : 0;
        if (id === e.id) penalty += uTurn;
        else if (Math.abs(wrap(net.exitYaw(f, node) - inYaw)) > 0.6 && net.nodes[node].edges.length > 2) penalty += TURN_COST;
        if (f.kind === "track") penalty += f.len * 0.12;
        const st = id * 2 + dir;
        if (f === goal.e) {
          const c = g[cur] + penalty + (dir ? f.len - goal.s : goal.s);
          if (c < best) { best = c; bestFrom = cur; bestState = st; }
        }
        push(st, g[cur] + penalty + f.len * (old.has(id) ? 0.97 : 1), cur);
      }
    }
    if (bestState < 0) return;
    const chain: number[] = [bestState];
    for (let st = bestFrom; st >= 0; st = parent[st]) chain.unshift(st);

    // stitch the road geometry together
    const pts: RoutePoint[] = [];
    let s = 0;
    const add = (px: number, pz: number, node = -1) => {
      const last = pts[pts.length - 1];
      if (last) {
        const d = Math.hypot(px - last.x, pz - last.z);
        if (d < 0.5) {
          if (node >= 0) last.node = node;
          return;
        }
        s += d;
      }
      pts.push({ x: px, z: pz, node, s });
    };
    chain.forEach((st, i) => {
      const e = net.edges[st >> 1], dir = st & 1;
      const from = i === 0 ? q.s : dir ? e.len : 0;
      const to = i === chain.length - 1 ? goal.s : dir ? 0 : e.len;
      const lo = Math.min(from, to), hi = Math.max(from, to);
      const inner = e.pts.filter((p) => p.s > lo + 0.5 && p.s < hi - 0.5);
      if (from > to) inner.reverse();
      const a = net.at(e, from), b = net.at(e, to);
      add(a.x, a.z, i === 0 ? -1 : dir ? e.b : e.a);
      for (const p of inner) add(p.x, p.z);
      add(b.x, b.z, i === chain.length - 1 ? -1 : dir ? e.a : e.b);
    });
    this.route = pts;
    this.total = s;
    this.progress = 0;
    this.offT = this.wrongT = 0;
    this.cool = 0.8;
    this.reroutes++;
  }

  /** Projects the car onto the part of the route around where it was last seen. */
  private project(x: number, z: number) {
    const r = this.route;
    let best = { d: Infinity, s: 0 };
    for (let k = 0; k + 1 < r.length; k++) {
      if (r[k + 1].s < this.progress - 45 || r[k].s > this.progress + 55) continue;
      const len = r[k + 1].s - r[k].s || 1;
      const ux = (r[k + 1].x - r[k].x) / len, uz = (r[k + 1].z - r[k].z) / len;
      const t = Math.max(0, Math.min(len, (x - r[k].x) * ux + (z - r[k].z) * uz));
      const d = Math.hypot(x - r[k].x - ux * t, z - r[k].z - uz * t);
      if (d < best.d - 0.01 || (d < best.d + 0.5 && r[k].s + t > best.s)) best = { d, s: r[k].s + t };
    }
    if (r.length === 1) best = { d: Math.hypot(x - r[0].x, z - r[0].z), s: 0 };
    return best;
  }

  /** Position and heading on the route at distance s from its start. */
  pointAt(s: number) {
    const r = this.route;
    let lo = 0, hi = r.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (r[m].s <= s) lo = m;
      else hi = m;
    }
    const a = r[lo], b = r[hi] ?? a;
    const t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)));
    return { x: a.x + (b.x - a.x) * t, z: a.z + (b.z - a.z) * t, yaw: Math.atan2(b.x - a.x, b.z - a.z) };
  }

  /** Every change of direction still ahead, measured at real junctions on the route. */
  turns(): Turn[] {
    const out: Turn[] = [];
    const r = this.route;
    for (let k = 1; k + 1 < r.length; k++) {
      const p = r[k];
      if (p.node < 0 || p.s < this.progress - 6) continue;
      const before = this.pointAt(p.s - 8), after = this.pointAt(p.s + 8);
      const inYaw = Math.atan2(p.x - before.x, p.z - before.z);
      const angle = wrap(Math.atan2(after.x - p.x, after.z - p.z) - inYaw);
      const mag = Math.abs(angle);
      const node = this.net.nodes[p.node];
      if (mag > 2.6) out.push({ s: p.s, k, side: "uturn" });
      else if (mag > 0.6) out.push({ s: p.s, k, side: angle > 0 ? "left" : "right" });
      else if (node.edges.length > 2 && mag > 0.2) out.push({ s: p.s, k, side: angle > 0 ? "keep left" : "keep right" });
    }
    return out;
  }

  // ------------------------------------------------------------------ per frame
  update(dt: number, x: number, z: number, yaw: number, speed: number, dest: Pt, name: string, roadblock: Pt | null) {
    this.cool = Math.max(0, this.cool - dt);
    this.speedAvg += (Math.max(10, speed) - this.speedAvg) * Math.min(1, dt * 0.2);
    let replan = !this.dest || this.dest.x !== dest.x || this.dest.z !== dest.z || this.route.length === 0;
    if (replan) {
      this.dest = { x: dest.x, z: dest.z };
      this.destName = name;
      this.route = [];
    }
    let block: number | null = null;
    if (roadblock) block = this.snap(roadblock.x, roadblock.z)?.e.id ?? null;
    if (block !== this.avoid) {
      this.avoid = block;
      if (block !== null && this.route.some((p) => p.s > this.progress && this.net.under(p.x, p.z)?.e.id === block)) replan = true;
    }
    if (replan) this.search(x, z, yaw, speed);
    if (this.route.length < 2) return;

    let pr = this.project(x, z);
    const facing = Math.cos(wrap(this.pointAt(Math.min(pr.s + 2, this.total - 0.5)).yaw - yaw));
    this.offT = pr.d > 11.5 ? this.offT + dt : 0;
    this.wrongT = speed > 5 && facing < -0.6 && pr.d <= 11.5 ? this.wrongT + dt : 0;
    if (this.cool <= 0 && (this.offT > 0.3 || this.wrongT > 1)) {
      const q = this.snap(x, z);
      const at = q ? this.net.at(q.e, q.s) : { x, z };
      const startGap = Math.hypot(this.route[0].x - at.x, this.route[0].z - at.z);
      // well off-road: only replan if it can actually bring the route closer
      if (this.wrongT > 1 || pr.d < 30 || startGap > 10) {
        this.search(x, z, yaw, speed);
        pr = this.project(x, z);
      }
    }
    this.progress = pr.s;
    this.off = pr.d;
    this.guidance = this.describe(dt, x, z, yaw, speed);
  }

  private describe(dt: number, x: number, z: number, yaw: number, speed: number): Guidance {
    const r = this.route, s = this.progress;
    const offRoad = this.off > 11.5 ? this.off : 0;
    const remaining = Math.max(0, this.total - s + offRoad);
    const base = { destination: this.destName, remaining: Math.round(remaining), hint: "", eta: Math.round(remaining / this.speedAvg) };
    if (offRoad) return { ...base, maneuver: "return", text: "Return to the road", turnDist: Math.round(offRoad) };

    const here = this.pointAt(Math.min(s + 2, this.total - 0.5));
    if (Math.cos(wrap(here.yaw - yaw)) < -0.55 && remaining > 14) return { ...base, maneuver: "uturn", text: "Make a U-turn when safe", turnDist: 0 };

    // a warning about tight corners in the road itself (not junctions)
    let bend = "";
    for (let d = 14; d < 60 && s + d + 10 < this.total; d += 8) {
      if (Math.abs(wrap(this.pointAt(s + d + 10).yaw - this.pointAt(s + d - 10).yaw)) > 0.75) {
        bend = "Sharp bend ahead";
        break;
      }
    }

    const turns = this.turns().filter((t) => t.side !== "uturn");
    const turn = turns[0];
    if (!turn) {
      if (remaining < 140) return { ...base, maneuver: "arrive", text: remaining < 40 ? "Destination ahead" : "Continue to your destination", turnDist: Math.round(remaining) };
      return { ...base, maneuver: "straight", text: bend ? "Follow the road" : "Continue straight", hint: bend, turnDist: Math.round(remaining) };
    }
    const dist = Math.max(0, turn.s - s);
    const keep = turn.side.startsWith("keep");
    const side = turn.side.endsWith("left") ? "left" : "right";
    const node = r[turn.k].node;
    const corner = node >= 0 && this.net.nodes[node].edges.length === 2;
    let nth = 0;
    for (let k = 1; k <= turn.k; k++) {
      const n = r[k].node;
      if (n >= 0 && r[k].s > s + 7 && this.net.nodes[n].edges.length > 2) nth++;
    }
    let maneuver: Maneuver = side;
    let text: string;
    if (corner && nth === 0) text = `Follow the road ${side}`;
    else if (keep && nth <= 1) text = `Keep ${side}`;
    else if (!keep && dist < 26) text = `Turn ${side} now`;
    else if (!keep && nth <= 1) text = `Turn ${side} at the next intersection`;
    else if (!keep && nth === 2) text = `Take the second ${side}`;
    else if (!keep && nth === 3) text = `Take the third ${side}`;
    else {
      maneuver = "straight";
      text = bend ? "Follow the road" : "Continue straight";
    }
    let hint = "";
    const next = turns[1];
    if (next && next.s - turn.s < 70 && !next.side.startsWith("keep")) hint = `Then turn ${next.side}`;
    else if (bend && dist > 60) hint = bend;
    else if (maneuver === "straight") hint = `${side === "left" ? "Left" : "Right"} turn in ${Math.round(dist / 10) * 10} m`;
    if (!hint) {
      // signed distance to the right of the road's centre line (right-hand traffic)
      const c = this.pointAt(s);
      const right = (x - c.x) * -Math.cos(c.yaw) + (z - c.z) * Math.sin(c.yaw);
      this.laneT = speed > 6 && right < -1.2 ? this.laneT + dt : 0;
      if (dist < 90 && dist > 26 && side === "right" && right < 1) hint = "Keep right";
      else if (dist < 90 && dist > 26 && side === "left" && right > 3.6) hint = "Keep left";
      else if (this.laneT > 2.5 && dist > 90) hint = "Keep right — oncoming lane";
    }
    return { ...base, maneuver, text, turnDist: Math.round(dist), hint };
  }

  /** True only when the car is really at the destination: at road level, inside it, nothing in between. */
  arrived(x: number, y: number, z: number, dest: Pt, radius = 8.5) {
    const road = this.net.under(dest.x, dest.z);
    return Math.hypot(x - dest.x, z - dest.z) < radius && Math.abs(y - (road?.y ?? 0)) < 2.5 && this.colliders.lineOfSight(x, z, dest.x, dest.z);
  }
}
