import * as THREE from "three";
import type { City } from "./city";
import type { ArchitectureStyle } from "./architecture-textures";
import { MeshData, box, cyl, planeGeo } from "./geo";
import { rng } from "./textures";

type R = () => number;

/**
 * Advance the legacy roof random stream without emitting the old roof mesh.
 * The architectural pass uses its own deterministic stream so replacing a
 * facade cannot reshuffle pedestrians, props, vegetation, or collision data.
 */
export function preserveRoofCapRandom(r: R, top: number, kit: boolean) {
  const units = 1 + Math.floor(r() * 3);
  for (let i = 0; i < units; i++) {
    // Width, height, depth, x offset and z offset, in evaluation order.
    r(); r(); r(); r(); r();
  }
  if (!(kit && top > 45)) {
    if (r() < 0.3) { r(); r(); }
  }
}

type P = [number, number, number];
type UV = [number, number];
type FaceDirection = [number, number];

interface StyleSpec {
  floor: number; bay: number; pier: number; spandrel: number; depth: number; tile: number; trim: number;
}

const STYLES: Record<ArchitectureStyle, StyleSpec> = {
  glass: { floor: 3.6, bay: 4.0, pier: 0.16, spandrel: 1.0, depth: 0.04, tile: 3.2, trim: 0x718694 },
  stone: { floor: 3.9, bay: 3.5, pier: 0.48, spandrel: 0.7, depth: 0.18, tile: 4.2, trim: 0xd8cfc0 },
  brick: { floor: 3.3, bay: 3.3, pier: 0.42, spandrel: 0.62, depth: 0.16, tile: 3.4, trim: 0xe0c6b2 },
  modern: { floor: 3.3, bay: 3.3, pier: 0.28, spandrel: 0.46, depth: 0.12, tile: 3.8, trim: 0x59636d },
};

export interface TowerArchitectureSpec {
  x: number; z: number; w: number; d: number; floors: number; style: ArchitectureStyle;
  face: FaceDirection; tint: number; base?: number; hero?: boolean; landmark?: boolean;
}

interface Face {
  start: P; u: P; n: P; len: number; yaw: number;
}

function faceFor(w: number, d: number, direction: FaceDirection): Face {
  const x = w / 2, z = d / 2;
  if (direction[1] > 0) return { start: [-x, 0, z], u: [1, 0, 0], n: [0, 0, 1], len: w, yaw: 0 };
  if (direction[1] < 0) return { start: [x, 0, -z], u: [-1, 0, 0], n: [0, 0, -1], len: w, yaw: Math.PI };
  if (direction[0] > 0) return { start: [x, 0, z], u: [0, 0, -1], n: [1, 0, 0], len: d, yaw: Math.PI / 2 };
  return { start: [-x, 0, -z], u: [0, 0, 1], n: [-1, 0, 0], len: d, yaw: -Math.PI / 2 };
}

function point(face: Face, u: number, y: number, offset = 0): P {
  return [face.start[0] + face.u[0] * u + face.n[0] * offset, y, face.start[2] + face.u[2] * u + face.n[2] * offset];
}

function atlasUV(variant: number, u: number, v: number): UV {
  const col = variant % 2, row = Math.floor(variant / 2);
  return [col * 0.5 + u * 0.5, (1 - (row + 1) * 0.5) + v * 0.5];
}

