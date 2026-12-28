/** Builds everything outside the original downtown: roads, terrain and the five new districts. */
import * as THREE from "three";
import type { City } from "./city";
import { MeshData, box, cyl, gableRoof, planeGeo } from "./geo";
import { buildTowerArchitecture, preserveRoofCapRandom } from "./architecture";
import { CORE_HALF, WORLD, terrainHeight, type Edge, type RoadPoint } from "./roads";
import { rng, textSign } from "./textures";
import type { BodyStyle } from "./types";

type R = () => number;
type P = [number, number, number];
const PAINT = [0x8a1f2b, 0x1f3a6e, 0xd9dde3, 0x20242b, 0x3f6e4a, 0xc7a24a, 0x6a7078];
const pick = <T,>(r: R, a: T[]) => a[Math.floor(r() * a.length)];

/** True when a w×d footprint does not touch any road. */
function free(city: City, x: number, z: number, w: number, d: number, margin = 4) {
  for (let i = 0; i <= 4; i++) {
    for (let j = 0; j <= 4; j++) {
      if (city.net.under(x - w / 2 + (w * i) / 4, z - d / 2 + (d * j) / 4, margin)) return false;
    }
  }
  return true;
}

function solid(city: City, x: number, z: number, w: number, d: number, h: number, color: string) {
  city.colliders.addRect(x, z, w + 0.4, d + 0.4, h);
  city.mapRects.push({ x, z, w, d, c: color });
}

function sign(city: City, text: string, bg: string, fg: string, x: number, y: number, z: number, ry: number, w: number) {
  const tex = textSign(text, bg, fg);
  const m = new THREE.Mesh(new THREE.PlaneGeometry(w, w * 0.19), new THREE.MeshStandardMaterial({ map: tex, emissive: 0xffffff, emissiveMap: tex, emissiveIntensity: 0.55, roughness: 0.5, side: THREE.DoubleSide }));
  m.position.set(x, y, z);
  m.rotation.y = ry;
  city.group.add(m);
}

function industrialSign(city: City, index: number, x: number, y: number, z: number, ry: number, w: number) {
  const g = new THREE.PlaneGeometry(w, w * 0.19), uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (index % 2) * 0.5 + uv.getX(k) * 0.5, 1 - (Math.floor(index / 2) + 1) * 0.5 + uv.getY(k) * 0.5);
  city.batch.add("industrial-signs", g, x, y, z, ry);
}

// ------------------------------------------------------------------ road surfaces, bridges, rails
function ribbon(city: City, e: Edge) {
  const b = city.batch;
  const key = e.kind === "track" ? "trackroad" : "lane";
  const CHUNK = 14;
  for (let start = 0; start + 1 < e.pts.length; start += CHUNK) {
    const m = new MeshData();
    const o = e.pts[start];
    for (let i = start; i < Math.min(start + CHUNK, e.pts.length - 1); i++) {
      const p = e.pts[i], q = e.pts[i + 1];
      const side = (k: number) => {
        const a = e.pts[Math.max(0, k - 1)], c = e.pts[Math.min(e.pts.length - 1, k + 1)];
        const l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
        return [(-(c.z - a.z) / l) * e.half, ((c.x - a.x) / l) * e.half];
      };
      const [px, pz] = side(i), [qx, qz] = side(i + 1);
      const lift = 0.045 + (e.id % 3) * 0.004;
      m.quad(
        [p.x - px - o.x, p.y + lift, p.z - pz - o.z], [p.x + px - o.x, p.y + lift, p.z + pz - o.z],
        [q.x + qx - o.x, q.y + lift, q.z + qz - o.z], [q.x - qx - o.x, q.y + lift, q.z - qz - o.z],
        [0, p.s / 16], [1, p.s / 16], [1, q.s / 16], [0, q.s / 16],
      );
    }
    b.add(key, m.build(), o.x, 0, o.z);
  }
}

