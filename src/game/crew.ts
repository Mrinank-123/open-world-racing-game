import * as THREE from "three";
import type { CarFactory, CarModel } from "./vehicles";
import { CARS } from "./vehicles";
import { SLOT_COLORS, type CrewPlayer, type Net } from "../net/net";
import { canvas2d, canvasTex } from "./textures";
import { defaultAppearance, normalizeAppearanceForBody } from "./garage";

export interface RemoteInfo { /** false once the driver has finished or left the track */ solid: boolean; id: string; name: string; color: string; x: number; z: number; y: number; yaw: number; vx: number; vz: number; speed: number }

interface Remote extends RemoteInfo {
  model: CarModel; tag: THREE.Sprite; sig: string; shown: boolean; tagTex: THREE.CanvasTexture;
}

const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

function remoteAppearance(p: CrewPlayer) {
  const spec = CARS.find((c) => c.id === p.carId) ?? CARS[0];
  const fallback = { ...defaultAppearance(spec), color: p.color };
  return normalizeAppearanceForBody(p.appearance ?? { color: p.color }, spec.body, fallback);
}

function makeTag(name: string, color: string) {
  const [c, ctx] = canvas2d(320, 80);
  ctx.fillStyle = "rgba(8,11,20,0.78)";
  ctx.beginPath();
  ctx.roundRect(6, 10, 308, 60, 30);
  ctx.fill();
  ctx.strokeStyle = color;
  ctx.lineWidth = 4;
  ctx.stroke();
  ctx.fillStyle = color;
  ctx.beginPath();
  ctx.arc(42, 40, 12, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = "#fff";
  ctx.font = "700 34px 'Chakra Petch', Arial, sans-serif";
  ctx.textAlign = "left";
  ctx.textBaseline = "middle";
  let size = 34;
  while (ctx.measureText(name).width > 215 && size > 16) ctx.font = `700 ${(size -= 2)}px 'Chakra Petch', Arial, sans-serif`;
  ctx.fillText(name, 68, 42);
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

/**
 * Other players' cars (up to six), their name tags and the police chasing them (visual only).
 * Positions come from the network layer already smoothed: blended between time-stamped samples and
 * briefly predicted if an update is late, so cars glide instead of jumping.
 */
export class RemoteCars {
  private cars = new Map<string, Remote>();
  private ghosts: CarModel[] = [];
  private ghostPos: { x: number; z: number; yaw: number }[] = [];
  private time = 0;

  constructor(private scene: THREE.Scene, private factory: CarFactory, private ground: (x: number, z: number) => number = () => 0) {
    for (let i = 0; i < 6; i++) {
      const m = factory.build(i % 3 === 2 ? "suv" : "sedan", 0x10141d, { police: true, lod: true, plate: "CBPD" });
      m.root.visible = false;
      scene.add(m.root);
      this.ghosts.push(m);
    }
  }

  private spawn(p: CrewPlayer): Remote {
    const spec = CARS.find((c) => c.id === p.carId) ?? CARS[0];
    const appearance = remoteAppearance(p);
    const model = this.factory.build(spec.body, new THREE.Color(appearance.color).getHex(), { plate: p.name.toUpperCase().slice(0, 8), appearance });
    model.root.rotation.order = "YXZ";
    this.scene.add(model.root);
    const color = SLOT_COLORS[p.slot % SLOT_COLORS.length];
    const tagTex = makeTag(p.name, color);
    const tag = new THREE.Sprite(new THREE.SpriteMaterial({ map: tagTex, transparent: true, depthTest: false, depthWrite: false, fog: false }));
    tag.renderOrder = 20;
    tag.scale.set(4.4, 1.1, 1);
    this.scene.add(tag);
    return { solid: true, id: p.id, name: p.name, color, x: 0, z: 0, y: 0, yaw: 0, vx: 0, vz: 0, speed: 0, model, tag, tagTex, sig: `${p.carId}|${JSON.stringify(appearance)}|${p.name}|${p.slot}`, shown: false };
  }

  private free(r: Remote) {
    r.model.dispose();
    r.tag.removeFromParent();
    r.tag.material.dispose();
    r.tagTex.dispose();
  }

  update(dt: number, net: Net | null, visible: boolean, camera: THREE.Camera) {
    this.time += dt;
    const live = net && net.online ? net.players.filter((p) => p.id !== net.myId) : [];
    for (const [id, r] of this.cars) {
      if (!live.some((p) => p.id === id)) {
        this.free(r);
        this.cars.delete(id);
      }
    }
    this.ghostPos.length = 0;
    for (const p of live) {
      const sig = `${p.carId}|${JSON.stringify(remoteAppearance(p))}|${p.name}|${p.slot}`;
      let r = this.cars.get(p.id);
      if (r && r.sig !== sig) {
        this.free(r);
        this.cars.delete(p.id);
        r = undefined;
      }
      if (!r) this.cars.set(p.id, (r = this.spawn(p)));
      const v = net!.view(p.id);
      const show = visible && !!v && v.age < 4000 && v.s.ph !== "lobby";
      r.shown = show;
      r.model.root.visible = show;
      r.tag.visible = show;
      if (!show || !v) continue;
      r.solid = v.s.ph === "playing" || v.s.ph === "countdown";
      r.x = v.x;
      r.z = v.z;
      r.y = v.y;
      r.yaw = v.yaw;
      r.vx = v.vx;
      r.vz = v.vz;
      r.speed = Math.hypot(v.vx, v.vz);
      const slope = this.ground(r.x + Math.sin(r.yaw) * 2, r.z + Math.cos(r.yaw) * 2) - this.ground(r.x, r.z);
      r.model.root.position.set(r.x, r.y, r.z);
      r.model.root.rotation.set(-Math.atan2(Math.max(-1, Math.min(1, slope)), 2), r.yaw, 0);
      const forward = v.vx * Math.sin(r.yaw) + v.vz * Math.cos(r.yaw);
      r.model.spin(forward * dt, v.st * 0.46);
      r.model.setBrake(false);
      const d = Math.hypot(r.x - camera.position.x, r.z - camera.position.z);
      r.tag.position.set(r.x, r.y + 2.7 + Math.min(2.2, d * 0.012), r.z);
      const sc = 4.4 * THREE.MathUtils.clamp(d / 22, 0.75, 3.4);
      r.tag.scale.set(sc, sc / 4, 1);
      r.tag.material.opacity = THREE.MathUtils.clamp(1.6 - d / 260, 0, 0.95);
      const s = v.s;
      if (s.stars > 0) for (let i = 0; i + 2 < s.cops.length; i += 3) this.ghostPos.push({ x: s.cops[i], z: s.cops[i + 1], yaw: s.cops[i + 2] });
    }
    // ghost police: units chasing teammates, drawn so you can see the heat they're under
    this.ghostPos.sort((a, b) => (a.x - camera.position.x) ** 2 + (a.z - camera.position.z) ** 2 - ((b.x - camera.position.x) ** 2 + (b.z - camera.position.z) ** 2));
    this.ghosts.forEach((g, i) => {
      const gp = visible ? this.ghostPos[i] : undefined;
      g.root.visible = !!gp;
      if (!gp) return;
      g.root.position.x += (gp.x - g.root.position.x) * Math.min(1, dt * 8) || 0;
      g.root.position.z += (gp.z - g.root.position.z) * Math.min(1, dt * 8) || 0;
      if (Math.hypot(g.root.position.x - gp.x, g.root.position.z - gp.z) > 30) g.root.position.set(gp.x, 0, gp.z);
      g.root.position.y = this.ground(g.root.position.x, g.root.position.z);
      g.root.rotation.y += wrap(gp.yaw - g.root.rotation.y) * Math.min(1, dt * 8);
      g.setSiren(this.time + i * 0.4);
      g.spin(30 * dt, 0);
    });
  }

  active(): RemoteInfo[] {
    return [...this.cars.values()].filter((r) => r.shown);
  }

  nearCount(x: number, z: number, range: number) {
    let n = 0;
    for (const r of this.cars.values()) if (r.shown && Math.hypot(r.x - x, r.z - z) < range) n++;
    return n;
  }

  dispose() {
    for (const r of this.cars.values()) this.free(r);
    this.cars.clear();
    this.ghosts.forEach((g) => g.dispose());
  }
}
