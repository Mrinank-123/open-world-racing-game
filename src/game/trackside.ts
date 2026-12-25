/** Dresses a circuit for a race: barriers, start line and grid, checkpoint gates, arrows, grandstands. */
import * as THREE from "three";
import type { City } from "./city";
import type { Circle, Hit } from "./collision";
import { box, merge, paint } from "./geo";
import { canvas2d, canvasTex, textSign } from "./textures";
import type { Track } from "./tracks";

export interface Trackside { group: THREE.Group; colliders: Circle[]; setTarget(gate: number): void; dispose(): void }

const THEME = {
  city: { a: 0xd62828, b: 0xf4f4f4, accent: 0xffc21a, glow: [0xffc21a, 0xffffff] },
  coast: { a: 0x1479d6, b: 0xf4f4f4, accent: 0x18c7c0, glow: [0x18c7c0, 0xffffff] },
  mountain: { a: 0xd96a1c, b: 0xf4f4f4, accent: 0xffc21a, glow: [0xffc21a, 0xffffff] },
  neon: { a: 0x14141c, b: 0x1d1d2a, accent: 0xff2bd6, glow: [0xff2bd6, 0x19f0ff] },
} as const;

export function buildTrackside(track: Track, city: City): Trackside {
  const th = THEME[track.def.theme];
  const neon = track.def.theme === "neon";
  const group = new THREE.Group();
  const owned: { dispose(): void }[] = [];
  const own = <T extends { dispose(): void }>(x: T) => (owned.push(x), x);
  const solid: THREE.BufferGeometry[] = [], glow: THREE.BufferGeometry[] = [];
  const colliders: Circle[] = [];
  const half = track.half;
  /** a box placed in the world, turned to face along `yaw` */
  const put = (list: THREE.BufferGeometry[], w: number, h: number, d: number, x: number, y: number, z: number, yaw: number, color: number) => list.push(paint(box(w, h, d, x, y, z, yaw), color));
  const across = (s: number, off: number, ahead = 0) => {
    const p = track.at(s);
    return { x: p.x - Math.cos(p.yaw) * off + Math.sin(p.yaw) * ahead, y: p.y, z: p.z + Math.sin(p.yaw) * off + Math.cos(p.yaw) * ahead, yaw: p.yaw };
  };

  // ---- barriers down both sides: they are the track limits and close every side road
  for (const line of track.walls()) {
    line.forEach((a, i) => {
      colliders.push({ x: a.x, z: a.z, r: 0.75 });
      const b = line[(i + 1) % line.length];
      const d = Math.hypot(b.x - a.x, b.z - a.z);
      if (d < 0.05 || d > 6) return;
      const yaw = Math.atan2(b.x - a.x, b.z - a.z), y = (a.y + b.y) / 2;
      const mx = (a.x + b.x) / 2, mz = (a.z + b.z) / 2;
      put(solid, 0.45, 0.9, d + 0.06, mx, y + 0.45, mz, yaw, Math.floor(i / 2) % 2 ? th.a : th.b);
      if (neon) put(glow, 0.5, 0.12, d + 0.06, mx, y + 0.97, mz, yaw, th.glow[Math.floor(i / 12) % 2]);
    });
  }

  // ---- start / finish: chequered line, gantry and five grid boxes
  const start = track.at(0);
  const [cv, ctx] = canvas2d(256, 32);
  for (let i = 0; i < 16; i++) for (let j = 0; j < 2; j++) {
    ctx.fillStyle = (i + j) % 2 ? "#111" : "#f5f5f5";
    ctx.fillRect(i * 16, j * 16, 16, 16);
  }
  const chequer = own(canvasTex(cv));
  chequer.wrapS = chequer.wrapT = THREE.ClampToEdgeWrapping;
  const lineMesh = new THREE.Mesh(own(new THREE.PlaneGeometry(half * 2, 2.4).rotateX(-Math.PI / 2)), own(new THREE.MeshBasicMaterial({ map: chequer, polygonOffset: true, polygonOffsetFactor: -6 })));
  lineMesh.position.set(start.x, start.y + 0.075, start.z);
  lineMesh.rotation.y = start.yaw;
  group.add(lineMesh);
  const arch = (s: number, height: number, beam: number, color: number) => {
    const c = track.at(s);
    for (const side of [-1, 1]) {
      const p = across(s, side * (half + 1.5));
      put(solid, 0.5, height, 0.5, p.x, p.y + height / 2, p.z, p.yaw, 0x2a2d36);
      put(glow, 0.56, 0.5, 0.56, p.x, p.y + height * 0.72, p.z, p.yaw, color);
    }
    put(solid, half * 2 + 3.5, beam, 0.5, c.x, c.y + height, c.z, c.yaw, 0x22252d);
    return c;
  };
  arch(0, 7.2, 1.5, th.glow[0]);
  const banner = own(textSign("START  ◆  FINISH", "#111318", "#ffffff"));
  const bannerMat = own(new THREE.MeshBasicMaterial({ map: banner, toneMapped: false }));
  const bannerGeo = own(new THREE.PlaneGeometry(half * 2 + 1, 1.25));
  for (const f of [0, Math.PI]) {
    const m = new THREE.Mesh(bannerGeo, bannerMat);
    m.position.set(start.x - Math.sin(start.yaw) * 0.27 * Math.cos(f), start.y + 7.2, start.z - Math.cos(start.yaw) * 0.27 * Math.cos(f));
    m.rotation.y = start.yaw + Math.PI + f;
    group.add(m);
  }
  for (let k = 0; k < 5; k++) {
    const g = track.grid(k);
    const fx = Math.sin(g.yaw), fz = Math.cos(g.yaw), rx = -Math.cos(g.yaw), rz = Math.sin(g.yaw);
    put(glow, 2.7, 0.03, 0.2, g.x + fx * 2.7, g.y + 0.07, g.z + fz * 2.7, g.yaw, 0xf2f2f2);
    for (const s of [-1.35, 1.35]) put(glow, 0.2, 0.03, 2.4, g.x + rx * s + fx * 1.5, g.y + 0.07, g.z + rz * s + fz * 1.5, g.yaw, 0xf2f2f2);
  }

  // ---- checkpoint gates; the next one to reach lights up
  const lights: THREE.Mesh[] = [];
  const idle = new THREE.Color(th.glow[1]).multiplyScalar(0.55), hot = new THREE.Color(0x41ff7a).multiplyScalar(1.7);
  const barGeo = own(new THREE.BoxGeometry(half * 2 + 2.6, 0.3, 0.42));
  track.checkpoints.forEach((s, k) => {
    const c = k === 0 ? start : arch(s, 5.8, 0.5, th.glow[k % 2]);
    const bar = new THREE.Mesh(barGeo, own(new THREE.MeshBasicMaterial({ color: idle, toneMapped: false })));
    bar.position.set(c.x, c.y + (k === 0 ? 6.3 : 5.35), c.z);
    bar.rotation.y = c.yaw;
    group.add(bar);
    lights.push(bar);
  });

  // ---- direction arrows painted on the road
  const shape = new THREE.Shape([new THREE.Vector2(0, 1.5), new THREE.Vector2(1.7, -0.3), new THREE.Vector2(1.7, -1.3), new THREE.Vector2(0, 0.5), new THREE.Vector2(-1.7, -1.3), new THREE.Vector2(-1.7, -0.3)]);
  const count = Math.floor(track.len / 38);
  const arrows = new THREE.InstancedMesh(own(new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2)), own(new THREE.MeshBasicMaterial({ color: neon ? 0x19f0ff : 0xffffff, transparent: true, opacity: neon ? 0.8 : 0.5, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -5, toneMapped: !neon })), count);
  const dummy = new THREE.Object3D();
  for (let i = 0; i < count; i++) {
    const p = track.at(19 + i * 38);
    dummy.position.set(p.x, p.y + 0.07, p.z);
    dummy.rotation.set(0, p.yaw, 0);
    dummy.updateMatrix();
    arrows.setMatrixAt(i, dummy.matrix);
  }
  arrows.frustumCulled = false;
  group.add(arrows);

  // ---- grandstands beside the start straight, wherever there is room for one
  const hit: Hit = { nx: 0, nz: 0, pen: 0 };
  const shirts = [0xd94a4a, 0x2f6fb5, 0xf3f1ea, 0xf2b12c, 0x44a06a, 0x8a5aa8, 0xe8795a];
  let stands = 0;
  for (const s of [-34, 26, 60, -64]) {
    for (const side of [-1, 1]) {
      if (stands >= 2) break;
      const p = across(s, side * (half + 12));
      if (city.net.under(p.x, p.z, 10) || city.colliders.hit(p.x, p.z, 9.5, hit) || track.project(p.x, p.z, s, 90, 90).d < half + 9) continue;
      stands++;
      // tiers rise away from the track
      const out = { x: -Math.cos(p.yaw) * side, z: Math.sin(p.yaw) * side };
      for (let t = 0; t < 5; t++) {
        const x = p.x + out.x * (t * 1.5 - 3), z = p.z + out.z * (t * 1.5 - 3);
        put(solid, 1.5, 0.8 + t * 0.75, 18, x, p.y + (0.8 + t * 0.75) / 2, z, p.yaw, t % 2 ? 0x8f949c : 0xa6abb3);
        for (let c = 0; c < 13; c++) {
          if ((c * 7 + t * 3 + stands) % 5 === 0) continue;
          const along = -8 + c * 1.33;
          put(solid, 0.5, 0.75, 0.45, x + Math.sin(p.yaw) * along, p.y + 1.15 + t * 0.75, z + Math.cos(p.yaw) * along, p.yaw, shirts[(c * 3 + t * 5 + stands) % shirts.length]);
        }
      }
      put(solid, 8.6, 0.25, 19, p.x + out.x * 0.4, p.y + 7.3, p.z + out.z * 0.4, p.yaw, th.a === 0x14141c ? 0x2a1840 : th.a);
      for (const e of [-8.8, 8.8]) put(solid, 0.3, 7.3, 0.3, p.x + out.x * 4 + Math.sin(p.yaw) * e, p.y + 3.65, p.z + out.z * 4 + Math.cos(p.yaw) * e, p.yaw, 0x3a3d45);
      put(glow, 0.2, 0.25, 19, p.x + out.x * -3.9, p.y + 7.3, p.z + out.z * -3.9, p.yaw, th.glow[0]);
      for (let c = -8; c <= 8; c += 2) colliders.push({ x: p.x + Math.sin(p.yaw) * c, z: p.z + Math.cos(p.yaw) * c, r: 4.2 });
    }
  }

  const solidMesh = new THREE.Mesh(own(merge(solid)), own(new THREE.MeshStandardMaterial({ vertexColors: true, roughness: 0.7, metalness: 0.1 })));
  solidMesh.castShadow = true;
  solidMesh.receiveShadow = true;
  const glowMesh = new THREE.Mesh(own(merge(glow)), own(new THREE.MeshBasicMaterial({ vertexColors: true, toneMapped: false })));
  solidMesh.frustumCulled = glowMesh.frustumCulled = false;
  group.add(solidMesh, glowMesh);
  solid.forEach((g) => g.dispose());
  glow.forEach((g) => g.dispose());

  return {
    group, colliders,
    setTarget(gate) {
      lights.forEach((l, k) => (l.material as THREE.MeshBasicMaterial).color.copy(k === gate ? hot : idle));
    },
    dispose() {
      group.removeFromParent();
      owned.forEach((o) => o.dispose());
    },
  };
}