/** Raised walkways beside the existing road ribbons; junction mouths stay open. */
function roadside(city: City, e: Edge) {
  if (e.core || (e.kind !== "street" && e.kind !== "industrial")) return;
  const b = city.batch, net = city.net, CHUNK = 28;
  for (let start = 0; start + 1 < e.pts.length; start += CHUNK) {
    const o = e.pts[start], m = new MeshData();
    for (let i = start; i < Math.min(start + CHUNK, e.pts.length - 1); i++) {
      const p = e.pts[i], q = e.pts[i + 1];
      const unit = (k: number): [number, number] => {
        const a = e.pts[Math.max(0, k - 1)], c = e.pts[Math.min(e.pts.length - 1, k + 1)];
        const l = Math.hypot(c.x - a.x, c.z - a.z) || 1;
        return [-(c.z - a.z) / l, (c.x - a.x) / l];
      };
      const [ux, uz] = unit(i), [vx, vz] = unit(i + 1);
      for (const sign of [-1, 1] as const) {
        const mx = (p.x + q.x) / 2 + (ux + vx) * 0.5 * sign * (e.half + 1.5);
        const mz = (p.z + q.z) / 2 + (uz + vz) * 0.5 * sign * (e.half + 1.5);
        if (net.under(mx, mz, 0.25)) continue;
        const point = (r: RoadPoint, x: number, z: number, offset: number): P =>
          [r.x - o.x + x * sign * offset, r.y + 0.14, r.z - o.z + z * sign * offset];
        const a = point(p, ux, uz, e.half + 0.3), bb = point(p, ux, uz, e.half + 2.8);
        const c = point(q, vx, vz, e.half + 2.8), d = point(q, vx, vz, e.half + 0.3);
        const ua: [number, number] = [0, p.s / 4], ub: [number, number] = [1, p.s / 4];
        const uc: [number, number] = [1, q.s / 4], ud: [number, number] = [0, q.s / 4];
        if (sign > 0) m.quad(a, bb, c, d, ua, ub, uc, ud);
        else m.quad(d, c, bb, a, ud, uc, ub, ua);
        const len = Math.hypot(q.x - p.x, q.z - p.z);
        const cx = (p.x + q.x) / 2 + (ux + vx) * 0.5 * sign * (e.half + 0.12);
        const cz = (p.z + q.z) / 2 + (uz + vz) * 0.5 * sign * (e.half + 0.12);
        b.add("solid", box(0.22, 0.20, len + 0.08, 0, 0, 0, 0, -Math.atan2(q.y - p.y, len)), cx, (p.y + q.y) / 2 + 0.10, cz, Math.atan2(q.x - p.x, q.z - p.z), 0xbdb8ae);
      }
    }
    if (m.pos.length) b.add("walk", m.build(), o.x, 0, o.z);
  }
}

/** Bridge-specific structure, kept separate from the shared road ribbon. */
function bridgeDetails(city: City, e: Edge) {
  if (e.kind !== "bridge") return;
  const b = city.batch, net = city.net, step = 8;
  for (let s = 12; s < e.len - 12; s += step) {
    const p = net.at(e, s), q = net.at(e, Math.min(e.len, s + step)), m = net.at(e, Math.min(e.len, s + step / 2));
    const flat = Math.hypot(q.x - p.x, q.z - p.z), len = Math.hypot(flat, q.y - p.y);
    const slope = -Math.atan2(q.y - p.y, flat), yaw = m.yaw;
    for (const side of [-1, 1] as const) {
      const off = (e.half + 0.65) * side;
      const x = m.x + Math.cos(yaw) * off, z = m.z - Math.sin(yaw) * off;
      if (net.under(x, z, -0.2)) continue;
      b.add("walk", box(1.1, 0.16, len + 0.12, 0, 0, 0, 0, slope), x, m.y + 0.16, z, yaw, 0xb8b4ac);
      b.add("solid", box(0.22, 0.32, len + 0.12, 0, 0, 0, 0, slope), x + Math.cos(yaw) * side * 0.58, m.y + 0.30, z - Math.sin(yaw) * side * 0.58, yaw, 0xc8c3b9);
      b.add("metal", box(0.18, 0.65, len + 0.12, 0, 0, 0, 0, slope), x - Math.cos(yaw) * side * 0.48, m.y - 0.43, z + Math.sin(yaw) * side * 0.48, yaw, 0x56636e);
    }
    b.add("solid", box(e.half * 2 + 1.2, 0.32, 0.35), m.x, m.y - 0.62, m.z, yaw, 0x69747d);
    if (Math.round(s / step) % 2 === 0) b.add("solid", box(e.half * 2 - 0.4, 0.012, 0.08), m.x, m.y + 0.075, m.z, yaw, 0x596168);
    if (Math.round(s / step) % 3 === 0) for (const side of [-1, 1] as const) {
      const off = (e.half + 1.0) * side, x = m.x + Math.cos(yaw) * off, z = m.z - Math.sin(yaw) * off;
      b.add("metal", cyl(0.07, 0.11, 5.5, 8), x, m.y + 2.75, z, 0, 0x39434c);
      b.add("metal", box(1.4, 0.10, 0.10), x - Math.cos(yaw) * side * 0.6, m.y + 5.4, z + Math.sin(yaw) * side * 0.6, yaw, 0x39434c);
      b.add("neon", new THREE.SphereGeometry(0.16, 6, 4), x - Math.cos(yaw) * side * 1.15, m.y + 5.32, z + Math.sin(yaw) * side * 1.15, 0, 0xffe0a0);
    }
    if (m.y > 2 && Math.round(s / step) % 4 === 0) for (const side of [-1, 1] as const) {
      const off = (e.half + 1.4) * side, x = m.x + Math.cos(yaw) * off, z = m.z - Math.sin(yaw) * off;
      const ground = terrainHeight(x, z), h = Math.max(2, m.y - ground + 1);
      b.add("solid", cyl(0.65, 1.0, h, 10), x, ground + h / 2, z, 0, 0x8d9295);
      b.add("solid", box(2.2, 0.45, 2.2), x, m.y - 0.75, z, yaw, 0x737d84);
    }
  }
}

