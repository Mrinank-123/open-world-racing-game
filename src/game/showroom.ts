import * as THREE from "three";
import { RoomEnvironment } from "three/examples/jsm/environments/RoomEnvironment.js";
import type { CarModel } from "./vehicles";
import { box, merge } from "./geo";
import { disposeObjectTree } from "./resources";

/** A studio scene that temporarily owns the real player model, not a second car. */
export class Showroom {
  readonly scene = new THREE.Scene();
  private anchor = new THREE.Group();
  private model: CarModel | null = null;
  private environmentTarget: THREE.WebGLRenderTarget;
  private transition = 0;
  private grid: THREE.Mesh;

  constructor(renderer: THREE.WebGLRenderer) {
    this.scene.background = new THREE.Color(0x05070d);
    this.scene.fog = new THREE.Fog(0x05070d, 18, 52);
    this.scene.add(this.anchor);

    const pmrem = new THREE.PMREMGenerator(renderer);
    const room = new RoomEnvironment();
    this.environmentTarget = pmrem.fromScene(room, 0.04);
    this.scene.environment = this.environmentTarget.texture;
    room.dispose();
    pmrem.dispose();

    const floor = new THREE.Mesh(
      new THREE.PlaneGeometry(80, 80).rotateX(-Math.PI / 2),
      new THREE.MeshStandardMaterial({ color: 0x080d16, roughness: 0.32, metalness: 0.45, envMapIntensity: 0.55 }),
    );
    floor.position.y = -0.22;
    floor.receiveShadow = true;
    this.scene.add(floor);

    const platform = new THREE.Mesh(
      new THREE.CylinderGeometry(4.65, 4.9, 0.2, 64),
      new THREE.MeshStandardMaterial({ color: 0x101824, roughness: 0.24, metalness: 0.72, envMapIntensity: 0.85 }),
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

    this.scene.add(new THREE.HemisphereLight(0xb9e5ff, 0x11121a, 0.75));
    const key = new THREE.DirectionalLight(0xffffff, 2.0);
    key.position.set(4, 8, 5);
    key.castShadow = true;
    key.shadow.mapSize.set(1024, 1024);
    key.shadow.camera.left = key.shadow.camera.bottom = -7;
    key.shadow.camera.right = key.shadow.camera.top = 7;
    key.shadow.camera.near = 0.5;
    key.shadow.camera.far = 24;
    this.scene.add(key);
    const cool = new THREE.SpotLight(0x65cfff, 48, 22, Math.PI / 5, 0.55, 1.4);
    cool.position.set(-5, 6, 4);
    cool.target.position.set(0, 0.7, 0);
    this.scene.add(cool, cool.target);
    const warm = new THREE.SpotLight(0xffb35c, 40, 22, Math.PI / 5, 0.6, 1.4);
    warm.position.set(5, 5, -4);
    warm.target.position.set(0, 0.7, 0);
    this.scene.add(warm, warm.target);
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
    this.transition = 1;
  }

  detach(model: CarModel | null, parent: THREE.Object3D) {
    if (!model) return;
    if (this.model === model) {
      this.anchor.remove(model.root);
      parent.add(model.root);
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
    if (this.model) this.model.root.removeFromParent();
    this.model = null;
    disposeObjectTree(this.scene);
    this.environmentTarget.dispose();
    this.scene.clear();
  }
}
