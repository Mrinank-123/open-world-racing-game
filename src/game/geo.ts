import * as THREE from "three";
import { mergeGeometries } from "three/examples/jsm/utils/BufferGeometryUtils.js";

export const flat = (g: THREE.BufferGeometry) => (g.index ? g.toNonIndexed() : g.clone());

export function paint(g: THREE.BufferGeometry, color: THREE.ColorRepresentation) {
  const out = flat(g);
  const n = out.attributes.position.count;
  const c = new THREE.Color(color);
  const arr = new Float32Array(n * 3);
  for (let i = 0; i < n; i++) c.toArray(arr, i * 3);
  out.setAttribute("color", new THREE.BufferAttribute(arr, 3));
  return out;
}

export function merge(list: THREE.BufferGeometry[]) {
  const m = mergeGeometries(list.map((g) => (g.index ? g.toNonIndexed() : g)), false);
  if (!m) throw new Error("Geometry merge failed");
  return m;
}

const _m = new THREE.Matrix4();
const _q = new THREE.Quaternion();
const _e = new THREE.Euler();
export function at(g: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, rx = 0, rz = 0) {
  _q.setFromEuler(_e.set(rx, ry, rz, "YXZ"));
  g.applyMatrix4(_m.compose(new THREE.Vector3(x, y, z), _q, new THREE.Vector3(1, 1, 1)));
  return g;
}

export const box = (w: number, h: number, d: number, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) =>
  at(new THREE.BoxGeometry(w, h, d), x, y, z, ry, rx, rz);
export const cyl = (rt: number, rb: number, h: number, seg: number, x = 0, y = 0, z = 0, ry = 0, rx = 0, rz = 0) =>
  at(new THREE.CylinderGeometry(rt, rb, h, seg), x, y, z, ry, rx, rz);

type P = [number, number, number];
type UV = [number, number];

export class MeshData {
  pos: number[] = [];
  uv: number[] = [];
  tri(a: P, b: P, c: P, ua: UV, ub: UV, uc: UV) {
    this.pos.push(...a, ...b, ...c);
    this.uv.push(...ua, ...ub, ...uc);
  }
  quad(a: P, b: P, c: P, d: P, ua: UV, ub: UV, uc: UV, ud: UV) {
    this.tri(a, b, c, ua, ub, uc);
    this.tri(a, c, d, ua, uc, ud);
  }
  build() {
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(this.pos, 3));
    g.setAttribute("uv", new THREE.Float32BufferAttribute(this.uv, 2));
    g.computeVertexNormals();
    return g;
  }
}

/** Four walls (no roof/floor) with world-scaled UVs so windows never stretch. */
export function facadeGeo(w: number, h: number, d: number, tileU: number, tileV: number) {
  const m = new MeshData();
  const x = w / 2, z = d / 2;
  const v = h / tileV;
  const face = (a: P, b: P, len: number) => {
    const u = len / tileU;
    m.quad(a, b, [b[0], h, b[2]], [a[0], h, a[2]], [0, 0], [u, 0], [u, v], [0, v]);
  };
  face([-x, 0, z], [x, 0, z], w);
  face([x, 0, -z], [-x, 0, -z], w);
  face([x, 0, z], [x, 0, -z], d);
  face([-x, 0, -z], [-x, 0, z], d);
  return m.build();
}

/** Upward facing rectangle with world-scaled UVs. */
export function planeGeo(w: number, d: number, tileU: number, tileV = tileU) {
  const m = new MeshData();
  const x = w / 2, z = d / 2;
  const u = w / tileU, v = d / tileV;
  m.quad([-x, 0, z], [x, 0, z], [x, 0, -z], [-x, 0, -z], [0, 0], [u, 0], [u, v], [0, v]);
  return m.build();
}

export function gableRoof(w: number, d: number, h: number) {
  const m = new MeshData();
  const x = w / 2, z = d / 2;
  const s = Math.hypot(z, h) / 3;
  const u = w / 3;
  m.quad([-x, 0, z], [x, 0, z], [x, h, 0], [-x, h, 0], [0, 0], [u, 0], [u, s], [0, s]);
  m.quad([x, 0, -z], [-x, 0, -z], [-x, h, 0], [x, h, 0], [0, 0], [u, 0], [u, s], [0, s]);
  m.tri([x, 0, z], [x, 0, -z], [x, h, 0], [0, 0], [d / 3, 0], [d / 6, h / 3]);
  m.tri([-x, 0, -z], [-x, 0, z], [-x, h, 0], [0, 0], [d / 3, 0], [d / 6, h / 3]);
  return m.build();
}

/** Ramp wedge rising along +z. */
export function wedgeGeo(w: number, len: number, h: number) {
  const m = new MeshData();
  const x = w / 2, z = len / 2;
  const A: P = [-x, 0, -z], B: P = [x, 0, -z], C: P = [x, h, z], D: P = [-x, h, z], E: P = [x, 0, z], F: P = [-x, 0, z];
  const L = len / 2;
  m.quad(A, D, C, B, [0, 0], [0, L], [2, L], [2, 0]);
  m.quad(F, E, C, D, [0, 0], [2, 0], [2, 1], [0, 1]);
  m.tri(A, F, D, [0, 0], [L, 0], [L, 1]);
  m.tri(B, C, E, [0, 0], [L, 1], [L, 0]);
  return m.build();
}

interface BatchDef { mat: THREE.Material; cast: boolean; receive: boolean }

/** Merges static geometry per material and per map chunk so the GPU can cull it. */
export class Batcher {
  private defs = new Map<string, BatchDef>();
  private buckets = new Map<string, THREE.BufferGeometry[]>();
  private chunk: number;
  constructor(chunk = 192) {
    this.chunk = chunk;
  }

  define<T extends THREE.Material>(key: string, mat: T, cast = true, receive = true): T {
    this.defs.set(key, { mat, cast, receive });
    return mat;
  }

  add(key: string, geo: THREE.BufferGeometry, x: number, y: number, z: number, ry = 0, color?: THREE.ColorRepresentation) {
    const def = this.defs.get(key);
    if (!def) throw new Error(`Unknown batch ${key}`);
    let g = flat(geo);
    at(g, x, y, z, ry);
    if ((def.mat as THREE.MeshStandardMaterial).vertexColors) {
      // Preserve authored vertex colors (window interiors and terrain); only paint
      // when the caller supplies a tint or the geometry has no color attribute.
      if (color !== undefined) g = paint(g, color);
      else if (!g.attributes.color) g = paint(g, 0xffffff);
    } else g.deleteAttribute("color");
    g.morphAttributes = {};
    g.clearGroups();
    const bk = `${key}|${Math.floor(x / this.chunk)}|${Math.floor(z / this.chunk)}`;
    let list = this.buckets.get(bk);
    if (!list) this.buckets.set(bk, (list = []));
    list.push(g);
  }

  build(parent: THREE.Object3D) {
    for (const [bk, list] of this.buckets) {
      const def = this.defs.get(bk.split("|")[0])!;
      const geo = merge(list);
      geo.computeBoundingSphere();
      const mesh = new THREE.Mesh(geo, def.mat);
      mesh.name = bk;
      mesh.castShadow = def.cast;
      mesh.receiveShadow = def.receive;
      mesh.matrixAutoUpdate = false;
      parent.add(mesh);
      list.forEach((g) => g.dispose());
    }
    this.buckets.clear();
  }
}
