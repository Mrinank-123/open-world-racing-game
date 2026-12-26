/**
 * Road routing for police units.
 *
 * The player navigator and traffic already share RoadNet. This router adds the
 * directed-edge search and route projection needed by AI drivers without
 * changing either of those systems. A route is a list of points sampled from
 * the original road geometry; following it never moves a car by snapping it to
 * a road or to its destination.
 */
import type { ColliderGrid, Hit } from "./collision";
import type { RoadNet, Snap } from "./roads";

export interface RoutePoint {
  x: number;
  y: number;
  z: number;
  yaw: number;
  /** Distance along the complete route, in metres. */
  s: number;
  /** Junction index at a road join, or -1 along an edge. */
  node: number;
  half: number;
}
export interface RouteProjection { s: number; d: number }

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const TURN_COST = 14;
const EPS = 1e-6;

export class PursuitRouter {
  private blocked = new Set<number>();

  constructor(private net: RoadNet, private colliders: ColliderGrid) {
    // Use the same static-obstruction semantics as the player navigator. The
    // result is computed once and shared by every unit.
    const hit: Hit = { nx: 0, nz: 0, pen: 0 };
    for (const e of net.edges) {
      for (let s = 0; s <= e.len; s += 3) {
        const p = net.at(e, s);
        if (colliders.hit(p.x, p.z, 1.35, hit)) {
          this.blocked.add(e.id);
          break;
        }
      }
    }
  }

  /** Nearest usable road point, preferring a point the car can actually reach. */
  snap(x: number, z: number, max = 180): Snap | null {
    const found = this.net.closest(x, z, max).filter((f) => !this.blocked.has(f.e.id));
    const usable = found.find((f) => {
      if (f.d < f.e.half + 1) return true;
      const p = this.net.at(f.e, f.s);
      return this.colliders.lineOfSight(x, z, p.x, p.z);
    }) ?? found[0];
    if (usable) return { ...this.net.at(usable.e, usable.s), e: usable.e, s: usable.s, d: usable.d };
    const fallback = this.net.nearest(x, z, 2000);
    return fallback && !this.blocked.has(fallback.e.id) ? fallback : null;
  }

  /** Snap the start using travel heading as well as distance at junctions. */
  private snapStart(x: number, z: number, yaw: number, max: number): Snap | null {
    const found = this.net.closest(x, z, max);
    let best: { f: (typeof found)[number]; score: number } | null = null;
    for (const f of found) {
      const p = this.net.at(f.e, f.s);
      const alignment = Math.abs(Math.cos(wrap(p.yaw - yaw)));
      const score = f.d - alignment * 18 + (this.blocked.has(f.e.id) ? 25 : 0);
      if (!best || score < best.score) best = { f, score };
    }
    if (!best) return null;
    const f = best.f;
    return { ...this.net.at(f.e, f.s), e: f.e, s: f.s, d: f.d };
  }

