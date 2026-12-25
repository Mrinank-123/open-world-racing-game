import * as THREE from "three";
import { box, merge, paint } from "./geo";
import type { Threat } from "./people";

interface Pigeon {
  hx: number; hz: number; hy: number; x: number; y: number; z: number;
  vx: number; vy: number; vz: number; yaw: number; phase: number; flying: boolean; timer: number;
}
interface Bird { a: number; r: number; h: number; cx: number; cz: number; phase: number; speed: number }

export class Wildlife {
  onFlush: (() => void) | null = null;
  private pigeons: Pigeon[] = [];
  private birds: Bird[] = [];
  private body: THREE.InstancedMesh;
  private wings: THREE.InstancedMesh;
  private sky: THREE.InstancedMesh;
  private plane = new THREE.Group();
  private blink: THREE.Mesh[] = [];
  private dummy = new THREE.Object3D();
  private t = 0;

  constructor(spots: THREE.Vector3[], parent: THREE.Object3D) {
    for (const s of spots) {
      for (let i = 0; i < 9; i++) {
        const x = s.x + (Math.random() - 0.5) * 4.5, z = s.z + (Math.random() - 0.5) * 4.5;
        this.pigeons.push({ hx: x, hz: z, hy: s.y, x, y: s.y, z, vx: 0, vy: 0, vz: 0, yaw: Math.random() * 6, phase: Math.random() * 6, flying: false, timer: 0 });
      }
    }
    const bodyGeo = merge([
      paint(new THREE.SphereGeometry(0.105, 10, 8).scale(0.85, 0.82, 1.45).translate(0, 0.14, 0), 0x7d8796),
      paint(new THREE.SphereGeometry(0.056, 8, 6).translate(0, 0.245, 0.14), 0x3f5a57),
      paint(box(0.075, 0.018, 0.15, 0, 0.14, -0.19), 0x444b55),
      paint(box(0.022, 0.018, 0.05, 0, 0.24, 0.205), 0xd8a13a),
    ]);
    this.body = new THREE.InstancedMesh(bodyGeo, new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.8 }), this.pigeons.length);
    const wingGeo = new THREE.PlaneGeometry(0.28, 0.13).rotateX(-Math.PI / 2).translate(0.14, 0, 0);
    this.wings = new THREE.InstancedMesh(wingGeo, new THREE.MeshStandardMaterial({ color: 0x8b94a3, side: THREE.DoubleSide, roughness: 0.8 }), this.pigeons.length * 2);
    this.body.frustumCulled = this.wings.frustumCulled = false;
    this.body.castShadow = true;
    parent.add(this.body, this.wings);

    for (const [cx, cz, h] of [[-60, -40, 72], [220, 120, 55], [-200, 200, 95]]) {
      for (let i = 0; i < 13; i++) {
        this.birds.push({ cx, cz, h: h + Math.random() * 8, a: i * 0.09 + Math.random() * 0.06, r: 70 + Math.random() * 14, phase: Math.random() * 6, speed: 0.13 });
      }
    }
    const tri = new THREE.BufferGeometry().setFromPoints([new THREE.Vector3(0, 0, 0.2), new THREE.Vector3(0, 0, -0.2), new THREE.Vector3(1.1, 0, -0.14)]);
    tri.computeVertexNormals();
    this.sky = new THREE.InstancedMesh(tri, new THREE.MeshBasicMaterial({ color: 0x1b1e26, side: THREE.DoubleSide }), this.birds.length * 2);
    this.sky.frustumCulled = false;
    parent.add(this.sky);

    const white = new THREE.MeshStandardMaterial({ color: 0xf2f4f8, roughness: 0.4, metalness: 0.5, fog: false, emissive: 0x333844 });
    const fus = new THREE.Mesh(new THREE.CapsuleGeometry(2.2, 26, 4, 10).rotateZ(Math.PI / 2), white);
    const wing = new THREE.Mesh(box(4, 0.4, 34), white);
    const fin = new THREE.Mesh(box(3, 5.5, 0.4, -13, 3.6, 0), white);
    const tail = new THREE.Mesh(box(2.4, 0.3, 11, -13.5, 0.8, 0), white);
    this.plane.add(fus, wing, fin, tail);
    for (const [x, y, z, c] of [[0, 0, 17.2, 0x33ff66], [0, 0, -17.2, 0xff3333], [-14, 6.6, 0, 0xffffff]]) {
      const l = new THREE.Mesh(new THREE.SphereGeometry(0.9, 8, 6), new THREE.MeshBasicMaterial({ color: new THREE.Color(c).multiplyScalar(4), toneMapped: false, fog: false }));
      l.position.set(x, y, z);
      this.plane.add(l);
      this.blink.push(l);
    }
    this.plane.position.set(-700, 250, -330);
    parent.add(this.plane);
  }

  update(dt: number, threats: Threat[], focus: THREE.Vector3) {
    this.t += dt;
    const d = this.dummy;
    let flushed = false;
    this.pigeons.forEach((p, i) => {
      if (!p.flying) {
        for (const th of threats) {
          if (Math.hypot(p.x - th.x, p.z - th.z) < 13 && Math.hypot(th.vx, th.vz) > 3) {
            const dx = p.x - th.x, dz = p.z - th.z, l = Math.hypot(dx, dz) || 1;
            p.flying = true;
            p.timer = 0;
            p.vx = (dx / l) * 5 + (Math.random() - 0.5) * 5;
            p.vz = (dz / l) * 5 + (Math.random() - 0.5) * 5;
            p.vy = 4 + Math.random() * 3;
            p.yaw = Math.atan2(p.vx, p.vz);
            flushed = true;
          }
        }
        if (!p.flying) {
          p.timer -= dt;
          if (p.timer < 0) {
            p.timer = 0.5 + Math.random() * 2.5;
            p.yaw += (Math.random() - 0.5) * 2.5;
          }
          if (p.timer > 1.6 && Math.hypot(p.x - p.hx, p.z - p.hz) < 3) {
            p.x += Math.sin(p.yaw) * 0.3 * dt;
            p.z += Math.cos(p.yaw) * 0.3 * dt;
          }
        }
      } else {
        p.timer += dt;
        p.x += p.vx * dt;
        p.y += p.vy * dt;
        p.z += p.vz * dt;
        p.vy = Math.max(1.2, p.vy - 1.2 * dt);
        if (p.timer > 9 && Math.hypot(p.hx - focus.x, p.hz - focus.z) > 45) {
          p.flying = false;
          p.x = p.hx;
          p.y = p.hy;
          p.z = p.hz;
        }
      }
      const gone = p.flying && p.timer > 8;
      const peck = !p.flying && Math.sin(this.t * 7 + p.phase) > 0.55 ? 0.5 : 0;
      d.position.set(p.x, p.y, p.z);
      d.rotation.set(peck, p.yaw, 0, "YXZ");
      d.scale.setScalar(gone ? 0 : 1);
      d.updateMatrix();
      this.body.setMatrixAt(i, d.matrix);
      const flap = p.flying ? Math.sin(this.t * 34 + p.phase) * 0.9 : -1.25;
      for (let s = 0; s < 2; s++) {
        const side = s ? -1 : 1;
        d.position.set(p.x + Math.cos(p.yaw) * side * 0.07, p.y + 0.17, p.z - Math.sin(p.yaw) * side * 0.07);
        d.rotation.set(0, p.yaw, side * flap, "YXZ");
        d.scale.set(gone ? 0 : side * (p.flying ? 1 : 0.55), gone ? 0 : 1, gone ? 0 : 1);
        d.updateMatrix();
        this.wings.setMatrixAt(i * 2 + s, d.matrix);
      }
    });
    if (flushed) this.onFlush?.();
    this.body.instanceMatrix.needsUpdate = this.wings.instanceMatrix.needsUpdate = true;

    this.birds.forEach((b, i) => {
      b.a += b.speed * dt;
      const x = b.cx + Math.cos(b.a) * b.r, z = b.cz + Math.sin(b.a) * b.r;
      const y = b.h + Math.sin(this.t * 0.7 + b.phase) * 2.5;
      const yaw = Math.atan2(-Math.sin(b.a), Math.cos(b.a));
      const flap = Math.sin(this.t * 6 + b.phase) * 0.55;
      for (let s = 0; s < 2; s++) {
        const side = s ? -1 : 1;
        d.position.set(x, y, z);
        d.rotation.set(0, yaw, side * flap, "YXZ");
        d.scale.set(side, 1, 1);
        d.updateMatrix();
        this.sky.setMatrixAt(i * 2 + s, d.matrix);
      }
    });
    this.sky.instanceMatrix.needsUpdate = true;

    this.plane.position.x += 34 * dt;
    if (this.plane.position.x > 900) this.plane.position.set(-900, 250, -450 + Math.random() * 700);
    const on = this.t % 1.2 < 0.12;
    this.blink.forEach((b, i) => (b.visible = i === 2 ? on : true));
  }
}