/** Build four walls with real openings, reveals and recessed window quads. */
function facadeGeometry(w: number, h: number, d: number, style: ArchitectureStyle, r: R) {
  const st = STYLES[style];
  const wall = new MeshData(), windows = new MeshData();
  const floors = Math.max(1, Math.round(h / st.floor));
  const cellH = h / floors;
  const directions: FaceDirection[] = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (const direction of directions) {
    const face = faceFor(w, d, direction);
    const bays = Math.max(1, Math.round(face.len / st.bay));
    const cellW = face.len / bays;
    const wallRect = (u0: number, u1: number, y0: number, y1: number, offset = 0) => {
      if (u1 - u0 < 0.001 || y1 - y0 < 0.001) return;
      const uv = (u: number, y: number): UV => [u / st.tile, y / st.tile];
      wall.quad(
        point(face, u0, y0, offset), point(face, u1, y0, offset), point(face, u1, y1, offset), point(face, u0, y1, offset),
        uv(u0, y0), uv(u1, y0), uv(u1, y1), uv(u0, y1),
      );
    };
    // Reverse the reveal winding so its visible face points into the opening.
    const reveal = (a: P, b: P, c: P, d2: P) => wall.quad(a, d2, c, b, [0, 0], [0, 1], [1, 1], [1, 0]);
    for (let floor = 0; floor < floors; floor++) {
      const y0 = floor * cellH, y1 = (floor + 1) * cellH;
      const oy0 = y0 + st.spandrel / 2, oy1 = y1 - st.spandrel / 2;
      for (let bay = 0; bay < bays; bay++) {
        const u0 = bay * cellW, u1 = (bay + 1) * cellW;
        const ox0 = u0 + st.pier / 2, ox1 = u1 - st.pier / 2;
        if (ox1 - ox0 < 0.08 || oy1 - oy0 < 0.08) continue;
        const curtainWall = style === "glass";
        if (curtainWall) {
          // Curtain wall glazing sits just proud of its panel; masonry gets true recesses below.
          wallRect(u0, u1, y0, y1);
        } else {
          wallRect(u0, ox0, y0, y1); wallRect(ox1, u1, y0, y1);
          wallRect(ox0, ox1, y0, oy0); wallRect(ox0, ox1, oy1, y1);
        }
        const variant = r() < 0.58 ? 0 : r() < 0.82 ? 1 : r() < 0.94 ? 2 : 3;
        const uv = (u: number, y: number): UV => atlasUV(variant, (u - ox0) / (ox1 - ox0), (y - oy0) / (oy1 - oy0));
        const windowOffset = curtainWall ? 0.035 : -st.depth;
        windows.quad(
          point(face, ox0, oy0, windowOffset), point(face, ox1, oy0, windowOffset),
          point(face, ox1, oy1, windowOffset), point(face, ox0, oy1, windowOffset),
          uv(ox0, oy0), uv(ox1, oy0), uv(ox1, oy1), uv(ox0, oy1),
        );
        if (!curtainWall) {
          // Reveals catch sunlight and give punched windows a genuine shadow line.
          reveal(point(face, ox0, oy0, 0), point(face, ox0, oy1, 0), point(face, ox0, oy1, -st.depth), point(face, ox0, oy0, -st.depth));
          reveal(point(face, ox1, oy1, 0), point(face, ox1, oy0, 0), point(face, ox1, oy0, -st.depth), point(face, ox1, oy1, -st.depth));
          reveal(point(face, ox0, oy1, 0), point(face, ox1, oy1, 0), point(face, ox1, oy1, -st.depth), point(face, ox0, oy1, -st.depth));
          reveal(point(face, ox1, oy0, 0), point(face, ox0, oy0, 0), point(face, ox0, oy0, -st.depth), point(face, ox1, oy0, -st.depth));
          const sill = 0.18, sillUV = (u: number, o: number): UV => [u / st.tile, o / st.tile];
          wall.quad(
            point(face, ox0, oy0, sill), point(face, ox1, oy0, sill), point(face, ox1, oy0, 0), point(face, ox0, oy0, 0),
            sillUV(ox0, sill), sillUV(ox1, sill), sillUV(ox1, 0), sillUV(ox0, 0),
          );
        }
      }
    }
  }
  const windowGeometry = windows.build();
  const position = windowGeometry.attributes.position, uv = windowGeometry.attributes.uv;
  const colors = new Float32Array(position.count * 3), color = new THREE.Color();
  const hash = (n: number) => { const v = Math.sin(n * 12.9898) * 43758.5453; return v - Math.floor(v); };
  for (let i = 0; i < position.count; i += 6) {
    const h = hash(position.getX(i) * 3.17 + position.getY(i) * 7.31 + position.getZ(i) * 5.73 + i * 0.013);
    const lit = uv.getY(i) < 0.5;
    const palette = lit ? [0xffffff, 0xfff0d8, 0xe4f0ff] : style === "glass"
      ? [0x9fc9e8, 0x82a9c4, 0xb5d4e2, 0x91b5cb]
      : [0xffffff, 0xf0e8dc, 0xdde8ee];
    color.set(palette[Math.floor(h * palette.length)]).multiplyScalar(0.88 + hash(i * 0.37) * 0.16);
    for (let k = 0; k < 6; k++) color.toArray(colors, (i + k) * 3);
  }
  windowGeometry.setAttribute("color", new THREE.BufferAttribute(colors, 3));
  return { wall: wall.build(), windows: windowGeometry };
}