  /**
   * A* over directed road edges. State = edge * 2 + direction (0: a→b,
   * 1: b→a). The cost stored for a state is the distance to its END node.
   * `avoidEdge` is a soft penalty for normal replanning; hard avoidance is
   * useful when validating that a roadblock leaves another route available.
   */
  plan(
    sx: number, sz: number, syaw: number, speed: number,
    gx: number, gz: number, avoidEdge = -1, hardAvoid = false,
  ): RoutePoint[] {
    const net = this.net;
    const q = this.snapStart(sx, sz, syaw, 140) ?? this.snap(sx, sz, 140);
    const goal = this.snap(gx, gz, 500);
    if (!q || !goal || (hardAvoid && goal.e.id === avoidEdge)) return [];

    const N = net.edges.length * 2;
    const g = new Float64Array(N).fill(Infinity);
    const parent = new Int32Array(N).fill(-1);
    const done = new Uint8Array(N);
    // Parallel arrays avoid allocating a heap object for every relaxation.
    const open: number[] = [];
    const openScore: number[] = [];
    const endNode = (st: number) => (st & 1 ? net.edges[st >> 1].a : net.edges[st >> 1].b);
    const h = (st: number) => {
      const n = net.nodes[endNode(st)];
      return Math.hypot(n.x - goal.x, n.z - goal.z) * 0.45;
    };
    const less = (a: number, b: number) => openScore[a] < openScore[b] || (openScore[a] === openScore[b] && open[a] < open[b]);
    const push = (st: number, cost: number, from: number) => {
      if (cost >= g[st] - EPS || done[st]) return;
      g[st] = cost;
      parent[st] = from;
      // Binary min-heap, with parallel score/state arrays.
      let i = open.length;
      open.push(st);
      openScore.push(cost + h(st));
      while (i > 0) {
        const p = (i - 1) >> 1;
        if (!less(i, p)) break;
        [open[p], open[i]] = [open[i], open[p]];
        [openScore[p], openScore[i]] = [openScore[i], openScore[p]];
        i = p;
      }
    };
    const pop = (): number => {
      const root = open[0];
      const lastState = open.pop()!;
      const lastScore = openScore.pop()!;
      if (open.length) {
        open[0] = lastState;
        openScore[0] = lastScore;
        let i = 0;
        for (;;) {
          const l = i * 2 + 1, r = l + 1;
          let smallest = i;
          if (l < open.length && less(l, smallest)) smallest = l;
          if (r < open.length && less(r, smallest)) smallest = r;
          if (smallest === i) break;
          [open[i], open[smallest]] = [open[smallest], open[i]];
          [openScore[i], openScore[smallest]] = [openScore[smallest], openScore[i]];
          i = smallest;
        }
      }
      return root;
    };

    const facing = (s: number, dir: number) => Math.cos(wrap(net.at(q.e, s).yaw + (dir ? Math.PI : 0) - syaw));
    const uTurn = speed > 4 ? 180 : 55;
    let best = Infinity;
    let bestFrom = -1;
    let bestState = -1;

    // Start on either direction of the current edge. The initial cost is the
    // distance remaining to that direction's end node.
    for (const dir of [0, 1]) {
      const rest = dir ? q.s : q.e.len - q.s;
      const back = facing(q.s, dir) < -0.25 && rest > 4 ? uTurn : 0;
      push(q.e.id * 2 + dir, rest + back, -1);
      // The destination may be on the current edge, before any junction.
      if (goal.e === q.e && (dir ? goal.s <= q.s : goal.s >= q.s)) {
        const c = Math.abs(goal.s - q.s) + back;
        if (c < best) {
          best = c;
          bestFrom = -1;
          bestState = q.e.id * 2 + dir;
        }
      }
    }

    while (open.length) {
      const cur = pop();
      if (done[cur]) continue;
      done[cur] = 1;
      if (g[cur] >= best) continue;
      const node = endNode(cur), e = net.edges[cur >> 1];
      const inYaw = net.exitYaw(e, node) + Math.PI;
      for (const id of net.nodes[node].edges) {
        if (this.blocked.has(id) || (hardAvoid && id === avoidEdge)) continue;
        const f = net.edges[id];
        const dir = f.a === node ? 0 : 1;
        let penalty = id === avoidEdge ? 220 : 0;
        if (id === e.id) penalty += uTurn;
        else if (Math.abs(wrap(net.exitYaw(f, node) - inYaw)) > 0.6 && net.nodes[node].edges.length > 2) penalty += TURN_COST;
        if (f.kind === "track") penalty += f.len * 0.12;
        const base = g[cur] + penalty;
        const st = id * 2 + dir;
        if (f === goal.e) {
          // Finish at the goal's projection rather than driving to the far end
          // of the road and then reversing.
          const toGoal = dir ? f.len - goal.s : goal.s;
          const c = base + toGoal;
          if (c < best) {
            best = c;
            bestFrom = cur;
            bestState = st;
          }
        }
        push(st, base + f.len, cur);
      }
    }
    if (bestState < 0) return [];

    // Reconstruct the directed-edge chain. Terminal states are deliberately
    // not pushed into the heap, so their parent is bestFrom rather than a
    // potentially later, unrelated relaxation.
    const chain: number[] = [bestState];
    if (bestFrom >= 0) {
      for (let st = bestFrom; st >= 0; st = parent[st]) chain.unshift(st);
    }

    const pts: RoutePoint[] = [];
    let distance = 0;
    const add = (p: { x: number; y: number; z: number }, yaw: number, node = -1, half = 7) => {
      const last = pts[pts.length - 1];
      if (last) {
        const d = Math.hypot(p.x - last.x, p.z - last.z);
        if (d < 0.08) {
          if (node >= 0) last.node = node;
          last.half = half;
          return;
        }
        distance += d;
      }
      pts.push({ x: p.x, y: p.y, z: p.z, yaw, s: distance, node, half });
    };

    chain.forEach((st, i) => {
      const e = net.edges[st >> 1], dir = st & 1;
      const first = i === 0, last = i === chain.length - 1;
      const from = first ? q.s : dir ? e.len : 0;
      const to = last ? goal.s : dir ? 0 : e.len;
      const lo = Math.min(from, to), hi = Math.max(from, to);
      const values = [from];
      const middle = e.pts.filter((p) => p.s > lo + 0.15 && p.s < hi - 0.15).map((p) => p.s);
      // Keep the endpoints in travel order. Reversing the whole ascending
      // list also reversed the start point and produced discontinuous routes
      // on every b→a edge.
      if (from > to) middle.reverse();
      values.push(...middle, to);
      const yaw = (p: { yaw: number }) => dir ? wrap(p.yaw + Math.PI) : p.yaw;
      const entryNode = dir ? e.b : e.a;
      const exitNode = dir ? e.a : e.b;
      values.forEach((s, k) => {
        const p = net.at(e, s);
        const node = k === 0 && !first ? entryNode : k === values.length - 1 && !last ? exitNode : -1;
        add(p, yaw(p), node, e.half);
      });
    });
    return pts;
  }

