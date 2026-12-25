import * as THREE from "three";
import { at, cyl, merge, paint } from "./geo";
import { barkTex, frondTex, rng } from "./textures";

export type TreeKind = "oak" | "pine" | "palm" | "bush" | "forest";
interface Spot { x: number; y: number; z: number; s: number; r: number }
interface Part { geo: THREE.BufferGeometry; mat: THREE.Material; cast: boolean; tint: boolean }

export class Vegetation {
  private spots: Record<TreeKind, Spot[]> = { oak: [], pine: [], palm: [], bush: [], forest: [] };
  private wind = { value: 0 };
  private rand = rng(99);
  private parts: Record<TreeKind, Part[]>;

  constructor(leaves: HTMLImageElement) {
    const leafTex = new THREE.Texture(leaves);
    leafTex.colorSpace = THREE.SRGBColorSpace;
    leafTex.anisotropy = 4;
    leafTex.needsUpdate = true;
    const leafMat = this.foliage(
      new THREE.MeshStandardMaterial({
        map: leafTex, alphaTest: 0.42, side: THREE.DoubleSide, roughness: 0.9,
        emissive: new THREE.Color(0x18220c), emissiveMap: leafTex,
      }),
    );
    const bark = barkTex();
    const barkMat = new THREE.MeshStandardMaterial({ map: bark, roughness: 1 });
    const palmBark = new THREE.MeshStandardMaterial({ map: bark, color: 0xd8c2a0, roughness: 1 });
    const frondMat = this.foliage(
      new THREE.MeshStandardMaterial({ map: frondTex(), alphaTest: 0.35, side: THREE.DoubleSide, roughness: 0.8 }),
    );
    const pineMat = new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 1, flatShading: true });

    const oakTrunk = merge([
      cyl(0.17, 0.31, 3.4, 8, 0, 1.7, 0),
      cyl(0.06, 0.13, 2.0, 6, 0.55, 3.55, 0, 0, 0, -0.65),
      cyl(0.06, 0.13, 2.0, 6, -0.45, 3.6, 0.3, 0, 0.35, 0.6),
      cyl(0.05, 0.11, 1.8, 6, 0, 3.6, -0.5, 0, -0.6, 0),
    ]);
    const pine = this.pineGeo(false);
    const farPine = this.pineGeo(true);
    const { trunk, fronds, nuts } = this.palmGeo();

    this.parts = {
      oak: [
        { geo: oakTrunk, mat: barkMat, cast: true, tint: false },
        { geo: this.cluster(46, 4.7, 2.5, 1.9, 1.85, 5), mat: leafMat, cast: true, tint: true },
      ],
      bush: [{ geo: this.cluster(11, 0.55, 0.7, 0.45, 0.95, 8), mat: leafMat, cast: true, tint: true }],
      pine: [{ geo: pine, mat: pineMat, cast: true, tint: true }],
      forest: [{ geo: farPine, mat: pineMat, cast: false, tint: true }],
      palm: [
        { geo: trunk, mat: palmBark, cast: true, tint: false },
        { geo: fronds, mat: frondMat, cast: true, tint: true },
        { geo: nuts, mat: barkMat, cast: false, tint: false },
      ],
    };
  }

  /** Wind sway + keep soft outward normals on both leaf faces. */
  private foliage(m: THREE.MeshStandardMaterial) {
    m.onBeforeCompile = (shader) => {
      shader.uniforms.uTime = this.wind;
      shader.vertexShader =
        "uniform float uTime;\n" +
        shader.vertexShader.replace(
          "#include <begin_vertex>",
          `#include <begin_vertex>
          #ifdef USE_INSTANCING
          float ph = instanceMatrix[3][0] * 0.31 + instanceMatrix[3][2] * 0.23;
          #else
          float ph = 0.0;
          #endif
          float sway = sin(uTime * 1.6 + ph + position.y * 0.6) * 0.08 + sin(uTime * 3.3 + ph + position.x * 1.9) * 0.03;
          float hf = clamp((position.y - 0.4) * 0.3, 0.0, 1.4);
          transformed.x += sway * hf;
          transformed.z += sway * 0.6 * hf;`,
        );
      shader.fragmentShader = shader.fragmentShader.replace(
        "#include <normal_fragment_begin>",
        "#include <normal_fragment_begin>\n normal = normalize( vNormal );",
      );
    };
    m.customProgramCacheKey = () => "foliage";
    return m;
  }

  private cluster(n: number, cy: number, rx: number, ry: number, size: number, seed: number) {
    const r = rng(seed);
    const center = new THREE.Vector3(0, cy - ry * 0.45, 0);
    const v = new THREE.Vector3();
    const list: THREE.BufferGeometry[] = [];
    for (let i = 0; i < n; i++) {
      const u = r() * 2 - 1, th = r() * Math.PI * 2, rad = Math.cbrt(0.25 + r() * 0.75);
      const s = Math.sqrt(1 - u * u);
      const g = new THREE.PlaneGeometry(size * (0.8 + r() * 0.5), size * (0.75 + r() * 0.45));
      at(g, Math.cos(th) * s * rx * rad, cy + u * ry * rad, Math.sin(th) * s * rx * rad,
        r() * Math.PI * 2, (r() - 0.5) * 2.0, (r() - 0.5) * 1.2);
      const pos = g.attributes.position, nor = g.attributes.normal;
      for (let k = 0; k < pos.count; k++) {
        v.fromBufferAttribute(pos, k).sub(center).normalize();
        nor.setXYZ(k, v.x, v.y, v.z);
      }
      list.push(g);
    }
    return merge(list);
  }

  private pineGeo(far: boolean) {
    const r = rng(77);
    const list = [paint(far ? new THREE.CylinderGeometry(0.14, 0.26, 1.8, 4, 1, true).translate(0, 0.9, 0) : cyl(0.14, 0.26, 1.8, 7, 0, 0.9, 0), 0x4a3626)];
    const greens = [0x1f4a2a, 0x265531, 0x2d6038, 0x356a3c];
    for (let k = 0; k < 4; k++) {
      const cone = new THREE.ConeGeometry(2.15 - k * 0.43, 2.4 - k * 0.2, far ? 8 : 11, far ? 1 : 2, far);
      const p = cone.attributes.position;
      for (let i = 0; i < p.count; i++) {
        const y = p.getY(i);
        if (y < 0.5) {
          const a = Math.atan2(p.getZ(i), p.getX(i));
          const j = 1 + Math.sin(a * 7 + k) * 0.16;
          p.setXYZ(i, p.getX(i) * j, y + (r() - 0.5) * 0.12, p.getZ(i) * j);
        }
      }
      cone.computeVertexNormals();
      at(cone, 0, 2.2 + k * 1.15, 0, k * 0.7);
      list.push(paint(cone, greens[k]));
    }
    return merge(list);
  }

  private palmGeo() {
    const segs: THREE.BufferGeometry[] = [];
    let topX = 0, topY = 0;
    for (let k = 0; k < 9; k++) {
      const x = 0.013 * k * k, y = k * 0.86 + 0.43, rad = 0.25 - k * 0.012;
      segs.push(new THREE.CylinderGeometry(rad * 0.84, rad * 1.1, 0.9, 7, 1, true).rotateZ(-Math.atan((0.026 * k) / 0.86)).translate(x, y, 0));
      topX = x;
      topY = y + 0.43;
    }
    const fr: THREE.BufferGeometry[] = [];
    for (let i = 0; i < 11; i++) {
      const len = 3.6 + (i % 3) * 0.45;
      const g = new THREE.PlaneGeometry(len, 1.5, 7, 2);
      g.translate(len / 2, 0, 0);
      g.rotateX(-Math.PI / 2);
      const p = g.attributes.position;
      for (let k = 0; k < p.count; k++) {
        const x = p.getX(k);
        p.setY(k, p.getY(k) + x * 0.55 - x * x * 0.2 - Math.abs(p.getZ(k)) * 0.35);
      }
      g.computeVertexNormals();
      const n = g.attributes.normal;
      for (let k = 0; k < n.count; k++) if (n.getY(k) < 0) n.setXYZ(k, -n.getX(k), -n.getY(k), -n.getZ(k));
      at(g, topX, topY + (i % 2) * 0.18, 0, (i / 11) * Math.PI * 2);
      fr.push(g);
    }
    const nuts = merge([0, 1, 2].map((i) => {
      const s = new THREE.SphereGeometry(0.17, 6, 4);
      s.translate(topX + Math.cos(i * 2.1) * 0.22, topY - 0.22, Math.sin(i * 2.1) * 0.22);
      return s;
    }));
    return { trunk: merge(segs), fronds: merge(fr), nuts };
  }

  add(kind: TreeKind, x: number, z: number, s = 1, y = 0.1) {
    this.spots[kind].push({ x, y, z, s: s * (0.85 + this.rand() * 0.3), r: this.rand() * Math.PI * 2 });
  }

  build(parent: THREE.Object3D) {
    const dummy = new THREE.Object3D();
    const col = new THREE.Color();
    for (const kind of Object.keys(this.spots) as TreeKind[]) {
      const chunks = new Map<string, Spot[]>();
      for (const s of this.spots[kind]) {
        const k = `${Math.floor(s.x / 192)}|${Math.floor(s.z / 192)}`;
        let list = chunks.get(k);
        if (!list) chunks.set(k, (list = []));
        list.push(s);
      }
      for (const list of chunks.values()) {
        for (const part of this.parts[kind]) {
          const im = new THREE.InstancedMesh(part.geo, part.mat, list.length);
          list.forEach((s, i) => {
            dummy.position.set(s.x, s.y, s.z);
            dummy.rotation.set(0, s.r, 0);
            dummy.scale.setScalar(s.s);
            dummy.updateMatrix();
            im.setMatrixAt(i, dummy.matrix);
            if (part.tint) {
              const b = 0.82 + this.rand() * 0.34;
              col.setRGB(b * (0.9 + this.rand() * 0.25), b, b * (0.8 + this.rand() * 0.3));
              im.setColorAt(i, col);
            }
          });
          im.castShadow = part.cast;
          im.receiveShadow = kind !== "forest";
          im.computeBoundingSphere();
          parent.add(im);
        }
      }
    }
  }

  update(t: number) {
    this.wind.value = t;
  }
}
