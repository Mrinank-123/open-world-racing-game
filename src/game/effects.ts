import * as THREE from "three";
import { glowTex, smokeTex } from "./textures";
import type { Quality } from "./types";

export type ParticleKind = "smoke" | "dust" | "exhaust" | "spark" | "flame" | "fire" | "water" | "debris";

interface Kind { glow: boolean; life: number; size: number; grow: number; gravity: number; drag: number; alpha: number; color: number; lit: boolean }
const KINDS: Record<ParticleKind, Kind> = {
  smoke: { glow: false, life: 1.55, size: 0.72, grow: 2.15, gravity: -0.55, drag: 1.35, alpha: 0.38, color: 0xd7d9df, lit: true },
  dust: { glow: false, life: 1.2, size: 0.9, grow: 2.45, gravity: -0.25, drag: 1.5, alpha: 0.46, color: 0xbda27c, lit: true },
  exhaust: { glow: false, life: 0.72, size: 0.24, grow: 1.35, gravity: -0.7, drag: 1.45, alpha: 0.22, color: 0x92979e, lit: true },
  spark: { glow: true, life: 0.5, size: 0.16, grow: 0, gravity: 17, drag: 0.45, alpha: 1, color: 0xffb04a, lit: false },
  flame: { glow: true, life: 0.14, size: 0.52, grow: -2.1, gravity: 0, drag: 0, alpha: 0.9, color: 0x4fb4ff, lit: false },
  fire: { glow: true, life: 0.68, size: 1.15, grow: -0.65, gravity: -3.5, drag: 1, alpha: 0.82, color: 0xff7016, lit: false },
  water: { glow: false, life: 0.95, size: 0.28, grow: 0.5, gravity: 11, drag: 0.1, alpha: 0.68, color: 0xdcf1ff, lit: true },
  debris: { glow: false, life: 0.8, size: 0.18, grow: 0, gravity: 17, drag: 0.6, alpha: 1, color: 0x26262b, lit: true },
};