/** A thin, outward-facing band around a facade; never a solid slab through the windows. */
function perimeterBand(city: City, key: string, x: number, z: number, w: number, d: number, y: number, h: number, color: number) {
  const m = new MeshData(), hw = w / 2 + 0.065, hd = d / 2 + 0.065, hy = h / 2;
  const strip = (a: P, b: P, c: P, d2: P, len: number) => {
    m.quad(a, b, c, d2, [0, 0], [len / 4, 0], [len / 4, h / 4], [0, h / 4]);
  };
  strip([-hw, -hy, hd], [hw, -hy, hd], [hw, hy, hd], [-hw, hy, hd], w);
  strip([hw, -hy, -hd], [-hw, -hy, -hd], [-hw, hy, -hd], [hw, hy, -hd], w);
  strip([hw, -hy, hd], [hw, -hy, -hd], [hw, hy, -hd], [hw, hy, hd], d);
  strip([-hw, -hy, -hd], [-hw, -hy, hd], [-hw, hy, hd], [-hw, hy, -hd], d);
  city.batch.add(key, m.build(), x, y, z, 0, color);
}

function addTrim(city: City, x: number, z: number, w: number, d: number, base: number, top: number, floors: number, style: ArchitectureStyle, faceDirection: FaceDirection) {
  const st = STYLES[style], b = city.batch;
  const metal = style === "glass" || style === "modern";
  const key = metal ? "metal" : "solid";
  perimeterBand(city, key, x, z, w + 0.28, d + 0.28, base + 0.1, 0.2, st.trim);
  perimeterBand(city, key, x, z, w + 0.38, d + 0.38, top - 0.12, 0.24, st.trim);
  const every = style === "glass" ? 1 : style === "brick" ? 3 : 2;
  for (let floor = every; floor < floors; floor += every) {
    const y = base + floor * st.floor;
    perimeterBand(city, key, x, z, w + 0.13, d + 0.13, y, style === "glass" ? 0.075 : 0.13, st.trim);
  }
  for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
    b.add(key, box(style === "glass" ? 0.22 : 0.34, top - base, style === "glass" ? 0.22 : 0.34), x + sx * w / 2, (base + top) / 2, z + sz * d / 2, 0, st.trim);
  }
  // A few deep fins on the street face provide silhouette and self-shadowing.
  const face = faceFor(w, d, faceDirection[0] || faceDirection[1] ? faceDirection : [0, 1]);
  const bays = Math.max(2, Math.floor(face.len / st.bay));
  const finStep = style === "glass" ? 1 : style === "modern" ? 2 : 3;
  for (let i = 1; i < bays; i += finStep) {
    const u = i * face.len / bays;
    const p = point(face, u, 0, style === "glass" ? 0.2 : 0.16);
    b.add("metal", box(style === "glass" ? 0.14 : 0.11, top - base - 0.3, style === "glass" ? 0.24 : 0.18), x + p[0], (base + top) / 2, z + p[2], face.yaw, st.trim);
  }
}

