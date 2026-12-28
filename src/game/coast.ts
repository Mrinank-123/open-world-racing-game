import * as THREE from "three";
import type { City } from "./city";
import { MeshData, box, cyl } from "./geo";
import { rng } from "./textures";

/**
 * Pelican Key's collision footprint is a four-sided superellipse.  Keep the
 * water and the visible beach on that same footprint instead of a rectangular
 * sand plane with an ocean far behind it.
 */
export function pelicanPoint(angle: number, scale = 1): { x: number; z: number } {
  const c = Math.cos(angle), s = Math.sin(angle);
  return {
    x: 575 + 128 * Math.sign(c) * Math.sqrt(Math.abs(c)) * scale,
    z: 248 * Math.sign(s) * Math.sqrt(Math.abs(s)) * scale,
  };
}

function pelicanShape(scale = 1): THREE.Shape {
  const shape = new THREE.Shape(), segments = 192;
  // Reverse the ocean-hole winding so the cap faces upward after rotation.
  for (let i = 0; i <= segments; i++) {
    const p = pelicanPoint(((segments - i) / segments) * Math.PI * 2, scale);
    if (i === 0) shape.moveTo(p.x, -p.z);
    else shape.lineTo(p.x, -p.z);
  }
  shape.closePath();
  return shape;
}

function pelicanCap(scale: number, y: number, key: "sand" | "grass", city: City) {
  const geometry = new THREE.ShapeGeometry(pelicanShape(scale));
  geometry.rotateX(-Math.PI / 2);
  const position = geometry.attributes.position, uv = geometry.attributes.uv;
  for (let i = 0; i < position.count; i++) uv.setXY(i, position.getX(i) / 9, position.getZ(i) / 9);
  geometry.computeBoundingSphere();
  city.batch.add(key, geometry, 0, y, 0);
}

function islandGround(city: City) {
  // Keep the roads above these low visual caps; no gameplay height changes.
  pelicanCap(1, 0.018, "sand", city);
  pelicanCap(0.86, 0.028, "grass", city);
}

function mainlandChannels(city: City, water: THREE.Material) {
  const m = new MeshData();
  for (const edge of city.net.edges) {
    if (edge.kind !== "bridge") continue;
    const samples: { x: number; z: number; yaw: number }[] = [];
    for (let s = 0; s <= edge.len; s += 6) {
      const p = city.net.at(edge, s);
      samples.push(p);
      if (p.x > 372) break;
    }
    const half = edge.half + 8;
    for (let i = 0; i + 1 < samples.length; i++) {
      const p = samples[i], q = samples[i + 1];
      const side = (sample: { x: number; z: number; yaw: number }): [number, number] => [
        -Math.cos(sample.yaw) * half, Math.sin(sample.yaw) * half,
      ];
      const [px, pz] = side(p), [qx, qz] = side(q);
      m.quad(
        [p.x - px, 0.006, p.z - pz], [p.x + px, 0.006, p.z + pz],
        [q.x + qx, 0.006, q.z + qz], [q.x - qx, 0.006, q.z - qz],
        [0, 0], [1, 0], [1, 1], [0, 1],
      );
    }
  }
  if (!m.pos.length) return;
  const mesh = new THREE.Mesh(m.build(), water);
  mesh.name = "mainland-bridge-channels";
  city.group.add(mesh);
}

function rockGeometry(w: number, h: number, d: number, seed: number) {
  const geometry = new THREE.IcosahedronGeometry(1, 1);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const noise = Math.sin(x * 12.7 + y * 31.1 + z * 17.3 + seed) * 0.5 + 0.5;
    const scale = 0.78 + noise * 0.34;
    positions.setXYZ(i, x * scale, y * (0.88 + noise * 0.22), z * scale);
  }
  geometry.scale(w, h, d);
  geometry.computeVertexNormals();
  return geometry;
}