function rails(city: City, e: Edge) {
  const bridge = e.kind === "bridge";
  if (!bridge && e.kind !== "mountain") return;
  const b = city.batch, net = city.net;
  const clear = bridge ? 9 : 16; // leave junction mouths open
  for (let s = clear; s < e.len - clear; s += 2.2) {
    const p = net.at(e, s), q = net.at(e, Math.min(e.len, s + 2.2));
    const len = Math.hypot(q.x - p.x, q.z - p.z, q.y - p.y);
    for (const side of [-1, 1]) {
      const off = (e.half + 0.5) * side;
      const x = p.x + Math.cos(p.yaw) * off, z = p.z - Math.sin(p.yaw) * off;
      if (city.net.under(x, z, -0.2)) continue; // another road passes here
      city.colliders.addCircle({ x, z, r: 0.45 });
      const slope = -Math.atan2(q.y - p.y, len);
      b.add("metal", box(0.12, 0.3, len + 0.1, 0, 0, len / 2, 0, slope), x, p.y + 0.72, z, p.yaw, bridge ? 0xd8dde4 : 0xb9bec6);
      if (Math.round(s / 2.2) % 2 === 0) b.add("metal", box(0.14, 0.85, 0.14), x, p.y + 0.42, z, p.yaw, 0x8c929b);
    }
    if (bridge && Math.round(s / 2.2) % 3 === 0) {
      // Follow the arch instead of leaving flat deck slabs through the road surface.
      const deckSlope = -Math.atan2(q.y - p.y, len);
      b.add("solid", box(e.half * 2 + 1.4, 0.7, 6.8, 0, 0, 0, 0, deckSlope), p.x, p.y - 0.4, p.z, p.yaw, 0x9a9da3);
    }
    if (bridge && p.y > 1.5 && Math.round(s / 2.2) % 16 === 0) {
      b.add("solid", box(2.4, p.y + 4, 2.4), p.x, p.y / 2 - 2.6, p.z, p.yaw, 0x8b8e94);
      for (const side of [-1, 1]) {
        const off = (e.half + 1.2) * side;
        b.add("solid", box(0.7, 11, 0.7), p.x + Math.cos(p.yaw) * off, p.y + 4, p.z - Math.sin(p.yaw) * off, p.yaw, 0xc8442f);
        b.add("neon", new THREE.SphereGeometry(0.35, 6, 4), p.x + Math.cos(p.yaw) * off, p.y + 9.8, p.z - Math.sin(p.yaw) * off, 0, 0xffd28a);
      }
    }
  }
}

function roads(city: City) {
  const net = city.net, b = city.batch;
  for (const e of net.edges) {
    if (e.core) continue;
    ribbon(city, e);
    roadside(city, e);
    bridgeDetails(city, e);
    rails(city, e);
    if (e.kind === "mountain" || e.kind === "track" || e.kind === "bridge") continue;
    for (let s = 34; s < e.len - 24; s += 62) {
      const p = net.at(e, s);
      const side = Math.round(s / 62) % 2 ? 1 : -1;
      const off = (e.half + 1.3) * side;
      const x = p.x + Math.cos(p.yaw) * off, z = p.z - Math.sin(p.yaw) * off;
      if (!net.under(x, z, 0.5)) city.props.add("lamp", x, z, p.yaw + (side > 0 ? Math.PI : 0), p.y + 0.05);
    }
  }
  const cap = (half: number) => new THREE.CircleGeometry(half + 0.4, 24).rotateX(-Math.PI / 2);
  for (const n of net.nodes) {
    const es = n.edges.map((id) => net.edges[id]);
    if (es.every((e) => e.core)) continue;
    if (es.some((e) => e.core)) continue; // the downtown junction tile is already there
    const half = Math.max(...es.map((e) => e.half));
    b.add("cross", cap(half), n.x, n.y + 0.062, n.z);
  }
}

// ------------------------------------------------------------------ terrain
export function groundHeightNearRoad(city: City, x: number, z: number) {
  const natural = terrainHeight(x, z);
  const road = city.net.under(x, z, 18);
  if (!road) return natural;
  const t = Math.max(0, Math.min(1, (road.d - road.e.half - 5) / 13));
  return road.y - 0.14 + (natural - road.y + 0.14) * t;
}

function terrain(city: City) {
  const step = 8, tile = 160;
  const x0 = WORLD.minX - 20, x1 = WORLD.maxX + 20, z0 = WORLD.minZ - 40, z1 = -332;
  const low = new THREE.Color(0xc4d6a8), mid = new THREE.Color(0x9fb07c), high = new THREE.Color(0xd4d0c8), c = new THREE.Color();
  for (let tx = x0; tx < x1; tx += tile) {
    for (let tz = z0; tz < z1; tz += tile) {
      const w = Math.min(tile, x1 - tx), d = Math.min(tile, z1 - tz);
      const nx = Math.ceil(w / step), nz = Math.ceil(d / step);
      const g = new THREE.PlaneGeometry(w, d, nx, nz).rotateX(-Math.PI / 2);
      const pos = g.attributes.position;
      const colors = new Float32Array(pos.count * 3);
      const uv = g.attributes.uv;
      for (let i = 0; i < pos.count; i++) {
        const x = pos.getX(i) + tx + w / 2, z = pos.getZ(i) + tz + d / 2;
        const h = z > -333 ? -0.06 : groundHeightNearRoad(city, x, z) - 0.06;
        pos.setY(i, h);
        uv.setXY(i, x / 9, z / 9);
        c.copy(low).lerp(mid, Math.min(1, h / 16));
        if (h > 22) c.lerp(high, Math.min(1, (h - 22) / 12));
        c.toArray(colors, i * 3);
      }
      g.setAttribute("color", new THREE.BufferAttribute(colors, 3));
      g.computeVertexNormals();
      city.batch.add("terrain", g, tx + w / 2, 0, tz + d / 2);
    }
  }
}