function addBalconies(city: City, x: number, z: number, w: number, d: number, base: number, floors: number, style: ArchitectureStyle, faceDirection: FaceDirection, r: R) {
  if (style === "glass" || floors < 4 || r() > 0.72) return;
  const st = STYLES[style], face = faceFor(w, d, faceDirection[0] || faceDirection[1] ? faceDirection : [0, 1]);
  const detail = rng(Math.round((x + 2000) * 71 + (z + 2000) * 37 + floors * 19));
  const bays = Math.max(1, Math.round(face.len / st.bay));
  const levels = floors > 8 ? [Math.floor(floors * 0.42), Math.floor(floors * 0.72)] : [Math.floor(floors * 0.55)];
  for (const floor of levels) {
    if (floor < 1 || floor >= floors) continue;
    const bay = Math.floor(r() * bays), u = (bay + 0.5) * face.len / bays;
    const width = Math.min(3.8, face.len / bays * 0.82), y = base + floor * st.floor - 0.12;
    const p = point(face, u, y, 0.58);
    city.batch.add("solid", box(width, 0.15, 1.08), x + p[0], y, z + p[2], face.yaw, st.trim);
    const rail = point(face, u, y + 0.58, 1.08);
    city.batch.add("metal", box(width, 0.065, 0.065), x + rail[0], rail[1], z + rail[2], face.yaw, 0x35434d);
    // Side returns and closely spaced balusters give the balcony a real depth
    // silhouette instead of a single floating rail.
    for (const side of [-1, 1]) {
      const q = point(face, u + side * width * 0.5, y + 0.29, 0.58);
      city.batch.add("metal", box(0.055, 0.58, 1.08), x + q[0], q[1], z + q[2], face.yaw, 0x35434d);
      const bracket = point(face, u + side * width * 0.38, y - 0.28, 0.38);
      city.batch.add("metal", box(0.07, 0.55, 0.07), x + bracket[0], bracket[1], z + bracket[2], face.yaw, 0x596772);
    }
    for (let k = -3; k <= 3; k++) {
      const q = point(face, u + (k / 3) * width * 0.43, y + 0.29, 1.08);
      city.batch.add("metal", box(0.045, 0.58, 0.045), x + q[0], q[1], z + q[2], face.yaw, 0x35434d);
    }
    const door = point(face, u, y + 1.12, 0.025);
    city.batch.add("metal", box(width * 0.56, 2.05, 0.055), x + door[0], door[1], z + door[2], face.yaw, 0x26343e);
    if (detail() < 0.65) {
      const planter = point(face, u - width * 0.32, y + 0.34, 0.72);
      city.batch.add("solid", box(0.62, 0.42, 0.42), x + planter[0], planter[1], z + planter[2], face.yaw, 0x8b7761);
      city.batch.add("solid", new THREE.IcosahedronGeometry(0.34, 1).scale(1, 0.8, 1), x + planter[0], planter[1] + 0.42, z + planter[2], 0, 0x416b3d);
    }
  }
}

interface SectionResult { x: number; z: number; w: number; d: number; top: number; }

/** Physical mullions and transoms catch sunlight on curtain-wall facades. */
function addWindowFrames(city: City, spec: TowerArchitectureSpec, x: number, z: number, base: number, h: number) {
  if (spec.style !== "glass" && spec.style !== "modern") return;
  const st = STYLES[spec.style], b = city.batch;
  const floors = Math.max(1, Math.round(h / st.floor)), cellH = h / floors;
  const directions: FaceDirection[] = [[0, 1], [0, -1], [1, 0], [-1, 0]];
  for (const direction of directions) {
    const face = faceFor(spec.w, spec.d, direction);
    const bays = Math.max(1, Math.round(face.len / st.bay)), cellW = face.len / bays;
    const offset = spec.style === "glass" ? 0.07 : 0.025;
    const panel = (width: number, height: number, p: P) => {
      b.add("metal", new THREE.PlaneGeometry(width, height), x + p[0], base + p[1], z + p[2], face.yaw, st.trim);
    };
    for (let floor = 0; floor < floors; floor++) {
      const y0 = floor * cellH + st.spandrel / 2, y1 = (floor + 1) * cellH - st.spandrel / 2;
      if (y1 - y0 < 0.2) continue;
      for (let bay = 0; bay < bays; bay++) {
        const u0 = bay * cellW + st.pier / 2, u1 = (bay + 1) * cellW - st.pier / 2;
        if (u1 - u0 < 0.2) continue;
        const vertical = (u: number) => {
          const p = point(face, u, (y0 + y1) / 2, offset);
          panel(0.055, y1 - y0, p);
        };
        vertical(u0); vertical(u1);
        if (spec.style === "glass") vertical((u0 + u1) / 2);
        for (const y of [y0, y1]) {
          const p = point(face, (u0 + u1) / 2, y, offset);
          panel(u1 - u0, 0.055, p);
        }
      }
    }
  }
}

