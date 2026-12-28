import * as THREE from "three";
import type { TimeOfDay } from "./types";

const wrapDeg = (d: number) => ((((d + 180) % 360) + 360) % 360) - 180;

interface Preset {
  zenith: number; horizon: number; ground: number; sun: number; sunInt: number;
  elev: number; azim: number; hemiSky: number; hemiGround: number; hemiInt: number;
  cloudLight: number; cloudDark: number; coverage: number; fog: number; fogNear: number;
  fogFar: number; exposure: number; night: number; bloom: number; env: number;
}

const PRESETS: Record<Exclude<TimeOfDay, "cycle">, Preset> = {
  day: {
    zenith: 0x3f7fc4, horizon: 0xc4d9ed, ground: 0x6f7378, sun: 0xfff0d8, sunInt: 2.6,
    elev: 47, azim: 38, hemiSky: 0xcfe2ff, hemiGround: 0x7d6b57, hemiInt: 0.9,
    cloudLight: 0xffffff, cloudDark: 0x9fb2cc, coverage: 0.42, fog: 0xb9d0e8, fogNear: 140,
    fogFar: 1150, exposure: 0.9, night: 0, bloom: 0.08, env: 0.85,
  },
  golden: {
    zenith: 0x4769a8, horizon: 0xf2b47e, ground: 0x4a3a34, sun: 0xffc58a, sunInt: 2.8,
    elev: 17, azim: -52, hemiSky: 0xd2cbe6, hemiGround: 0x6a5444, hemiInt: 0.85,
    cloudLight: 0xffd8b0, cloudDark: 0x8996ad, coverage: 0.42, fog: 0xc7b6a8, fogNear: 110,
    fogFar: 1000, exposure: 0.92, night: 0.3, bloom: 0.12, env: 0.9,
  },
  night: {
    zenith: 0x030713, horizon: 0x182747, ground: 0x06070c, sun: 0x9fb8e8, sunInt: 0.42,
    elev: 36, azim: -125, hemiSky: 0x354b7c, hemiGround: 0x1d1a18, hemiInt: 0.65,
    cloudLight: 0x26334e, cloudDark: 0x090e1b, coverage: 0.38, fog: 0x111b31, fogNear: 85,
    fogFar: 850, exposure: 1.05, night: 1, bloom: 0.36, env: 0.75,
  },
};

const skyVert = /* glsl */ `
varying vec3 vDir;
void main(){
  vDir = position;
  gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0);
}`;