// ------------------------------------------------------------------ industrial
function warehouse(city: City, r: R, x: number, z: number, w: number, d: number) {
  const b = city.batch, h = 7 + r() * 5;
  const col = pick(r, [0xb0b8c0, 0xb58a70, 0x91a8b2, 0xc0b296, 0x9a9da4]);
  b.add("warehouse", box(w, h, d), x, h / 2, z, 0, col);
  b.add("shingle", gableRoof(w + 0.6, d + 0.6, 2.2), x, h, z, 0, 0x5c626c);
  // Corrugated walls, loading doors, vents and roof ribs share the existing batches.
  for (const side of [-1, 1]) {
    const faceZ = z + side * (d / 2 + 0.06);
    for (let k = -w / 2 + 4; k < w / 2 - 3; k += 7) {
      b.add("solid", box(4, 4.2, 0.15), x + k, 2.1, faceZ, 0, 0x2b2f36);
      b.add("neon", box(1.4, 0.18, 0.1), x + k, 4.6, faceZ + side * 0.05, 0, 0xffd28a);
    }
    const faceX = x + side * (w / 2 + 0.06);
    for (let k = -d / 2 + 4; k < d / 2 - 3; k += 8) {
      b.add("solid", box(0.15, 3.6, 3.4), faceX, 1.8, z + k, 0, 0x343a40);
      b.add("metal", box(0.18, 0.18, 3.7), faceX + side * 0.04, 4.05, z + k, 0, 0x9aa2a8);
    }
  }
  const roofAngle = Math.atan2(2.2, d / 2), roofRib = Math.hypot(d / 2, 2.2);
  for (let k = -w / 2 + 3; k < w / 2 - 2; k += 5) for (const side of [-1, 1]) {
    b.add("metal", box(0.12, 0.08, roofRib, 0, 0, 0, 0, side * roofAngle), x + k, h + 1.12, z + side * d / 4, 0, 0x737b83);
  }
  const vent = Math.abs(Math.sin(x * 3.7 + z * 8.1)) % 1;
  b.add("metal", box(1.8, 0.8, 1.4), x + (vent - 0.5) * w * 0.45, h + 2.45, z, 0, 0x8e969c);
  const detail = rng(Math.round((x + 1000) * 73 + (z + 1000) * 31));
  // Loading canopies and pipe runs make every warehouse frontage read at street level.
  for (const side of [-1, 1] as const) {
    const faceZ = z + side * (d / 2 + 0.06), faceX = x + side * (w / 2 + 0.06);
    for (let k = -w / 2 + 4; k < w / 2 - 3; k += 7) {
      if (Math.round(k * 3 + side) % 3 !== 0) continue;
      b.add("metal", box(4.6, 0.16, 1.8), x + k, 4.72, faceZ + side * 0.9, 0, 0x59636b);
      for (const dx of [-1.8, 1.8]) b.add("metal", box(0.10, 2.6, 0.10), x + k + dx, 3.42, faceZ + side * 1.65, 0, 0x707b82);
      b.add("neon", box(3.8, 0.06, 0.08), x + k, 4.60, faceZ + side * 1.72, 0, 0xffd28a);
    }
    for (let k = -d / 2 + 4; k < d / 2 - 3; k += 8) {
      if (Math.round(k * 2 + side) % 3 !== 0) continue;
      b.add("metal", box(1.8, 0.16, 4.6), faceX + side * 0.9, 4.72, z + k, 0, 0x59636b);
      for (const dz of [-1.8, 1.8]) b.add("metal", box(0.10, 2.6, 0.10), faceX + side * 1.65, 3.42, z + k + dz, 0, 0x707b82);
      b.add("neon", box(0.08, 0.06, 3.8), faceX + side * 1.72, 4.60, z + k, 0, 0xffd28a);
    }
    b.add("metal", box(w * 0.82, 0.12, 0.12), x, 5.55, faceZ + side * 0.16, 0, 0x8a6a52);
    for (let k = -w * 0.36; k < w * 0.36; k += 8) b.add("metal", box(0.10, 0.42, 0.18), x + k, 5.35, faceZ + side * 0.12, 0, 0x59636b);
    b.add("metal", box(0.12, 0.12, d * 0.82), faceX + side * 0.16, 5.55, z, 0, 0x8a6a52);
    for (let k = -d * 0.36; k < d * 0.36; k += 8) b.add("metal", box(0.18, 0.42, 0.10), faceX + side * 0.12, 5.35, z + k, 0, 0x59636b);
  }
  const label = Math.abs(Math.round(x * 3 + z * 7)) % 4, signY = Math.min(5.9, h - 1.5);
  const frontWidth = Math.min(13, w * 0.32), sideWidth = Math.min(13, d * 0.32);
  if (frontWidth > 4) for (const side of [-1, 1] as const) industrialSign(city, label, x, signY, z + side * (d / 2 + 0.22), side > 0 ? 0 : Math.PI, frontWidth);
  if (sideWidth > 4) for (const side of [-1, 1] as const) industrialSign(city, label, x + side * (w / 2 + 0.22), signY, z, side > 0 ? Math.PI / 2 : -Math.PI / 2, sideWidth);
  for (let i = 0; i < 3; i++) {
    const hx = x + (detail() - 0.5) * Math.max(0, w - 8), hz = z + (detail() - 0.5) * Math.max(0, d - 6);
    b.add("metal", box(2.4, 0.65, 1.8), hx, h + 2.35, hz, 0, 0x9aa4aa);
    b.add("metal", cyl(0.55, 0.55, 0.12, 12), hx, h + 2.72, hz, 0, 0x59636b);
    if (i === 0) b.add("metal", box(2.8, 0.10, 1.2), x - w * 0.22, h + 2.28, z + d * 0.18, 0, 0x7fa4b5);
  }
  solid(city, x, z, w, d, h + 2, "#8d7a68");
}