function addRoof(city: City, x: number, z: number, w: number, d: number, top: number, style: ArchitectureStyle, terrace: boolean, r: R) {
  const b = city.batch;
  b.add("roof", planeGeo(w, d, 4), x, top + 0.025, z, 0, style === "glass" ? 0x59646d : 0x77756f);
  for (const side of [-1, 1]) {
    b.add("solid", box(w + 0.28, 0.62, 0.24), x, top + 0.31, z + side * d / 2, 0, STYLES[style].trim);
    b.add("solid", box(0.24, 0.62, d), x + side * w / 2, top + 0.31, z, 0, STYLES[style].trim);
  }
  const units = 1 + Math.floor(r() * 3);
  for (let i = 0; i < units; i++) {
    const uw = Math.min(2.4, w * 0.22), ud = Math.min(2.1, d * 0.22);
    b.add("metal", box(uw, 0.75 + r() * 0.45, ud), x + (r() - 0.5) * Math.max(0, w - uw - 2), top + 0.55, z + (r() - 0.5) * Math.max(0, d - ud - 2), 0, 0x9aa4ac);
  }
  // Rooftops are working equipment, not empty slabs: fan housings, duct runs,
  // vents and (on modern roofs) photovoltaic arrays add readable scale.
  const detail = rng(Math.round((x + 3000) * 47 + (z + 3000) * 83 + top * 11));
  for (let i = 0; i < 2; i++) {
    const ux = x + (detail() - 0.5) * Math.max(0, w - 4), uz = z + (detail() - 0.5) * Math.max(0, d - 4);
    const uh = 0.65 + detail() * 0.45;
    b.add("metal", box(1.45, uh, 1.15), ux, top + uh / 2 + 0.08, uz, 0, 0x87949e);
    b.add("metal", cyl(0.43, 0.43, 0.09, 14), ux, top + uh + 0.14, uz, 0, 0x4e5c66);
    for (let k = -2; k <= 2; k++) b.add("solid", box(0.055, 0.035, 0.82), ux + k * 0.16, top + uh + 0.2, uz, 0, 0x26343d);
    b.add("metal", box(0.28, 0.22, 1.8), ux + 1.0, top + 0.25, uz, 0, 0x65737d);
  }
  if ((style === "glass" || style === "modern") && detail() < 0.72 && w > 9 && d > 9) {
    const px = x - w * 0.22, pz = z + d * 0.2;
    for (let row = 0; row < 2; row++) for (let col = 0; col < 3; col++) {
      const sx = px + col * 1.35, sz = pz + row * 1.5;
      b.add("solid", box(1.18, 0.07, 1.3), sx, top + 0.16, sz, 0, 0x24465e);
      b.add("metal", box(1.22, 0.035, 0.045), sx, top + 0.21, sz, 0, 0x8a9aa6);
    }
  } else if (w > 8 && d > 8) {
    const vx = x + w * 0.24, vz = z - d * 0.2;
    for (let k = 0; k < 3; k++) b.add("metal", cyl(0.16, 0.2, 0.65, 10), vx + k * 0.48, top + 0.42, vz, 0, 0x8b969e);
    b.add("solid", box(1.25, 0.12, 1.1), x - w * 0.22, top + 0.12, z - d * 0.18, 0, 0x4c5860);
  }
  if (terrace && w > 10 && d > 10) {
    // Roof gardens are actual planted boxes and pergolas, visible in aerial views.
    for (const side of [-1, 1]) {
      const px = x + side * (w / 2 - 1.1), pz = z + (r() - 0.5) * Math.max(0, d - 4);
      b.add("solid", box(1.25, 0.65, 2.2), px, top + 0.35, pz, 0, 0x8b8072);
      b.add("solid", new THREE.IcosahedronGeometry(0.72, 1).scale(1, 0.75, 1), px, top + 1.05, pz, 0, 0x416b3d);
    }
    if (r() < 0.65) {
      const px = x - w * 0.18, pz = z + d * 0.18;
      for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add("metal", box(0.12, 2.5, 0.12), px + sx * 1.8, top + 1.25, pz + sz * 1.3, 0, 0x53616a);
      for (const sz of [-1, 1]) b.add("metal", box(4.1, 0.14, 0.16), px, top + 2.5, pz + sz * 1.3, 0, 0x53616a);
      for (const sx of [-1, 1]) b.add("metal", box(0.16, 0.14, 2.8), px + sx * 1.8, top + 2.5, pz, 0, 0x53616a);
    }
  }
}

