import * as THREE from "three";
import type { Images } from "./assets";
import { Batcher, MeshData, box, cyl, facadeGeo, gableRoof, planeGeo, wedgeGeo } from "./geo";
import { ColliderGrid } from "./collision";
import { Vegetation, type TreeKind } from "./vegetation";
import { Breakables } from "./props";
import type { CarFactory } from "./vehicles";
import type { Atmosphere } from "./atmosphere";
import * as T from "./textures";
import { buildRoadNet, terrainHeight, type RoadNet } from "./roads";
import { buildDistricts, groundHeightNearRoad } from "./districts";
import { buildTowerArchitecture, preserveRoofCapRandom } from "./architecture";
import { architectureTextures } from "./architecture-textures";
import { addCityDetails } from "./city-detail";
import { buildCoastalGeometry } from "./coast";
import { addRoadDetails } from "./road-details";
import type { BodyStyle } from "./types";

export const PITCH = 64;
export const BLOCKS = 10;
export const HALF = (PITCH * BLOCKS) / 2;
/** Area covered by the minimap image. */
export const MAP = { minX: -840, maxX: 790, minZ: -940, maxZ: 660 };
export const ROAD_HALF = 7;
export const lineAt = (i: number) => -HALF + i * PITCH;

// D downtown, O offices, B brick, M modern, H houses, P park, Z plaza, S police,
// R repair garage, L parking lot, C construction, W waterfront
const LAYOUT = [
  "HHHPHHMMBW",
  "HHMMBBMPBW",
  "HMBOODBRLW",
  "PBODDDOBMW",
  "HBODZDOBBW",
  "HMODDPDSMW",
  "BRODDDOBCW",
  "MBBOOOBPBW",
  "HHMBLRMBHW",
  "HHHPHHHMHW",
];

export type Surface = "road" | "walk" | "grass" | "dirt" | "sand" | "wood";
export interface Ramp { x: number; z: number; yaw: number; len: number; w: number; h: number }
export interface PeopleSpot {
  kind: "loop" | "stand" | "sit" | "wander";
  x: number; z: number; w: number; d: number; yaw: number;
  role: "civ" | "cop" | "worker"; dog: boolean;
}
export interface DogSpot { x: number; z: number; yaw: number; k9: boolean }
type Style = "glass" | "stone" | "brick" | "modern";
const STYLES: Record<Style, { tu: number; tv: number; floor: number; bay: number; tints: number[] }> = {
  glass: { tu: 14.4, tv: 14.4, floor: 3.6, bay: 3.6, tints: [0xffffff, 0xb9d4ff, 0xc8f2ea, 0xffdfb5, 0xbfc3d6, 0x9fc6ff] },
  stone: { tu: 14, tv: 11.7, floor: 3.9, bay: 3.5, tints: [0xffffff, 0xfff0d8, 0xe6ded2, 0xd8d8e0] },
  brick: { tu: 13.2, tv: 13.2, floor: 3.3, bay: 3.3, tints: [0xffffff, 0xffd8c4, 0xd9c3b4, 0xf0e6dd] },
  modern: { tu: 13.2, tv: 13.2, floor: 3.3, bay: 3.3, tints: [0xffffff, 0xf4e6d0, 0xdcebf5, 0xffe4d6, 0xe4f1de] },
};