function containers(city: City, r: R, x: number, z: number) {
  const b = city.batch;
  for (let row = 0; row < 3; row++) {
    const n = 1 + Math.floor(r() * 3);
    for (let k = 0; k < n; k++) {
      const cx = x + (r() - 0.5) * 0.4, cz = z + row * 3;
      const color = pick(r, [0xb8402f, 0x2a6aa8, 0x3d8a52, 0xd29a2e, 0x6b6f76]);
      b.add("metal", box(6.2, 2.5, 2.5), cx, 1.3 + k * 2.55, cz, 0, color);
      for (let rib = -2.7; rib <= 2.7; rib += 0.55) for (const side of [-1, 1] as const) {
        b.add("metal", box(0.12, 2.35, 0.06), cx + rib, 1.3 + k * 2.55, cz + side * 1.27, 0, color);
      }
    }
  }
  solid(city, x, z + 3, 6.2, 8.6, 5, "#a0644a");
}

function industrial(city: City) {
  const b = city.batch, r = rng(8001);
  const xs = [-720, -576, -448, -320], zs = [-332, -192, -64, 64, 192, 320];
  for (let i = 0; i < xs.length - 1; i++) {
    for (let j = 0; j < zs.length - 1; j++) {
      const x0 = xs[i] + 16, x1 = xs[i + 1] - 16, z0 = zs[j] + 16, z1 = zs[j + 1] - 16;
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0, d = z1 - z0;
      b.add(r() < 0.5 ? "dirt" : "paving", planeGeo(w + 12, d + 12, 8), cx, 0.02, cz);
      // Painted yard lanes and a simple perimeter rail give each block a working-district identity.
      for (let k = -w / 2 + 5; k < w / 2 - 5; k += 8) {
        b.add("solid", box(4.2, 0.025, 0.12), cx + k, 0.055, z0 + 4, 0, 0xd6b44a);
        b.add("solid", box(4.2, 0.025, 0.12), cx + k, 0.055, z1 - 4, 0, 0xd6b44a);
      }
      for (let k = -d / 2 + 5; k < d / 2 - 5; k += 8) {
        b.add("solid", box(0.12, 0.025, 4.2), x0 + 4, 0.055, cz + k, 0, 0xd6b44a);
        b.add("solid", box(0.12, 0.025, 4.2), x1 - 4, 0.055, cz + k, 0, 0xd6b44a);
      }
      for (let k = -w / 2 + 3; k < w / 2 - 3; k += 6) b.add("metal", box(0.10, 1.1, 0.10), cx + k, 0.55, z0 + 2, 0, 0x707b82);
      b.add("metal", box(w - 4, 0.10, 0.10), cx, 1.0, z0 + 2, 0, 0x8a959c);
      for (let a = 0; a < 2; a++) {
        for (let c = 0; c < 2; c++) {
          const x = x0 + (w / 4) * (1 + 2 * a), z = z0 + (d / 4) * (1 + 2 * c);
          const fw = Math.min(44, w / 2 - 10), fd = Math.min(38, d / 2 - 14);
          if (fw < 10 || fd < 8) continue;
          const roll = r();
          if (roll < 0.5 && free(city, x, z, fw, fd, 6)) warehouse(city, r, x, z, fw, fd);
          else if (roll < 0.75 && free(city, x, z, 8, 12, 6)) containers(city, r, x, z - 3);
          else if (roll < 0.88 && free(city, x, z, 14, 14, 6)) {
            for (const o of [-4, 4]) {
              b.add("metal", cyl(3.4, 3.4, 9, 16), x + o, 4.5, z, 0, 0xd8dce0);
              b.add("solid", new THREE.SphereGeometry(3.4, 12, 6, 0, Math.PI * 2, 0, Math.PI / 2), x + o, 9, z, 0, 0xc4c8ce);
              city.colliders.addCircle({ x: x + o, z, r: 3.5 });
            }
          } else for (let k = 0; k < 8; k++) {
            const px = x + (r() - 0.5) * 14, pz = z + (r() - 0.5) * 14;
            if (free(city, px, pz, 2, 2, 2)) city.props.add(k % 2 ? "crate" : "barrier", px, pz, r() * 6);
          }
        }
      }
    }
  }
  // the Ironside smoke stacks, visible from anywhere in the west
  for (const [x, z] of [[-628, 8], [-612, -6], [-644, -10]]) {
    if (!free(city, x, z, 6, 6, 3)) continue;
    b.add("solid", cyl(2, 2.8, 46, 14), x, 23, z, 0, 0xb9b2a6);
    for (const y of [36, 43]) b.add("solid", cyl(2.35, 2.35, 3, 14), x, y, z, 0, 0xc0392b);
    b.add("neon", new THREE.SphereGeometry(0.5, 6, 4), x, 46.6, z, 0, 0xff2a2a);
    city.colliders.addCircle({ x, z, r: 2.8 });
    city.chimneys.push(new THREE.Vector3(x, 47, z));
  }
  sign(city, "IRONSIDE FREIGHT", "#1c2430", "#ffb020", -648, 9, -178, 0, 26);
  city.addRamp(-512, -32, Math.PI / 2, 9, 5.5, 2.4);
  city.addRamp(-610, 256, -Math.PI / 2, 8, 5, 2);
}