function addSection(city: City, spec: TowerArchitectureSpec, x: number, z: number, w: number, d: number, floors: number, base: number, r: R, terrace: boolean): SectionResult {
  const st = STYLES[spec.style], h = floors * st.floor;
  const geometry = facadeGeometry(w, h, d, spec.style, r);
  city.batch.add(`wall-${spec.style}`, geometry.wall, x, base, z, 0, spec.tint);
  city.batch.add(`windows-${spec.style === "glass" ? "glass" : "masonry"}`, geometry.windows, x, base, z);
  addWindowFrames(city, { ...spec, w, d }, x, z, base, h);
  addTrim(city, x, z, w, d, base, base + h, floors, spec.style, spec.face);
  addBalconies(city, x, z, w, d, base, floors, spec.style, spec.face, r);
  addRoof(city, x, z, w, d, base + h, spec.style, terrace, r);
  return { x, z, w, d, top: base + h };
}

function addCrown(city: City, section: SectionResult, style: ArchitectureStyle, hero: boolean, landmark: boolean, r: R) {
  const b = city.batch, { x, z, w, d, top } = section;
  if (style === "glass") {
    b.add("metal", box(Math.min(5, w * 0.3), 2.2, Math.min(4, d * 0.3)), x, top + 1.1, z, 0, 0x71818c);
    if (hero || landmark || r() < 0.45) {
      const spire = landmark ? 12 : 7;
      b.add("metal", cyl(0.07, 0.16, spire, 8), x, top + 2.2 + spire / 2, z, 0, 0x9aa7b0);
      b.add("neon", new THREE.SphereGeometry(landmark ? 0.3 : 0.22, 8, 6), x, top + 2.4 + spire, z, 0, 0xff3344);
    }
  } else if (style === "stone" || style === "brick") {
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) {
      b.add("solid", cyl(0.16, 0.28, 1.5, 8), x + sx * (w / 2 - 0.35), top + 0.75, z + sz * (d / 2 - 0.35), 0, STYLES[style].trim);
    }
    if (r() < 0.55) {
      b.add("solid", cyl(1.15, 1.15, 2.1, 14), x + w * 0.2, top + 1.35, z - d * 0.18, 0, 0x8b6a48);
      b.add("solid", new THREE.ConeGeometry(1.3, 0.8, 14), x + w * 0.2, top + 2.8, z - d * 0.18, 0, 0x5a4634);
    }
  } else {
    b.add("metal", box(Math.min(4.5, w * 0.35), 1.8, Math.min(3.5, d * 0.35)), x, top + 0.9, z, 0, 0x66737c);
  }
}

/** Split a floor count without changing the tower's original overall height. */
function splitFloors(total: number, weights: number[]): number[] {
  const raw = weights.map((weight) => total * weight);
  const counts = raw.map((value) => Math.max(2, Math.floor(value)));
  let difference = total - counts.reduce((sum, count) => sum + count, 0);
  while (difference > 0) {
    let index = 0;
    for (let i = 1; i < counts.length; i++) {
      if (raw[i] - counts[i] > raw[index] - counts[index]) index = i;
    }
    counts[index]++;
    difference--;
  }
  while (difference < 0) {
    let index = -1;
    for (let i = 0; i < counts.length; i++) {
      if (counts[i] > 2 && (index < 0 || counts[i] - raw[i] > counts[index] - raw[index])) index = i;
    }
    if (index < 0) break;
    counts[index]--;
    difference++;
  }
  return counts;
}