function shapedOcean(city: City, water: THREE.Material) {
  // Shape coordinates are (x, -z), matching PlaneGeometry.rotateX(-PI/2).
  const shape = new THREE.Shape();
  shape.moveTo(371, -1400);
  shape.lineTo(1972, -1400);
  shape.lineTo(1972, 1400);
  shape.lineTo(371, 1400);
  shape.closePath();
  const hole = new THREE.Path();
  const segments = 192;
  for (let i = 0; i <= segments; i++) {
    const p = pelicanPoint((i / segments) * Math.PI * 2);
    if (i === 0) hole.moveTo(p.x, -p.z);
    else hole.lineTo(p.x, -p.z);
  }
  hole.closePath();
  shape.holes.push(hole);
  const geometry = new THREE.ShapeGeometry(shape);
  geometry.rotateX(-Math.PI / 2);
  geometry.computeBoundingSphere();
  const mesh = new THREE.Mesh(geometry, water);
  mesh.name = "pelican-shaped-ocean";
  // Inside the hole the shaped island caps remain visible; outside it the sea
  // reaches the real superellipse edge.
  mesh.position.y = 0.012;
  city.group.add(mesh);
}

function beachRibbon(city: City) {
  const b = city.batch, m = new MeshData();
  const segments = 192;
  for (let i = 0; i < segments; i++) {
    const a = (i / segments) * Math.PI * 2, c = ((i + 1) / segments) * Math.PI * 2;
    const innerA = pelicanPoint(a, 0.91), innerB = pelicanPoint(c, 0.91);
    const outerA = pelicanPoint(a, 1), outerB = pelicanPoint(c, 1);
    const uv = (x: number, z: number): [number, number] => [x / 7, z / 7];
    // This winding faces upward around the complete ring.
    m.quad(
      [innerA.x, 0.026, innerA.z], [innerB.x, 0.026, innerB.z],
      [outerB.x, 0.017, outerB.z], [outerA.x, 0.017, outerA.z],
      uv(innerA.x, innerA.z), uv(innerB.x, innerB.z), uv(outerB.x, outerB.z), uv(outerA.x, outerA.z),
    );
  }
  b.add("beach", m.build(), 0, 0, 0);

  // The mainland beach is broken at bridge mouths, leaving real water channels.
  for (let z = -540; z < 540; z += 12) {
    const z2 = z + 12;
    if (city.net.under(357, (z + z2) / 2, 10)) continue;
    const m2 = new MeshData();
    m2.quad([342, 0.022, z2], [342, 0.022, z], [372, 0.014, z], [372, 0.014, z2], [0, 0], [0, 1], [4, 1], [4, 0]);
    b.add("beach", m2.build(), 0, 0, 0);
  }
}

function headlands(city: City) {
  const b = city.batch, r = rng(0xc0a57);
  // Large, irregular rock groups are concentrated on the east headland and at
  // the north/south points, where they are visible from Lighthouse Loop.
  const angles = [0, 0.16, -0.16, 0.34, -0.34, Math.PI / 2, -Math.PI / 2, Math.PI, Math.PI * 0.82, -Math.PI * 0.82];
  for (const angle of angles) {
    for (let k = 0; k < 4; k++) {
      const p = pelicanPoint(angle + (r() - 0.5) * 0.025, 1.005 + r() * 0.025);
      if (city.net.under(p.x, p.z, 5)) continue;
      const h = 2.2 + r() * 4.8, w = 2.4 + r() * 4.2, d = 2.5 + r() * 4.8;
      const rock = rockGeometry(w, h * 0.62, d, angle * 100 + k);
      b.add("rock", rock, p.x, h * 0.28 - 0.25, p.z, r() * Math.PI, k % 2 ? 0x8e8a80 : 0x6f746f);
      if (k === 0) {
        b.add("rock", rockGeometry(w * 0.7, h * 0.35, d * 0.7, angle * 100 + 9), p.x - 2, h * 0.75, p.z + 2, r() * 3, 0xa39a88);
      }
    }
  }
  // A few rocks on the mainland make the transition from promenade to sea
  // legible without putting obstacles on the bridge approaches.
  for (const z of [-286, -112, 104, 286]) {
    for (let k = 0; k < 3; k++) {
      const x = 354 + r() * 17, zz = z + (r() - 0.5) * 18;
      if (city.net.under(x, zz, 5)) continue;
      const h = 1.8 + r() * 3.8;
      b.add("rock", rockGeometry(2.2 + r() * 2.5, h * 0.65, 2.4 + r() * 2.8, z + k), x, h * 0.25, zz, r() * 4, 0x858279);
    }
  }
}