const skyFrag = /* glsl */ `
uniform vec3 uZenith, uHorizon, uGround, uSunColor, uSunDir, uCloudLight, uCloudDark;
uniform float uCoverage, uTime, uStars, uSunDisk, uMoon, uFlash;
varying vec3 vDir;
float hash(vec2 p){ p = fract(p * vec2(123.34, 456.21)); p += dot(p, p + 45.32); return fract(p.x * p.y); }
float noise(vec2 p){
  vec2 i = floor(p), f = fract(p); f = f * f * (3.0 - 2.0 * f);
  return mix(mix(hash(i), hash(i + vec2(1,0)), f.x), mix(hash(i + vec2(0,1)), hash(i + vec2(1,1)), f.x), f.y);
}
float fbm(vec2 p){
  float v = 0.0, a = 0.5;
  for (int i = 0; i < 5; i++) { v += a * noise(p); p = p * 2.03 + vec2(1.7, 9.2); a *= 0.5; }
  return v;
}
void main(){
  vec3 d = normalize(vDir);
  float h = d.y;
  vec3 col = mix(uHorizon, uZenith, pow(clamp(h, 0.0, 1.0), 0.48));
  col = mix(col, uGround, smoothstep(0.0, -0.2, h));
  float sd = max(dot(d, uSunDir), 0.0);
  col += uSunColor * (pow(sd, 7.0) * 0.06 + pow(sd, 90.0) * 0.12) * (1.0 - uMoon);
  col += uSunColor * smoothstep(0.99935, 0.99965, sd) * 3.6 * uSunDisk;
  // moon with soft craters
  float md = smoothstep(0.99925, 0.99945, sd) * uMoon;
  col += vec3(0.86, 0.9, 1.0) * md * (1.4 + noise(d.xz * 260.0) * 0.9);
  col += vec3(0.18, 0.26, 0.5) * pow(sd, 160.0) * uMoon;
  float cl = 0.0;
  if (h > 0.0) {
    vec2 uv = d.xz / (h + 0.13) * 1.05 + vec2(uTime * 0.007, uTime * 0.0025);
    float detail = fbm(uv * 3.7 + vec2(4.2, 1.7));
    float n = fbm(uv) + (detail - 0.5) * 0.16;
    cl = smoothstep(1.0 - uCoverage, 1.0 - uCoverage + 0.3, n) * smoothstep(0.0, 0.16, h);
    float shade = fbm(uv * 2.1 + uSunDir.xz * 0.4);
    vec3 cc = mix(uCloudDark, uCloudLight, smoothstep(0.34, 0.72, shade));
    cc *= 0.88 + detail * 0.24;
    cc += uSunColor * pow(sd, 9.0) * 0.55 * (1.0 - uMoon);
    cc += uSunColor * pow(sd, 24.0) * 0.22 * (1.0 - cl) * (1.0 - uMoon);
    col = mix(col, cc, cl * 0.82);
    col = mix(col, uHorizon, pow(1.0 - clamp(h, 0.0, 1.0), 5.0) * 0.1);
  }
  if (uStars > 0.0 && h > 0.03) {
    vec3 p = d * 230.0; vec3 c = floor(p);
    float r = hash(c.xy + c.z * 17.13);
    float star = step(0.9962, r) * smoothstep(0.42, 0.08, length(fract(p) - 0.5));
    col += vec3(star) * uStars * (1.0 - cl) * (0.75 + 0.35 * sin(uTime * 2.0 + r * 900.0)) * smoothstep(0.03, 0.2, h);
  }
  col += vec3(0.55, 0.62, 0.85) * uFlash * (0.35 + cl);
  gl_FragColor = vec4(col, 1.0);
  #include <tonemapping_fragment>
  #include <colorspace_fragment>
}`;

const rainVert = /* glsl */ `
attribute float tail;
uniform float uTime;
uniform vec3 uCenter;
void main(){
  vec3 p = position;
  p.x = mod(position.x - uCenter.x + 30.0, 60.0) - 30.0 + uCenter.x;
  p.z = mod(position.z - uCenter.z + 30.0, 60.0) - 30.0 + uCenter.z;
  p.y = mod(position.y - uTime * 30.0, 24.0) + uCenter.y - 8.0 + tail * 0.8;
  p.x += tail * 0.09;
  gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.0);
}`;
const rainFrag = /* glsl */ `
uniform float uOpacity;
void main(){ gl_FragColor = vec4(0.66, 0.76, 0.92, uOpacity); }`;

export class Atmosphere {
  readonly sun = new THREE.DirectionalLight(0xffffff, 3);
  readonly hemi = new THREE.HemisphereLight(0xffffff, 0x444444, 1);
  readonly sunDir = new THREE.Vector3(0, 1, 0);
  night = 0;
  wet = 0;
  bloom = 0.2;
  horizon = new THREE.Color();
  zenith = new THREE.Color();
  onThunder: (() => void) | null = null;

