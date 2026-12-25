import * as THREE from "three";
import { glowTex, smokeTex } from "./textures";

export type ParticleKind = "smoke" | "dust" | "exhaust" | "spark" | "flame" | "fire" | "water" | "debris";

interface Kind { glow: boolean; life: number; size: number; grow: number; gravity: number; drag: number; alpha: number; color: number; lit: boolean }
const KINDS: Record<ParticleKind, Kind> = {
  smoke: { glow: false, life: 1.2, size: 0.9, grow: 2.6, gravity: -0.7, drag: 1.4, alpha: 0.42, color: 0xdcdce2, lit: true },
  dust: { glow: false, life: 1.0, size: 1.0, grow: 2.8, gravity: -0.3, drag: 1.6, alpha: 0.5, color: 0xbda27c, lit: true },
  exhaust: { glow: false, life: 0.6, size: 0.3, grow: 1.5, gravity: -0.8, drag: 1.5, alpha: 0.2, color: 0xaaaaaa, lit: true },
  spark: { glow: true, life: 0.45, size: 0.22, grow: 0, gravity: 17, drag: 0.5, alpha: 1, color: 0xffb04a, lit: false },
  flame: { glow: true, life: 0.11, size: 0.62, grow: -2.6, gravity: 0, drag: 0, alpha: 0.95, color: 0x4fb4ff, lit: false },
  fire: { glow: true, life: 0.6, size: 1.3, grow: -0.7, gravity: -3.5, drag: 1, alpha: 0.85, color: 0xff7016, lit: false },
  water: { glow: false, life: 0.95, size: 0.3, grow: 0.5, gravity: 11, drag: 0.1, alpha: 0.7, color: 0xdcf1ff, lit: true },
  debris: { glow: false, life: 0.8, size: 0.2, grow: 0, gravity: 17, drag: 0.6, alpha: 1, color: 0x26262b, lit: true },
};