// ------------------------------------------------------------------ commercial
function commercial(city: City) {
  const b = city.batch, r = rng(9002);
  const names: [string, string][] = [["MEGAMART", "#c0392b"], ["CINEPLEX 12", "#4a235a"], ["AUTO PLAZA", "#1f618d"], ["GARDEN CENTRE", "#196f3d"], ["ELECTRO WORLD", "#b9770e"], ["FOOD HALL", "#873600"]];
  let n = 0;
  for (const [x0, x1] of [[-720, -576], [-576, -448], [-448, -320]]) {
    for (const [z0, z1] of [[320, 448], [448, 576]]) {
      const cx = (x0 + x1) / 2, cz = (z0 + z1) / 2, w = x1 - x0 - 30, d = z1 - z0 - 30;
      b.add("paving", planeGeo(w + 12, d + 12, 8), cx, 0.02, cz);
      const [name, bg] = names[n++ % names.length];
      const bw = w - 24, bd = 32, bz = z0 + 16 + bd / 2;
      if (free(city, cx, bz, bw, bd, 5)) {
        const h = 9 + r() * 4;
        // Keep the legacy paint/shopfront draw order for the surrounding streets.
        const paint = pick(r, PAINT);
        const floors = Math.max(3, Math.round(h / 3.3));
        city.shopRing(cx, bz, bw, bd, r, [0, 1]);
        const top = buildTowerArchitecture(city, { x: cx, z: bz, w: bw, d: bd, floors, style: "modern", face: [0, 1], tint: 0xe4e0d8, base: 0, hero: true });
        b.add("solid", box(bw + 0.6, 1.2, bd + 0.6), cx, top, bz, 0, paint);
        sign(city, name, bg, "#ffffff", cx, top - 2.2, bz + bd / 2 + 0.5, 0, Math.min(34, bw * 0.6));
        // The original commercial collision height was based on the continuous h.
        solid(city, cx, bz, bw + 0.8, bd + 0.8, h + 1, "#b08a9a");
      }
      for (const row of [z1 - 40, z1 - 25]) {
        for (let x = cx - w / 2 + 6; x < cx + w / 2 - 4; x += 3.4) {
          if (r() > 0.42 || !free(city, x, row, 2.4, 5.2, 3)) continue;
          city.factory.bake(b, pick<BodyStyle>(r, ["sedan", "hatch", "suv", "van"]), x, 0.06, row, r() < 0.5 ? 0 : Math.PI, pick(r, PAINT));
          city.colliders.addRect(x, row, 2, 4.6, 1.6);
        }
      }
      for (const x of [cx - w / 2 + 2, cx + w / 2 - 2]) city.tree("palm", x, z1 - 17, 1, 0.02);
      city.person("wander", cx, z1 - 32, { w: w - 20, d: 8 });
      city.person("wander", cx, z0 + 52, { w: w - 30, d: 4, dog: n % 3 === 0 });
    }
  }
  // Westfield pylon
  b.add("metal", box(1.6, 30, 1.6), -502, 15, 392, 0, 0x9aa0a8);
  city.colliders.addCircle({ x: -502, z: 392, r: 1.3 });
  for (const [k, t] of ["WESTFIELD", "SHOP • DINE", "OPEN LATE"].entries()) sign(city, t, ["#c2185b", "#00838f", "#ef6c00"][k], "#ffffff", -502, 29 - k * 3.6, 392.9, 0, 15);
}