function islandMound(radius: number, height: number, seed: number) {
  const geometry = new THREE.IcosahedronGeometry(1, 2);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), y = positions.getY(i), z = positions.getZ(i);
    const angle = Math.atan2(z, x);
    const noise = Math.sin(angle * 5 + seed) * 0.5 + Math.sin(angle * 9 - seed * 0.7) * 0.25;
    const radial = 1 + noise * 0.12;
    positions.setXYZ(i, x * radial * radius * 0.82, y * height * 0.55 + noise * height * 0.06, z * radial * radius * 0.72);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function islandBeach(radius: number, seed: number) {
  const geometry = new THREE.RingGeometry(radius * 0.78, radius * 1.08, 48, 1);
  geometry.rotateX(-Math.PI / 2);
  geometry.scale(1, 1, 0.82);
  const positions = geometry.attributes.position;
  for (let i = 0; i < positions.count; i++) {
    const x = positions.getX(i), z = positions.getZ(i);
    const angle = Math.atan2(z, x);
    const radial = 1 + Math.sin(angle * 5 + seed) * 0.045 + Math.sin(angle * 9 - seed) * 0.025;
    positions.setXYZ(i, x * radial, positions.getY(i), z * radial);
  }
  geometry.computeVertexNormals();
  return geometry;
}

function distantIslands(city: City) {
  const b = city.batch, r = rng(0xd157);
  const islands: [number, number, number, number][] = [
    [880, -430, 30, 12], [1060, 390, 42, 18], [835, 610, 24, 9], [1260, -80, 55, 22],
  ];
  for (const [x, z, radius, height] of islands) {
    const seed = x + z;
    // A narrow beach sits at water level; rocky mounds rise above it instead
    // of a flat sand cylinder hiding the entire island.
    b.add("beach", islandBeach(radius, seed), x, 0.025, z, 0, 0xd8c59c);
    b.add("rock", islandMound(radius, height, seed), x, height * 0.18, z, r() * 3, 0x6f7770);
    b.add("rock", rockGeometry(radius * 0.42, height * 0.36, radius * 0.38, seed + 9), x + radius * 0.08, height * 0.46, z - radius * 0.06, r() * 3, 0x858279);
    for (let k = 0; k < 5; k++) {
      const a = r() * Math.PI * 2, d = radius * (0.28 + r() * 0.18);
      const surface = height * (0.18 + 0.55 * Math.sqrt(Math.max(0, 1 - (d / (radius * 0.82)) ** 2)));
      city.veg.add(k % 2 ? "palm" : "pine", x + Math.cos(a) * d, z + Math.sin(a) * d, 0.8 + r() * 0.55, Math.max(0.1, surface - 0.12));
    }
  }
  // Channel markers and a distant breakwater give the open water scale.
  for (const [x, z] of [[760, -250], [790, 260], [930, 80]]) {
    b.add("metal", cyl(0.22, 0.35, 2.8, 8), x, 1.4, z, 0, 0x59636a);
    b.add("neon", new THREE.SphereGeometry(0.2, 6, 4), x, 2.9, z, 0, 0xffd27a);
  }
  for (let x = 790; x < 940; x += 9) {
    b.add("solid", box(8.5, 1.1 + r() * 1.8, 3.2), x, 0.3, -520 + Math.sin(x * 0.02) * 8, 0, 0x77796f);
  }
}

/** Visual-only coast dressing; no road, vehicle, or gameplay state is changed. */
export function buildCoastalGeometry(city: City, water: THREE.Material) {
  islandGround(city);
  shapedOcean(city, water);
  mainlandChannels(city, water);
  beachRibbon(city);
  headlands(city);
  distantIslands(city);
}