  /** Project onto the route, preferring the nearby portion after the last frame. */
  project(route: RoutePoint[], x: number, z: number, progress = 0): RouteProjection {
    if (!route.length) return { s: 0, d: Infinity };
    if (route.length === 1) return { s: 0, d: Math.hypot(x - route[0].x, z - route[0].z) };
    let best = { d: Infinity, s: 0 };
    const visit = (k: number) => {
      const a = route[k], b = route[k + 1];
      const dx = b.x - a.x, dz = b.z - a.z;
      const ll = dx * dx + dz * dz;
      if (ll < EPS) return;
      const t = Math.max(0, Math.min(1, ((x - a.x) * dx + (z - a.z) * dz) / ll));
      const d = Math.hypot(x - a.x - dx * t, z - a.z - dz * t);
      const s = a.s + (b.s - a.s) * t;
      if (d < best.d - 0.01 || (d < best.d + 0.5 && s > best.s)) best = { d, s };
    };
    // Most frames only need the local portion of a long route.
    for (let k = 0; k + 1 < route.length; k++) {
      if (route[k + 1].s < progress - 60 || route[k].s > progress + 90) continue;
      visit(k);
    }
    if (best.d === Infinity) for (let k = 0; k + 1 < route.length; k++) visit(k);
    return best;
  }

  pointAt(route: RoutePoint[], s: number): RoutePoint {
    if (!route.length) return { x: 0, y: 0, z: 0, yaw: 0, s: 0, node: -1, half: 7 };
    if (route.length === 1 || s <= 0) return route[0];
    const total = route[route.length - 1].s;
    if (s >= total) return route[route.length - 1];
    let lo = 0, hi = route.length - 1;
    while (hi - lo > 1) {
      const m = (lo + hi) >> 1;
      if (route[m].s <= s) lo = m;
      else hi = m;
    }
    const a = route[lo], b = route[hi];
    const t = Math.max(0, Math.min(1, (s - a.s) / (b.s - a.s || 1)));
    return {
      x: a.x + (b.x - a.x) * t,
      y: a.y + (b.y - a.y) * t,
      z: a.z + (b.z - a.z) * t,
      yaw: Math.atan2(b.x - a.x, b.z - a.z),
      s,
      node: t < 0.5 ? a.node : b.node,
      half: t < 0.5 ? a.half : b.half,
    };
  }
}
