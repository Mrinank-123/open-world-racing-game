import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { CarModel } from "./vehicles";
import { box, merge } from "./geo";
import { disposeObjectTree } from "./resources";
import { textSign } from "./textures";

/** A studio scene that temporarily owns the real player model, not a second car. */
export class Showroom {
  readonly scene = new THREE.Scene();
  private anchor = new THREE.Group();
  private model: CarModel | null = null;
  private environmentTarget: THREE.WebGLRenderTarget;
  private transition = 0;
  private grid: THREE.Mesh;
  private environmentMaterials = new Map<THREE.MeshStandardMaterial, THREE.Texture | null>();

  constructor(renderer: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color(0x05070d);
    this.scene.fog = new THREE.Fog(0x05070d, 18, 52);
    this.scene.add(this.anchor);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    // Softboxes are part of the reflection probe, not just visible room lights.
    // They give paint, glass and chrome long, readable highlights in Garage.
    const probePanels: THREE.Mesh[] = [];
    const probeGeometry = new THREE.PlaneGeometry(9, 2.2);
    for (let i = 0; i < 6; i++) {
      const panel = new THREE.Mesh(probeGeometry, new THREE.MeshBasicMaterial({
        color: i % 2 ? 0x6f5f49 : 0x536b7d, side: THREE.DoubleSide,
      }));
      const a = (i / 6) * Math.PI * 2;
      panel.position.set(Math.sin(a) * 12, 5 + (i % 2) * 3, Math.cos(a) * 12);
      panel.lookAt(0, 0, 0);
      room.add(panel);
      probePanels.push(panel);
    }
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    this.scene.environmentIntensity = 0.4;
    probePanels.forEach((panel) => { panel.geometry.dispose(); (panel.material as THREE.Material).dispose(); });
    room.dispose();
    pmrem.dispose();

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
      new THREE.MeshPhysicalMaterial({ color: 0x050a12, roughness: 0.5, metalness: 0.1, clearcoat: 0, envMapIntensity: 0.1 }),
    );
    floor.position.y = -0.22;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(4.65, 4.9, 0.2, 64),
      new THREE.MeshPhysicalMaterial({ color: 0x09111d, roughness: 0.35, metalness: 0.25, clearcoat: 0.2, clearcoatRoughness: 0.3, envMapIntensity: 0.2 }),
    );
    platform.position.y = -0.1;
    platform.receiveShadow = true;
    this.scene.add(platform);

    const ringMaterial = (color: number, opacity: number) => new THREE.MeshBasicMaterial({ color, transparent: true, opacity, depthWrite: false, side: THREE.DoubleSide });
    for (const [radius, width, color, opacity] of [[3.35, 0.025, 0x35d8ff, 0.7], [4.15, 0.035, 0xf0a400, 0.55], [4.48, 0.018, 0x35d8ff, 0.35]] as const) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(radius, radius + width, 96).rotateX(-Math.PI / 2), ringMaterial(color, opacity));
      ring.position.y = 0.012;
      this.scene.add(ring);
    }

    // Fine floor inlays are merged into one mesh instead of adding dozens of draw calls.
    const inlays: THREE.BufferGeometry[] = [];
    for (let i = -6; i <= 6; i++) {
      inlays.push(box(0.012, 0.006, 26, i * 2, -0.205, 0));
      inlays.push(box(26, 0.006, 0.012, 0, -0.205, i * 2));
    }
    const gridGeometry = merge(inlays);
    inlays.forEach((geometry) => geometry.dispose());
    this.grid = new THREE.Mesh(gridGeometry, new THREE.MeshBasicMaterial({ color: 0x1b3542, transparent: true, opacity: 0.38, depthWrite: false }));
    this.scene.add(this.grid);

    // A real studio shell gives the camera a coherent place to look, while the
    // metal ribs and light panels provide scale around the unchanged car model.
    const wallMaterial = new THREE.MeshStandardMaterial({ color: 0x0d1725, roughness: 0.48, metalness: 0.35, envMapIntensity: 0.35 });
    const wallParts = [
      box(26, 9, 0.35, 0, 4.5, -12), box(26, 9, 0.35, 0, 4.5, 12),
      box(0.35, 9, 24, -12, 4.5, 0), box(0.35, 9, 24, 12, 4.5, 0),
      box(26, 0.25, 24, 0, 9, 0),
    ];
    for (let x = -10; x <= 10; x += 2) {
      wallParts.push(box(0.09, 8.2, 0.12, x, 4.2, -11.78));
      wallParts.push(box(0.09, 8.2, 0.12, x, 4.2, 11.78));
    }
    for (let z = -10; z <= 10; z += 2) {
      wallParts.push(box(0.12, 8.2, 0.09, -11.78, 4.2, z));
      wallParts.push(box(0.12, 8.2, 0.09, 11.78, 4.2, z));
    }
    const walls = new THREE.Mesh(merge(wallParts), wallMaterial);
    walls.receiveShadow = true;
    this.scene.add(walls);
    wallParts.forEach((geometry) => geometry.dispose());

    const ribMaterial = new THREE.MeshStandardMaterial({ color: 0x26394d, roughness: 0.3, metalness: 0.7, envMapIntensity: 0.65 });
    const ribs: THREE.BufferGeometry[] = [];
    for (let x = -10; x <= 10; x += 4) {
      ribs.push(box(0.16, 8.4, 0.18, x, 4.2, -11.58));
      ribs.push(box(0.16, 8.4, 0.18, x, 4.2, 11.58));
    }
    const ribMesh = new THREE.Mesh(merge(ribs), ribMaterial);
    this.scene.add(ribMesh);
    ribs.forEach((geometry) => geometry.dispose());

    const coolPanel = new THREE.MeshBasicMaterial({ color: 0x6f9fb5 });
    const warmPanel = new THREE.MeshBasicMaterial({ color: 0xb58a62 });
    for (const [x, z, material] of [[-4, -3, coolPanel], [4, 3, warmPanel]] as const) {
      const panel = new THREE.Mesh(box(4.5, 0.09, 0.65, x, 7.4, z), material);
      this.scene.add(panel);
      const light = new THREE.SpotLight(material.color, 3.6, 22, Math.PI / 4.5, 0.72, 1.5);
      light.position.set(x, 7.2, z);
      light.target.position.set(0, 0.6, 0);
      this.scene.add(light, light.target);
    }
    const signTexture = textSign("VESPER  /  DESIGN STUDIO", "#101b2b", "#9de8ff");
    const sign = new THREE.Mesh(new THREE.PlaneGeometry(8.2, 1.55), new THREE.MeshBasicMaterial({ map: signTexture }));
    sign.position.set(0, 7.75, -11.42);
    this.scene.add(sign);

    const stripGeometry = new THREE.BoxGeometry(3.8, 0.035, 0.075);
    const cyan = new THREE.MeshStandardMaterial({ color: 0x35d8ff, emissive: 0x35d8ff, emissiveIntensity: 2.2, roughness: 0.25 });
    const amber = new THREE.MeshStandardMaterial({ color: 0xf0a400, emissive: 0xf0a400, emissiveIntensity: 1.8, roughness: 0.25 });
    for (let i = 0; i < 8; i++) {
      const a = (i / 8) * Math.PI * 2;
      const strip = new THREE.Mesh(stripGeometry, i % 2 ? amber : cyan);
      strip.position.set(Math.sin(a) * 5.25, 0.025, Math.cos(a) * 5.25);
      strip.rotation.y = a;
      this.scene.add(strip);
    }

    this.scene.add(new THREE.HemisphereLight(0xb9e5ff, 0x11121a, 0.2));
    const key = new THREE.DirectionalLight(0xffffff, 0.38);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -7;
    key.shadow.camera.right = key.shadow.camera.top = 7;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 24;
    this.scene.add(key);
    const cool = new THREE.SpotLight(0x65cfff, 6.3, 22, Math.PI / 5, 0.55, 1.4);
    cool.position.set(-5, 6, 4);
    cool.target.position.set(0, 0.7, 0);
    this.scene.add(cool, cool.target);
    const warm = new THREE.SpotLight(0xffb35c, 5.4, 22, Math.PI / 5, 0.6, 1.4);
    warm.position.set(5, 5, -4);
    warm.target.position.set(0, 0.7, 0);
    this.scene.add(warm, warm.target);
  }

  private restoreEnvironment() {
    for (const [material, environment] of this.environmentMaterials) {
      material.envMap = environment;
      material.needsUpdate = true;
    }
    this.environmentMaterials.clear();
  }

  private useStudioEnvironment(model: CarModel) {
    this.restoreEnvironment();
    const materials = new Set<THREE.MeshStandardMaterial>();
    model.root.traverse((object) => {
      const mesh = object as THREE.Mesh;
      if (!mesh.material) return;
      for (const material of Array.isArray(mesh.material) ? mesh.material : [mesh.material]) {
        if (material instanceof THREE.MeshStandardMaterial) materials.add(material);
      }
    });
    for (const material of materials) {
      this.environmentMaterials.set(material, material.envMap);
      material.envMap = this.environmentTarget.texture;
      material.needsUpdate = true;
    }
  }

  attach(model: CarModel) {
    if (this.model && this.model !== model) this.model.root.removeFromParent();
    this.model = model;
    this.anchor.add(model.root);
    model.root.position.set(0, 0, 0);
    model.root.rotation.set(0, 0, 0);
    model.chassis.position.y = 0;
    model.chassis.rotation.set(0, 0, 0);
    this.anchor.position.set(0, 0, 0);
    this.anchor.rotation.set(0, 0, 0);
    this.anchor.scale.setScalar(0.94);
    this.useStudioEnvironment(model);
    this.transition = 1;
  }

  detach(model: CarModel | null, parent: THREE.Object3D) {
    if (!model) return;
    if (this.model === model) {
      this.anchor.remove(model.root);
      parent.add(model.root);
      this.restoreEnvironment();
    }
    if (this.model === model) this.model = null;
    this.anchor.position.set(0, 0, 0);
    this.anchor.rotation.set(0, 0, 0);
    this.anchor.scale.setScalar(1);
    this.transition = 0;
  }

  update(dt: number) {
    if (this.transition <= 0) return;
    this.transition = Math.max(0, this.transition - dt * 2.8);
    const t = 1 - this.transition, ease = 1 - Math.pow(1 - t, 3);
    this.anchor.scale.setScalar(0.94 + ease * 0.06);
    this.anchor.position.y = (1 - ease) * 0.18;
    this.anchor.rotation.y = (1 - ease) * -0.38;
  }

  dispose() {
    this.restoreEnvironment();
    if (this.model) this.model.root.removeFromParent();
    this.model = null;
    disposeObjectTree(this.scene);
    this.environmentTarget.dispose();
    this.scene.clear();
  }
}