// ------------------------------------------------------------------ residential (houses follow the streets, curves included)
function residential(city: City) {
  const b = city.batch, net = city.net, r = rng(7003);
  const colors = [0xf6e6c4, 0xcfe2ee, 0xefcdc3, 0xd8e9cc, 0xfffdf6, 0xf3d994, 0xbccade];
  const placed: { x: number; z: number }[] = [];
  for (const e of net.edges) {
    if (e.core || e.kind !== "street" || !e.pts.every((p) => p.z > 318 && p.x > -330 && p.x < 330)) continue;
    for (let s = 20; s < e.len - 14; s += 17) {
      const p = net.at(e, s);
      for (const side of [-1, 1]) {
        const off = 19 * side;
        const x = p.x + Math.cos(p.yaw) * off, z = p.z - Math.sin(p.yaw) * off;
        if (x < -312 || x > 322 || z < 345 || z > 610) continue;
        if (!free(city, x, z, 13, 13, 5) || placed.some((q) => Math.hypot(q.x - x, q.z - z) < 14)) continue;
        placed.push({ x, z });
        // square to the street, front door facing it
        const yaw = Math.round((p.yaw - (side * Math.PI) / 2) / (Math.PI / 2)) * (Math.PI / 2);
        const h = r() < 0.6 ? 5.8 : 3.3;
        b.add("grass", planeGeo(15, 15, 4), x, 0.03, z);
        b.add("house", city.houseGeo(8.6, h, 7.4), x, 0.04, z, yaw, pick(r, colors));
        b.add("shingle", gableRoof(9.4, 8.6, 2.4), x, 0.04 + h, z, yaw, pick(r, [0x9a4232, 0x565c69, 0x7a5a46, 0x36564a]));
        solid(city, x, z, 8.6, 8.6, h + 2, "#b3a089");
        if (r() < 0.6) city.tree("oak", x + Math.cos(yaw) * 7, z - Math.sin(yaw) * 7, 0.75, 0.04);
        if (r() < 0.5) city.tree("bush", x + Math.sin(yaw) * 5 + 3 * Math.cos(yaw), z + Math.cos(yaw) * 5 - 3 * Math.sin(yaw), 0.9, 0.04);
        if (r() < 0.16) city.person("wander", x + Math.sin(yaw) * 7, z + Math.cos(yaw) * 7, { w: 6, d: 4, dog: r() < 0.4 });
      }
    }
  }
  // Maple water tower
  const x = -128, z = 482;
  for (const sx of [-3, 3]) for (const sz of [-3, 3]) b.add("metal", box(0.5, 18, 0.5), x + sx, 9, z + sz, 0, 0x8c929b);
  b.add("solid", cyl(5.4, 5.4, 7, 18), x, 21, z, 0, 0x7fb3d5);
  b.add("solid", new THREE.ConeGeometry(5.8, 3, 18), x, 26, z, 0, 0x5d6d7e);
  city.colliders.addRect(x, z, 7, 7, 4);
  sign(city, "MAPLE HEIGHTS", "#eaf2f8", "#1a5276", x, 21, z + 5.6, 0, 10);
}

// ------------------------------------------------------------------ coast
function coast(city: City) {
  const r = rng(6004);
  // Pelican Key's sand and grass caps are shaped in coast.ts. The old
  // rectangular underlays extended into the water and across bridge channels.
  const hotel = (x: number, z: number, floors: number) => {
    const w = 26.4, d = 19.8;
    if (!free(city, x, z, w, d, 6)) return;
    city.shopRing(x, z, w, d, r, [-1, 0]);
    preserveRoofCapRandom(r, 4.36 + floors * 3.3, false);
    buildTowerArchitecture(city, { x, z, w, d, floors, style: "modern", face: [-1, 0], tint: 0xfff1e0, base: 4.36, hero: floors >= 8 });
    solid(city, x, z, w, d, 4.4 + floors * 3.3, "#d8b9a0");
  };
  hotel(540, -104, 7);
  hotel(590, -118, 9);
  hotel(540, 104, 6);
  hotel(592, 118, 8);
  sign(city, "PELICAN KEY", "#0e6655", "#ffffff", 500, 6, -20, -Math.PI / 2, 16);
  for (let z = -170; z <= 170; z += 24) for (const x of [494, 466]) if (free(city, x, z, 1, 1, 2) && x > 480) city.tree("palm", x, z + r() * 6, 1.1, 0);
  for (let k = 0; k < 60; k++) {
    const x = 500 + r() * 170, z = -190 + r() * 380;
    if (!free(city, x, z, 3, 3, 4)) continue;
    if (k % 4 === 0) {
      city.props.add("umbrella", x, z, r() * 6, 0);
      city.person("sit", x + 1.2, z, { yaw: -Math.PI / 2 });
    } else if (k % 4 === 1) city.tree("palm", x, z, 1, 0);
    else city.tree("bush", x, z, 1.2, 0);
  }
  city.addRamp(625, 45, Math.PI, 9, 5, 2.4);
}