const vert = /* glsl */ `
attribute float size; attribute float alpha; attribute vec3 tint;
uniform float uScale;
varying float vA; varying vec3 vC;
void main(){
  vC = tint; vA = alpha;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(size * uScale / max(0.3, -mv.z), 420.0);
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
uniform sampler2D map;
varying float vA; varying vec3 vC;
void main(){
  vec4 t = texture2D(map, gl_PointCoord);
  gl_FragColor = vec4(vC * t.rgb, t.a * vA);
  if (gl_FragColor.a < 0.004) discard;
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Cloud {
  points: THREE.Points;
  private pos: Float32Array; private tint: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array;
  private kind: (Kind | null)[];
  private next = 0;
  private n: number;
  material: THREE.ShaderMaterial;

  constructor(n: number, map: THREE.Texture, additive: boolean) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.kind = new Array(n).fill(null);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("tint", new THREE.BufferAttribute(this.tint, 3));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    g.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1));
    this.material = new THREE.ShaderMaterial({
      vertexShader: vert, fragmentShader: frag, transparent: true, depthWrite: false,
      blending: additive ? THREE.AdditiveBlending : THREE.NormalBlending,
      uniforms: { map: { value: map }, uScale: { value: 600 } },
    });
    this.points = new THREE.Points(g, this.material);
    this.points.frustumCulled = false;
    this.points.renderOrder = 5;
  }

  emit(k: Kind, x: number, y: number, z: number, vx: number, vy: number, vz: number, scale: number, light: number) {
    const i = this.next;
    this.next = (this.next + 1) % this.n;
    this.kind[i] = k;
    this.pos.set([x, y, z], i * 3);
    this.vel.set([vx, vy, vz], i * 3);
    this.life[i] = this.max[i] = k.life * (0.7 + Math.random() * 0.6);
    this.size[i] = k.size * scale * (0.75 + Math.random() * 0.5);
    const c = new THREE.Color(k.color);
    if (k.lit) c.multiplyScalar(light);
    else c.multiplyScalar(2.2);
    c.toArray(this.tint, i * 3);
  }

  update(dt: number) {
    for (let i = 0; i < this.n; i++) {
      const k = this.kind[i];
      if (!k) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.kind[i] = null;
        this.alpha[i] = 0;
        this.size[i] = 0;
        continue;
      }
      const j = i * 3;
      const drag = Math.max(0, 1 - k.drag * dt);
      this.vel[j] *= drag;
      this.vel[j + 1] = this.vel[j + 1] * drag - k.gravity * dt;
      this.vel[j + 2] *= drag;
      this.pos[j] += this.vel[j] * dt;
      this.pos[j + 1] += this.vel[j + 1] * dt;
      this.pos[j + 2] += this.vel[j + 2] * dt;
      if (this.pos[j + 1] < 0.05 && k.gravity > 0) {
        this.pos[j + 1] = 0.05;
        this.vel[j + 1] *= -0.3;
      }
      this.size[i] = Math.max(0.05, this.size[i] + k.grow * dt);
      this.alpha[i] = k.alpha * Math.min(1, (this.life[i] / this.max[i]) * 1.6);
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.tint.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = true;
  }
}

export class Particles {
  private soft = new Cloud(900, smokeTex(), false);
  private glow = new Cloud(600, glowTex(), true);
  /** brightness applied to non-emissive particles (dim at night) */
  light = 1;

  constructor(parent: THREE.Object3D) {
    parent.add(this.soft.points, this.glow.points);
  }
  emit(kind: ParticleKind, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, scale = 1) {
    const k = KINDS[kind];
    (k.glow ? this.glow : this.soft).emit(k, x, y, z, vx, vy, vz, scale, this.light);
  }
  burst(kind: ParticleKind, x: number, y: number, z: number, count: number, speed: number, scale = 1) {
    for (let i = 0; i < count; i++) {
      this.emit(kind, x, y, z, (Math.random() - 0.5) * speed, Math.random() * speed * 0.6, (Math.random() - 0.5) * speed, scale);
    }
  }
  setViewport(heightPx: number, fov: number) {
    const s = heightPx / (2 * Math.tan(THREE.MathUtils.degToRad(fov) / 2));
    this.soft.material.uniforms.uScale.value = s;
    this.glow.material.uniforms.uScale.value = s;
  }
  update(dt: number) {
    this.soft.update(dt);
    this.glow.update(dt);
  }
}

export class SkidMarks {
  private n = 1400;
  private pos = new Float32Array(1400 * 18);
  private geo = new THREE.BufferGeometry();
  private i = 0;
  private last: ({ x: number; y: number; z: number } | null)[] = [null, null];

  constructor(parent: THREE.Object3D) {
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      color: 0x050506, transparent: true, opacity: 0.5, depthWrite: false, side: THREE.DoubleSide,
      polygonOffset: true, polygonOffsetFactor: -6, polygonOffsetUnits: -6,
    }));
    mesh.frustumCulled = false;
    mesh.renderOrder = 1;
    parent.add(mesh);
  }

  add(wheel: number, x: number, y: number, z: number) {
    const p = this.last[wheel];
    if (p) {
      const dx = x - p.x, dz = z - p.z, d = Math.hypot(dx, dz);
      if (d < 0.35) return;
      if (d < 4) {
        const nx = (-dz / d) * 0.14, nz = (dx / d) * 0.14;
        this.pos.set([
          p.x + nx, p.y, p.z + nz, p.x - nx, p.y, p.z - nz, x - nx, y, z - nz,
          p.x + nx, p.y, p.z + nz, x - nx, y, z - nz, x + nx, y, z + nz,
        ], this.i * 18);
        this.i = (this.i + 1) % this.n;
        this.geo.attributes.position.needsUpdate = true;
      }
    }
    this.last[wheel] = { x, y, z };
  }
  lift() {
    this.last = [null, null];
  }
  clear() {
    this.pos.fill(0);
    this.geo.attributes.position.needsUpdate = true;
    this.lift();
  }
}
