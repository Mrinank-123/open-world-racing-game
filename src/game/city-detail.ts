import * as THREE from "three";
import type { City } from "./city";
import { box, cyl, planeGeo } from "./geo";
import { rng } from "./textures";

/** Deterministic, visual-only dressing for the existing map. */
export function addCityDetails(city: City) {
  const r = rng(0x51c0a57);
  roadWear(city, r);
  streetFurniture(city, r);
  junctionSigns(city, r);
  coastVegetation(city, r);
}

function surfaceY(e: { core: boolean; id: number }, y: number) {
  // Match the road ribbon lift; overlays are a few millimetres above it.
  return y + (e.core ? 0.006 : 0.045 + (e.id % 3) * 0.004 + 0.004);
}

function roadWear(city: City, r: () => number) {
  const b = city.batch;
  for (const e of city.net.edges) {
    if (e.kind === "track" || e.len < 24) continue;
    const patches = Math.min(5, Math.max(1, Math.floor(e.len / 48)));
    for (let i = 0; i < patches; i++) {
      const s = 10 + r() * Math.max(1, e.len - 20);
      const p = city.net.at(e, s);
      const lateral = (r() - 0.5) * e.half * 1.35;
      const x = p.x + Math.cos(p.yaw) * lateral;
      const z = p.z - Math.sin(p.yaw) * lateral;
      const w = 0.8 + r() * 2.8, d = 0.45 + r() * 2.1;
      const y = surfaceY(e, p.y);
      // The asphalt map is already dark. Keep the vertex tint close to white
      // so multiplying the two does not turn a repair patch into a black hole.
      const tone = r() < 0.55 ? 0x8a8d92 : 0x9a9da2;
      b.add("asphalt-detail", planeGeo(w, d, 2), x, y, z, p.yaw + (r() - 0.5) * 0.3, tone);
      if (r() < 0.55) b.add("solid", box(0.035, 0.012, d * 0.9), x + Math.cos(p.yaw) * 0.1, y + 0.008, z - Math.sin(p.yaw) * 0.1, p.yaw, 0x17191d);
    }

    // Curb drains have real bars instead of a painted black rectangle.
    for (let s = 25; s < e.len - 14; s += 38) {
      if (r() < 0.32) continue;
      const p = city.net.at(e, s);
      const side = r() < 0.5 ? -1 : 1;
      const off = (e.half - 0.48) * side;
      const x = p.x + Math.cos(p.yaw) * off, z = p.z - Math.sin(p.yaw) * off;
      const y = surfaceY(e, p.y) + 0.012;
      b.add("metal", box(0.62, 0.026, 0.34), x, y, z, p.yaw, 0x252a30);
      for (let k = -2; k <= 2; k++) {
        const dx = Math.cos(p.yaw) * k * 0.105, dz = -Math.sin(p.yaw) * k * 0.105;
        b.add("solid", box(0.035, 0.018, 0.29), x + dx, y + 0.018, z + dz, p.yaw, 0x596068);
      }
    }

    for (let s = 58; s < e.len - 20; s += 96) {
      const p = city.net.at(e, s);
      const lateral = (r() - 0.5) * e.half;
      const x = p.x + Math.cos(p.yaw) * lateral, z = p.z - Math.sin(p.yaw) * lateral;
      const y = surfaceY(e, p.y) + 0.014;
      b.add("metal", cyl(0.42, 0.42, 0.025, 18), x, y, z, 0, 0x41474d);
      b.add("solid", box(0.52, 0.012, 0.035), x, y + 0.018, z, p.yaw, 0x171b20);
    }
  }
}

function clearSidewalk(city: City, x: number, z: number) {
  return !city.net.under(x, z, 0.2);
}