const vert = /* glsl */ `
attribute float size; attribute float alpha; attribute float rotation; attribute vec3 tint;
uniform float uScale;
varying float vA; varying vec3 vC; varying float vRotation;
void main(){
  vC = tint; vA = alpha; vRotation = rotation;
  vec4 mv = modelViewMatrix * vec4(position, 1.0);
  gl_PointSize = min(size * uScale / max(0.3, -mv.z), 420.0);
  gl_Position = projectionMatrix * mv;
}`;
const frag = /* glsl */ `
uniform sampler2D map;
varying float vA; varying vec3 vC; varying float vRotation;
void main(){
  vec2 p = gl_PointCoord - 0.5;
  float c = cos(vRotation), s = sin(vRotation);
  p = mat2(c, -s, s, c) * p + 0.5;
  vec4 t = texture2D(map, p);
  float a = t.a * vA;
  if (a < 0.004) discard;
  gl_FragColor = vec4(vC * t.rgb, a);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

class Cloud {
  points: THREE.Points;
  private pos: Float32Array; private tint: Float32Array; private size: Float32Array; private alpha: Float32Array;
  private rotation: Float32Array; private spin: Float32Array;
  private vel: Float32Array; private life: Float32Array; private max: Float32Array;
  private kind: (Kind | null)[];
  private next = 0;
  private n: number;
  private active = 0;
  private tintDirty = false;
  private color = new THREE.Color();
  material: THREE.ShaderMaterial;

  constructor(n: number, map: THREE.Texture, additive: boolean) {
    this.n = n;
    this.pos = new Float32Array(n * 3);
    this.tint = new Float32Array(n * 3);
    this.size = new Float32Array(n);
    this.alpha = new Float32Array(n);
    this.rotation = new Float32Array(n);
    this.spin = new Float32Array(n);
    this.vel = new Float32Array(n * 3);
    this.life = new Float32Array(n);
    this.max = new Float32Array(n);
    this.kind = new Array(n).fill(null);
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(this.pos, 3));
    g.setAttribute("tint", new THREE.BufferAttribute(this.tint, 3));
    g.setAttribute("size", new THREE.BufferAttribute(this.size, 1));
    g.setAttribute("alpha", new THREE.BufferAttribute(this.alpha, 1));
    g.setAttribute("rotation", new THREE.BufferAttribute(this.rotation, 1));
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
    if (!this.kind[i]) this.active++;
    this.kind[i] = k;
    const j = i * 3;
    this.pos[j] = x; this.pos[j + 1] = y; this.pos[j + 2] = z;
    this.vel[j] = vx; this.vel[j + 1] = vy; this.vel[j + 2] = vz;
    this.tintDirty = true;
    this.life[i] = this.max[i] = k.life * (0.75 + Math.random() * 0.5);
    this.size[i] = k.size * scale * (0.75 + Math.random() * 0.5);
    this.rotation[i] = Math.random() * Math.PI * 2;
    this.spin[i] = k.glow ? 0 : (Math.random() - 0.5) * 1.8;
    const c = this.color.set(k.color);
    if (k.lit) c.multiplyScalar(light);
    else c.multiplyScalar(2.2);
    if (!k.glow) c.offsetHSL(0, 0, (Math.random() - 0.5) * 0.08);
    if (k === KINDS.flame && Math.random() < 0.32) c.set(0xff7a28).multiplyScalar(2.5);
    c.toArray(this.tint, i * 3);
  }

  update(dt: number) {
    // Idle clouds must not re-upload their entire buffers every frame.
    if (this.active === 0 && !this.tintDirty) return;
    for (let i = 0; i < this.n; i++) {
      const k = this.kind[i];
      if (!k) continue;
      this.life[i] -= dt;
      if (this.life[i] <= 0) {
        this.kind[i] = null;
        this.active--;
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
      this.rotation[i] += this.spin[i] * dt;
      const age = 1 - this.life[i] / this.max[i];
      const fadeIn = Math.min(1, age * 10);
      const fadeOut = Math.min(1, (this.life[i] / this.max[i]) * 2.2);
      this.alpha[i] = k.alpha * fadeIn * fadeOut;
    }
    const a = this.points.geometry.attributes;
    a.position.needsUpdate = a.size.needsUpdate = a.alpha.needsUpdate = a.rotation.needsUpdate = true;
    if (this.tintDirty) {
      a.tint.needsUpdate = true;
      this.tintDirty = false;
    }
  }
}

export class Particles {
  private soft = new Cloud(900, smokeTex(), false);
  private glow = new Cloud(600, glowTex(), true);
  private density = 1;
  /** brightness applied to non-emissive particles (dim at night) */
  light = 1;

  constructor(parent: THREE.Object3D) {
    parent.add(this.soft.points, this.glow.points);
  }
  setQuality(q: Quality) {
    this.density = q === "low" ? 0.55 : q === "medium" ? 0.8 : 1;
  }
  emit(kind: ParticleKind, x: number, y: number, z: number, vx = 0, vy = 0, vz = 0, scale = 1) {
    const k = KINDS[kind];
    if (!k.glow && (kind === "smoke" || kind === "dust" || kind === "exhaust") && Math.random() > this.density) return;
    (k.glow ? this.glow : this.soft).emit(k, x, y, z, vx, vy, vz, scale, this.light);
  }
  burst(kind: ParticleKind, x: number, y: number, z: number, count: number, speed: number, scale = 1) {
    for (let i = 0; i < count; i++) this.emit(kind, x, y, z, (Math.random() - 0.5) * speed, Math.random() * speed * 0.6, (Math.random() - 0.5) * speed, scale);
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
  private colors = new Float32Array(1400 * 18);
  private geo = new THREE.BufferGeometry();
  private positionAttribute: THREE.BufferAttribute;
  private colorAttribute: THREE.BufferAttribute;
  private i = 0;
  private last: ({ x: number; y: number; z: number } | null)[] = [null, null];
  private color = new THREE.Color();

  constructor(parent: THREE.Object3D) {
    this.positionAttribute = new THREE.BufferAttribute(this.pos, 3);
    this.colorAttribute = new THREE.BufferAttribute(this.colors, 3);
    this.geo.setAttribute("position", this.positionAttribute);
    this.geo.setAttribute("color", this.colorAttribute);
    const mesh = new THREE.Mesh(this.geo, new THREE.MeshBasicMaterial({
      color: 0xffffff, vertexColors: true, transparent: true, opacity: 0.56, depthWrite: false, side: THREE.DoubleSide,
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
        const o = this.i * 18;
        // Write the six vertices directly; allocating a temporary array for
        // every mark creates avoidable GC pressure during a drift.
        this.pos[o] = p.x + nx; this.pos[o + 1] = p.y; this.pos[o + 2] = p.z + nz;
        this.pos[o + 3] = p.x - nx; this.pos[o + 4] = p.y; this.pos[o + 5] = p.z - nz;
        this.pos[o + 6] = x - nx; this.pos[o + 7] = y; this.pos[o + 8] = z - nz;
        this.pos[o + 9] = p.x + nx; this.pos[o + 10] = p.y; this.pos[o + 11] = p.z + nz;
        this.pos[o + 12] = x - nx; this.pos[o + 13] = y; this.pos[o + 14] = z - nz;
        this.pos[o + 15] = x + nx; this.pos[o + 16] = y; this.pos[o + 17] = z + nz;
        this.color.set(0x111114).multiplyScalar(0.72 + Math.random() * 0.35);
        const r = this.color.r, g = this.color.g, b = this.color.b;
        for (let v = 0; v < 6; v++) {
          const c = o + v * 3;
          this.colors[c] = r; this.colors[c + 1] = g; this.colors[c + 2] = b;
        }
        this.i = (this.i + 1) % this.n;
        // Upload only the modified vertices instead of the whole 1400-mark
        // buffer. Three.js merges adjacent ranges before the GPU upload.
        this.positionAttribute.addUpdateRange(o, 18);
        this.colorAttribute.addUpdateRange(o, 18);
        this.positionAttribute.needsUpdate = true;
        this.colorAttribute.needsUpdate = true;
      }
      p.x = x; p.y = y; p.z = z;
    } else {
      this.last[wheel] = { x, y, z };
    }
  }
  lift() {
    this.last[0] = this.last[1] = null;
  }
  clear() {
    this.pos.fill(0);
    // A clear must upload the whole position buffer, including any pending
    // ranges. Colors are unchanged, but discard their stale partial ranges too.
    this.positionAttribute.clearUpdateRanges();
    this.colorAttribute.clearUpdateRanges();
    this.positionAttribute.needsUpdate = true;
    this.lift();
  }
}

/** A small camera-space pool for speed streaks; no per-frame geometry allocation. */
export class SpeedLines {
  private geo = new THREE.BufferGeometry();
  private positions: Float32Array;
  private seeds: { x: number; y: number; z: number }[] = [];
  private material: THREE.LineBasicMaterial;
  private lines: THREE.LineSegments;
  private time = 0;

  constructor(camera: THREE.Camera) {
    const n = 72;
    this.positions = new Float32Array(n * 6);
    for (let i = 0; i < n; i++) {
      const a = Math.random() * Math.PI * 2, radius = 3.2 + Math.random() * 8;
      this.seeds.push({ x: Math.cos(a) * radius, y: Math.sin(a) * radius * 0.55, z: 5 + Math.random() * 30 });
    }
    this.geo.setAttribute("position", new THREE.BufferAttribute(this.positions, 3));
    this.material = new THREE.LineBasicMaterial({ color: 0xd8e8ff, transparent: true, opacity: 0, blending: THREE.AdditiveBlending, depthWrite: false });
    this.lines = new THREE.LineSegments(this.geo, this.material);
    this.lines.frustumCulled = false;
    this.lines.renderOrder = 4;
    this.lines.visible = false;
    camera.add(this.lines);
  }

  update(dt: number, speed: number, nitro: boolean, visible: boolean) {
    const intensity = THREE.MathUtils.clamp((speed - 30) / 48, 0, 1) + (nitro ? 0.35 : 0);
    this.lines.visible = visible && intensity > 0.02;
    if (!this.lines.visible) return;
    this.time += dt;
    for (let i = 0; i < this.seeds.length; i++) {
      const s = this.seeds[i], j = i * 6;
      const z = -5 - ((s.z + this.time * speed * 1.8) % 30);
      const length = 0.45 + intensity * 2.2;
      this.positions[j] = s.x; this.positions[j + 1] = s.y; this.positions[j + 2] = z;
      this.positions[j + 3] = s.x; this.positions[j + 4] = s.y; this.positions[j + 5] = z - length;
    }
    this.geo.attributes.position.needsUpdate = true;
    this.material.opacity = Math.min(0.18, intensity * 0.14);
  }

  dispose() {
    this.lines.removeFromParent();
    this.geo.dispose();
    this.material.dispose();
  }
}
