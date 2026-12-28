import * as THREE from "three";
import type { Quality } from "./types";

/** Apply the expensive parts of the material response without rebuilding the world. */
export function applyMaterialQuality(root: THREE.Object3D, quality: Quality) {
  const seen = new Set<THREE.Material>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    const material = mesh.material;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      if (seen.has(m)) continue;
      seen.add(m);
      const standard = m as THREE.MeshStandardMaterial;
      if (!standard.isMeshStandardMaterial) continue;
      const data = m.userData;
      if (!("fcBumpMap" in data)) {
        data.fcBumpMap = standard.bumpMap ?? null;
        data.fcBumpScale = standard.bumpScale ?? 1;
        data.fcNormalMap = standard.normalMap ?? null;
      }
      standard.bumpMap = quality === "low" ? null : data.fcBumpMap as THREE.Texture | null;
      standard.bumpScale = quality === "low" ? 0 : data.fcBumpScale as number;
      // Medium keeps inexpensive bump detail; normal-mapped surface relief is
      // reserved for High and Ultra.
      standard.normalMap = quality === "low" || quality === "medium" ? null : data.fcNormalMap as THREE.Texture | null;
      const physical = m as THREE.MeshPhysicalMaterial;
      if (physical.isMeshPhysicalMaterial) {
        if (!("fcClearcoat" in data)) {
          data.fcClearcoat = physical.clearcoat;
          data.fcClearcoatRoughness = physical.clearcoatRoughness;
        }
        const coat = data.fcClearcoat as number;
        physical.clearcoat = quality === "low" ? 0 : quality === "medium" ? coat * 0.65 : coat;
        physical.clearcoatRoughness = quality === "low" ? 0.2 : quality === "medium" ? Math.min(0.5, (data.fcClearcoatRoughness as number) + 0.08) : data.fcClearcoatRoughness as number;
      }
      m.needsUpdate = true;
    }
  });
}

export function materialTextures(material: THREE.Material) {
  const textures = new Set<THREE.Texture>();
  const add = (value: unknown) => {
    if ((value as THREE.Texture | null)?.isTexture) textures.add(value as THREE.Texture);
  };
  Object.values(material).forEach(add);
  // Quality switching keeps the original detail maps here while Low hides them.
  add(material.userData.fcBumpMap);
  add(material.userData.fcNormalMap);
  const uniforms = (material as THREE.ShaderMaterial).uniforms;
  if (uniforms) Object.values(uniforms).forEach((u) => add(u.value));
  return textures;
}

export function disposeResources(
  geometries: Iterable<THREE.BufferGeometry>,
  materials: Iterable<THREE.Material>,
  textures: Iterable<THREE.Texture> = [],
) {
  const gs = new Set(geometries), ms = new Set(materials), ts = new Set(textures);
  gs.forEach((g) => g.dispose());
  ms.forEach((m) => m.dispose());
  ts.forEach((t) => t.dispose());
}

/** Dispose each GPU resource once, including textures held by shader uniforms. */
export function disposeObjectTree(root: THREE.Object3D) {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  root.traverse((o) => {
    const mesh = o as THREE.Mesh;
    if (mesh.geometry) geometries.add(mesh.geometry);
    const material = mesh.material;
    if (!material) return;
    for (const m of Array.isArray(material) ? material : [material]) {
      materials.add(m);
      materialTextures(m).forEach((t) => textures.add(t));
    }
  });
  disposeResources(geometries, materials, textures);
}