const waterVert = /* glsl */ `
varying vec3 vW;
void main(){ vec4 w = modelMatrix * vec4(position,1.0); vW = w.xyz; gl_Position = projectionMatrix * viewMatrix * w; }`;
const waterFrag = /* glsl */ `
uniform float uTime, uFogNear, uFogFar, uShore;
uniform vec3 uSunDir, uSunColor, uHorizon, uZenith, uDeep, uFog;
varying vec3 vW;
float hash21(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float valueNoise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash21(i), hash21(i + vec2(1.0, 0.0)), f.x), mix(hash21(i + vec2(0.0, 1.0)), hash21(i + vec2(1.0)), f.x), f.y);
}
vec2 noiseGradient(vec2 p){
  float e = 0.09, n = valueNoise(p);
  return vec2(valueNoise(p + vec2(e, 0.0)) - n, valueNoise(p + vec2(0.0, e)) - n) / e;
}
void wave(vec2 p, vec2 dir, float k, float spd, float amp, inout vec2 g){ g += dir * k * amp * cos(dot(p, dir) * k + uTime * spd); }
void main(){
  vec2 p = vW.xz;
  // The ocean sits just below the sand and grass. Depth testing therefore
  // keeps Pelican Key dry without masking holes into the bridge channels.
  vec2 g = vec2(0.0);
  wave(p, vec2(1.0,0.2), 0.11, 1.1, 0.3, g);
  wave(p, vec2(-0.4,0.92), 0.23, 1.6, 0.15, g);
  wave(p, vec2(0.7,-0.71), 0.53, 2.3, 0.065, g);
  wave(p, vec2(0.12,0.99), 1.17, 3.2, 0.028, g);
  wave(p, vec2(-0.93,-0.36), 1.93, 3.9, 0.016, g);
  // Two drifting noise octaves interrupt the regular wave train without
  // turning the surface into static or a saturated color effect.
  g += noiseGradient(p * 0.19 + vec2(uTime * 0.035, -uTime * 0.026)) * 0.055;
  g += noiseGradient(p * 0.73 + vec2(-uTime * 0.08, uTime * 0.06)) * 0.018;
  float dist = length(cameraPosition - vW);
  float calm = 1.0 / (1.0 + dist * 0.005);
  vec3 n = normalize(vec3(-g.x * calm * 2.2, 1.0, -g.y * calm * 2.2));
  vec3 V = normalize(cameraPosition - vW);
  float fres = 0.03 + 0.97 * pow(1.0 - max(dot(n, V), 0.0), 4.0);
  vec3 R = reflect(-V, n);
  vec3 sky = mix(uHorizon, uZenith, clamp(R.y * 1.7, 0.0, 1.0));
  // Keep the water blue at grazing angles; a small Fresnel sky contribution
  // and a sharp sun reflection read as a reflective sea rather than gray fog.
  vec3 col = mix(uDeep, sky, fres * 0.46);
  col = mix(col, uDeep * 1.35, 0.18);
  float sunAlignment = max(dot(R, uSunDir), 0.0);
  // A tight glint plus a very broad, low-energy lobe keeps the coast coherent
  // at sunset and gives the moon a restrained night reflection.
  col += uSunColor * (pow(sunAlignment, 180.0) * 0.08 + pow(sunAlignment, 24.0) * 0.018);
  float edge = vW.x - uShore - sin(vW.z * 0.11 + uTime * 0.9) * 2.2 - sin(vW.z * 0.37 - uTime) * 0.8;
  // Foam is a narrow band around the shoreline, not a white fill inland.
  float foam = (1.0 - smoothstep(0.0, 1.5, abs(edge))) * (0.55 + 0.45 * sin(vW.z * 1.9 + uTime * 2.0 + edge * 2.0));
  // Foam follows the actual superellipse shoreline, not the old rectangular
  // sand mesh.  The shaped ocean mesh supplies the hole, so this cannot paint
  // a line across the island interior.
  vec2 keyQ = abs(vec2((p.x - 575.0) / 128.0, p.y / 248.0));
  float keyEdge = pow(keyQ.x, 4.0) + pow(keyQ.y, 4.0);
  float keyFoam = (1.0 - smoothstep(1.0, 1.12, keyEdge)) * step(1.0, keyEdge);
  foam = max(foam, keyFoam * (0.7 + 0.3 * sin(p.y * 1.7 + uTime * 1.8 + keyEdge * 18.0)));
  col = mix(col, vec3(0.82, 0.88, 0.92) * (0.25 + length(uHorizon)), clamp(foam, 0.0, 1.0) * 0.22);
  col = mix(col, uFog, smoothstep(uFogNear, uFogFar, dist));
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

export class City {
  readonly group = new THREE.Group();
  readonly colliders = new ColliderGrid();
  readonly props = new Breakables();
  readonly veg: Vegetation;
  readonly ramps: Ramp[] = [];
  readonly people: PeopleSpot[] = [];
  readonly dogs: DogSpot[] = [];
  readonly pigeonSpots: THREE.Vector3[] = [];
  readonly fountains: THREE.Vector3[] = [];
  readonly repairSpots: THREE.Vector3[] = [];
  readonly covers: { id: string; minX: number; maxX: number; minZ: number; maxZ: number }[] = [];
  readonly discoveries: { id: string; name: string; x: number; z: number; r: number }[] = [];
  private skipSegments = new Set<string>();
  readonly map: HTMLCanvasElement;
  signalTime = 0;

  batch = new Batcher(256);
  factory: CarFactory;
  private glowing: { mat: THREE.MeshStandardMaterial; day: number; night: number }[] = [];
  private wetMats: { mat: THREE.MeshStandardMaterial; rough: number; color: THREE.Color; env: number }[] = [];
  private water: THREE.ShaderMaterial;
  private flags: THREE.Mesh[] = [];
  private boats: THREE.Object3D[] = [];
  private beam = new THREE.Group();
  private bulbs: THREE.InstancedMesh | null = null;
  private heads: { x: number; z: number; yaw: number; axis: "x" | "z" }[] = [];
  private lastPhase = -1;
  mapRects: { x: number; z: number; w: number; d: number; c: string }[] = [];
  private t = 0;
  private flagT = 0;
  readonly net: RoadNet = buildRoadNet();
  readonly chimneys: THREE.Vector3[] = [];
  /** lay-low spots: stop here to shake a pursuit much faster */
  readonly safehouses: THREE.Vector3[] = [];

  constructor(images: Images, factory: CarFactory) {
    this.factory = factory;
    this.colliders.height = terrainHeight;
    this.veg = new Vegetation(images.leaves);
    this.water = new THREE.ShaderMaterial({
      vertexShader: waterVert,
      fragmentShader: waterFrag,
      uniforms: {
        uTime: { value: 0 }, uFogNear: { value: 100 }, uFogFar: { value: 1000 }, uShore: { value: HALF + 52 },
        uSunDir: { value: new THREE.Vector3(0, 1, 0) }, uSunColor: { value: new THREE.Color() },
        uHorizon: { value: new THREE.Color() }, uZenith: { value: new THREE.Color() },
        uDeep: { value: new THREE.Color(0x075f7d) }, uFog: { value: new THREE.Color() },
      },
    });
    this.materials(images);
    factory.defineBatches(this.batch);
    this.roads();
    for (let cj = 0; cj < BLOCKS; cj++) for (let ci = 0; ci < BLOCKS; ci++) this.block(ci, cj);
    this.structures();
    this.furniture();
    this.landmarks();
    this.signals();
    this.surroundings();
    buildDistricts(this);
    buildCoastalGeometry(this, this.water);
    addCityDetails(this);
    addRoadDetails(this);
    for (const [x, z] of [[-569, 120], [57, 520], [601, -7], [-64, -57], [-519, 376]]) {
      const road = this.net.nearest(x, z, 200)!;
      const sx = road.x - Math.cos(road.yaw) * 4.5, sz = road.z + Math.sin(road.yaw) * 4.5;
      this.safehouses.push(new THREE.Vector3(sx, road.y, sz));
      const pad = new THREE.RingGeometry(3, 3.6, 32).rotateX(-Math.PI / 2);
      this.batch.add("neon", pad, sx, road.y + 0.11, sz, 0, 0x22ff9a);
    }
    this.batch.build(this.group);
    this.veg.build(this.group);
    this.props.build(this.group, T.glowTex());
    this.map = this.drawMap();
  }

  // ------------------------------------------------------------------ materials
  private materials(img: Images) {
    const b = this.batch;
    const std = (p: THREE.MeshStandardMaterialParameters) => new THREE.MeshStandardMaterial(p);
    const glow = <M extends THREE.MeshStandardMaterial>(mat: M, day: number, night: number) => {
      this.glowing.push({ mat, day, night });
      return mat;
    };
    const facade = (key: Style, image: HTMLImageElement, cols: T.Span[], rows: T.Span[], seed: number, lit: number, roughness: number, metalness: number) => {
      const t = T.facadeTextures(image, cols, rows, seed, lit);
      const common: THREE.MeshStandardMaterialParameters = {
        map: t.map, bumpMap: t.map, bumpScale: key === "glass" ? 0.018 : 0.045,
        emissiveMap: t.emissive, emissive: 0xffffff, roughness, metalness,
        vertexColors: true, envMapIntensity: key === "glass" ? 0.9 : 0.75,
      };
      // A restrained coat keeps glass reflective without clipping in low sunlight.
      const mat = key === "glass"
        ? new THREE.MeshPhysicalMaterial({ ...common, clearcoat: 0.28, clearcoatRoughness: 0.28 })
        : std(common);
      b.define(key, glow(mat, 0, key === "glass" ? 0.85 : 1.15));
    };
    facade("glass", img.glass, [[0.012, 0.247], [0.258, 0.493], [0.507, 0.74], [0.752, 0.99]], [[0.027, 0.233], [0.283, 0.49], [0.542, 0.745], [0.797, 0.988]], 101, 0.4, 0.34, 0.3);
    facade("stone", img.stone, [[0.057, 0.187], [0.307, 0.437], [0.558, 0.688], [0.81, 0.94]], [[0.033, 0.257], [0.366, 0.59], [0.698, 0.922]], 102, 0.34, 0.88, 0.03);
    facade("brick", img.brick, [[0.067, 0.18], [0.317, 0.43], [0.568, 0.683], [0.82, 0.933]], [[0.052, 0.212], [0.303, 0.463], [0.555, 0.715], [0.802, 0.962]], 103, 0.38, 0.92, 0);
    facade("modern", img.modern, [[0.047, 0.17], [0.29, 0.413], [0.533, 0.655], [0.777, 0.9]], [[0.03, 0.18], [0.275, 0.43], [0.523, 0.678], [0.773, 0.928]], 104, 0.42, 0.62, 0.08);

    // The architectural pass uses real recessed openings, reveals and cladding
    // instead of stretching one window texture over an entire building.
    const architecture = architectureTextures();
    for (const style of ["glass", "stone", "brick", "modern"] as const) {
      const cladding = architecture.walls[style];
      const wall = style === "glass"
        ? new THREE.MeshPhysicalMaterial({ map: cladding, bumpMap: cladding, bumpScale: 0.025, vertexColors: true, roughness: 0.24, metalness: 0.38, clearcoat: 0.55, clearcoatRoughness: 0.16, envMapIntensity: 1.35 })
        : new THREE.MeshStandardMaterial({ map: cladding, bumpMap: cladding, bumpScale: style === "brick" ? 0.075 : 0.055, vertexColors: true, roughness: style === "stone" ? 0.88 : 0.72, metalness: style === "modern" ? 0.18 : 0.02, envMapIntensity: 0.85 });
      b.define(`wall-${style}`, glow(wall, 0, style === "glass" ? 0.12 : 0.08));
    }
    for (const kind of ["glass", "masonry"] as const) {
      const windows = architecture.windows[kind];
      const material = kind === "glass"
        ? new THREE.MeshPhysicalMaterial({ map: windows.map, emissiveMap: windows.emissive, emissive: 0xffffff, vertexColors: true, roughness: 0.12, metalness: 0.28, clearcoat: 1, clearcoatRoughness: 0.06, envMapIntensity: 1.8 })
        : new THREE.MeshStandardMaterial({ map: windows.map, emissiveMap: windows.emissive, emissive: 0xffffff, vertexColors: true, roughness: 0.2, metalness: 0.12, envMapIntensity: 1.2 });
      b.define(`windows-${kind}`, glow(material, 0.04, kind === "glass" ? 1.35 : 1.8), false, true);
    }

    const shops = T.facadeTextures(img.shops, [[0.02, 0.23], [0.27, 0.483], [0.525, 0.733], [0.78, 0.987]], [[0.375, 0.84]], 105, 1);
    b.define("shops", glow(new THREE.MeshPhysicalMaterial({
      map: shops.map, bumpMap: shops.map, bumpScale: 0.018, emissiveMap: shops.emissive, emissive: 0xffffff,
      roughness: 0.24, metalness: 0.18, clearcoat: 0.48, clearcoatRoughness: 0.16, envMapIntensity: 1.25,
    }), 0.01, 0.2));
    const signs = T.signAtlas();
    b.define("signs", glow(std({ map: signs, emissiveMap: signs, emissive: 0xffffff, roughness: 0.5 }), 0.08, 0.95), false);
    const industrialSigns = T.industrialSignAtlas();
    b.define("industrial-signs", glow(std({ map: industrialSigns, emissiveMap: industrialSigns, emissive: 0xffffff, roughness: 0.5, side: THREE.DoubleSide }), 0.04, 0.65), false, false);
    const ads = T.billboardAtlas();
    b.define("ads", glow(std({ map: ads, emissiveMap: ads, emissive: 0xffffff, roughness: 0.5 }), 0.15, 0.85), false);
    const roof = T.roofTex();
    const walk = T.sidewalkTex();
    const grass = T.imageTex(img.grass);
    const dirt = T.dirtTex();
    const shingle = T.shingleTex();
    b.define("roof", std({ map: roof, bumpMap: roof, bumpScale: 0.025, vertexColors: true, roughness: 0.95 }));
    b.define("solid", std({ vertexColors: true, roughness: 0.82 }));
    b.define("rock", std({ vertexColors: true, roughness: 0.96, flatShading: true }));
    b.define("road-paint", std({ vertexColors: true, roughness: 0.68, metalness: 0.02, polygonOffset: true, polygonOffsetFactor: -3, polygonOffsetUnits: -3 }), false, true);
    b.define("metal", std({ map: roof, bumpMap: roof, bumpScale: 0.008, vertexColors: true, roughness: 0.3, metalness: 0.78, envMapIntensity: 1.1 }));
    b.define("neon", new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false }), false, false);
    const ground = (key: string, p: THREE.MeshStandardMaterialParameters, wettable: boolean) => {
      const detail: Record<string, number> = { lane: 0.004, trackroad: 0.035, terrain: 0.035, road: 0.004, "asphalt-detail": 0.006, cross: 0.005, walk: 0.018, paving: 0.014, lot: 0.004, grass: 0.035, dirt: 0.035, sand: 0.03, beach: 0.03, wood: 0.02 };
      if (p.map && detail[key]) { p.bumpMap = p.map; p.bumpScale = detail[key]; }
      p.envMapIntensity = wettable ? 0.8 : 0.45;
      const m = std(p);
      b.define(key, m, false, true);
      if (wettable) this.wetMats.push({ mat: m, rough: m.roughness, color: m.color.clone(), env: m.envMapIntensity });
    };
    ground("lane", { map: T.laneTex(img.asphalt), roughness: 0.76, side: THREE.DoubleSide }, true);
    ground("trackroad", { map: dirt, color: 0xb89a74, roughness: 1, side: THREE.DoubleSide }, false);
    ground("terrain", { map: grass, vertexColors: true, roughness: 1 }, false);
    const roadTexture = T.roadSegmentTex(img.asphalt);
    ground("road", { map: roadTexture, roughness: 0.74 }, true);
    // Repair patches must not reuse the paint/crosswalk road texture.
    ground("asphalt-detail", { map: T.imageTex(img.asphalt), vertexColors: true, roughness: 0.9 }, true);
    ground("cross", { map: T.intersectionTex(img.asphalt), roughness: 0.76 }, true);
    ground("walk", { map: walk, vertexColors: true, roughness: 0.82 }, true);
    ground("paving", { map: T.pavingTex(), roughness: 0.68 }, true);
    ground("lot", { map: T.parkingTex(img.asphalt), roughness: 0.76 }, true);
    ground("grass", { map: grass, color: 0xcfdcc0, roughness: 1 }, false);
    ground("dirt", { map: dirt, roughness: 1 }, false);
    const sand = T.sandTex();
    ground("sand", { map: sand, roughness: 1 }, false);
    ground("beach", { map: sand, vertexColors: true, roughness: 1, side: THREE.DoubleSide }, false);
    ground("wood", { map: T.woodTex(), roughness: 0.68 }, true);
    const corrugated = T.corrugatedTex();
    b.define("warehouse", std({ map: corrugated, bumpMap: corrugated, bumpScale: 0.035, vertexColors: true, roughness: 0.68, metalness: 0.35, envMapIntensity: 0.8 }));
    const house = T.houseTextures();
    b.define("house", glow(std({ map: house.map, bumpMap: house.map, bumpScale: 0.035, emissiveMap: house.emissive, emissive: 0xffffff, vertexColors: true, roughness: 0.78 }), 0, 1.2));
    b.define("shingle", std({ map: shingle, bumpMap: shingle, bumpScale: 0.025, vertexColors: true, roughness: 0.85, side: THREE.DoubleSide }));
    b.define("pool", new THREE.MeshPhysicalMaterial({ color: 0x176b87, roughness: 0.12, metalness: 0.25, clearcoat: 1, clearcoatRoughness: 0.08, emissive: 0x062b3a, envMapIntensity: 1.35 }), false);
  }

  tree(kind: TreeKind, x: number, z: number, s = 1, y = 0.12) {
    this.veg.add(kind, x, z, s, y);
    if (kind === "oak" || kind === "palm" || kind === "pine") this.colliders.addCircle({ x, z, r: kind === "palm" ? 0.3 : 0.32 * s });
  }

  person(kind: PeopleSpot["kind"], x: number, z: number, o: Partial<PeopleSpot> = {}) {
    this.people.push({ kind, x, z, w: 0, d: 0, yaw: Math.random() * Math.PI * 2, role: "civ", dog: false, ...o });
  }

  // ------------------------------------------------------------------ roads
  private curbLine(x: number, z: number, length: number, axis: "x" | "z") {
    const b = this.batch, horizontal = axis === "x";
    b.add("walk", box(horizontal ? length : 0.24, 0.20, horizontal ? 0.24 : length), x, 0.10, z, 0, 0xc2beb6);
    for (let d = -length / 2 + 2; d < length / 2; d += 4) {
      b.add("solid", box(horizontal ? 0.045 : 0.26, 0.215, horizontal ? 0.26 : 0.045), x + (horizontal ? d : 0), 0.105, z + (horizontal ? 0 : d), 0, 0x77736c);
    }
  }

  private roads() {
    const b = this.batch;
    const seg = planeGeo(14, 50, 14, 50);
    const cross = planeGeo(14, 14, 14, 14);
    for (let i = 0; i <= BLOCKS; i++) {
      for (let j = 0; j <= BLOCKS; j++) {
        b.add("cross", cross, lineAt(i), 0.002, lineAt(j));
        if (j < BLOCKS) b.add("road", seg, lineAt(i), 0, lineAt(j) + PITCH / 2);
        if (i < BLOCKS) b.add("road", seg, lineAt(i) + PITCH / 2, 0, lineAt(j), Math.PI / 2);
      }
    }
    // outer pavements
    const len = HALF * 2 + 22;
    for (const s of [-1, 1]) {
      b.add("walk", planeGeo(4, len, 4), s * (HALF + 9), 0.14, 0);
      b.add("walk", planeGeo(len - 8, 4, 4), 0, 0.14, s * (HALF + 9));
      this.curbLine(s * (HALF + 7), 0, len - 8, "z");
      this.curbLine(0, s * (HALF + 7), len - 8, "x");
    }
  }

  // ------------------------------------------------------------------ blocks
  private block(ci: number, cj: number) {
    const type = LAYOUT[cj][ci];
    const cx = lineAt(ci) + PITCH / 2, cz = lineAt(cj) + PITCH / 2;
    const r = T.rng(1000 + ci * 37 + cj * 101);
    const b = this.batch;
    b.add("walk", planeGeo(50, 50, 4), cx, 0.14, cz);
    for (const s of [-1, 1]) {
      this.curbLine(cx + s * 25, cz, 50, "z");
      this.curbLine(cx, cz + s * 25, 50, "x");
    }
    if (type !== "Z" && type !== "S" && type !== "R" && type !== "C") {
      this.person("loop", cx, cz, { w: 44.6, d: 44.6 });
      if ("DOBM".includes(type)) {
        this.person("loop", cx, cz, { w: 45.4, d: 45.4 });
        this.person("loop", cx, cz, { w: 44, d: 44, dog: r() < 0.3 });
      }
      if (type === "D") {
        this.person("loop", cx, cz, { w: 45, d: 45 });
        const px = cx + (r() - 0.5) * 30, pz = cz + (r() < 0.5 ? -23 : 23);
        this.person("stand", px, pz, { yaw: Math.PI / 2 });
        this.person("stand", px + 1.1, pz, { yaw: -Math.PI / 2 });
      }
    }
    switch (type) {
      case "D": this.downtown(cx, cz, r); break;
      case "O": this.office(cx, cz, r); break;
      case "B": this.apartments(cx, cz, "brick", r); break;
      case "M": this.apartments(cx, cz, "modern", r); break;
      case "H": this.houses(cx, cz, r); break;
      case "P": this.park(cx, cz, r); break;
      case "Z": this.plaza(cx, cz, r); break;
      case "S": this.police(cx, cz, r); break;
      case "R": this.repair(cx, cz, r); break;
      case "L": this.parking(cx, cz, r); break;
      case "C": this.construction(cx, cz, r); break;
      case "W": this.waterfront(cx, cz, r); break;
    }
    const places: Record<string, [string, string]> = { Z: ["plaza", "Founders Plaza"], S: ["police", "Police HQ"], R: ["repair", "Volt Auto"], C: ["works", "Skyline Works"], P: ["park", "Linden Park"] };
    const pl = places[type];
    if (pl && !this.discoveries.some((d) => d.id === pl[0])) this.discoveries.push({ id: pl[0], name: pl[1], x: cx, z: cz, r: 24 });
  }

  private inner(key: string, cx: number, cz: number, tile: number) {
    this.batch.add(key, planeGeo(42, 42, tile), cx, 0.165, cz);
  }

  shopRing(x: number, z: number, w: number, d: number, r: () => number, face: [number, number]) {
    const m = new MeshData();
    const detail = T.rng(Math.round((x + 4000) * 61 + (z + 4000) * 29));
    const hw = w / 2 + 0.15, hd = d / 2 + 0.15, h = 4.2;
    type P = [number, number, number];
    const faces: { a: P; b: P; len: number; n: [number, number]; yaw: number }[] = [
      { a: [-hw, 0, hd], b: [hw, 0, hd], len: hw * 2, n: [0, 1], yaw: 0 },
      { a: [hw, 0, -hd], b: [-hw, 0, -hd], len: hw * 2, n: [0, -1], yaw: Math.PI },
      { a: [hw, 0, hd], b: [hw, 0, -hd], len: hd * 2, n: [1, 0], yaw: Math.PI / 2 },
      { a: [-hw, 0, -hd], b: [-hw, 0, hd], len: hd * 2, n: [-1, 0], yaw: -Math.PI / 2 },
    ];
    for (const f of faces) {
      const count = Math.max(1, Math.round(f.len / 3.15));
      const u0 = Math.floor(r() * 4) / 4;
      const u1 = u0 + count / 4;
      m.quad(f.a, f.b, [f.b[0], h, f.b[2]], [f.a[0], h, f.a[2]], [u0, 0], [u1, 0], [u1, 1], [u0, 1]);
      const street = (face[0] === 0 && face[1] === 0) || (f.n[0] !== 0 && f.n[0] === face[0]) || (f.n[1] !== 0 && f.n[1] === face[1]);
      if (!street) continue;
      const sw = f.len / count;
      for (let k = 0; k < count; k++) {
        const t = (k + 0.5) / count;
        const sx = f.a[0] + (f.b[0] - f.a[0]) * t + f.n[0] * 0.16;
        const sz = f.a[2] + (f.b[2] - f.a[2]) * t + f.n[1] * 0.16;
        const edge = (u: number) => {
          const px = f.a[0] + (f.b[0] - f.a[0]) * u + f.n[0] * 0.08;
          const pz = f.a[2] + (f.b[2] - f.a[2]) * u + f.n[1] * 0.08;
          this.batch.add("metal", box(0.1, 4.0, 0.18), x + px, 2.16, z + pz, f.yaw, 0x26333b);
        };
        edge(k / count);
        if (k === count - 1) edge(1);
        for (const y of [0.3, 4.05]) this.batch.add("metal", box(sw, 0.1, 0.18), x + sx, y, z + sz, f.yaw, 0x26333b);
        if (k % 3 !== 0) {
          const awning = [0x8a3038, 0x1f5b68, 0x6b4a2c, 0x315c46][k % 4];
          this.batch.add("solid", box(sw * 0.88, 0.16, 0.85), x + sx + f.n[0] * 0.34, 3.25, z + sz + f.n[1] * 0.34, f.yaw, awning);
          this.batch.add("metal", box(sw * 0.9, 0.07, 0.08), x + sx + f.n[0] * 0.76, 3.15, z + sz + f.n[1] * 0.76, f.yaw, 0xb8c0c4);
          // Striped canvas, brackets and a door pull make each shopfront
          // legible from the pavement without adding draw calls.
          const lx = Math.cos(f.yaw), lz = -Math.sin(f.yaw);
          for (let stripe = 0; stripe < 7; stripe++) {
            const along = (stripe / 6 - 0.5) * sw * 0.82;
            this.batch.add("solid", box(sw * 0.88 / 7, 0.17, 0.86), x + sx + f.n[0] * 0.34 + lx * along, 3.25, z + sz + f.n[1] * 0.34 + lz * along, f.yaw, stripe % 2 ? 0xe8dcc4 : awning);
          }
          for (const side of [-1, 1]) this.batch.add("metal", box(0.055, 0.62, 0.055), x + sx + f.n[0] * 0.58 + lx * side * sw * 0.39, 2.91, z + sz + f.n[1] * 0.58 + lz * side * sw * 0.39, f.yaw, 0x4a555c);
          if (detail() < 0.7) this.batch.add("metal", box(0.045, 0.28, 0.045), x + sx + f.n[0] * 0.22 + lx * sw * 0.28, 1.12, z + sz + f.n[1] * 0.22 + lz * sw * 0.28, f.yaw, 0xd0d5d8);
        }
        if (r() <= 0.62) this.batch.add("signs", this.atlasPlane(sw * 0.86, sw * 0.215, Math.floor(r() * 16)), x + sx, 0.16 + 3.72, z + sz, f.yaw);
      }
    }
    this.batch.add("shops", m.build(), x, 0.16, z);
    this.batch.add("solid", box(w + 0.75, 0.24, d + 0.75), x, 4.48, z, 0, 0x34353b);
  }

  private atlasPlane(w: number, h: number, i: number) {
    const g = new THREE.PlaneGeometry(w, h);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setXY(k, (i % 2) * 0.5 + uv.getX(k) * 0.5, 1 - (Math.floor(i / 2) + 1) * 0.125 + uv.getY(k) * 0.125);
    return g;
  }

  private billboard(x: number, y: number, z: number, yaw: number, index: number, w = 10) {
    const g = new THREE.PlaneGeometry(w, w / 4);
    const uv = g.attributes.uv;
    for (let k = 0; k < uv.count; k++) uv.setY(k, 1 - (index + 1) * 0.25 + uv.getY(k) * 0.25);
    this.batch.add("ads", g, x + Math.sin(yaw) * 0.16, y, z + Math.cos(yaw) * 0.16, yaw);
    this.batch.add("solid", box(w + 0.4, w / 4 + 0.4, 0.24), x, y, z, yaw, 0x1c1d22);
  }

  roofCap(x: number, z: number, w: number, d: number, top: number, r: () => number, kit: boolean) {
    const b = this.batch;
    b.add("roof", planeGeo(w, d, 6), x, top + 0.02, z, 0, 0x6a6c72);
    for (const s of [-1, 1]) {
      b.add("solid", box(w + 0.3, 0.7, 0.3), x, top + 0.3, z + (s * d) / 2, 0, 0x9b9da3);
      b.add("solid", box(0.3, 0.7, d), x + (s * w) / 2, top + 0.3, z, 0, 0x9b9da3);
    }
    const n = 1 + Math.floor(r() * 3);
    for (let i = 0; i < n; i++) {
      b.add("metal", box(1.6 + r(), 0.9 + r() * 0.5, 1.4 + r()), x + (r() - 0.5) * (w - 4), top + 0.6, z + (r() - 0.5) * (d - 4), 0, 0xa8adb5);
    }
    if (kit && top > 45) {
      b.add("metal", cyl(0.06, 0.14, 9, 6), x, top + 4.5, z, 0, 0x8a8f99);
      b.add("neon", new THREE.SphereGeometry(0.28, 8, 6), x, top + 9.1, z, 0, 0xff2222);
    } else if (r() < 0.3) {
      const tx = x + (r() - 0.5) * (w - 5), tz = z + (r() - 0.5) * (d - 5);
      b.add("solid", cyl(1.3, 1.3, 2.2, 14), tx, top + 2.3, tz, 0, 0x8b6a48);
      b.add("solid", new THREE.ConeGeometry(1.45, 0.9, 14), tx, top + 3.85, tz, 0, 0x5a4634);
      for (const s of [-0.8, 0.8]) b.add("metal", box(0.14, 1.3, 1.8), tx + s, top + 0.65, tz, 0, 0x55585f);
    }
  }

  private tower(x: number, z: number, w: number, d: number, floors: number, style: Style, r: () => number, face: [number, number]) {
    const st = STYLES[style];
    const base = 4.36;
    this.shopRing(x, z, w, d, r, face);
    const tint = st.tints[Math.floor(r() * st.tints.length)];
    // Preserve the original layout random stream and overall collision height.
    const h = floors * st.floor;
    const setback = r() < 0.45 && floors > 11;
    const lower = setback ? Math.round(floors * 0.66) * st.floor : h;
    preserveRoofCapRandom(r, base + lower, !setback);
    if (setback) preserveRoofCapRandom(r, base + h, true);
    // Keep the original shopfront and footprint, but replace the single stretched
    // facade with articulated sections and real openings.
    const top = buildTowerArchitecture(this, {
      x, z, w, d, floors, style, face, tint, base,
      hero: floors >= 18, landmark: (Math.abs(x) < 100 && Math.abs(z) < 100) || floors >= 26,
    });
    if (floors > 14 && r() < 0.35) {
      const yaw = face[1] > 0 ? 0 : face[1] < 0 ? Math.PI : face[0] > 0 ? Math.PI / 2 : -Math.PI / 2;
      const off = Math.abs(Math.sin(yaw)) > 0.5 ? w / 2 + 0.2 : d / 2 + 0.2;
      this.billboard(x + Math.sin(yaw) * off, 13 + r() * 8, z + Math.cos(yaw) * off, yaw, Math.floor(r() * 4), 11);
    }
    this.colliders.addRect(x, z, w + 0.4, d + 0.4, top);
    this.mapRects.push({ x, z, w, d, c: "#8e98ad" });
  }

  private downtown(cx: number, cz: number, r: () => number) {
    this.inner("paving", cx, cz, 8);
    if (r() < 0.65) {
      for (const [sx, sz] of [[-1, -1], [1, -1], [-1, 1], [1, 1]] as const) {
        const style: Style = r() < 0.72 ? "glass" : "stone";
        const bay = STYLES[style].bay;
        const w = bay * (4 + Math.floor(r() * 2)), d = bay * (4 + Math.floor(r() * 2));
        const floors = style === "glass" ? 9 + Math.floor(r() * 17) : 6 + Math.floor(r() * 7);
        this.tower(cx + sx * (21 - w / 2 - 0.5), cz + sz * (21 - d / 2 - 0.5), w, d, floors, style, r, [sx, sz]);
      }
    } else {
      this.tower(cx, cz - 4, 28.8, 25.2, 24 + Math.floor(r() * 9), "glass", r, [0, 0]);
      for (const x of [-16, -8, 8, 16]) {
        this.batch.add("solid", box(2.2, 0.5, 2.2), cx + x, 0.4, cz + 15, 0, 0x8d8a84);
        this.tree("oak", cx + x, cz + 15, 0.7, 0.5);
      }
      for (const x of [-12, 0, 12]) this.props.add("bench", cx + x, cz + 19, 0, 0.17);
      this.person("sit", cx - 12, cz + 18.8, { yaw: 0 });
      this.person("sit", cx + 12.4, cz + 18.8, { yaw: 0 });
      this.pigeonSpots.push(new THREE.Vector3(cx + 4, 0.17, cz + 18));
    }
  }

  private office(cx: number, cz: number, r: () => number) {
    this.inner("paving", cx, cz, 8);
    for (const sz of [-1, 1]) {
      const floors = 5 + Math.floor(r() * 6);
      this.tower(cx, cz + sz * (21 - 8.75 - 0.4), 35, 17.5, floors, "stone", r, [0, sz]);
    }
    for (const x of [-14, -4.6, 4.6, 14]) this.tree("oak", cx + x, cz, 0.6, 0.17);
    this.props.add("bench", cx - 9, cz + 1.8, 0, 0.17);
    this.person("sit", cx - 9, cz + 1.6, { yaw: 0 });
  }

  private apartments(cx: number, cz: number, style: "brick" | "modern", r: () => number) {
    const st = STYLES[style];
    const b = this.batch;
    this.inner("grass", cx, cz, 4);
    for (const sz of [-1, 1]) {
      for (const sx of [-1, 1]) {
        const w = st.bay * 6, d = st.bay * 4;
        const x = cx + sx * (21 - w / 2 - 0.3), z = cz + sz * (21 - d / 2 - 0.3);
        const floors = 3 + Math.floor(r() * 5);
        const shops = r() < 0.55;
        const tint = st.tints[Math.floor(r() * st.tints.length)];
        const base = shops ? 4.36 : 0.16;
        if (shops) this.shopRing(x, z, w, d, r, [sx, sz]);
        preserveRoofCapRandom(r, base + floors * st.floor, false);
        const top = buildTowerArchitecture(this, {
          x, z, w, d, floors, style, face: [sx, sz], tint, base, hero: floors >= 6,
        });
        b.add("solid", box(w + 0.6, 0.35, d + 0.6), x, top - 0.1, z, 0, style === "brick" ? 0xd8cdbd : 0x50545c);
        if (!shops) {
          b.add("solid", box(2.2, 2.9, 0.2), x, 1.6, z + (sz * (d + 0.1)) / 2, 0, 0x2c3440);
          b.add("solid", box(3.2, 0.2, 1.2), x, 3.15, z + (sz * (d + 1.1)) / 2, 0, 0x6e2e2a);
          // A restrained balcony on selected homes adds depth without changing footprints.
          const balcony = Math.abs(Math.sin(x * 4.17 + z * 9.31)) % 1;
          if (balcony < 0.42) {
            const bx = x + (balcony < 0.21 ? -w * 0.22 : w * 0.22), by = base + st.floor * 1.55, bz = z + sz * (d / 2 + 0.55);
            b.add("solid", box(3.6, 0.16, 1.1), bx, by, bz, 0, 0xb9b2a8);
            b.add("metal", box(3.6, 0.07, 0.07), bx, by + 0.58, bz + sz * 0.5, 0, 0x4c5964);
            for (const rx of [-1.65, 0, 1.65]) b.add("metal", box(0.06, 0.58, 0.06), bx + rx, by + 0.29, bz + sz * 0.5, 0, 0x4c5964);
          }
          for (const k of [-6, 6]) this.tree("bush", x + k, z + (sz * (d + 1.4)) / 2, 1, 0.16);
        }
        this.colliders.addRect(x, z, w + 0.4, d + 0.4, top);
        this.mapRects.push({ x, z, w, d, c: style === "brick" ? "#9a6a5c" : "#a9a59a" });
      }
    }
    b.add("paving", planeGeo(42, 4.5, 8), cx, 0.175, cz);
    for (const x of [-15, -5, 6, 16]) this.tree("oak", cx + x + (r() - 0.5) * 2, cz + (r() < 0.5 ? -4.6 : 4.6), 0.72, 0.17);
    this.props.add("bench", cx - 10, cz + 2.8, Math.PI, 0.18);
    this.props.add("bench", cx + 11, cz - 2.8, 0, 0.18);
    this.props.add("bin", cx + 1, cz + 3, 0, 0.18);
    if (r() < 0.6) this.person("sit", cx + 11, cz - 2.9, { yaw: 0 });
    if (r() < 0.5) this.person("wander", cx, cz, { w: 36, d: 5, dog: true });
  }

  houseGeo(w: number, h: number, d: number) {
    const m = new MeshData();
    const x = w / 2, z = d / 2, v = h > 4 ? 1 : 0.5;
    m.quad([-x, 0, z], [x, 0, z], [x, h, z], [-x, h, z], [0, 0], [0.5, 0], [0.5, v], [0, v]);
    m.quad([x, 0, -z], [-x, 0, -z], [-x, h, -z], [x, h, -z], [0.5, 0], [1, 0], [1, v], [0.5, v]);
    m.quad([x, 0, z], [x, 0, -z], [x, h, -z], [x, h, z], [0.5, 0], [1, 0], [1, v], [0.5, v]);
    m.quad([-x, 0, -z], [-x, 0, z], [-x, h, z], [-x, h, -z], [0.5, 0], [1, 0], [1, v], [0.5, v]);
    return m.build();
  }

  private houses(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    this.inner("grass", cx, cz, 4);
    const pick = (a: number[]) => a[Math.floor(r() * a.length)];
    const styles: BodyStyle[] = ["sedan", "hatch", "suv", "van"];
    for (const sz of [-1, 1]) {
      for (const k of [-1, 0, 1]) {
        const x = cx + k * 14, z = cz + sz * 11.5;
        const w = 9.2, d = 7.6, h = r() < 0.65 ? 5.8 : 3.3;
        const yaw = sz > 0 ? 0 : Math.PI;
        const color = pick([0xf6e6c4, 0xcfe2ee, 0xefcdc3, 0xd8e9cc, 0xfffdf6, 0xf3d994, 0xbccade]);
        b.add("house", this.houseGeo(w, h, d), x, 0.16, z, yaw, color);
        b.add("shingle", gableRoof(w + 0.9, d + 1.2, 2.5), x, 0.16 + h, z, yaw, pick([0x9a4232, 0x565c69, 0x7a5a46, 0x36564a, 0xab6640]));
        b.add("solid", box(0.75, 1.9, 0.75), x + 2.6, h + 1.7, z - sz * 1.4, 0, 0x8a4b3a);
        b.add("solid", box(2.4, 0.16, 1.2), x - 0.15, 0.24, z + sz * (d / 2 + 0.6), 0, 0x9b948a);
        b.add("solid", box(2.3, 0.14, 1.0), x - 0.15, 2.65, z + sz * (d / 2 + 0.45), 0, 0x55463c);
        b.add("neon", new THREE.SphereGeometry(0.11, 8, 6), x + 0.75, 2.2, z + sz * (d / 2 + 0.12), 0, 0xffd28a);
        b.add("paving", planeGeo(1.4, 5.6, 8), x - 0.2, 0.18, z + sz * (d / 2 + 3.2));
        b.add("walk", planeGeo(3.0, 5.8, 4), x + 3.5, 0.185, z + sz * (d / 2 + 2.9));
        if (r() < 0.45) {
          const cz2 = z + sz * (d / 2 + 2.9);
          this.factory.bake(b, styles[Math.floor(r() * styles.length)], x + 3.5, 0.19, cz2, yaw + Math.PI, pick([0x8a1f2b, 0x1f3a6e, 0xd9dde3, 0x20242b, 0x3f6e4a]));
          this.colliders.addRect(x + 3.5, cz2, 2.0, 4.7, 1.6);
        }
        for (const bx of [-3.6, -2.4]) this.tree("bush", x + bx, z + sz * (d / 2 + 0.7), 0.8, 0.16);
        if (r() < 0.5) this.tree("bush", x - 4.5, z + sz * 8, 1.1, 0.16);
        this.colliders.addRect(x, z, w + 0.2, d + 0.2, h + 2);
        this.mapRects.push({ x, z, w, d, c: "#b3a089" });
      }
    }
    for (const k of [-1, 0, 1]) this.tree(r() < 0.75 ? "oak" : "pine", cx + k * 14 + (r() - 0.5) * 7, cz + (r() - 0.5) * 3.5, 0.85 + r() * 0.3, 0.16);
    for (let x = cx - 19; x <= cx + 19; x += 2.05) if (Math.abs(x - cx - 7) > 1.6) this.props.add("fence", x, cz + 2.6, 0, 0.17);
    if (r() < 0.7) this.person("wander", cx, cz - 1.5, { w: 36, d: 3, dog: true });
    if (r() < 0.6) this.person("stand", cx - 7 + r() * 3, cz + 19, {});
  }

  private fountain(x: number, z: number, rad: number, statue: boolean) {
    const b = this.batch;
    const pts = [
      new THREE.Vector2(rad + 0.25, 0), new THREE.Vector2(rad + 0.18, 0.55), new THREE.Vector2(rad + 0.05, 0.68),
      new THREE.Vector2(rad - 0.3, 0.66), new THREE.Vector2(rad - 0.38, 0.2),
    ];
    b.add("solid", new THREE.LatheGeometry(pts, 36), x, 0.16, z, 0, 0xcfc8ba);
    b.add("pool", new THREE.CircleGeometry(rad - 0.34, 36).rotateX(-Math.PI / 2), x, 0.62, z);
    b.add("solid", cyl(0.42, 0.62, 1.8, 14), x, 1.1, z, 0, 0xcfc8ba);
    b.add("solid", cyl(1.45, 0.4, 0.42, 20), x, 2.15, z, 0, 0xd8d2c4);
    b.add("pool", new THREE.CircleGeometry(1.32, 20).rotateX(-Math.PI / 2), x, 2.37, z);
    if (statue) {
      b.add("metal", new THREE.TorusKnotGeometry(0.95, 0.24, 110, 14, 2, 3), x, 4.3, z, 0, 0xc98a42);
      b.add("metal", cyl(0.12, 0.2, 1.2, 8), x, 2.9, z, 0, 0x6e5030);
    }
    this.colliders.addCircle({ x, z, r: rad + 0.25 });
    this.fountains.push(new THREE.Vector3(x, statue ? 2.4 : 2.45, z));
    this.mapRects.push({ x, z, w: rad * 2, d: rad * 2, c: "#3f9fd0" });
  }

  private park(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    this.inner("grass", cx, cz, 4);
    b.add("paving", planeGeo(42, 3.6, 8), cx, 0.175, cz);
    b.add("paving", planeGeo(3.6, 42, 8), cx, 0.18, cz);
    b.add("paving", new THREE.RingGeometry(6, 9, 40).rotateX(-Math.PI / 2), cx, 0.185, cz);
    this.fountain(cx, cz, 3.6, false);
    for (let i = 0; i < 44; i++) {
      const x = cx + (r() - 0.5) * 39, z = cz + (r() - 0.5) * 39;
      if (Math.abs(x - cx) < 3.6 || Math.abs(z - cz) < 3.6 || Math.hypot(x - cx, z - cz) < 11) continue;
      this.tree(r() < 0.8 ? "oak" : "pine", x, z, 0.8 + r() * 0.45, 0.16);
    }
    for (let i = 0; i < 26; i++) {
      const x = cx + (r() - 0.5) * 40, z = cz + (r() - 0.5) * 40;
      if (Math.abs(x - cx) < 2.8 || Math.abs(z - cz) < 2.8 || Math.hypot(x - cx, z - cz) < 9.6) continue;
      this.tree("bush", x, z, 0.8 + r() * 0.6, 0.16);
    }
    const petals = [0xff4d6d, 0xffd23f, 0xb26bff, 0xffffff, 0xff8a3d];
    for (let bed = 0; bed < 4; bed++) {
      const bx = cx + (bed % 2 ? 5.5 : -5.5) * 1.9, bz = cz + (bed < 2 ? -3.2 : 3.2);
      const col = petals[Math.floor(r() * petals.length)];
      for (let i = 0; i < 40; i++) b.add("solid", new THREE.IcosahedronGeometry(0.1, 0), bx + (r() - 0.5) * 4, 0.32, bz + (r() - 0.5) * 0.9, 0, i % 4 ? col : 0x3f7a32);
    }
    for (const [x, z, rot] of [[-12, -2.6, 0], [12, -2.6, 0], [-12, 2.6, Math.PI], [12, 2.6, Math.PI]] as const) {
      this.props.add("bench", cx + x, cz + z, rot, 0.18);
      if (r() < 0.65) this.person("sit", cx + x + (r() - 0.5), cz + z, { yaw: rot });
    }
    for (const [x, z] of [[-2.6, -16], [2.6, 16], [-18, 2.4], [18, -2.4]]) this.props.add("lamp", cx + x, cz + z, x < -10 || x > 10 ? Math.PI / 2 : x < 0 ? 0 : Math.PI, 0.17);
    for (let i = 0; i < 3; i++) this.person("loop", cx, cz, { w: 30 + i * 4, d: 30 + i * 4 });
    this.person("loop", cx, cz, { w: 15, d: 15, dog: true });
    this.person("loop", cx, cz, { w: 36, d: 36, dog: true });
    this.person("stand", cx + 6, cz + 6.5, { yaw: -2.4 });
    this.person("stand", cx + 5.2, cz + 5.6, { yaw: 0.7 });
    this.dogs.push({ x: cx - 9, z: cz + 9, yaw: 1, k9: false });
    this.pigeonSpots.push(new THREE.Vector3(cx - 7, 0.18, cz - 3));
    this.mapRects.push({ x: cx, z: cz, w: 42, d: 42, c: "#2f6b3a" });
  }

  private plaza(cx: number, cz: number, r: () => number) {
    this.inner("paving", cx, cz, 6);
    this.fountain(cx, cz, 6.2, true);
    for (const [x, z] of [[-14, -13], [14, -12], [-13, 14], [13, 13]]) {
      this.props.add("umbrella", cx + x, cz + z, 0, 0.17);
      this.props.add("umbrella", cx + x + 3, cz + z - 1.5, 0, 0.17);
      this.person("sit", cx + x + 0.9, cz + z, { yaw: -Math.PI / 2 });
    }
    this.props.add("cart", cx - 17, cz + 1, Math.PI / 2, 0.17);
    this.props.add("cart", cx + 16, cz - 4, -Math.PI / 2, 0.17);
    this.person("stand", cx - 15.8, cz + 1, { yaw: -Math.PI / 2 });
    this.person("stand", cx + 14.8, cz - 4, { yaw: Math.PI / 2 });
    for (const x of [-18, -9, 9, 18]) {
      for (const z of [-19, 19]) {
        this.batch.add("solid", box(1.8, 0.55, 1.8), cx + x, 0.42, cz + z, 0, 0x9a958c);
        this.tree("oak", cx + x, cz + z, 0.65, 0.55);
      }
    }
    for (let i = 0; i < 4; i++) {
      const a = (i * Math.PI) / 2 + Math.PI / 4;
      this.props.add("bench", cx + Math.sin(a) * 9.4, cz + Math.cos(a) * 9.4, a + Math.PI, 0.17);
      if (r() < 0.75) this.person("sit", cx + Math.sin(a) * 9.4, cz + Math.cos(a) * 9.4, { yaw: a + Math.PI });
    }
    for (let i = 0; i < 16; i++) this.person("wander", cx, cz, { w: 40, d: 40, dog: i % 7 === 0 });
    this.pigeonSpots.push(new THREE.Vector3(cx + 8, 0.17, cz + 8), new THREE.Vector3(cx - 9, 0.17, cz - 7));
  }

  private police(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    this.inner("paving", cx, cz, 8);
    const w = 31.5, d = 14, z = cz - 13.5;
    b.add("stone", facadeGeo(w, 11.7, d, 14, 11.7), cx, 0.16, z, 0, 0xdfe6f2);
    this.roofCap(cx, z, w, d, 11.86, r, false);
    b.add("solid", box(w + 0.8, 0.5, d + 0.8), cx, 11.8, z, 0, 0x1d3461);
    const front = z + d / 2;
    b.add("solid", box(12, 0.4, 3.6), cx, 0.34, front + 1.8, 0, 0xb8b3aa);
    for (const x of [-5.2, -2, 2, 5.2]) b.add("solid", cyl(0.3, 0.34, 3.8, 14), cx + x, 2.3, front + 2.4, 0, 0xeeeae2);
    b.add("solid", box(12.4, 0.5, 3.4), cx, 4.4, front + 1.6, 0, 0xeeeae2);
    b.add("car-glass", box(4.2, 3.3, 0.2), cx, 2.0, front + 0.05);
    for (const x of [-2.7, 2.7]) b.add("neon", new THREE.SphereGeometry(0.24, 10, 8), cx + x, 3.3, front + 0.35, 0, 0x2f7bff);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(13, 2.45),
      new THREE.MeshStandardMaterial({ map: T.textSign("CALDER BAY POLICE", "#0b1b3f", "#ffffff"), emissive: 0x223366, roughness: 0.5 }),
    );
    sign.position.set(cx, 6.6, front + 3.35);
    this.group.add(sign);
    this.colliders.addRect(cx, z, w + 0.4, d + 0.4, 12);
    this.colliders.addRect(cx, front + 1.8, 12, 3.4, 4);
    this.mapRects.push({ x: cx, z, w, d, c: "#3b6fe0" });

    b.add("cross", planeGeo(42, 18, 14), cx, 0.178, cz + 9);
    for (let i = 0; i < 5; i++) {
      const x = cx - 16 + i * 6.4;
      this.factory.bake(b, i % 2 ? "suv" : "sedan", x, 0.19, cz + 11, i === 2 ? Math.PI : 0, 0x10141d, true);
      this.colliders.addRect(x, cz + 11, 2.1, 4.8, 1.6);
      b.add("solid", box(0.14, 0.02, 5.6), x - 2.9, 0.19, cz + 11, 0, 0xe8e8e2);
    }
    b.add("metal", cyl(0.09, 0.12, 11, 10), cx + 18.5, 5.6, cz - 3, 0, 0xd5d9df);
    const flag = new THREE.Mesh(
      new THREE.PlaneGeometry(3.4, 2, 16, 6).translate(1.7, 0, 0),
      new THREE.MeshStandardMaterial({ map: T.textSign("CALDER BAY", "#0f4c8a", "#ffd45a", 512, 300), side: THREE.DoubleSide, roughness: 0.8 }),
    );
    flag.position.set(cx + 18.6, 10, cz - 3);
    this.group.add(flag);
    this.flags.push(flag);
    this.person("stand", cx - 7, cz - 2, { role: "cop", yaw: 1.2 });
    this.person("stand", cx - 5.8, cz - 1.7, { role: "cop", yaw: -1.9 });
    this.person("stand", cx + 3, cz - 2.6, { role: "cop", yaw: 0 });
    this.person("stand", cx + 10, cz + 5, { role: "cop", yaw: 0.3 });
    this.person("loop", cx, cz, { w: 36, d: 6, role: "cop", dog: true });
    this.person("loop", cx, cz, { w: 44.6, d: 44.6, role: "cop" });
    this.person("loop", cx, cz, { w: 45.4, d: 45.4 });
    this.dogs.push({ x: cx + 4.2, z: cz - 2.2, yaw: 0, k9: true }, { x: cx + 9, z: cz + 4.4, yaw: 0.6, k9: true });
  }

  private repair(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    this.inner("paving", cx, cz, 8);
    b.add("cross", planeGeo(50, 10, 14), cx, 0.178, cz);
    b.add("solid", box(19, 0.65, 13.5), cx, 6, cz, 0, 0xf2f4f7);
    for (const s of [-1, 1]) {
      b.add("neon", box(19.1, 0.16, 0.08), cx, 5.95, cz + s * 6.8, 0, 0x22ff9a);
      b.add("neon", box(0.08, 0.16, 13.6), cx + s * 9.53, 5.95, cz, 0, 0x22ff9a);
      for (const t of [-1, 1]) {
        b.add("metal", cyl(0.24, 0.28, 5.7, 12), cx + s * 8.3, 2.95, cz + t * 5.8, 0, 0xc9ced6);
        this.colliders.addCircle({ x: cx + s * 8.3, z: cz + t * 5.8, r: 0.35 });
      }
      for (const x of [-4, 3.5]) {
        b.add("solid", box(2.6, 0.22, 0.9), cx + x, 0.28, cz + s * 5.6, 0, 0xc4bfb4);
        b.add("solid", box(0.75, 1.75, 0.48), cx + x, 1.2, cz + s * 5.6, 0, 0x0e8f5a);
        b.add("neon", box(0.45, 0.35, 0.04), cx + x, 1.65, cz + s * 5.34, 0, 0xbfffe0);
        this.colliders.addRect(cx + x, cz + s * 5.6, 2.4, 0.8, 1.8);
      }
    }
    const sx = cx - 4, sz = cz - 15;
    this.shopRing(sx, sz, 20, 9, r, [0, 1]);
    this.roofCap(sx, sz, 20, 9, 4.6, r, false);
    this.colliders.addRect(sx, sz, 20.4, 9.4, 5);
    b.add("metal", cyl(0.3, 0.36, 10, 12), cx + 15, 5, cz - 15, 0, 0xaab0ba);
    this.billboard(cx + 15, 11.4, cz - 15, 0, 1, 11);
    this.billboard(cx + 15, 11.4, cz - 15.3, Math.PI, 1, 11);
    this.colliders.addCircle({ x: cx + 15, z: cz - 15, r: 0.45 });
    b.add("neon", new THREE.RingGeometry(3.1, 3.45, 48).rotateX(-Math.PI / 2), cx, 0.2, cz, 0, 0x22ff9a);
    this.repairSpots.push(new THREE.Vector3(cx, 0, cz));
    for (let i = 0; i < 4; i++) this.tree("bush", cx - 16 + i * 2.5, cz + 17, 1.2, 0.16);
    this.person("stand", cx + 7.4, cz + 7.8, { yaw: -2.6, role: "worker" });
    this.person("stand", sx + 3, sz + 5.8, { yaw: 0 });
    this.person("loop", cx, cz, { w: 45, d: 45 });
  }

  private parking(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    b.add("lot", planeGeo(42, 42, 42), cx, 0.17, cz);
    const styles: BodyStyle[] = ["sedan", "hatch", "suv", "coupe", "van"];
    const colors = [0x8a1f2b, 0x1f3a6e, 0xd9dde3, 0x20242b, 0x3f6e4a, 0xc7a24a, 0x6a7078, 0x5b2b73];
    for (const row of [-16, -5.2, 5.2, 16]) {
      for (let k = 0; k < 12; k++) {
        const x = cx - 16.5 + k * 3;
        if (r() > 0.5) continue;
        this.factory.bake(b, styles[Math.floor(r() * styles.length)], x, 0.18, cz + row, r() < 0.5 ? 0 : Math.PI, colors[Math.floor(r() * colors.length)]);
        this.colliders.addRect(x, cz + row, 2.0, 4.6, 1.6);
      }
    }
    this.addRamp(cx - 4, cz, Math.PI / 2, 7, 4.2, 1.7);
    b.add("solid", box(2.4, 2.6, 2.4), cx + 19, 1.46, cz - 0.2, 0, 0x2f66c4);
    b.add("solid", box(3, 0.25, 3), cx + 19, 2.9, cz - 0.2, 0, 0xf4f4f4);
    this.colliders.addRect(cx + 19, cz - 0.2, 2.5, 2.5, 3);
    const garage = Math.abs(cx - (lineAt(4) + PITCH / 2)) < 1 && Math.abs(cz - (lineAt(8) + PITCH / 2)) < 1;
    if (!garage) for (const x of [-20, 20]) for (const z of [-20, 20]) this.props.add("lamp", cx + x, cz + z, x < 0 ? 0 : Math.PI, 0.17);
    this.person("stand", cx + 16.8, cz + 0.6, { yaw: -1.5 });
    this.mapRects.push({ x: cx, z: cz, w: 42, d: 42, c: "#4a5060" });
  }

  addRamp(x: number, z: number, yaw: number, len: number, w: number, h: number) {
    this.ramps.push({ x, z, yaw, len, w, h });
    const b = this.batch;
    b.add("metal", wedgeGeo(w, len, h), x, 0.16, z, yaw, 0x9aa0aa);
    const slope = Math.atan2(h, len);
    for (const s of [-1, 1]) {
      const stripe = box(0.22, 0.05, Math.hypot(len, h), (s * w) / 2 - s * 0.16, h / 2 + 0.04, 0, 0, -slope);
      b.add("solid", stripe, x, 0.16, z, yaw, 0xffc21a);
    }
    for (let k = 1; k < 4; k++) {
      const t = k / 4;
      b.add("solid", box(w * 0.5, 0.04, 0.3, 0, h * t + 0.05, -len / 2 + len * t, 0, -slope), x, 0.16, z, yaw, 0xffc21a);
    }
  }

  private construction(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    this.inner("dirt", cx, cz, 8);
    for (let i = 0; i < 4; i++) for (let j = 0; j < 3; j++) b.add("solid", box(0.55, 13, 0.55), cx - 18 + i * 6, 6.6, cz - 18 + j * 6, 0, 0xb3aea3);
    for (const y of [4.4, 8.8, 13]) b.add("solid", box(19.4, 0.35, 13.4), cx - 9, y, cz - 12, 0, 0xc2bdb1);
    this.colliders.addRect(cx - 9, cz - 12, 19, 13, 13);
    this.mapRects.push({ x: cx - 9, z: cz - 12, w: 19, d: 13, c: "#c2a15a" });
    // tower crane
    const mx = cx + 13, mz = cz - 13;
    for (const sx of [-0.8, 0.8]) for (const sz of [-0.8, 0.8]) b.add("solid", box(0.2, 34, 0.2), mx + sx, 17, mz + sz, 0, 0xf2b705);
    for (let y = 1; y < 33; y += 2.2) {
      for (const s of [-0.8, 0.8]) {
        b.add("solid", box(0.1, 2.7, 0.1, 0, 0, 0, 0, 0, 0.63), mx, y + 1.1, mz + s, 0, 0xf2b705);
        b.add("solid", box(0.1, 2.7, 0.1, 0, 0, 0, 0, 0.63), mx + s, y + 1.1, mz, 0, 0xf2b705);
      }
    }
    b.add("solid", box(34, 0.5, 0.7), mx - 11, 34.4, mz, 0, 0xf2b705);
    b.add("solid", box(34, 0.14, 0.14), mx - 11, 36, mz, 0, 0xf2b705);
    b.add("solid", box(3, 2, 2), mx + 5, 33.6, mz, 0, 0x5c6068);
    b.add("metal", box(0.06, 16, 0.06), mx - 20, 26.4, mz, 0, 0x333333);
    b.add("metal", box(1.6, 0.6, 1.6), mx - 20, 18.2, mz, 0, 0xd9822b);
    this.colliders.addRect(mx, mz, 2, 2, 34);
    // shipping containers
    const cont = (x: number, y: number, z: number, col: number) => {
      b.add("metal", box(6, 2.6, 2.5), x, y, z, 0, col);
      for (let k = -2.6; k <= 2.6; k += 0.55) for (const s of [-1.27, 1.27]) b.add("metal", box(0.16, 2.4, 0.06), x + k, y, z + s, 0, col);
    };
    cont(cx + 14, 1.46, cz + 2, 0xb8402f);
    cont(cx + 14, 4.1, cz + 2, 0x2a6aa8);
    cont(cx + 14, 1.46, cz + 5, 0x3d8a52);
    this.colliders.addRect(cx + 14, cz + 3.5, 6, 5.6, 5);
    for (let i = 0; i < 6; i++) {
      const row = i < 3 ? 0 : 1;
      const pipe = new THREE.CylinderGeometry(0.62, 0.62, 5, 16, 1, false);
      pipe.rotateZ(Math.PI / 2);
      b.add("solid", pipe, cx - 15, 0.8 + row * 1.08, cz + 2 + (i % 3) * 1.3 + row * 0.65, 0, 0xaaa79f);
    }
    this.colliders.addRect(cx - 15, cz + 3.6, 5, 4.2, 2.4);
    this.addRamp(cx - 6, cz + 13, Math.PI / 2, 8, 5, 2.1);
    this.addRamp(cx + 4, cz + 3, -Math.PI / 2, 7.5, 4.6, 1.8);
    for (let x = -19; x <= 19; x += 4.6) if (Math.abs(x) > 5) this.props.add("barrier", cx + x, cz + 20, 0, 0.17);
    for (let i = 0; i < 16; i++) this.props.add("cone", cx - 8 + r() * 24, cz + 8 + r() * 10, 0, 0.17);
    for (let i = 0; i < 6; i++) this.props.add("crate", cx + 2 + (i % 3) * 0.95, cz - 4 + Math.floor(i / 3) * 0.95, 0, 0.17);
    for (let i = 0; i < 5; i++) this.person(i < 2 ? "stand" : "wander", cx - 4 + r() * 8, cz - 3 + r() * 3, { role: "worker", w: 18, d: 6 });
  }

  private waterfront(cx: number, cz: number, r: () => number) {
    const b = this.batch;
    this.inner("wood", cx, cz, 4);
    for (let z = -18; z <= 18; z += 9) {
      this.tree("palm", cx - 19 + r(), cz + z, 1.05, 0.16);
      this.tree("palm", cx + 19 - r(), cz + z + 4, 1.05, 0.16);
    }
    for (let i = 0; i < 5; i++) {
      const x = cx - 10 + r() * 20, z = cz - 17 + i * 8.5;
      this.props.add("umbrella", x, z, r() * 6, 0.17);
      if (r() < 0.7) this.person("sit", x + 1.1, z, { yaw: -Math.PI / 2 });
    }
    this.props.add("cart", cx + 9, cz - 9, Math.PI / 2, 0.17);
    this.person("stand", cx + 10.3, cz - 9, { yaw: -Math.PI / 2 });
    for (const z of [-12, 4, 14]) this.props.add("bench", cx + 15, cz + z, -Math.PI / 2, 0.17);
    // lifeguard tower
    for (const sx of [-1, 1]) for (const sz of [-1, 1]) b.add("solid", box(0.18, 2.6, 0.18), cx - 13 + sx, 1.4, cz + sz, 0, 0xf4f0e6);
    b.add("solid", box(2.8, 0.18, 2.8), cx - 13, 2.7, cz, 0, 0xd83b32);
    b.add("solid", box(2.2, 1.5, 2.2), cx - 13, 3.5, cz, 0, 0xf4f0e6);
    b.add("solid", box(2.9, 0.2, 2.9), cx - 13, 4.35, cz, 0, 0xd83b32);
    this.colliders.addRect(cx - 13, cz, 2.4, 2.4, 4.5);
    if (r() < 0.45) this.addRamp(cx + 2, cz + 2, 0, 7, 4.5, 1.7);
    for (let i = 0; i < 3; i++) this.person("wander", cx, cz, { w: 30, d: 38, dog: i === 0 });
    this.person("loop", cx, cz, { w: 36, d: 38 });
    this.mapRects.push({ x: cx, z: cz, w: 42, d: 42, c: "#8a6a45" });
  }

  // ------------------------------------------------------------------ street furniture
  private blockType(ci: number, cj: number) {
    return ci < 0 || cj < 0 || ci >= BLOCKS || cj >= BLOCKS ? "" : LAYOUT[cj][ci];
  }

  private furniture() {
    const r = T.rng(4242);
    const segment = (axis: "x" | "z", line: number, start: number, types: [string, string]) => {
      const P = (s: number, off: number): [number, number] => (axis === "z" ? [line + off, start + s] : [start + s, line + off]);
      const rot = (side: number) => (axis === "z" ? (side > 0 ? Math.PI : 0) : side > 0 ? Math.PI / 2 : -Math.PI / 2);
      for (const [s, side] of [[13, 1], [37, -1]] as const) {
        const [x, z] = P(s, side * 7.6);
        this.props.add("lamp", x, z, rot(side), types[side > 0 ? 1 : 0] ? 0.14 : 0.14);
      }
      for (const side of [-1, 1]) {
        const t = types[side > 0 ? 1 : 0];
        if (!t) continue;
        const spots = "HBMPZ".includes(t) ? [5.5, 21, 29, 45] : "DOS".includes(t) ? [25] : [];
        for (const s of spots) {
          const [x, z] = P(s + (r() - 0.5) * 1.5, side * 8);
          this.tree("oak", x, z, "DOS".includes(t) ? 0.62 : 0.68 + r() * 0.14, 0.12);
        }
        if (t === "W") for (const s of [8, 26, 44]) {
          const [x, z] = P(s, side * 8);
          this.tree("palm", x, z, 0.9, 0.12);
        }
        if (r() < 0.34) {
          const [x, z] = P(9 + r() * 6, side * 8.1);
          this.props.add("bin", x, z);
        }
        if (r() < 0.2) {
          const [x, z] = P(33 + r() * 6, side * 7.7);
          this.props.add("hydrant", x, z);
        }
        if ("DOBM".includes(t) && r() < 0.24) {
          const [x, z] = P(16 + r() * 3, side * 8.2);
          this.props.add("newsbox", x, z, rot(side) - Math.PI / 2);
        }
        if (t === "D" && r() < 0.18) {
          const [x, z] = P(40, side * 8.4);
          this.props.add("cart", x, z, axis === "z" ? Math.PI / 2 : 0);
        }
      }
    };
    for (let i = 0; i <= BLOCKS; i++) {
      for (let j = 0; j < BLOCKS; j++) {
        if (!this.skipSegments.has(`z|${i}|${j}`)) segment("z", lineAt(i), lineAt(j) + ROAD_HALF, [this.blockType(i - 1, j), this.blockType(i, j)]);
        segment("x", lineAt(i), lineAt(j) + ROAD_HALF, [this.blockType(j, i - 1), this.blockType(j, i)]);
      }
    }
  }

  hasSignal(i: number, j: number) {
    return i >= 2 && i <= 8 && j >= 2 && j <= 8;
  }
  signal(axis: "x" | "z") {
    const t = this.signalTime % 18;
    if (axis === "z") return t < 8 ? "green" : t < 9 ? "yellow" : "red";
    return t < 9 ? "red" : t < 17 ? "green" : "yellow";
  }

  private signals() {
    const b = this.batch;
    for (let i = 2; i <= 8; i++) {
      for (let j = 2; j <= 8; j++) {
        const cx = lineAt(i), cz = lineAt(j);
        const cfg = [
          [cx - 8, cz + 8, 1, 0, Math.PI, "z"], [cx + 8, cz - 8, -1, 0, 0, "z"],
          [cx + 8, cz + 8, 0, -1, -Math.PI / 2, "x"], [cx - 8, cz - 8, 0, 1, Math.PI / 2, "x"],
        ] as const;
        for (const [px, pz, ax, az, yaw, axis] of cfg) {
          b.add("metal", cyl(0.1, 0.15, 6.3, 10), px, 3.2, pz, 0, 0x30343c);
          b.add("metal", box(Math.abs(ax) * 4.8 + 0.12, 0.12, Math.abs(az) * 4.8 + 0.12), px + ax * 2.4, 6.15, pz + az * 2.4, 0, 0x30343c);
          const hx = px + ax * 4.5, hz = pz + az * 4.5;
          b.add("solid", box(0.44, 1.18, 0.36), hx, 5.55, hz, yaw, 0x15161a);
          this.heads.push({ x: hx, z: hz, yaw, axis });
        }
      }
    }
    this.bulbs = new THREE.InstancedMesh(new THREE.SphereGeometry(0.13, 6, 4), new THREE.MeshBasicMaterial({ toneMapped: false }), this.heads.length * 3);
    const m = new THREE.Matrix4();
    this.heads.forEach((h, k) => {
      for (let n = 0; n < 3; n++) {
        m.makeTranslation(h.x + Math.sin(h.yaw) * 0.19, 5.9 - n * 0.36, h.z + Math.cos(h.yaw) * 0.19);
        this.bulbs!.setMatrixAt(k * 3 + n, m);
        this.bulbs!.setColorAt(k * 3 + n, new THREE.Color(0x111111));
      }
    });
    this.bulbs.frustumCulled = false;
    this.group.add(this.bulbs);
  }

  private updateSignals() {
    const t = this.signalTime % 18;
    const phase = t < 8 ? 0 : t < 9 ? 1 : t < 17 ? 2 : 3;
    if (phase === this.lastPhase || !this.bulbs) return;
    this.lastPhase = phase;
    const col = new THREE.Color();
    const on = [new THREE.Color(0xff2a18).multiplyScalar(2.2), new THREE.Color(0xffb000).multiplyScalar(2), new THREE.Color(0x1dff74).multiplyScalar(1.8)];
    const off = [0x2a0604, 0x2a1d02, 0x03240f];
    this.heads.forEach((h, k) => {
      const s = this.signal(h.axis);
      const lit = s === "red" ? 0 : s === "yellow" ? 1 : 2;
      for (let n = 0; n < 3; n++) this.bulbs!.setColorAt(k * 3 + n, n === lit ? on[n] : col.set(off[n]));
    });
    if (this.bulbs.instanceColor) this.bulbs.instanceColor.needsUpdate = true;
  }

  // ------------------------------------------------------------------ surroundings
  private surroundings() {
    const b = this.batch;
    const r = T.rng(555);
    const west = -1100, east = HALF + 51;
    b.add("grass", planeGeo(east - west, 1500, 9), (west + east) / 2, -0.08, 418);
    // buildCoastalGeometry supplies the shaped ocean and bridge channels.
    // A second full plane underneath it only caused overdraw and obscured the
    // island hole, so there is no redundant ocean mesh here.
    // promenade palms
    const bridge = (z: number) => Math.abs(Math.abs(z) - 192) < 14;
    for (let z = -HALF; z <= HALF; z += 17) if (!bridge(z)) this.tree("palm", HALF + 13.5 + r() * 2, z + r() * 4, 1.15, -0.05);
    for (let z = -HALF + 20; z <= HALF; z += 43) {
      if (bridge(z)) continue;
      this.props.add("umbrella", HALF + 24 + r() * 10, z, r() * 6, -0.04);
      this.person("sit", HALF + 25 + r() * 10, z + 2, { yaw: Math.PI / 2 });
      this.person("wander", HALF + 27, z, { w: 16, d: 20, dog: r() < 0.3 });
    }
    this.mountains();
    const lx = HALF + 190, lz = -150;
    b.add("solid", new THREE.IcosahedronGeometry(13, 1).scale(1, 0.42, 1), lx, 0, lz, 0, 0x6d6a66);
    b.add("solid", cyl(2.2, 3.3, 22, 20), lx, 15, lz, 0, 0xf2efe8);
    for (const y of [11, 19]) b.add("solid", cyl(2.55 + (19 - y) * 0.05, 2.75 + (19 - y) * 0.05, 2.6, 20), lx, y, lz, 0, 0xc73a32);
    b.add("neon", cyl(1.7, 1.7, 2.2, 16), lx, 27.1, lz, 0, 0xfff0b0);
    b.add("solid", new THREE.ConeGeometry(2.4, 2.2, 16), lx, 29.3, lz, 0, 0xc73a32);
    const beamMat = new THREE.MeshBasicMaterial({ color: 0xfff2c0, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide, fog: false });
    for (const s of [0, Math.PI]) {
      const cone = new THREE.ConeGeometry(9, 110, 20, 1, true);
      cone.translate(0, -55, 0);
      cone.rotateZ(Math.PI / 2);
      const m = new THREE.Mesh(cone, beamMat);
      m.rotation.y = s;
      this.beam.add(m);
    }
    this.beam.position.set(lx, 27.1, lz);
    this.group.add(this.beam);

    b.add("wood", box(96, 0.35, 6), HALF + 92, 0.9, 96);
    b.add("wood", box(14, 0.35, 16), HALF + 140, 0.9, 96);
    for (let x = HALF + 46; x < HALF + 148; x += 8) {
      for (const s of [-2.7, 2.7]) {
        b.add("solid", cyl(0.25, 0.25, 4, 8), x, -0.8, 96 + s, 0, 0x5a4330);
        b.add("solid", box(0.14, 1.0, 0.14), x, 1.55, 96 + s, 0, 0x5a4330);
      }
      if ((x - HALF) % 16 < 8) b.add("neon", new THREE.SphereGeometry(0.18, 8, 6), x, 2.2, 98.7, 0, 0xffd28a);
    }
    for (const s of [-2.7, 2.7]) b.add("solid", box(96, 0.08, 0.1), HALF + 92, 2.0, 96 + s, 0, 0x6b5038);
    this.person("stand", HALF + 138, 94, { yaw: Math.PI / 2 });

    for (let i = 0; i < 7; i++) {
      const boat = new THREE.Group();
      const hull = new THREE.Mesh(new THREE.CylinderGeometry(1.4, 0.7, 7, 8), new THREE.MeshStandardMaterial({ color: [0xf4f4f4, 0xc73a32, 0x1f4f8a][i % 3], roughness: 0.5 }));
      hull.rotation.x = Math.PI / 2;
      hull.scale.set(1, 1, 0.6);
      const mast = new THREE.Mesh(new THREE.CylinderGeometry(0.08, 0.1, 9, 6), new THREE.MeshStandardMaterial({ color: 0xcccccc }));
      mast.position.y = 4.5;
      const sail = new THREE.Mesh(
        new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 8.8, 0), new THREE.Vector3(0, 1.4, 0), new THREE.Vector3(0, 1.4, -3.4)]),
        new THREE.MeshStandardMaterial({ color: 0xfbf7ee, side: THREE.DoubleSide, roughness: 0.8 }),
      );
      sail.geometry.computeVertexNormals();
      boat.add(hull, mast, sail);
      boat.position.set(760 + r() * 240, 0.2, -360 + i * 120 + r() * 50);
      boat.rotation.y = r() * 6;
      this.boats.push(boat);
      this.group.add(boat);
    }
  }

  private mountains() {
    const SEG = 200, RINGS = 12;
    const pos: number[] = [], col: number[] = [], idx: number[] = [];
    const c = new THREE.Color();
    const n = (a: number, t: number) =>
      0.52 + 0.24 * Math.sin(a * 7 + 1.3) + 0.16 * Math.sin(a * 17 + 4 + t * 5) + 0.09 * Math.sin(a * 37 + 2 + t * 11) + 0.05 * Math.sin(a * 71 + t * 23);
    for (let i = 0; i <= SEG; i++) {
      const a = ((i % SEG) / SEG) * Math.PI * 2;
      const fade = 1 - THREE.MathUtils.smoothstep(Math.cos(a), 0.2, 0.72);
      for (let j = 0; j <= RINGS; j++) {
        const t = j / RINGS;
        const R = 1300 + t * 520;
        const h = Math.pow(Math.sin(t * Math.PI), 1.3) * (60 + 260 * n(a, t)) * fade - (1 - fade) * 8 - 1;
        pos.push(Math.cos(a) * R, h, Math.sin(a) * R);
        if (h > 140) c.set(0xf2f5fa);
        else if (h > 85) c.set(0x77736c).lerp(new THREE.Color(0xcfd4da), (h - 85) / 80);
        else c.set(0x2e4a32).lerp(new THREE.Color(0x6d6a5c), Math.max(0, h / 95));
        col.push(c.r, c.g, c.b);
      }
    }
    for (let i = 0; i < SEG; i++) {
      for (let j = 0; j < RINGS; j++) {
        const a = i * (RINGS + 1) + j, b2 = a + RINGS + 1;
        idx.push(a, a + 1, b2, b2, a + 1, b2 + 1);
      }
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.Float32BufferAttribute(pos, 3));
    g.setAttribute("color", new THREE.Float32BufferAttribute(col, 3));
    g.setIndex(idx);
    g.computeVertexNormals();
    const mat = new THREE.MeshStandardMaterial({ vertexColors: true, flatShading: true, roughness: 1, side: THREE.DoubleSide });
    mat.onBeforeCompile = (shader) => {
      // cap the haze so the ridge line stays readable against the sky
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <fog_fragment>",
        "#ifdef USE_FOG\n gl_FragColor.rgb = mix(gl_FragColor.rgb, fogColor, min(0.62, smoothstep(fogNear, fogFar, vFogDepth)));\n#endif",
      );
    };
    mat.customProgramCacheKey = () => "mountain-haze";
    this.group.add(new THREE.Mesh(g, mat));
  }

  private drawMap() {
    const k = 1.1;
    const w = MAP.maxX - MAP.minX, h = MAP.maxZ - MAP.minZ;
    const [c, ctx] = T.canvas2d(Math.round(w * k), Math.round(h * k));
    const X = (v: number) => (v - MAP.minX) * k, Z = (v: number) => (v - MAP.minZ) * k;
    ctx.fillStyle = "#1d3226";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#31463a";
    ctx.fillRect(0, 0, c.width, Z(-350));
    ctx.fillStyle = "#12466b";
    ctx.fillRect(X(HALF + 48), 0, c.width, c.height);
    ctx.fillStyle = "#8b7a55";
    ctx.fillRect(X(HALF + 11), Z(-340), 37 * k, 980 * k);
    ctx.fillStyle = "#4d6b47";
    ctx.beginPath();
    ctx.ellipse(X(575), Z(0), 122 * k, 240 * k, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#23262f";
    for (let cj = 0; cj < BLOCKS; cj++) for (let ci = 0; ci < BLOCKS; ci++) ctx.fillRect(X(lineAt(ci) + 7), Z(lineAt(cj) + 7), 50 * k, 50 * k);
    for (const m of this.mapRects) {
      ctx.fillStyle = m.c;
      ctx.fillRect(X(m.x - m.w / 2), Z(m.z - m.d / 2), m.w * k, m.d * k);
    }
    ctx.lineCap = ctx.lineJoin = "round";
    for (const e of this.net.edges) {
      ctx.strokeStyle = e.kind === "highway" ? "#a89668" : e.kind === "track" ? "#8a6a48" : e.kind === "bridge" ? "#b8c2d0" : "#6d7585";
      ctx.lineWidth = e.half * 1.75 * k;
      ctx.beginPath();
      e.pts.forEach((p, i) => (i ? ctx.lineTo(X(p.x), Z(p.z)) : ctx.moveTo(X(p.x), Z(p.z))));
      ctx.stroke();
    }
    return c;
  }

  // ------------------------------------------------------------------ queries

  ground(x: number, z: number): { y: number; surface: Surface } {
    for (const r of this.ramps) {
      const dx = x - r.x, dz = z - r.z;
      if (Math.abs(dx) > r.len || Math.abs(dz) > r.len) continue;
      const u = dx * Math.sin(r.yaw) + dz * Math.cos(r.yaw) + r.len / 2;
      const v = dx * Math.cos(r.yaw) - dz * Math.sin(r.yaw);
      if (u >= 0 && u <= r.len && Math.abs(v) <= r.w / 2) return { y: 0.16 + (u / r.len) * r.h, surface: "walk" };
    }
    if (Math.abs(x) > HALF + 7 || Math.abs(z) > HALF + 7) {
      const road = this.net.under(x, z, 0.3);
      if (road) return { y: road.y, surface: road.e.kind === "track" ? "dirt" : "road" };
      if (z < -340) return { y: groundHeightNearRoad(this, x, z), surface: "grass" };
    }
    if (x > HALF + 11) return { y: 0, surface: "sand" };
    if (Math.abs(z) > HALF + 11 || x < -HALF - 11) return { y: 0, surface: "grass" };
    const ci = Math.floor((x + HALF) / PITCH), cj = Math.floor((z + HALF) / PITCH);
    const lx = x - lineAt(ci), lz = z - lineAt(cj);
    const onRoad =
      (Math.abs(z) <= HALF + 7 && (lx < ROAD_HALF || lx > PITCH - ROAD_HALF) && Math.abs(x) <= HALF + 7) ||
      (Math.abs(x) <= HALF + 7 && (lz < ROAD_HALF || lz > PITCH - ROAD_HALF) && Math.abs(z) <= HALF + 7);
    if (onRoad) return { y: 0, surface: "road" };
    if (ci < 0 || cj < 0 || ci >= BLOCKS || cj >= BLOCKS || lx < 11 || lx > PITCH - 11 || lz < 11 || lz > PITCH - 11) return { y: 0.14, surface: "walk" };
    const type = LAYOUT[cj][ci];
    const surface: Surface = type === "P" || type === "H" ? "grass" : type === "C" ? "dirt" : type === "W" ? "wood" : "walk";
    return { y: 0.16, surface };
  }

  /** Name of the junction nearest a point, e.g. "Union St & Market St". */
  junctionName(x: number, z: number) {
    let best: number[] = [], bd = Infinity;
    for (const n of this.net.nodes) {
      const d = Math.hypot(n.x - x, n.z - z);
      if (d < bd) { bd = d; best = n.edges; }
    }
    if (bd > 30) return this.streetName(x, z);
    return [...new Set(best.map((id) => this.net.edges[id].name))].slice(0, 2).join(" & ").replace(/Highway/g, "Hwy");
  }

  streetName(x: number, z: number) {
    return (this.net.under(x, z, 6) ?? this.net.nearest(x, z, 200))?.e.name ?? "Off road";
  }

  isHighway(x: number, z: number) {
    return this.net.under(x, z, 1)?.e.kind === "highway";
  }

  /** Hide everything that is too far away to matter (the fog covers the transition). */
  cull(x: number, z: number, view: number) {
    for (const o of this.group.children) {
      const s = (o as THREE.InstancedMesh).isInstancedMesh ? (o as THREE.InstancedMesh).boundingSphere : (o as THREE.Mesh).geometry?.boundingSphere;
      if (!s || s.radius > 400) continue;
      // small flat details such as signs disappear sooner
      const reach = s.radius < 25 ? view * 0.6 : view;
      const cx = s.center.x + o.position.x, cz = s.center.z + o.position.z;
      o.visible = Math.hypot(cx - x, cz - z) - s.radius < reach;
    }
  }

  /** True when the position is under a roof (tunnel, car park) where helicopters and long sight lines cannot reach. */
  covered(x: number, z: number) {
    for (const c of this.covers) if (x > c.minX && x < c.maxX && z > c.minZ && z < c.maxZ) return c.id;
    return null;
  }

  // ------------------------------------------------------------------ tunnel, covered car park, smash gates, billboards
  private structures() {
    const b = this.batch;
    // Cedar Tunnel: a roofed section of the road with portals and ceiling lights
    const tx = lineAt(3), z0 = lineAt(4) + 10, z1 = lineAt(5) - 10, tz = (z0 + z1) / 2, tl = z1 - z0;
    this.skipSegments.add("z|3|4");
    b.add("solid", box(17.2, 0.9, tl), tx, 6.9, tz, 0, 0x8d8f94);
    for (const s of [-1, 1]) {
      b.add("solid", box(0.9, 7.2, tl), tx + s * 8, 3.6, tz, 0, 0x7d8087);
      this.colliders.addRect(tx + s * 8, tz, 1.0, tl, 7.4);
      for (let z = z0 + 4; z < z1; z += 8) b.add("neon", box(0.25, 0.12, 3.2), tx + s * 7.5, 5.6, z, 0, 0xffe7b0);
    }
    for (let z = z0 + 3; z < z1; z += 6) for (const s of [-1, 1]) b.add("neon", box(0.5, 0.1, 2.4), tx + s * 3.5, 6.35, z, 0, 0xfff1cf);
    for (const end of [z0, z1]) {
      b.add("solid", box(17.6, 1.3, 1.2), tx, 6.4, end, 0, 0x3b3e46);
      b.add("neon", box(16, 0.14, 0.14), tx, 5.7, end, 0, 0xffa94a);
    }
    this.covers.push({ id: "tunnel", minX: tx - 8, maxX: tx + 8, minZ: z0, maxZ: z1 });
    this.discoveries.push({ id: "tunnel", name: "Cedar Tunnel", x: tx, z: tz, r: 16 });

    // Marlow Car Park: a roof and pillars over the lot at block (4, 8)
    const gx = lineAt(4) + PITCH / 2, gz = lineAt(8) + PITCH / 2;
    b.add("solid", box(44, 0.7, 44), gx, 6.0, gz, 0, 0x9a9ca2);
    b.add("solid", box(44.6, 0.5, 0.5), gx, 5.6, gz - 22, 0, 0x2f66c4);
    b.add("solid", box(44.6, 0.5, 0.5), gx, 5.6, gz + 22, 0, 0x2f66c4);
    for (const x of [-16, -5.5, 5.5, 16]) {
      for (const z of [-10.6, 10.6]) {
        b.add("solid", cyl(0.45, 0.5, 5.7, 10), gx + x, 2.95, gz + z, 0, 0xb4b5b9);
        this.colliders.addCircle({ x: gx + x, z: gz + z, r: 0.55 });
      }
    }
    for (const z of [-16, -5.2, 5.2, 16]) b.add("neon", box(36, 0.1, 0.3), gx, 5.55, gz + z, 0, 0xfff1cf);
    const sign = new THREE.Mesh(
      new THREE.PlaneGeometry(9, 1.7),
      new THREE.MeshStandardMaterial({ map: T.textSign("PARKING  •  P", "#0b3d91", "#ffffff"), emissive: 0x335599, emissiveIntensity: 0.6, roughness: 0.5 }),
    );
    sign.position.set(gx, 4.4, gz + 22.4);
    this.group.add(sign);
    this.covers.push({ id: "garage", minX: gx - 21, maxX: gx + 21, minZ: gz - 21, maxZ: gz + 21 });
    this.discoveries.push({ id: "garage", name: "Marlow Car Park", x: gx, z: gz, r: 22 });
  }

  private landmarks() {
    // destructible billboards beside the roads
    for (let k = 0; k < 14; k++) {
      const i = 1 + ((k * 5) % 9), j = (k * 7) % 10;
      if (i === 3 && j === 4) continue;
      const off = k % 2 ? 9.8 : -9.8;
      this.props.add("billboard", lineAt(i) + off, lineAt(j) + 7 + 41, off > 0 ? -Math.PI / 2 : Math.PI / 2, 0.14);
    }
    // gates marking shortcuts through the open lots and building sites
    for (let cj = 0; cj < BLOCKS; cj++) {
      for (let ci = 0; ci < BLOCKS; ci++) {
        if (!"LCR".includes(LAYOUT[cj][ci])) continue;
        const cx = lineAt(ci) + PITCH / 2, cz = lineAt(cj) + PITCH / 2;
        this.props.add("gate", cx - 8, cz - 23.4, 0, 0.17);
        this.props.add("gate", cx + 8, cz + 23.4, 0, 0.17);
      }
    }
    this.discoveries.push({ id: "beach", name: "Sunset Beach", x: HALF + 26, z: -140, r: 24 }, { id: "highway", name: "Coastal Highway", x: HALF, z: 60, r: 14 });
  }

  setNight(n: number) {
    for (const g of this.glowing) g.mat.emissiveIntensity = g.day + (g.night - g.day) * n;
    this.props.setNight(n);
    this.beam.visible = n > 0.5;
  }

  setWet(w: number) {
    for (const m of this.wetMats) {
      m.mat.roughness = m.rough * (1 - w * 0.72);
      m.mat.metalness = w * 0.28;
      m.mat.envMapIntensity = m.env + w * 0.65;
      m.mat.color.copy(m.color).multiplyScalar(1 - w * 0.22);
    }
  }

  update(dt: number, atmos: Atmosphere, fog: THREE.Fog) {
    this.t += dt;
    this.signalTime += dt;
    this.updateSignals();
    this.veg.update(this.t);
    const u = this.water.uniforms;
    u.uTime.value = this.t;
    (u.uSunDir.value as THREE.Vector3).copy(atmos.sunDir);
    (u.uSunColor.value as THREE.Color).copy(atmos.sun.color).multiplyScalar(atmos.sun.intensity * 0.35);
    (u.uHorizon.value as THREE.Color).copy(atmos.horizon);
    (u.uZenith.value as THREE.Color).copy(atmos.zenith);
    (u.uDeep.value as THREE.Color).set(0x075f7d).multiplyScalar(1 - atmos.night * 0.72);
    (u.uFog.value as THREE.Color).copy(fog.color);
    u.uFogNear.value = fog.near;
    u.uFogFar.value = fog.far * 1.3;
    // Flag deformation is visual only. Rebuilding normals at 20 Hz preserves
    // the motion while avoiding a full normal pass on every rendered frame.
    this.flagT -= dt;
    if (this.flags.length && this.flagT <= 1e-6) {
      this.flagT = 1 / 20;
      for (const f of this.flags) {
        const p = f.geometry.attributes.position;
        for (let i = 0; i < p.count; i++) {
          const x = p.getX(i);
          p.setZ(i, Math.sin(x * 2.4 - this.t * 7) * 0.16 * x * 0.5);
        }
        p.needsUpdate = true;
        f.geometry.computeVertexNormals();
      }
    }
    this.boats.forEach((b, i) => {
      b.position.y = 0.25 + Math.sin(this.t * 1.1 + i) * 0.14;
      b.rotation.z = Math.sin(this.t * 0.8 + i * 2) * 0.05;
    });
    this.beam.rotation.y += dt * 0.55;
  }
}