// ------------------------------------------------------------------ mountains
function mountain(city: City) {
  const b = city.batch, net = city.net, r = rng(5005);
  let n = 0;
  for (let tries = 0; tries < 6000 && n < 1500; tries++) {
    const x = WORLD.minX + r() * (WORLD.maxX - WORLD.minX - 60), z = WORLD.minZ - 30 + r() * (-345 - WORLD.minZ + 30);
    if (net.under(x, z, 7) || Math.hypot(x - 70, z + 852) < 24) continue;
    const y = groundHeightNearRoad(city, x, z) - 0.2;
    city.veg.add(n % 7 === 0 ? "pine" : "forest", x, z, 0.9 + r() * 0.8, y);
    n++;
    if (n % 9 === 0) {
      const rx = x + 5, rz = z + 3;
      if (!net.under(rx, rz, 6)) b.add("solid", new THREE.IcosahedronGeometry(1 + r() * 2.4, 0), rx, groundHeightNearRoad(city, rx, rz) + 0.3, rz, r() * 6, 0x80807a);
    }
  }
  // Ridge Tunnel on the straight part of Ridge Road
  const x = 192, z0 = -486, z1 = -404;
  const y = terrainHeight(192, -445);
  for (let z = z0; z < z1; z += 8.2) {
    const yz = terrainHeight(192, z + 4.1);
    b.add("solid", box(17, 1, 8.3), x, yz + 6.6, z + 4.1, 0, 0x6e6a64);
    for (const s of [-1, 1]) {
      b.add("solid", box(1.2, 7, 8.3), x + s * 7.9, yz + 3.2, z + 4.1, 0, 0x78736b);
      b.add("neon", box(0.2, 0.16, 3), x + s * 7.2, yz + 4.8, z + 4.1, 0, 0xffc46b);
    }
  }
  for (const s of [-1, 1]) city.colliders.addRect(x + s * 8, (z0 + z1) / 2, 1.2, z1 - z0, 60);
  for (const z of [z0, z1]) b.add("solid", new THREE.TorusGeometry(8.4, 1.2, 6, 20, Math.PI), x, terrainHeight(192, z) + 0.4, z, 0, 0x57524b);
  city.covers.push({ id: "ridge", minX: x - 8, maxX: x + 8, minZ: z0, maxZ: z1 });
  city.discoveries.push({ id: "ridge", name: "Ridge Tunnel", x, z: -445, r: 16 });
  void y;
  // summit observatory + radio mast
  const ox = 70, oz = -852, oy = terrainHeight(ox, oz);
  b.add("solid", cyl(7, 8, 8, 20), ox, oy + 3, oz, 0, 0xe8e6e0);
  b.add("metal", new THREE.SphereGeometry(7.2, 20, 10, 0, Math.PI * 2, 0, Math.PI / 2), ox, oy + 7, oz, 0, 0xcfd6de);
  city.colliders.addCircle({ x: ox, z: oz, r: 8 });
  const mx = 32, mz = -872, my = terrainHeight(mx, mz);
  b.add("metal", cyl(0.25, 0.9, 40, 6), mx, my + 20, mz, 0, 0xc0392b);
  for (const h of [20, 40]) b.add("neon", new THREE.SphereGeometry(0.55, 6, 4), mx, my + h, mz, 0, 0xff2222);
  city.colliders.addCircle({ x: mx, z: mz, r: 1 });
  sign(city, "GREYSPINE SUMMIT", "#2e4053", "#ffffff", 40, terrainHeight(40, -815) + 4, -815, 0, 15);
}

// ------------------------------------------------------------------ limits
function boundaries(city: City) {
  const { minX, maxX, minZ, maxZ } = WORLD, b = city.batch, c = city.colliders;
  c.addBox({ minX: minX - 30, maxX: minX, minZ: minZ - 30, maxZ: maxZ + 30, h: 2 });
  c.addBox({ minX: maxX, maxX: maxX + 30, minZ: minZ - 30, maxZ: maxZ + 30, h: 2 });
  c.addBox({ minX: minX - 30, maxX: maxX + 30, minZ: minZ - 30, maxZ: minZ, h: 2 });
  c.addBox({ minX: minX - 30, maxX: maxX + 30, minZ: maxZ, maxZ: maxZ + 30, h: 2 });
  for (let z = minZ; z < maxZ; z += 6) b.add("metal", box(0.12, 0.8, 0.12), minX + 0.3, terrainHeight(minX, z) + 0.4, z, 0, 0x9aa0a8);
  // guard rail between the promenade and the sea, open where the bridges leave
  const gaps = [[-204, -180], [180, 204], [564, 590]];
  const coastX = CORE_HALF + 46;
  for (let z = minZ; z < maxZ; z += 2) {
    if (gaps.some(([a, d]) => z >= a && z < d) || city.net.under(coastX, z + 1, 1.5)) continue;
    c.addBox({ minX: coastX, maxX: coastX + 2, minZ: z, maxZ: z + 2, h: 2 });
    if (z % 4 === 0 && z > -340) b.add("metal", box(0.1, 0.9, 3.9), coastX, 0.45, z + 2, 0, 0xc4c9d0);
  }
  // Pelican Key shoreline: walls wherever there is sea and no road
  const inside = (x: number, z: number) => {
    const u = (x - 575) / 128, v = z / 248;
    return x > coastX - 2 && u * u * u * u + v * v * v * v < 1;
  };
  for (let x = coastX + 2; x < 716; x += 3) {
    for (let z = -262; z < 262; z += 3) {
      if (inside(x, z) || city.net.under(x, z, 1.5)) continue;
      const edge = inside(x + 3, z) || inside(x - 3, z) || inside(x, z + 3) || inside(x, z - 3);
      if (edge) c.addRect(x, z, 3.2, 3.2, 2);
    }
  }
}

export function buildDistricts(city: City) {
  roads(city);
  terrain(city);
  industrial(city);
  commercial(city);
  residential(city);
  coast(city);
  mountain(city);
  boundaries(city);
  city.discoveries.push(
    { id: "stacks", name: "Ironside Stacks", x: -600, z: 16, r: 36 },
    { id: "westfield", name: "Westfield Pylon", x: -502, z: 392, r: 30 },
    { id: "watertower", name: "Maple Water Tower", x: -128, z: 482, r: 30 },
    { id: "pelican", name: "Pelican Key", x: 500, z: 0, r: 30 },
    { id: "summit", name: "Greyspine Summit", x: 40, z: -800, r: 26 },
    { id: "goat", name: "Goat Track", x: 40, z: -585, r: 24 },
  );
}
