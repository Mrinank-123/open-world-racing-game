import * as THREE from "three";
import { EffectComposer } from "three/examples/jsm/postprocessing/EffectComposer.js";
import { RenderPass } from "three/examples/jsm/postprocessing/RenderPass.js";
import { UnrealBloomPass } from "three/examples/jsm/postprocessing/UnrealBloomPass.js";
import { ShaderPass } from "three/examples/jsm/postprocessing/ShaderPass.js";
import { OutputPass } from "three/examples/jsm/postprocessing/OutputPass.js";
import { FXAAPass } from "three/examples/jsm/postprocessing/FXAAPass.js";

const Grade = {
  uniforms: {
    tDiffuse: { value: null as THREE.Texture | null },
    uSpeed: { value: 0 }, uDamage: { value: 0 }, uSat: { value: 1.06 }, uVignette: { value: 0.28 }, uCool: { value: 0 },
  },
  vertexShader: /* glsl */ `
    varying vec2 vUv;
    void main(){ vUv = uv; gl_Position = projectionMatrix * modelViewMatrix * vec4(position, 1.0); }`,
  fragmentShader: /* glsl */ `
    uniform sampler2D tDiffuse;
    uniform float uSpeed, uDamage, uSat, uVignette, uCool;
    varying vec2 vUv;
    void main(){
      vec2 d = vUv - 0.5;
      float r = length(d);
      vec3 col = texture2D(tDiffuse, vUv).rgb;
      float blur = uSpeed * smoothstep(0.2, 0.75, r) * 0.04;
      if (blur > 0.0006) {
        vec3 acc = col;
        for (int i = 1; i < 5; i++) acc += texture2D(tDiffuse, vUv - d * blur * (float(i) / 4.0)).rgb;
        col = acc / 5.0;
        float ab = uSpeed * 0.0025 * r;
        col.r = mix(col.r, texture2D(tDiffuse, vUv + d * ab).r, 0.45);
        col.b = mix(col.b, texture2D(tDiffuse, vUv - d * ab).b, 0.45);
      }
      float l = dot(col, vec3(0.2126, 0.7152, 0.0722));
      col = mix(vec3(l), col, uSat);
      col *= mix(vec3(1.0), mix(vec3(0.9, 0.98, 1.14), vec3(1.07, 1.0, 0.93), smoothstep(0.02, 0.6, l)), uCool);
      col *= 1.0 - uVignette * smoothstep(0.32, 0.92, r);
      col = mix(col, col * vec3(1.5, 0.3, 0.25) + vec3(0.09, 0.0, 0.0), uDamage * smoothstep(0.22, 0.78, r));
      gl_FragColor = vec4(col, 1.0);
    }`,
};

export class PostFX {
  composer: EffectComposer;
  bloom: UnrealBloomPass;
  grade: ShaderPass;

  constructor(renderer: THREE.WebGLRenderer, scene: THREE.Scene, camera: THREE.Camera) {
    const size = renderer.getDrawingBufferSize(new THREE.Vector2());
    // Multisampled HDR targets interact badly with UnrealBloom on some drivers.
    // FXAA below gives Medium/High edges without that driver-dependent path.
    const rt = new THREE.WebGLRenderTarget(size.x, size.y, { type: THREE.HalfFloatType, samples: 0 });
    this.composer = new EffectComposer(renderer, rt);
    this.composer.addPass(new RenderPass(scene, camera));
    this.bloom = new UnrealBloomPass(new THREE.Vector2(size.x / 2, size.y / 2), 0.3, 0.5, 0.9);
    this.composer.addPass(this.bloom);
    this.grade = new ShaderPass(Grade);
    this.composer.addPass(this.grade);
    this.composer.addPass(new FXAAPass());
    this.composer.addPass(new OutputPass());
  }

  setSize(w: number, h: number, pixelRatio: number) {
    this.composer.setPixelRatio(pixelRatio);
    this.composer.setSize(w, h);
  }

  render(dt: number) {
    this.composer.render(dt);
  }

  dispose() {
    this.composer.passes.forEach((p) => p.dispose());
    this.composer.dispose();
  }
}