  private skyMat: THREE.ShaderMaterial;
  private sky: THREE.Mesh;
  private pmrem: THREE.PMREMGenerator;
  private envRT: THREE.WebGLRenderTarget | null = null;
  private envScene = new THREE.Scene();
  private envLights = new THREE.Group();
  private rain: THREE.LineSegments;
  private rainMat: THREE.ShaderMaterial;
  private fogBase = { color: new THREE.Color(), near: 100, far: 1000 };
  private flash = 0;
  private nextFlash = 6;
  private hemiBase = 1;
  private baseSunColor = new THREE.Color();
  private baseHemiColor = new THREE.Color();
  private airColor = new THREE.Color();
  private fogTarget = new THREE.Color();
  private lightTarget = new THREE.Color();
  private renderer: THREE.WebGLRenderer;
  private scene: THREE.Scene;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene) {
    this.renderer = renderer;
    this.scene = scene;
    this.skyMat = new THREE.ShaderMaterial({
      vertexShader: skyVert,
      fragmentShader: skyFrag,
      side: THREE.BackSide,
      depthWrite: false,
      uniforms: {
        uZenith: { value: new THREE.Color() }, uHorizon: { value: new THREE.Color() },
        uGround: { value: new THREE.Color() }, uSunColor: { value: new THREE.Color() },
        uSunDir: { value: this.sunDir }, uCloudLight: { value: new THREE.Color() },
        uCloudDark: { value: new THREE.Color() }, uCoverage: { value: 0.4 }, uTime: { value: 0 },
        uStars: { value: 0 }, uSunDisk: { value: 1 }, uMoon: { value: 0 }, uFlash: { value: 0 },
      },
    });
    this.sky = new THREE.Mesh(new THREE.SphereGeometry(1400, 32, 20), this.skyMat);
    this.sky.frustumCulled = false;
    this.sky.renderOrder = -10;
    scene.add(this.sky);

    this.sun.shadow.camera.left = this.sun.shadow.camera.bottom = -70;
    this.sun.shadow.camera.right = this.sun.shadow.camera.top = 70;
    this.sun.shadow.camera.near = 20;
    this.sun.shadow.camera.far = 420;
    this.sun.shadow.bias = -0.00016;
    this.sun.shadow.normalBias = 0.16;
    scene.add(this.sun, this.sun.target, this.hemi);
    scene.fog = new THREE.Fog(0xffffff, 100, 1000);

    // environment probe for reflections
    this.pmrem = new THREE.PMREMGenerator(renderer);
    const envSky = new THREE.Mesh(new THREE.SphereGeometry(60, 32, 20), this.skyMat);
    this.envScene.add(envSky);
    const colors = [0xffe0b0, 0xb8d5ff, 0xffd7a0, 0xe8f0ff, 0xc8d8e8, 0xffe0b0, 0xb8c8e8, 0xe8f0ff];
    colors.forEach((c, i) => {
      const p = new THREE.Mesh(
        new THREE.PlaneGeometry(7, 3 + (i % 3) * 2),
        new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(1.1), side: THREE.DoubleSide }),
      );
      const a = (i / colors.length) * Math.PI * 2;
      p.position.set(Math.sin(a) * 30, 3 + (i % 2) * 3, Math.cos(a) * 30);
      p.lookAt(0, 0, 0);
      this.envLights.add(p);
    });
    this.envScene.add(this.envLights);
    // A simple ground and skyline give paint and glass something to reflect
    // besides the sky. This probe is still generated sparingly by PMREM.
    const envGround = new THREE.Mesh(
      new THREE.PlaneGeometry(120, 120),
      new THREE.MeshBasicMaterial({ color: 0x59616b, side: THREE.DoubleSide }),
    );
    envGround.rotation.x = -Math.PI / 2;
    envGround.position.y = -5;
    this.envScene.add(envGround);
    const envBlockMat = new THREE.MeshBasicMaterial({ color: 0x6c7883 });
    for (let i = 0; i < 12; i++) {
      const h = 4 + (i % 4) * 3, a = (i / 12) * Math.PI * 2;
      const block = new THREE.Mesh(new THREE.BoxGeometry(5, h, 5), envBlockMat);
      block.position.set(Math.sin(a) * 25, h / 2 - 5, Math.cos(a) * 25);
      this.envScene.add(block);
    }

    // rain streaks
    const N = 3200;
    const pos = new Float32Array(N * 6);
    const tail = new Float32Array(N * 2);
    for (let i = 0; i < N; i++) {
      const x = Math.random() * 60, y = Math.random() * 24, z = Math.random() * 60;
      pos.set([x, y, z, x, y, z], i * 6);
      tail[i * 2 + 1] = 1;
    }
    const g = new THREE.BufferGeometry();
    g.setAttribute("position", new THREE.BufferAttribute(pos, 3));
    g.setAttribute("tail", new THREE.BufferAttribute(tail, 1));
    this.rainMat = new THREE.ShaderMaterial({
      vertexShader: rainVert,
      fragmentShader: rainFrag,
      transparent: true,
      depthWrite: false,
      uniforms: { uTime: { value: 0 }, uCenter: { value: new THREE.Vector3() }, uOpacity: { value: 0.32 } },
    });
    this.rain = new THREE.LineSegments(g, this.rainMat);
    this.rain.frustumCulled = false;
    this.rain.visible = false;
    scene.add(this.rain);
  }

  setShadows(size: number) {
    this.sun.castShadow = size > 0;
    this.sun.shadow.radius = size >= 2048 ? 2 : 1;
    this.sun.shadow.normalBias = size >= 2048 ? 0.12 : 0.2;
    if (size > 0 && this.sun.shadow.mapSize.x !== size) {
      this.sun.shadow.mapSize.set(size, size);
      this.sun.shadow.map?.dispose();
      this.sun.shadow.map = null;
    }
  }

  /**
   * phase: 0 = day, 1 = sunset, 2 = night, 3 = dawn, wrapping at 4; fractions blend.
   * rain / mist are 0..1. `probe` rebuilds the reflection map (costly, so done sparingly).
   */
  set(phase: number, rain: number, mist: number, probe: boolean) {
    const order: (keyof typeof PRESETS)[] = ["day", "golden", "night", "golden"];
    const i = Math.floor(phase) % 4, k = phase - Math.floor(phase);
    const A = PRESETS[order[i]], B = PRESETS[order[(i + 1) % 4]];
    const num = (f: "sunInt" | "elev" | "hemiInt" | "coverage" | "fogNear" | "fogFar" | "exposure" | "night" | "bloom" | "env") => A[f] + (B[f] - A[f]) * k;
    const night = num("night");
    this.night = night;
    this.wet = rain;
    const u = this.skyMat.uniforms;
    const gray = new THREE.Color(0x8591a0).lerp(new THREE.Color(0x121722), night);
    const mix = (f: "zenith" | "horizon" | "ground" | "sun" | "hemiSky" | "hemiGround" | "cloudLight" | "cloudDark" | "fog", toGray = 0) =>
      new THREE.Color(A[f]).lerp(new THREE.Color(B[f]), k).lerp(gray, toGray);
    const dull = Math.max(rain * 0.75, mist * 0.6);
    this.zenith.copy(mix("zenith", dull));
    this.horizon.copy(mix("horizon", dull * 0.95));
    (u.uZenith.value as THREE.Color).copy(this.zenith);
    (u.uHorizon.value as THREE.Color).copy(this.horizon);
    (u.uGround.value as THREE.Color).copy(mix("ground", dull * 0.5));
    (u.uSunColor.value as THREE.Color).copy(mix("sun"));
    (u.uCloudLight.value as THREE.Color).copy(mix("cloudLight", dull * 0.85));
    (u.uCloudDark.value as THREE.Color).copy(mix("cloudDark", dull * 0.7));
    u.uCoverage.value = THREE.MathUtils.lerp(num("coverage"), 0.86, Math.max(rain, mist * 0.6));
    const moon = THREE.MathUtils.smoothstep(night, 0.6, 1);
    u.uStars.value = moon * (1 - Math.max(rain, mist));
    u.uSunDisk.value = (1 - moon) * (1 - Math.max(rain, mist));
    u.uMoon.value = moon * (1 - 0.75 * Math.max(rain, mist));
    // sun travels: azimuth differs between evening and morning
    const az = (j: number) => (j === 3 ? 62 : PRESETS[order[j]].azim);
    const azim = THREE.MathUtils.degToRad(az(i) + wrapDeg(az((i + 1) % 4) - az(i)) * k);
    const el = THREE.MathUtils.degToRad(num("elev"));
    this.sunDir.set(Math.cos(el) * Math.sin(azim), Math.sin(el), Math.cos(el) * Math.cos(azim)).normalize();
    this.sun.color.copy(mix("sun"));
    this.sun.intensity = num("sunInt") * (1 - 0.66 * rain) * (1 - 0.45 * mist);
    this.hemi.color.copy(mix("hemiSky"));
    this.hemi.groundColor.copy(mix("hemiGround"));
    this.baseSunColor.copy(this.sun.color);
    this.baseHemiColor.copy(this.hemi.color);
    this.hemiBase = num("hemiInt") * (1 + 0.1 * rain);
    this.hemi.intensity = this.hemiBase;
    this.fogBase.color.copy(mix("fog", dull));
    this.fogBase.near = num("fogNear") * (1 - 0.7 * rain) * (1 - 0.9 * mist);
    this.fogBase.far = num("fogFar") * (1 - 0.45 * rain) * (1 - 0.68 * mist);
    const fog = this.scene.fog as THREE.Fog;
    fog.color.copy(this.fogBase.color);
    fog.near = this.fogBase.near;
    fog.far = this.fogBase.far;
    this.renderer.toneMappingExposure = num("exposure");
    this.bloom = num("bloom") + 0.08 * rain;
    this.rain.visible = rain > 0.03;
    this.rainMat.uniforms.uOpacity.value = 0.32 * rain;
    this.envLights.visible = night > 0.5;
    this.scene.environmentIntensity = num("env");
    if (probe || !this.envRT) {
      this.envRT?.dispose();
      u.uTime.value = 3;
      this.envRT = this.pmrem.fromScene(this.envScene, 0.02, 0.1, 200);
      this.scene.environment = this.envRT.texture;
    }
  }

  /** Gives each district its own air: hazy mountains, smoky industry, crisp coast. */
  tintFog(color: number, amount: number, range: number, dt: number) {
    const fog = this.scene.fog as THREE.Fog;
    const k = Math.min(1, dt * 0.8);
    this.airColor.set(color).multiplyScalar(1 - this.night * 0.82);
    this.fogTarget.copy(this.airColor).lerp(this.fogBase.color, 1 - amount);
    fog.color.lerp(this.fogTarget, k);
    fog.near += (this.fogBase.near * range - fog.near) * k;
    fog.far += (this.fogBase.far * range - fog.far) * k;
    // A restrained colour grade in the actual lights ties districts together;
    // fog alone would leave the buildings looking as though they were pasted on.
    this.lightTarget.copy(this.baseSunColor).lerp(this.airColor, amount * 0.12);
    this.sun.color.lerp(this.lightTarget, k);
    this.lightTarget.copy(this.baseHemiColor).lerp(this.airColor, amount * 0.16);
    this.hemi.color.lerp(this.lightTarget, k);
  }

  update(dt: number, t: number, focus: THREE.Vector3, camera: THREE.Camera) {
    this.skyMat.uniforms.uTime.value = t;
    this.sky.position.copy(camera.position);
    // snap the shadow frustum to texels to stop shimmering
    const texel = 140 / Math.max(512, this.sun.shadow.mapSize.x);
    const fx = Math.round(focus.x / texel) * texel, fz = Math.round(focus.z / texel) * texel;
    this.sun.target.position.set(fx, 0, fz);
    this.sun.position.set(fx + this.sunDir.x * 220, this.sunDir.y * 220, fz + this.sunDir.z * 220);

    if (this.wet > 0.03) {
      this.rainMat.uniforms.uTime.value = t;
      (this.rainMat.uniforms.uCenter.value as THREE.Vector3).copy(camera.position);
      this.nextFlash -= dt;
      if (this.nextFlash <= 0) {
        this.nextFlash = 8 + Math.random() * 14;
        this.flash = 1;
        if (this.wet > 0.6) this.onThunder?.();
      }
    } else this.flash = 0;
    this.flash *= Math.exp(-dt * 6);
    this.skyMat.uniforms.uFlash.value = this.flash * (0.6 + Math.random() * 0.4);
    this.hemi.intensity = this.hemiBase + this.flash * 2.5;
  }

  dispose() {
    const geometries = new Set<THREE.BufferGeometry>();
    const materials = new Set<THREE.Material>();
    const collect = (root: THREE.Object3D) => root.traverse((o) => {
      const mesh = o as THREE.Mesh;
      if (mesh.geometry) geometries.add(mesh.geometry);
      const material = mesh.material;
      if (material) (Array.isArray(material) ? material : [material]).forEach((m) => materials.add(m));
    });
    collect(this.sky);
    collect(this.rain);
    collect(this.envScene);
    this.sky.removeFromParent();
    this.rain.removeFromParent();
    this.envScene.clear();
    geometries.forEach((g) => g.dispose());
    materials.forEach((m) => m.dispose());
    this.scene.environment = null;
    this.sun.shadow.dispose();
    this.envRT?.dispose();
    this.envRT = null;
    this.pmrem.dispose();
  }
}