function streetFurniture(city: City, r: () => number) {
  const b = city.batch;
  for (const e of city.net.edges) {
    if (e.kind === "track" || e.len < 58) continue;
    for (let s = 42; s < e.len - 28; s += 67) {
      if (r() < 0.42) continue;
      const p = city.net.at(e, s);
      const side = r() < 0.5 ? -1 : 1;
      const off = (e.half + 1.15) * side;
      const x = p.x + Math.cos(p.yaw) * off, z = p.z - Math.sin(p.yaw) * off;
      if (!clearSidewalk(city, x, z)) continue;
      const y = p.y + 0.15, yaw = p.yaw;
      if (r() < 0.58) {
        const color = r() < 0.5 ? 0x53615d : 0x66707a;
        b.add("metal", box(0.72, 1.12, 0.46), x, y + 0.56, z, yaw, color);
        b.add("solid", box(0.55, 0.82, 0.025), x + Math.sin(yaw) * 0.245, y + 0.59, z + Math.cos(yaw) * 0.245, yaw, 0x39434a);
        b.add("metal", box(0.12, 0.035, 0.04), x + Math.sin(yaw) * 0.27, y + 0.64, z + Math.cos(yaw) * 0.27, yaw, 0xb8c0c5);
        for (let k = 0; k < 4; k++) b.add("solid", box(0.32, 0.025, 0.018), x + Math.sin(yaw) * 0.265, y + 0.32 + k * 0.07, z + Math.cos(yaw) * 0.265, yaw, 0x202a30);
        b.add("neon", box(0.3, 0.055, 0.02), x + Math.sin(yaw) * 0.27, y + 0.98, z + Math.cos(yaw) * 0.27, yaw, 0xd7a83e);
      } else {
        for (const along of [-0.65, 0.65]) {
          const bx = x + Math.sin(yaw) * along, bz = z + Math.cos(yaw) * along;
          b.add("metal", cyl(0.075, 0.11, 0.82, 8), bx, y + 0.41, bz, 0, 0x3c454e);
          b.add("neon", cyl(0.082, 0.082, 0.09, 8), bx, y + 0.67, bz, 0, 0xffd36a);
        }
      }
    }
  }
}

function atlasPlane(w: number, h: number, index: number) {
  const g = new THREE.PlaneGeometry(w, h), uv = g.attributes.uv;
  for (let k = 0; k < uv.count; k++) uv.setXY(k, (index % 2) * 0.5 + uv.getX(k) * 0.5, 1 - (Math.floor(index / 2) + 1) * 0.125 + uv.getY(k) * 0.125);
  return g;
}

function junctionSigns(city: City, r: () => number) {
  const b = city.batch;
  let n = 0;
  for (const node of city.net.nodes) {
    if (node.edges.length < 2 || r() > 0.22 || n++ > 34) continue;
    const x = node.x + 8.4, z = node.z + 8.4;
    if (!clearSidewalk(city, x, z)) continue;
    const yaw = Math.atan2(node.x - x, node.z - z), y = node.y + 0.15;
    b.add("metal", cyl(0.055, 0.075, 3.1, 8), x, y + 1.55, z, 0, 0x46515b);
    b.add("solid", box(2.65, 0.62, 0.08), x, y + 2.85, z, yaw, 0x14202a);
    b.add("signs", atlasPlane(2.48, 0.49, n % 16), x + Math.sin(yaw) * 0.05, y + 2.85, z + Math.cos(yaw) * 0.05, yaw);
  }
}

function coastVegetation(city: City, r: () => number) {
  // Keep the low, non-colliding beach planting. The previous fixed huts and
  // piers were redundant scenery without matching collision footprints.
  const sites: [number, number][] = [[548, -174], [610, -174], [548, 174], [610, 174], [650, -62], [650, 62]];
  for (const [x, z] of sites) {
    for (let k = 0; k < 5; k++) {
      const gx = x + (r() - 0.5) * 13, gz = z + (r() - 0.5) * 13;
      if (!city.net.under(gx, gz, 1.2)) city.veg.add("bush", gx, gz, 0.35 + r() * 0.25, 0.02);
    }
  }
}