/**
 * Rebuild a tower's massing inside its existing collision footprint. The caller retains
 * shopfronts, collision rectangles and minimap data; this function only changes architecture.
 */
export function buildTowerArchitecture(city: City, spec: TowerArchitectureSpec): number {
  // Keep visual variation independent from the seeded world-layout stream.
  const r = rng(Math.round((spec.x + 5000) * 73 + (spec.z + 5000) * 37 + spec.floors * 19 + spec.w * 11 + spec.d * 7));
  const base = spec.base ?? 4.36;
  const hero = spec.hero ?? false;
  const floors = Math.max(1, spec.floors);
  const one = (w = spec.w, d = spec.d, x = spec.x, z = spec.z, count = floors, at = base, terrace = false) =>
    addSection(city, spec, x, z, w, d, count, at, r, terrace);
  let crown: SectionResult;
  if (floors < 7 || spec.w < 12 || spec.d < 12) {
    crown = one();
  } else if (spec.style === "glass" && floors >= 12 && spec.w >= 17 && !spec.landmark && r() < 0.34) {
    // Two distinct wings over a shared podium create a recognizable skyline silhouette.
    const podium = one(spec.w, spec.d, spec.x, spec.z, 2, base, true);
    const remaining = floors - 2;
    const [a, b] = splitFloors(remaining, [0.64, 0.36]);
    const wingA = one(spec.w * 0.58, spec.d, spec.x - spec.w * 0.21, spec.z, a, podium.top, true);
    const wingB = one(spec.w * 0.34, spec.d * 0.82, spec.x + spec.w * 0.33, spec.z - spec.d * 0.09, b, podium.top, true);
    const bridgeY = podium.top + Math.min(a, b) * STYLES.glass.floor * 0.48;
    city.batch.add("wall-glass", box(spec.w * 0.2, 2.4, spec.d * 0.42), spec.x, bridgeY, spec.z, 0, spec.tint);
    for (const side of [-1, 1]) city.batch.add("metal", box(spec.w * 0.22, 0.16, spec.d * 0.46), spec.x, bridgeY + side * 1.3, spec.z, 0, 0x71818c);
    crown = wingA.top >= wingB.top ? wingA : wingB;
  } else if (spec.style === "glass" || spec.style === "modern") {
    const [lower, upper] = splitFloors(floors, [spec.style === "glass" ? 0.58 : 0.66, spec.style === "glass" ? 0.42 : 0.34]);
    const first = one(spec.w, spec.d, spec.x, spec.z, lower, base, true);
    const inset = spec.style === "glass" ? 0.82 : 0.74;
    if (spec.style === "glass" && floors >= 18 && r() < 0.55) {
      const [middleFloors, topFloors] = splitFloors(upper, [0.45, 0.55]);
      const middle = one(spec.w * 0.91, spec.d * 0.95, spec.x, spec.z, middleFloors, first.top, true);
      crown = one(spec.w * 0.68, spec.d * 0.72, spec.x, spec.z, topFloors, middle.top, false);
    } else {
      crown = one(spec.w * inset, spec.d * (spec.style === "glass" ? 0.88 : 0.82), spec.x + (spec.style === "modern" ? spec.w * 0.1 : 0), spec.z - spec.d * 0.06, upper, first.top, false);
    }
  } else {
    // Masonry towers use Art-deco setbacks rather than modern glass shoulders.
    const [lower, middle, upper] = splitFloors(floors, [0.5, 0.3, 0.2]);
    const first = one(spec.w, spec.d, spec.x, spec.z, lower, base, true);
    const second = one(spec.w * 0.88, spec.d * 0.9, spec.x, spec.z, middle, first.top, true);
    crown = one(spec.w * 0.7, spec.d * 0.76, spec.x, spec.z, upper, second.top, false);
  }
  addCrown(city, crown, spec.style, hero, spec.landmark ?? false, r);
  return base + spec.floors * STYLES[spec.style].floor;
}
