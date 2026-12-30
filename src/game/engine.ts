import * as THREE from "three";
import type { Images } from "./assets";
import { Atmosphere } from "./atmosphere";
import { City, MAP, lineAt } from "./city";
import { CARS, CarFactory } from "./vehicles";
import { People, type Threat } from "./people";
import { Wildlife } from "./life";
import { Particles, SkidMarks, SpeedLines } from "./effects";
import { Traffic } from "./traffic";
import { Police } from "./police";
import { Player, type DriveEvents } from "./player";
import { Tracker, getTracks, type Track } from "./tracks";
import { buildTrackside, type Trackside } from "./trackside";
import { raceTime, type RaceSession, type Standing } from "../net/race";
import { AudioManager } from "./audio";
import { PostFX } from "./postfx";
import { vehicleContact, type Hit } from "./collision";
import { glowTex, rng } from "./textures";
import { RemoteCars } from "./crew";
import { merge } from "./geo";
import { Navigator } from "./nav";
import { Director, normalizeCircuitSummary } from "./director";
import { KIND_ICON, KIND_LABEL, MISSIONS, type Mission } from "./missions";
import { DISTRICT_NAMES, districtAt, type District } from "./roads";
import { careerMeta, rivalProfile, syncCareerProgress } from "./career";
import { championshipById } from "./championships";
import type { Notice, Progress } from "./progress";
import type { RaceSummary } from "./types";
import { DRIFT_ZONES, JUMP_TIERS, MEDAL_NAME, PART_SPOTS, TRAPS, TRAP_TIERS, ZONE_TIERS, challengeList, medalFor } from "./activities";
import { CALLS, SLOT_COLORS, type Net, type NetState } from "../net/net";
import type { RaceHud, ActivityHud, GamePhase, HudState, Input, Popup, RadioLine, RunResult, RunStats, Settings, Toast, Tone, WorldEventKind, WorldMapEvent } from "./types";
import { applyMaterialQuality, disposeObjectTree } from "./resources";
import { Showroom } from "./showroom";
import { appearanceFromSettings, normalizeUpgrades } from "./garage";

type PickupKind = "nitro" | "repair" | "cash";
interface Pickup { kind: PickupKind; group: THREE.Group; x: number; z: number; alive: boolean }

const NO_INPUT: Input = { throttle: false, brake: false, left: false, right: false, nitro: false, handbrake: false };
const PICKUP_COLOR: Record<PickupKind, number> = { nitro: 0x19c8ff, repair: 0x2ee66b, cash: 0xffc52e };
const WORLD_COLORS: Record<WorldEventKind, string> = { race: "#ffcc33", sprint: "#ff9f43", camera: "#35d4ff", drift: "#ff8a2a", timetrial: "#b06bff", highway: "#ffd34d", rival: "#ff3b6b", police: "#ff4257", drop: "#ffc83a", racer: "#ffb020", courier: "#ff3b3b" };
const PAINTS = [0xc3102f, 0x0b6fe0, 0xf0a400, 0x1e9e5a, 0x7a3fd1, 0xe9edf3, 0x15171c, 0xff5a1f];
/** fog colour, how strongly it applies, and visibility range multiplier per district */
const DISTRICT_AIR: Record<District, [number, number, number]> = {
  downtown: [0xc8c0c0, 0, 1], midtown: [0xc8c0c0, 0, 1], commercial: [0xe0b4c8, 0.2, 1], industrial: [0xb59a78, 0.5, 0.72],
  residential: [0xcfd8c8, 0.15, 1.05], mountain: [0x9fb4d4, 0.55, 0.8], coast: [0xa8d8ea, 0.35, 1.3],
};
const GEARS = [0, 13, 24, 35, 46, 58, 86];
const ENGINE_PITCH: Record<string, number> = { muscle: 0.8, super: 1.22, suv: 0.88, sedan: 0.95, hatch: 1.1, coupe: 1, van: 0.85 };
const clamp = THREE.MathUtils.clamp;
/** Physical key position, so WASD works on any keyboard layout and Shift never changes the letter. */
const keyName = (e: KeyboardEvent) => {
  const c = e.code || "";
  if (c.startsWith("Key")) return c.slice(3).toLowerCase();
  if (c.startsWith("Digit")) return c.slice(5);
  if (c === "ShiftLeft" || c === "ShiftRight") return "shift";
  if (c === "Space") return " ";
  return e.key.toLowerCase();
};
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));
const freshRun = () => ({
  score: 0, cash: 0, time: 0, distance: 0, takedowns: 0, nearMisses: 0, maxSpeed: 0,
  drift: 0, smashed: 0, escapes: 0, topStars: 0, banked: 0, committed: false, bonusXp: 0, bonusReputation: 0, position: 1,
});

export class Game {
  settings: Settings;
  phase: GamePhase = "menu";
  paused = false;
  photo = false;
  frozen = false; // used by automated tests
  touch: Input = { ...NO_INPUT };
  onResult: ((s: RunStats) => void) | null = null;

  private container: HTMLElement;
  private renderer: THREE.WebGLRenderer;
  private scene = new THREE.Scene();
  private camera = new THREE.PerspectiveCamera(62, 1, 0.4, 2600);
  private lastFrame = performance.now();
  private raf = 0;
  private disposed = false;

  private atmos: Atmosphere;
  private factory: CarFactory;
  private city: City;
  private people: People;
  private wildlife: Wildlife;
  private particles: Particles;
  private skids: SkidMarks;
  private speedLines: SpeedLines;
  private traffic: Traffic;
  private police: Police;
  private player: Player;
  private showroom: Showroom;
  private showroomActive = false;
  private showroomOrbit = 0.65;
  private showroomOrbitTarget = 0.65;
  private showroomZoom = 8.8;
  private showroomZoomTarget = 8.8;
  private showroomPitch = 0.28;
  private showroomPitchTarget = 0.28;
  private showroomDrag: { x: number; y: number } | null = null;
  private audio = new AudioManager();
  private post: PostFX | null = null;

  private keys = new Set<string>();
  private time = 0;
  private timeScale = 1;
  private slowT = 0;
  private camMode = 0;
  private camYaw = 0;
  private camShake = 0;
  private camHeightSmooth = 2.55;
  private camDistSmooth = 6.8;
  private driftCamBlend = 0;
  private camSlip = 0;
  private focusVec = new THREE.Vector3();
  private focusTargetVec = new THREE.Vector3();
  private camFocusValid = false;
  private orbit = 2.5;
  private photoCam = { yaw: 2.4, pitch: 0.2, dist: 8 };
  private pixelRatio = 1;
  private maxPixelRatio = 1;
  private frameAvg = 16;
  private frameT = 0;

  private countdown = 0;
  private lastCount = 0;
  private phaseT = 0;
  private run = freshRun();
  private bustT = 0;
  private driftCombo = 0;
  private repairCd = 0;
  private popups: Popup[] = [];
  private radio: RadioLine | null = null;
  private nextId = 1;
  private pickups: Pickup[] = [];
  private speedCams: { id: string; x: number; z: number; cd: number }[] = [];
  private checkpoints: { x: number; z: number }[] = [];
  private cpIndex = 0;
  private cpTime = 0;
  private marker = new THREE.Group();
  private arrow = new THREE.Group();
  private geysers: { x: number; z: number; t: number }[] = [];
  private takedownCam: { x: number; z: number; t: number } | null = null;
  private lampLights: THREE.PointLight[] = [];
  private sirenLights: THREE.PointLight[] = [];
  private lightT = 0;
  private minimap: HTMLCanvasElement | null = null;
  private hit: Hit = { nx: 0, nz: 0, pen: 0 };
  private dmgFlash = 0;
  private threats: Threat[] = [];
  private threatPool: Threat[] = [];
  private worldFocus = new THREE.Vector3();
  private combo = 0;
  private comboT = 0;
  private crew: Net | null = null;
  private remotes: RemoteCars;
  private convoyT = 0;
  private lobbyT = 0;
  private inputLocked = false;
  private cullT = 0;
  private session: RaceSession | null = null;
  private race: {
    track: Track; laps: number; goAt: number; tracker: Tracker; side: Trackside; go: number; wrongT: number; finished: boolean; gate: number; resetCd: number;
    map: { d: string; ox: number; oz: number; k: number; w: number; h: number };
    careerEvent: Mission | null; careerDoneAt: number;
    championship: { id: string; round: number } | null;
    playerFinished: boolean; playerFinish: number; finishDeadline: number; finalized: boolean;
    lapSeen: number; overtakesSeen: number;
  } | null = null;
  private zoneMeshes: THREE.Object3D[] = [];
  private lastGear = 1;
  private director!: Director;
  onMission: ((id: string) => void) | null = null;
  private sky = { phase: 1, probed: 1, weather: "clear" as "clear" | "rain" | "fog", rain: 0, mist: 0, timer: 60 };
  private skyT = 0;
  private nav!: Navigator;
  private chevrons!: THREE.InstancedMesh;
  private chevronDummy = new THREE.Object3D();
  private progress: Progress;
  private toasts: Toast[] = [];
  private parts: { id: string; x: number; z: number; mesh: THREE.Group; gear: THREE.Object3D; got: boolean }[] = [];
  private zone = { id: "", score: 0 };
  private zoneBest = 0;
  private jump = { on: false, x: 0, z: 0 };
  private driftRun = 0;
  private driftGap = 0;
  private driftReported = 0;
  private pursuitPeak = 0;
  private discT = 0;
  private worldActivity = 0;

  constructor(container: HTMLElement, images: Images, settings: Settings, progress: Progress) {
    this.progress = progress;
    progress.onNotify = (n) => this.notify(n);
    this.container = container;
    this.settings = settings;
    // Medium/High use FXAA in the composer; a Low-start renderer can use direct MSAA.
    this.renderer = new THREE.WebGLRenderer({ antialias: settings.quality === "low", powerPreference: "high-performance" });
    this.renderer.toneMapping = THREE.ACESFilmicToneMapping;
    this.renderer.shadowMap.type = THREE.PCFShadowMap;
    this.renderer.domElement.style.display = "block";
    container.appendChild(this.renderer.domElement);

    this.atmos = new Atmosphere(this.renderer, this.scene);
    this.factory = new CarFactory();
    this.city = new City(images, this.factory);
    this.scene.add(this.city.group);
    this.people = new People(this.city, this.scene);
    this.wildlife = new Wildlife(this.city.pigeonSpots, this.scene);
    this.particles = new Particles(this.scene);
    this.skids = new SkidMarks(this.scene);
    this.scene.add(this.camera);
    this.speedLines = new SpeedLines(this.camera);
    this.traffic = new Traffic(this.factory, this.city, this.scene);
    this.police = new Police(this.factory, this.city, this.people, this.particles, this.scene, {
      radio: (who, text) => this.say(who, text),
      popup: (a, b, tone, big) => this.popup(a, b, tone, big),
      takedown: (x, z) => this.onTakedown(x, z),
      heat: (s) => this.onHeat(s),
      evaded: (b) => this.onEvaded(b),
    });
    this.player = new Player(this.scene);
    this.remotes = new RemoteCars(this.scene, this.factory, (x, z) => this.city.ground(x, z).y);
    this.showroom = new Showroom(this.renderer);
    this.people.onBark = (d) => this.audio.bark(d);
    this.traffic.onHonk = () => this.audio.horn(0.045);
    this.wildlife.onFlush = () => this.audio.flutter();
    this.atmos.onThunder = () => this.audio.thunder();

    for (let i = 0; i < 4; i++) this.lampLights.push(new THREE.PointLight(0xffb05a, 0, 32, 1.35));
    this.sirenLights.push(new THREE.PointLight(0xff1830, 0, 30, 1.7), new THREE.PointLight(0x2256ff, 0, 30, 1.7));
    this.buildProps();

    this.applySettings(settings, true);
    this.toMenu();

    window.addEventListener("keydown", this.onKeyDown);
    window.addEventListener("keyup", this.onKeyUp);
    window.addEventListener("blur", this.onBlur);
    window.addEventListener("resize", this.resize);
    window.addEventListener("pointerdown", this.onShowroomPointerDown);
    window.addEventListener("wheel", this.onShowroomWheel, { passive: false });
    window.addEventListener("pointermove", this.onShowroomPointerMove);
    window.addEventListener("pointerup", this.onShowroomPointerUp);
    this.loop();
  }

  // ------------------------------------------------------------------ setup
  private buildProps() {
    const glow = glowTex();
    for (let i = 0; i < 12; i++) {
      const kind: PickupKind = i % 4 === 1 ? "repair" : i % 4 === 3 ? "cash" : "nitro";
      const color = PICKUP_COLOR[kind];
      const g = new THREE.Group();
      const mat = new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.9, roughness: 0.2, metalness: 0.6 });
      const geo = kind === "nitro" ? new THREE.CylinderGeometry(0.34, 0.34, 0.95, 16) : kind === "repair" ? new THREE.TorusGeometry(0.45, 0.16, 10, 24) : new THREE.OctahedronGeometry(0.62);
      const core = new THREE.Mesh(geo, mat);
      core.position.y = 1.1;
      if (kind === "nitro") core.rotation.z = 0.5;
      const ring = new THREE.Mesh(new THREE.RingGeometry(1.05, 1.25, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.8, depthWrite: false }));
      ring.position.y = 0.06;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color, transparent: true, opacity: 0.55, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.setScalar(3.2);
      sprite.position.y = 1.1;
      g.add(core, ring, sprite);
      g.visible = false;
      this.scene.add(g);
      this.pickups.push({ kind, group: g, x: 0, z: 0, alive: false });
    }

    // speed cameras
    const pole = new THREE.MeshStandardMaterial({ color: 0x8b9099, metalness: 0.8, roughness: 0.35 });
    const yellow = new THREE.MeshStandardMaterial({ color: 0xffc400, roughness: 0.5 });
    const lens = new THREE.MeshStandardMaterial({ color: 0x0a0a10, metalness: 0.9, roughness: 0.1 });
    for (const trap of TRAPS) {
      const x = trap.axis === "z" ? trap.x + 8.4 : trap.x, z = trap.axis === "z" ? trap.z : trap.z - 8.4;
      const groundY = this.city.ground(x, z).y;
      const g = new THREE.Group();
      const p = new THREE.Mesh(new THREE.CylinderGeometry(0.1, 0.13, 3.6, 10), pole);
      p.position.y = 1.8;
      const b = new THREE.Mesh(new THREE.BoxGeometry(0.62, 0.55, 0.8), yellow);
      b.position.y = 3.75;
      const l = new THREE.Mesh(new THREE.CylinderGeometry(0.16, 0.16, 0.1, 14).rotateX(Math.PI / 2), lens);
      l.position.set(0, 3.75, -0.43);
      g.add(p, b, l);
      g.position.set(x, groundY + 0.1, z);
      g.rotation.y = trap.axis === "z" ? 0 : Math.PI / 2;
      this.scene.add(g);
      this.speedCams.push({ id: trap.id, x: trap.x, z: trap.z, cd: 0 });
      this.city.colliders.addCircle({ x, z, r: 0.2 });
    }

    // checkpoint beacon + guidance arrow
    const cyan = 0x20e0ff;
    const ring = new THREE.Mesh(new THREE.TorusGeometry(6, 0.3, 10, 48), new THREE.MeshBasicMaterial({ color: new THREE.Color(cyan).multiplyScalar(1.8), toneMapped: false }));
    ring.position.y = 6;
    const pillar = new THREE.Mesh(
      new THREE.CylinderGeometry(6, 6, 60, 32, 1, true),
      new THREE.MeshBasicMaterial({ color: cyan, transparent: true, opacity: 0.13, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }),
    );
    pillar.position.y = 30;
    this.marker.add(ring, pillar);
    const am = new THREE.MeshBasicMaterial({ color: cyan, transparent: true, opacity: 0.85, depthTest: false });
    const head = new THREE.Mesh(new THREE.ConeGeometry(0.42, 0.75, 4).rotateX(Math.PI / 2), am);
    head.position.z = 0.55;
    const tail = new THREE.Mesh(new THREE.BoxGeometry(0.22, 0.1, 0.8), am);
    tail.position.z = -0.2;
    this.arrow.add(head, tail);
    this.arrow.renderOrder = 10;
    this.marker.visible = this.arrow.visible = false;
    this.scene.add(this.marker, this.arrow);
    this.nav = new Navigator(this.city.colliders, this.city.net);
    this.director = new Director({
      city: this.city, factory: this.factory, scene: this.scene, player: this.player, police: this.police, traffic: this.traffic,
      particles: this.particles, progress: this.progress,
      popup: (a, b, tone, big) => this.popup(a, b, tone, big),
      reward: (title, sub) => this.reward(title, sub),
      say: (who, text) => this.say(who, text),
      award: (score, cash) => this.award(score, cash),
      chime: () => this.audio.pickup(),
      impact: (speed) => { this.audio.crash(speed / 40); this.camShake = Math.min(1.2, this.camShake + speed * 0.02); },
      finishMission: () => this.finish("mission"),
      takedowns: () => this.run.takedowns,
      score: () => this.run.score,
      driftScore: () => this.zone.score,
      speedTrap: (id, kmh) => this.director.speedTrap(id, kmh),
      wet: () => this.atmos.wet,
      multiplayer: () => !!this.crew?.online,
    });
    this.director.setRaceSettings(this.settings.raceDifficulty ?? "normal", this.settings.raceAssist ?? true);
    this.police.planned = (distance) => {
      const n = this.nav;
      if (n.route.length < 2 || n.progress + distance > n.total) return null;
      const q = n.pointAt(n.progress + distance);
      const road = this.city.net.under(q.x, q.z, 1);
      return road ? { e: road.e, s: road.s, x: q.x, y: road.y, z: q.z, yaw: q.yaw } : null;
    };
    // flat arrows painted along the recommended route
    const shape = new THREE.Shape([new THREE.Vector2(0, 1.1), new THREE.Vector2(1.2, -0.2), new THREE.Vector2(1.2, -0.95), new THREE.Vector2(0, 0.3), new THREE.Vector2(-1.2, -0.95), new THREE.Vector2(-1.2, -0.2)]);
    this.chevrons = new THREE.InstancedMesh(
      new THREE.ShapeGeometry(shape).rotateX(Math.PI / 2),
      new THREE.MeshBasicMaterial({ color: 0x20e0ff, transparent: true, opacity: 0.75, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -8 }),
      28,
    );
    this.chevrons.frustumCulled = false;
    this.chevrons.visible = false;
    this.chevrons.renderOrder = 2;
    this.scene.add(this.chevrons);
    this.buildActivities();
  }

  private buildActivities() {
    const glow = glowTex();
    const gold = new THREE.MeshStandardMaterial({ color: 0xffc83a, emissive: 0xff9a1a, emissiveIntensity: 1.1, metalness: 0.9, roughness: 0.25 });
    const teeth = Array.from({ length: 8 }, (_, k) => {
      const a = (k / 8) * Math.PI * 2;
      return new THREE.BoxGeometry(0.2, 0.2, 0.26).rotateZ(a).translate(Math.cos(a) * 0.66, Math.sin(a) * 0.66, 0);
    });
    const gearGeo = merge([new THREE.TorusGeometry(0.5, 0.14, 8, 18), ...teeth]);
    for (const spot of PART_SPOTS) {
      // keep every collectable on tarmac, even on the curved roads
      const road = this.city.net.nearest(spot.x, spot.z, 60);
      let sp = spot;
      if (road && road.d > road.e.half - 2) sp = { ...spot, x: road.x - Math.cos(road.yaw) * 2.5, z: road.z + Math.sin(road.yaw) * 2.5 };
      const g = new THREE.Group();
      const gear = new THREE.Mesh(gearGeo, gold);
      gear.position.y = 1.3;
      const sprite = new THREE.Sprite(new THREE.SpriteMaterial({ map: glow, color: 0xffc83a, transparent: true, opacity: 0.6, blending: THREE.AdditiveBlending, depthWrite: false }));
      sprite.scale.setScalar(3.6);
      sprite.position.y = 1.3;
      g.add(gear, sprite);
      g.position.set(sp.x, this.city.ground(sp.x, sp.z).y, sp.z);
      this.scene.add(g);
      this.parts.push({ ...sp, mesh: g, gear, got: false });
    }
    const ringMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.85, depthWrite: false, side: THREE.DoubleSide });
    const fillMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.07, depthWrite: false, side: THREE.DoubleSide, polygonOffset: true, polygonOffsetFactor: -4 });
    const wallMat = new THREE.MeshBasicMaterial({ color: 0xff8a2a, transparent: true, opacity: 0.09, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide });
    for (const z of DRIFT_ZONES) {
      const ring = new THREE.Mesh(new THREE.RingGeometry(z.r - 1.1, z.r, 72).rotateX(-Math.PI / 2), ringMat);
      const gy = this.city.ground(z.x, z.z).y;
      ring.position.set(z.x, gy + 0.3, z.z);
      const fill = new THREE.Mesh(new THREE.CircleGeometry(z.r, 48).rotateX(-Math.PI / 2), fillMat);
      fill.position.set(z.x, gy + 0.22, z.z);
      const wall = new THREE.Mesh(new THREE.CylinderGeometry(z.r, z.r, 9, 48, 1, true), wallMat);
      wall.position.set(z.x, gy + 4.5, z.z);
      this.scene.add(ring, fill, wall);
      this.zoneMeshes.push(ring, fill, wall);
    }
    this.refreshWorld();
  }

  missionSpot(id: string) {
    return this.director.spot(id);
  }

  canOpenWorldMap() {
    return this.localFreeRoam();
  }

  /** Start a nearby free-roam offer without resetting the player's open-world run. */
  startWorldEvent(id: string): boolean {
    if (!this.localFreeRoam() || this.director.mission || this.director.event || this.phase !== "playing") return false;
    const offer = this.director.worldMapEvents().find((e) => e.id === id && !e.active);
    if (!offer) return false;
    const d = Math.hypot(this.player.x - offer.start.x, this.player.z - offer.start.z);
    if (d > 14 || this.player.speed > 6) {
      this.director.navigateWorld(id);
      this.popup("GPS SET", `${offer.name} • ${Math.round(d)} m`, "cyan");
      return false;
    }
    const started = this.director.beginWorldEvent(id);
    if (!started) {
      this.popup("EVENT UNAVAILABLE", "cooldown or police activity", "white");
      return false;
    }
    const start = started.start;
    // Move to the grid without the full-run reset: damage, tyres and nitro are
    // part of the open-world run and must survive entering a local opportunity.
    this.player.x = start.x;
    this.player.z = start.z;
    this.player.yaw = start.yaw;
    this.player.y = this.city.ground(start.x, start.z).y;
    this.player.resetMotion();
    this.traffic.resetAll(start.x, start.z);
    this.clearAround(start.x + Math.sin(start.yaw) * 18, start.z + Math.cos(start.yaw) * 18, 45);
    this.nav.clear();
    this.camYaw = start.yaw;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
    this.phase = "countdown";
    this.countdown = 2.6;
    this.lastCount = 0;
    this.noteActivity(3);
    return true;
  }

  navigateWorldEvent(id: string) {
    if (this.localFreeRoam()) this.director.navigateWorld(id);
  }
  worldMapEvents(): WorldMapEvent[] {
    return this.director.worldMapEvents();
  }
  /** Underground Ladder boss challenges available for map display/GPS. */
  bossMapMarkers() {
    return this.director.bossMapMarkers();
  }
  navigateBossMission(missionId: string) {
    this.director.navigate(missionId);
  }
  debugOffer(kind: WorldEventKind = "race") {
    return this.director.offerEvent(kind, true)?.id ?? null;
  }

  private mapTransform(c: HTMLCanvasElement) {
    const k = Math.min(c.width / (MAP.maxX - MAP.minX), c.height / (MAP.maxZ - MAP.minZ));
    return { k, ox: (c.width - (MAP.maxX - MAP.minX) * k) / 2, oy: (c.height - (MAP.maxZ - MAP.minZ) * k) / 2,
      x: (x: number) => (c.width - (MAP.maxX - MAP.minX) * k) / 2 + (x - MAP.minX) * k,
      z: (z: number) => (c.height - (MAP.maxZ - MAP.minZ) * k) / 2 + (z - MAP.minZ) * k };
  }

  /** Draw the full world map with the same RoadNet image and live opportunity markers. */
  drawWorldMap(c: HTMLCanvasElement) {
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const t = this.mapTransform(c), p = this.player;
    ctx.clearRect(0, 0, c.width, c.height);
    ctx.fillStyle = "#101a18";
    ctx.fillRect(0, 0, c.width, c.height);
    ctx.drawImage(this.city.map, t.ox, t.oy, (MAP.maxX - MAP.minX) * t.k, (MAP.maxZ - MAP.minZ) * t.k);
    const dot = (x: number, z: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath(); ctx.arc(t.x(x), t.z(z), r, 0, Math.PI * 2); ctx.fill();
    };
    for (const e of this.director.worldMapEvents()) {
      const color = WORLD_COLORS[e.kind];
      if (e.active) {
        dot(e.x, e.z, 10, color);
        continue;
      }
      dot(e.start.x, e.start.z, 6, color);
    }
    // Boss Ladder challenges in tier colours; defeated bosses stay mapped (replay) in green.
    const TIER_COLORS = ["#38bdf8", "#a78bfa", "#fb7185", "#fbbf24"];
    for (const b of this.director.bossMapMarkers()) {
      if (b.defeated) {
        ctx.strokeStyle = "#34d399"; ctx.lineWidth = 2;
        ctx.beginPath(); ctx.arc(t.x(b.x), t.z(b.z), 7, 0, Math.PI * 2); ctx.stroke();
        dot(b.x, b.z, 3, "#34d399");
      } else {
        dot(b.x, b.z, 6, TIER_COLORS[b.tier - 1]);
        ctx.strokeStyle = "#ffffff"; ctx.lineWidth = 1.5;
        ctx.beginPath(); ctx.arc(t.x(b.x), t.z(b.z), 9, 0, Math.PI * 2); ctx.stroke();
      }
    }
    for (const r of this.director.rivals) dot(r.x, r.z, 5, "#ff3b6b");
    if (this.director.event?.car && !this.director.rivals.length) dot(this.director.event.car.x, this.director.event.car.z, 5, "#ffb020");
    for (const cop of [...this.police.cops, ...this.police.blockers]) {
      if (!cop.active) continue;
      const near = Math.hypot(cop.x - p.x, cop.z - p.z) < 220;
      if (this.police.stars > 0 || near) dot(cop.x, cop.z, cop.down ? 3 : 4, cop.down ? "#666666" : cop.chasing ? "#ff2d45" : "#8fb6ff");
    }
    if (this.nav.route.length > 1) {
      ctx.strokeStyle = "#20e0ff"; ctx.lineWidth = 3; ctx.lineJoin = "round"; ctx.beginPath();
      this.nav.route.forEach((q, i) => i ? ctx.lineTo(t.x(q.x), t.z(q.z)) : ctx.moveTo(t.x(q.x), t.z(q.z)));
      ctx.stroke();
    }
    dot(p.x, p.z, 6, "#ffffff");
    dot(p.x, p.z, 3, "#20e0ff");
  }

  worldMapPick(c: HTMLCanvasElement, clientX: number, clientY: number): string | null {
    const rect = c.getBoundingClientRect(), t = this.mapTransform(c);
    const x = (clientX - rect.left) * (c.width / Math.max(1, rect.width)), y = (clientY - rect.top) * (c.height / Math.max(1, rect.height));
    let best: { id: string; d: number } | null = null;
    for (const e of this.director.worldMapEvents()) {
      const ex = t.x(e.active ? e.x : e.start.x), ez = t.z(e.active ? e.z : e.start.z);
      const d = Math.hypot(x - ex, y - ez);
      if (d < 18 && (!best || d < best.d)) best = { id: e.id, d };
    }
    for (const b of this.director.bossMapMarkers()) {
      const d = Math.hypot(x - t.x(b.x), y - t.z(b.z));
      if (d < 18 && (!best || d < best.d)) best = { id: b.id, d };
    }
    return best?.id ?? null;
  }

  /** Re-reads saved progress (collected parts) after loading or resetting a save. */
  refreshWorld() {
    for (const p of this.parts) {
      p.got = this.progress.data.parts.includes(p.id);
      p.mesh.visible = !p.got;
    }
  }

  /** Enter the studio without creating another renderer or vehicle factory. */
  setShowroom(active: boolean) {
    if (this.showroomActive === active) return;
    this.showroomActive = active;
    this.keys.clear();
    this.touch = { ...NO_INPUT };
    this.showroomDrag = null;
    if (active && this.player.model) {
      this.showroom.attach(this.player.model);
      this.showroomOrbitTarget = this.showroomOrbit = 0.65;
      this.showroomZoomTarget = this.showroomZoom = 8.8;
      this.showroomPitchTarget = this.showroomPitch = 0.28;
    } else if (!active) {
      this.showroom.detach(this.player.model, this.scene);
      this.player.syncModel();
      this.camFocusValid = false;
      this.camYaw = this.player.yaw;
      this.camDistSmooth = 6.8;
      this.camHeightSmooth = 2.55;
    }
  }

  private onShowroomPointerDown = (e: PointerEvent) => {
    if (!this.showroomActive) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("aside, button, input, textarea, select, a, [role='button']")) return;
    this.showroomDrag = { x: e.clientX, y: e.clientY };
    e.preventDefault();
  };
  private onShowroomPointerMove = (e: PointerEvent) => {
    if (!this.showroomActive || !this.showroomDrag) return;
    const dx = e.clientX - this.showroomDrag.x, dy = e.clientY - this.showroomDrag.y;
    this.showroomDrag = { x: e.clientX, y: e.clientY };
    this.showroomOrbitTarget -= dx * 0.008;
    this.showroomPitchTarget = clamp(this.showroomPitchTarget + dy * 0.005, 0.08, 0.85);
  };
  private onShowroomPointerUp = () => { this.showroomDrag = null; };
  private onShowroomWheel = (e: WheelEvent) => {
    if (!this.showroomActive) return;
    const target = e.target as HTMLElement | null;
    if (target?.closest?.("aside, button, input, textarea, select, a, [role='button']")) return;
    e.preventDefault();
    this.showroomZoomTarget = clamp(this.showroomZoomTarget + Math.sign(e.deltaY) * 0.65, 4.8, 12);
  };

  private updateShowroom(raw: number) {
    if (!this.showroomDrag) this.showroomOrbitTarget += raw * 0.075;
    const ease = 1 - Math.exp(-raw * 10);
    this.showroomOrbit += (this.showroomOrbitTarget - this.showroomOrbit) * ease;
    this.showroomZoom += (this.showroomZoomTarget - this.showroomZoom) * ease;
    this.showroomPitch += (this.showroomPitchTarget - this.showroomPitch) * ease;
    const radius = this.showroomZoom, flat = Math.cos(this.showroomPitch) * radius;
    this.camera.position.set(Math.sin(this.showroomOrbit) * flat, 1.0 + Math.sin(this.showroomPitch) * radius, Math.cos(this.showroomOrbit) * flat);
    const shift = this.camera.aspect > 1.15 ? 1.8 : 0;
    this.camera.lookAt(-Math.cos(this.showroomOrbit) * shift, 0.82, Math.sin(this.showroomOrbit) * shift);
    this.camera.fov += (42 - this.camera.fov) * (1 - Math.exp(-raw * 6));
    this.camera.updateProjectionMatrix();
    this.showroom.update(raw);
  }

  applySettings(s: Settings, force = false) {
    const prev = this.settings;
    const upgrades = normalizeUpgrades(s.upgrades);
    const appearanceChanged = JSON.stringify(appearanceFromSettings(prev)) !== JSON.stringify(appearanceFromSettings(s));
    this.settings = { ...s, upgrades };
    this.audio.setVolumes(s.master, s.music, s.sfx);
    this.traffic.view = s.quality === "ultra" ? 320 : s.quality === "high" ? 250 : s.quality === "medium" ? 180 : 120;
    this.traffic.setQuality(s.quality);
    if (force || prev.quality !== s.quality) this.applyQuality();
    if (force || prev.timeOfDay !== s.timeOfDay || prev.weather !== s.weather) this.applyEnvironment();
    if (force || prev.carId !== s.carId || appearanceChanged) this.setCar();
    else this.player.upgrades = { ...this.player.upgrades, ...upgrades };
    if (force || prev.traffic !== s.traffic) this.traffic.setDensity(s.traffic, this.player.x, this.player.z);
    this.police.setDifficulty(s.difficulty);
    this.director?.setRaceSettings(s.raceDifficulty ?? "normal", s.raceAssist ?? true);
  }

  private setCar() {
    const s = this.settings;
    const spec = CARS.find((c) => c.id === s.carId) ?? CARS[0];
    this.player.setCar(this.factory, spec, s.color, s.upgrades, { style: s.rim, color: s.rimColor }, appearanceFromSettings(s));
    if (this.player.model) {
      applyMaterialQuality(this.player.model.root, s.quality);
      if (this.showroomActive) this.showroom.attach(this.player.model);
    }
  }

  private applyQuality() {
    const q = this.settings.quality;
    this.particles.setQuality(q);
    this.renderer.shadowMap.type = q === "medium" ? THREE.PCFShadowMap : THREE.PCFSoftShadowMap;
    const dpr = window.devicePixelRatio || 1;
    this.maxPixelRatio = q === "ultra" ? Math.min(dpr, 2) : q === "high" ? Math.min(dpr, 1.6) : q === "medium" ? Math.min(dpr, 1.15) : Math.min(dpr, 1) * 0.85;
    this.pixelRatio = this.maxPixelRatio;
    const shadow = q === "ultra" ? 4096 : q === "high" ? 2048 : q === "medium" ? 1024 : 0;
    this.renderer.shadowMap.enabled = shadow > 0;
    this.atmos.setShadows(shadow);
    for (const l of [...this.lampLights, ...this.sirenLights]) {
      if (q === "low") this.scene.remove(l);
      else this.scene.add(l);
    }
    this.post?.dispose();
    this.post = null;
    this.resize();
    if (q !== "low") {
      this.post = new PostFX(this.renderer, this.scene, this.camera);
      // Medium keeps the restrained grade and FXAA; bloom is a High/Ultra
      // decision, not a cosmetic label on an otherwise identical pipeline.
      this.post.bloom.enabled = q === "high" || q === "ultra";
      this.resize();
    }
    applyMaterialQuality(this.scene, q);
    applyMaterialQuality(this.showroom.scene, q);
  }

  private applyEnvironment() {
    const s = this.settings;
    if (s.timeOfDay !== "cycle") this.sky.phase = { day: 0, golden: 1, night: 2 }[s.timeOfDay];
    if (s.weather !== "dynamic") this.sky.weather = s.weather;
    this.sky.rain = this.sky.weather === "rain" ? 1 : 0;
    this.sky.mist = this.sky.weather === "fog" ? 1 : 0;
    this.pushSky(true);
  }

  private pushSky(probe: boolean) {
    this.atmos.set(this.sky.phase, this.sky.rain, this.sky.mist, probe);
    // WebGLRenderer detects a changed scene environment and refreshes the
    // affected programs itself. Marking every standard material here would
    // invalidate the whole scene without changing the reflection result.
    this.sky.probed = probe ? this.sky.phase : this.sky.probed;
    this.city.setNight(this.atmos.night);
    this.city.setWet(this.atmos.wet);
    this.factory.setNight(this.atmos.night);
    this.particles.light = 1 - this.atmos.night * 0.72;
  }

  /** Runs the day/night cycle and drifting weather; fixed settings stay put. */
  private updateSky(dt: number) {
    const s = this.settings, sky = this.sky;
    let dirty = false;
    if (s.timeOfDay === "cycle" && !this.race) {
      // a full day lasts about 10 minutes; dusk and dawn pass more slowly than the turn to night
      sky.phase = (sky.phase + dt / (sky.phase % 2 < 1 ? 140 : 160)) % 4;
      dirty = true;
    }
    if (s.weather === "dynamic" && !this.race && (sky.timer -= dt) <= 0) {
      sky.timer = 70 + Math.random() * 70;
      const next = (["clear", "clear", "rain", "fog"] as const).filter((w) => w !== sky.weather);
      sky.weather = next[Math.floor(Math.random() * next.length)];
      this.popup(sky.weather === "rain" ? "STORM ROLLING IN" : sky.weather === "fog" ? "FOG DESCENDING" : "SKIES CLEARING", "", "white");
    }
    const tr = sky.weather === "rain" ? 1 : 0, tm = sky.weather === "fog" ? 1 : 0;
    if (Math.abs(sky.rain - tr) > 0.001 || Math.abs(sky.mist - tm) > 0.001) {
      sky.rain += clamp(tr - sky.rain, -dt / 6, dt / 6);
      sky.mist += clamp(tm - sky.mist, -dt / 8, dt / 8);
      dirty = true;
    }
    this.skyT -= dt;
    if (dirty && this.skyT <= 0) {
      this.skyT = 0.25;
      this.pushSky(Math.abs(sky.phase - sky.probed) > 0.22);
    }
    const p = this.player;
    const [color, amount, range] = DISTRICT_AIR[districtAt(p.x, p.z)];
    this.atmos.tintFog(color, amount, range, dt);
  }

  private resize = () => {
    const w = this.container.clientWidth || window.innerWidth;
    const h = this.container.clientHeight || window.innerHeight;
    this.camera.aspect = w / h;
    this.camera.updateProjectionMatrix();
    this.renderer.setPixelRatio(this.pixelRatio);
    this.renderer.setSize(w, h);
    this.post?.setSize(w, h, this.pixelRatio);
  };

  // ------------------------------------------------------------------ input
  private onKeyDown = (e: KeyboardEvent) => {
    if (this.phase === "menu" || this.phase === "over") return;
    const k = keyName(e);
    if (["arrowup", "arrowdown", "arrowleft", "arrowright", " "].includes(k)) e.preventDefault();
    this.keys.add(k);
    if (e.repeat) return;
    if (k === "m") this.toggleMute();
    if (k === "b") this.audio.musicOn = !this.audio.musicOn;
    if (this.paused) return;
    if (k === "p") this.togglePhoto();
    if (k === "c") this.cycleCamera();
    if (this.phase !== "playing" || this.photo) return;
    if (this.crew?.online && "1234".includes(k) && k.length === 1) {
      const i = Number(k) - 1;
      this.crew.sendCall(i);
      this.say("YOU", CALLS[i]);
    }
    if (k === "enter" && this.director.prompt) this.onMission?.(this.director.prompt.id);
    else if (k === "enter" && this.director.worldPrompt) this.startWorldEvent(this.director.worldPrompt.id);
    if (k === "f") this.bulletTime();
    if (k === "r") this.resetCar();
    if (k === "h") this.horn();
  };
  private onKeyUp = (e: KeyboardEvent) => this.keys.delete(keyName(e));
  private onBlur = () => this.keys.clear();

  private input(): Input {
    if (this.inputLocked) return NO_INPUT;
    const k = this.keys, t = this.touch;
    return {
      throttle: k.has("w") || k.has("arrowup") || t.throttle,
      brake: k.has("s") || k.has("arrowdown") || t.brake,
      left: k.has("a") || k.has("arrowleft") || t.left,
      right: k.has("d") || k.has("arrowright") || t.right,
      nitro: k.has("shift") || t.nitro,
      handbrake: k.has(" ") || t.handbrake,
    };
  }

  cycleCamera() {
    this.camMode = (this.camMode + 1) % 4;
  }
  toggleMute() {
    this.audio.setMuted(!this.audio.muted);
  }
  togglePhoto() {
    if (this.phase !== "playing" || this.race) return;
    this.photo = !this.photo;
    this.photoCam.yaw = this.player.yaw + 2.5;
    this.keys.clear();
  }
  bulletTime() {
    if (this.race || this.phase !== "playing" || this.slowT > 0 || this.player.nitro < 30) return;
    this.player.nitro -= 30;
    this.slowT = 3.2;
    this.timeScale = 0.36;
    this.popup("SLOW-MO", "thread the needle", "cyan");
    this.audio.ui();
  }
  horn() {
    this.audio.horn(0.12);
    this.addThreat(this.player.x, this.player.z, Math.sin(this.player.yaw) * 12, Math.cos(this.player.yaw) * 12);
    this.noteActivity(2);
  }
  resetCar() {
    if (this.race) {
      this.raceReset();
      return;
    }
    const p = this.player;
    const q = this.city.net.nearest(p.x, p.z, 2000);
    if (q) {
      const yaw = Math.cos(q.yaw - p.yaw) >= 0 ? q.yaw : wrap(q.yaw + Math.PI);
      const s = clamp(q.s, Math.min(8, q.e.len / 2), Math.max(q.e.len - 8, q.e.len / 2));
      const at = this.city.net.at(q.e, s);
      p.x = at.x - Math.cos(yaw) * 1.9;
      p.z = at.z + Math.sin(yaw) * 1.9;
      p.yaw = yaw;
    }
    p.y = this.city.ground(p.x, p.z).y;
    p.resetMotion();
    this.camYaw = p.yaw;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
    this.popup("BACK ON THE ROAD", "", "white");
  }
  /** With a crew online the world keeps running; we only release the controls. */
  setPaused(p: boolean, soft = false) {
    this.keys.clear();
    this.touch = { ...NO_INPUT };
    if (soft) {
      this.inputLocked = p;
      this.paused = false;
    } else {
      this.paused = p;
      this.inputLocked = false;
    }
  }
  setRace(session: RaceSession | null) {
    this.session = session;
  }
  setCrew(net: Net | null) {
    this.crew = net;
    if (net) net.onCall = (from, text) => this.say((from?.name ?? "CREW").toUpperCase(), text);
  }
  setMinimap(c: HTMLCanvasElement | null) {
    this.minimap = c;
  }
  capture() {
    this.render(0);
    return this.renderer.domElement.toDataURL("image/png");
  }
  unlockAudio() {
    this.audio.start();
  }

  /** Claim a completed title through the existing economy, once per saved season. */
  claimChampionship(id: string): { cash: number; reputation: number } | null {
    const reward = this.progress.claimChampionship(id);
    if (reward && this.director.championshipSummary?.id === id) {
      this.director.championshipSummary.cash = reward.cash;
      this.director.championshipSummary.reputation = reward.reputation;
      this.director.championshipSummary.rewardClaimed = true;
    }
    if (reward) this.reward("CHAMPIONSHIP REWARD", `+$${reward.cash.toLocaleString()}  •  +${reward.reputation} rep`);
    return reward;
  }

  // ------------------------------------------------------------------ run lifecycle
  private resetWorld() {
    this.endRaceScene();
    this.police.reset();
    this.people.reset();
    this.traffic.setAmbience(0, 0.5, false);
    this.people.setAmbience(0, 0.5, false);
    this.city.props.reset();
    this.skids.clear();
    this.run = freshRun();
    this.popups = [];
    this.radio = null;
    this.geysers = [];
    this.takedownCam = null;
    this.checkpoints = [];
    this.bustT = this.driftCombo = this.repairCd = this.slowT = this.dmgFlash = this.camShake = 0;
    this.combo = this.comboT = 0;
    this.worldActivity = 0;
    this.nav.clear();
    this.director.reset();
    this.chevrons.visible = false;
    this.zone = { id: "", score: 0 };
    this.jump.on = false;
    this.driftRun = this.driftReported = this.driftGap = 0;
    this.pursuitPeak = 0;
    this.cpIndex = 0;
    this.timeScale = 1;
    this.marker.visible = this.arrow.visible = false;
    this.pickups.forEach((p) => {
      p.alive = false;
      p.group.visible = false;
    });
    this.speedCams.forEach((c) => (c.cd = 0));
    this.paused = this.photo = false;
    this.keys.clear();
    this.touch = { ...NO_INPUT };
  }

  private clearAround(x: number, z: number, r: number) {
    for (const c of this.traffic.cars) if (c.active && Math.hypot(c.x - x, c.z - z) < r) this.traffic.respawn(c, x, z, r + 20, 240);
  }

  toMenu() {
    this.setShowroom(false);
    this.resetWorld();
    this.phase = "menu";
    this.setCar();
    this.player.reset(-5.1, -30, 0);
    this.traffic.resetAll(this.player.x, this.player.z);
    this.clearAround(this.player.x, this.player.z, 22);
    const t = { x: this.player.x, z: this.player.z, vx: 0, vz: 0, yaw: 0, speed: 0 };
    this.police.spawn(t, false, 40, 110);
    this.police.spawn(t, false, 40, 140);
    this.orbit = 2.55;
  }

  startRun(opts: { seed?: number; spawn?: { x: number; z: number; yaw: number }; mission?: string; navigate?: string } = {}) {
    this.setShowroom(false);
    const careerJob = MISSIONS.find((m) => m.id === opts.mission);
    if (careerJob?.kind === "circuit") {
      const meta = careerMeta(careerJob);
      const track = getTracks().get(meta.track ?? "downtown");
      if (track) this.startRace({ track: track.id, laps: meta.laps ?? 2, slot: 0, goAt: this.clockNow() + 3600, careerEvent: careerJob.id });
      return;
    }
    this.audio.start();
    this.resetWorld();
    if (opts.navigate) this.director.navigate(opts.navigate);
    this.setCar();
    const slot = this.crew?.online ? this.crew.slot : 0;
    let sx = [-1.75, 1.75, -5.25, 5.25][slot % 4], sz = -38 - Math.floor(slot / 4) * 8, syaw = 0;
    const job = MISSIONS.find((m) => m.id === opts.mission);
    if (job) opts = { ...opts, spawn: this.director.spot(job.id).start };
    if (opts.spawn) ({ x: sx, z: sz, yaw: syaw } = opts.spawn);
    if (job) {
      // grid slot in the right-hand lane
      sx -= Math.cos(syaw) * 1.75;
      sz += Math.sin(syaw) * 1.75;
    }
    this.police.skill = clamp((this.progress.level - 1) / 10, 0, 1);
    this.player.reset(sx, sz, syaw);
    this.player.y = this.city.ground(sx, sz).y;
    this.traffic.resetAll(this.player.x, this.player.z);
    this.clearAround(sx + Math.sin(syaw) * 18, sz + Math.cos(syaw) * 18, 52);
    this.refreshWorld();
    this.convoyT = 0;
    this.phase = "countdown";
    this.countdown = 3.6;
    this.lastCount = 0;
    this.camYaw = syaw;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
    const mode = this.settings.mode;
    if (mode === "pursuit" && !opts.spawn) {
      this.police.activate(this.police.cops[0], -1.9, -60, 0, true);
      this.police.activate(this.police.cops[1], -5.3, -71, 0, true);
    } else {
      const t = { x: this.player.x, z: this.player.z, vx: 0, vz: 0, yaw: 0, speed: 0 };
      this.police.spawn(t, false, 80, 160);
      this.police.spawn(t, false, 80, 190);
    }
    if (job) this.director.begin(job, this.settings.difficulty);
    if (mode === "checkpoint") this.makeRoute(opts.seed ?? Math.floor(Math.random() * 1e9));
    for (const p of this.pickups) this.placePickup(p, 40);
  }

  private makeRoute(seed: number) {
    const rnd = rng(seed);
    let pi = 5, pj = 5;
    this.checkpoints = [];
    for (let k = 0; k < 8; k++) {
      let i = 0, j = 0;
      for (let tries = 0; tries < 60; tries++) {
        i = 1 + Math.floor(rnd() * 9);
        j = 1 + Math.floor(rnd() * 9);
        const d = Math.abs(i - pi) + Math.abs(j - pj);
        if (d >= 3 && d <= 5 && (k > 0 || j > 5)) break;
      }
      this.checkpoints.push({ x: lineAt(i), z: lineAt(j) });
      pi = i;
      pj = j;
    }
    this.cpTime = 45;
  }

  private finish(result: RunResult) {
    this.phase = "over";
    this.timeScale = 1;
    this.slowT = 0;
    this.photo = false;
    this.keys.clear();
    this.marker.visible = this.arrow.visible = false;
    // Police bounties are paid only by completeEscape() -> onEvaded(). Finishing or
    // timing out a run with an active pursuit must not manufacture an escape reward.
    const stats = this.buildStats(result);
    this.commit(stats);
    this.onResult?.(stats);
  }

  private buildStats(result: RunResult): RunStats {
    const r = this.run;
    return {
      result, levelUp: null, score: Math.round(r.score), cash: Math.round(r.cash), rep: 0, time: r.time, distance: Math.round(r.distance),
      takedowns: r.takedowns, nearMisses: r.nearMisses, maxSpeed: Math.round(r.maxSpeed), bounty: Math.round(r.banked),
      drift: Math.round(r.drift), smashed: r.smashed, escapes: r.escapes, topStars: r.topStars,
      bonusXp: Math.round(r.bonusXp), bonusReputation: Math.round(r.bonusReputation), position: r.position, mission: this.director.result,
      race: this.director.result?.race,
    };
  }

  private commit(stats: RunStats) {
    if (this.run.committed) return;
    this.run.committed = true;
    // A rejected circuit result is shown to the player but is not a saved run.
    // In particular, multiplayer RaceSession rows cannot create career history
    // or bank value through the generic mission commit path.
    if (stats.mission?.recorded === false) {
      stats.cash = 0;
      stats.rep = 0;
      stats.bonusXp = 0;
      stats.bonusReputation = 0;
      return;
    }
    this.endZone();
    const res = this.progress.commitRun(stats);
    syncCareerProgress(this.progress);
    stats.rep = res.xp;
    stats.levelUp = res.levelUp;
    if (stats.result === "finished" && this.settings.mode === "checkpoint") {
      this.progress.record("beacon", stats.score);
      this.progress.stat("beacons", 1);
    }
    if (this.crew?.online && this.crew.players.length > 1) this.progress.stat("crewRuns", 1);
  }

  /** Called when the player leaves a run early, so cash and XP already earned are never lost. */
  bankRun(): RunStats | null {
    if (this.run.committed || !["playing", "countdown", "arrest", "wreck"].includes(this.phase)) return null;
    const stats = this.buildStats("finished");
    this.commit(stats);
    return stats;
  }

  // ------------------------------------------------------------------ events
  /** The new ambience and opportunity layer is intentionally solo free-roam only. */
  private localFreeRoam() {
    return this.settings.mode === "freeroam" && !this.race && !this.crew?.online;
  }

  private noteActivity(amount: number) {
    if (!this.localFreeRoam()) return;
    this.worldActivity = clamp(this.worldActivity + amount, 0, 100);
    const district = districtAt(this.player.x, this.player.z);
    this.director.noteActivity(amount, district);
    if (amount >= 3) {
      this.people.alert(this.player.x, this.player.z, 28 + amount * 2);
      this.traffic.react(this.player.x, this.player.z, 35 + amount);
    }
  }

  private popup(title: string, sub = "", tone: Tone = "white", big = false) {
    this.popups = this.popups.filter((p) => p.title !== title);
    this.popups.push({ id: this.nextId++, title, sub, tone, big, born: performance.now() });
    if (this.popups.length > 3) this.popups.shift();
  }
  private say(who: string, text: string) {
    if (this.phase === "menu") return;
    this.radio = { id: this.nextId++, who, text, born: performance.now() };
    this.audio.radio();
  }
  private award(score: number, cash: number, useMult = true) {
    this.run.score += Math.round(score * (useMult ? this.comboMult() : 1));
    this.run.cash += Math.round(cash);
  }
  private comboMult() {
    return 1 + Math.min(1.5, this.combo * 0.25);
  }
  private bumpCombo(add: number, label = "") {
    this.combo = Math.min(6, this.combo + add);
    this.comboT = 6.5;
    if (this.combo >= 3 && label) this.popup(`COMBO ×${this.comboMult().toFixed(2).replace(/0$/, "")}`, label, "gold");
  }
  private onTakedown(x: number, z: number) {
    this.noteActivity(18);
    this.run.takedowns++;
    this.progress.stat("takedowns", 1);
    this.award(1500, 1200);
    this.police.bounty += 2000;
    this.bumpCombo(2);
    this.popup("TAKEDOWN", "+1500  •  unit disabled", "gold", true);
    this.audio.takedown();
    if (this.phase === "playing" && Math.hypot(x - this.player.x, z - this.player.z) < 32) {
      this.slowT = 1.2;
      this.timeScale = 0.32;
      this.takedownCam = { x, z, t: 1.1 };
    }
  }
  private onHeat(stars: number) {
    this.noteActivity(3 + stars);
    const subs = ["", "police are onto you", "more units joining", "roadblocks authorized", "helicopter and spike strips", "every unit in Calder Bay"];
    this.popup(`HEAT LEVEL ${stars}`, subs[stars], "red", true);
    this.audio.heatUp(stars);
    const lines = ["", "", `Requesting backup near ${this.city.streetName(this.player.x, this.player.z)}.`, "Roadblocks authorized. Cut them off!", "Air support is up. Deploy the spikes.", "All available units, do whatever it takes."];
    if (lines[stars]) this.say("DISPATCH", lines[stars]);
  }
  private onEvaded(bounty: number) {
    this.noteActivity(8);
    this.run.escapes++;
    const claim = this.progress.claimPoliceEscape(bounty);
    this.run.bonusXp += claim.xp;
    this.run.bonusReputation += claim.reputation;
    this.run.banked += claim.cash;
    this.award(claim.cash * 1.5 + (claim.first ? 1000 : 0), claim.cash);
    this.popup("ESCAPED", claim.first ? `$${claim.cash.toLocaleString()} bounty banked` : "Escape recorded • today's bounty already claimed", "green", true);
    this.audio.evaded();
    this.bumpCombo(2, "heat bonus");
    this.progress.stat("escapes", 1);
    if (this.pursuitPeak >= 4) {
      this.progress.stat("escapesHot", 1);
      if (claim.first) {
        const extra = 600 * this.pursuitPeak;
        this.award(extra, extra);
        this.reward("HOT ESCAPE", `Heat ${this.pursuitPeak} shaken off  •  +$${extra.toLocaleString()}`);
      }
    }
    this.pursuitPeak = 0;
  }

  // ------------------------------------------------------------------ rewards and notifications
  private notify(n: Notice) {
    this.toasts.push({ id: this.nextId++, kind: n.kind, title: n.title, sub: n.sub, born: performance.now() });
    if (this.toasts.length > 3) this.toasts.shift();
    if (n.kind === "reward") this.audio.pickup();
    else this.audio.evaded();
  }
  reward(title: string, sub: string) {
    this.notify({ kind: "reward", title, sub });
  }
  getToasts() {
    const now = performance.now();
    this.toasts = this.toasts.filter((t) => now - t.born < 5200);
    return this.toasts;
  }
  uiClick() {
    this.audio.ui();
  }
  challenges() {
    return challengeList((x, z) => this.city.streetName(x, z), this.city.ramps).map((c) => {
      if (!c.spawn) return c;
      const road = this.city.net.nearest(c.spawn.x, c.spawn.z, 80);
      if (!road || road.d < 2.5) return c;
      const yaw = Math.cos(road.yaw - c.spawn.yaw) >= 0 ? road.yaw : road.yaw + Math.PI;
      return { ...c, spawn: { x: road.x - Math.cos(yaw) * 1.75, z: road.z + Math.sin(yaw) * 1.75, yaw } };
    });
  }
  discoveryList() {
    return this.city.discoveries.map((d) => ({ id: d.id, name: d.name, found: this.progress.data.found.includes(d.id) }));
  }

  private damage(amount: number, x: number, z: number, impact: number) {
    if (amount <= 0.3) return;
    const d = this.settings.difficulty;
    const mult = d === "rookie" ? 0.55 : d === "legend" ? 1.15 : 0.82;
    this.player.health = Math.max(0, this.player.health - amount * mult);
    this.camShake = Math.min(1.2, this.camShake + impact * 0.028);
    this.dmgFlash = Math.min(0.9, this.dmgFlash + amount * 0.035);
    this.audio.crash(impact / 34);
    this.particles.burst("spark", x, this.player.y + 0.7, z, Math.min(22, Math.round(impact)), 11);
    if (impact > 16) this.particles.burst("debris", x, this.player.y + 0.8, z, 12, 9);
  }

  // ------------------------------------------------------------------ simulation
  private update(raw: number) {
    if (this.fakeNow !== null) this.fakeNow += raw * 1000;
    if (this.showroomActive) {
      this.time += raw;
      this.updateShowroom(raw);
      return;
    }
    if (this.slowT > 0) {
      this.slowT -= raw;
      if (this.slowT <= 0) this.timeScale = 1;
    }
    if (this.takedownCam && (this.takedownCam.t -= raw) <= 0) this.takedownCam = null;
    const dt = raw * this.timeScale;
    this.time += dt;
    this.dmgFlash = Math.max(0, this.dmgFlash - raw * 1.5);
    this.camShake = Math.max(0, this.camShake - raw * 1.8);

    if (this.phase === "playing") this.updatePlaying(dt);
    else {
      this.player.update(dt, NO_INPUT, this.city, this.atmos.wet, false);
      if (this.phase === "countdown") this.updateCountdown(raw);
      else if (this.phase === "arrest" || this.phase === "wreck") this.updateEnding(dt, raw);
      else {
        const t = { x: this.player.x, z: this.player.z, vx: 0, vz: 0, yaw: this.player.yaw, speed: 0 };
        this.police.update(dt, this.time, t, this.traffic, false);
      }
    }
    this.updateWorld(dt);
    this.updateCrew(dt);
    this.updateCamera(raw);
  }

  private updateCrew(dt: number) {
    const net = this.crew;
    const online = !!net && net.online;
    this.remotes.update(dt, net, online && this.phase !== "menu", this.camera);
    if (!net || !online) return;
    const p = this.player;
    if (this.phase === "menu") {
      this.lobbyT -= dt;
      if (this.lobbyT > 0) return;
      this.lobbyT = 0.7;
    }
    const cops: number[] = [];
    if (this.police.stars > 0) {
      const live = this.police.cops.filter((c) => c.active && !c.down && c.chasing);
      live.sort((a, b) => Math.hypot(a.x - p.x, a.z - p.z) - Math.hypot(b.x - p.x, b.z - p.z));
      for (const c of live.slice(0, 5)) cops.push(Math.round(c.x * 10) / 10, Math.round(c.z * 10) / 10, Math.round(c.yaw * 100) / 100);
    }
    const s: Omit<NetState, "t"> = {
      x: p.x, y: p.y, z: p.z, yaw: p.yaw, vx: p.vx, vz: p.vz, st: p.steer, nitro: p.nitroOn,
      score: Math.round(this.run.score), stars: this.police.stars, hp: Math.round(p.health),
      heat: this.police.heat, pursuit: this.police.pursuit, pursuitProgress: this.police.pursuitProgress,
      ph: this.phase === "menu" ? "lobby" : this.phase, cp: this.cpIndex, cops,
    };
    net.sendState(s);
  }

  private updateCountdown(raw: number) {
    if (this.race) {
      // the race starts at a moment agreed by every device, not after a local timer
      const left = (this.race.goAt - this.clockNow()) / 1000;
      this.countdown = Math.min(3.6, Math.max(0, left));
      if (left <= 0) {
        this.phase = "playing";
        this.race.go = 1;
        this.lastCount = -1;
        this.audio.beep(true);
        return;
      }
      const n = left > 3 ? 0 : Math.max(1, Math.ceil(left));
      if (n !== this.lastCount) {
        this.lastCount = n;
        if (n > 0) this.audio.beep(false);
      }
      return;
    }
    this.countdown -= raw;
    const n = this.countdown > 0.6 ? Math.ceil(this.countdown - 0.6) : -1;
    if (n !== this.lastCount) {
      this.lastCount = n;
      this.audio.beep(n < 0);
    }
    this.police.sirenOnly(raw, this.time);
    if (this.countdown <= 0) {
      this.phase = "playing";
      const mode = this.settings.mode;
      const worldStarted = !!this.director.event && !this.director.mission;
      if (worldStarted) this.director.goWorld();
      else if (mode === "pursuit") {
        this.police.addHeat(30);
        this.popup("GET AWAY", "lose the police to bank your bounty", "gold");
        try {
          if (!localStorage.getItem("fc-hint")) {
            localStorage.setItem("fc-hint", "1");
            setTimeout(() => this.popup("WASD DRIVE • SHIFT NITRO • SPACE DRIFT", "ESC pauses • C camera • H horn", "white"), 2400);
          }
        } catch {}
      } else if (mode === "checkpoint") this.popup("CHECKPOINT RUSH", "reach all 8 beacons", "cyan");
      else if (mode === "mission") this.director.go();
      else this.popup("FREE ROAM", "explore — or start some trouble", "white");
    }
  }

  private updatePlaying(dt: number) {
    const p = this.player;
    const input = this.race?.playerFinished ? { ...NO_INPUT, brake: true } : this.input();
    const wasNitro = p.nitroOn;
    const ev = p.update(dt, input, this.city, this.atmos.wet, true);
    if (p.nitroOn && !wasNitro) this.audio.nitro();
    const speed = p.speed, kmh = speed * 3.6;
    const r = this.run;
    r.time += dt;
    r.distance += speed * dt;
    r.maxSpeed = Math.max(r.maxSpeed, kmh);
    r.topStars = Math.max(r.topStars, this.police.stars);
    if (this.race) {
      this.updateRace(dt, ev, input);
      return;
    }
    if (this.comboT > 0) {
      this.comboT -= dt;
      if (this.comboT <= 0) this.combo = 0;
    }
    if (this.police.pursuit === "none" && p.health > 0 && p.health < 60) p.health = Math.min(60, p.health + 1.6 * dt);

    if (ev.impact > 6.5) this.damage((ev.impact - 5.5) * 0.7, ev.ix, ev.iz, ev.impact);
    if (ev.landed > 0.4) {
      const pts = Math.round(ev.landed * 600);
      this.award(pts, pts / 2);
      const dist = this.jump.on ? Math.hypot(p.x - this.jump.x, p.z - this.jump.z) : 0;
      this.popup("BIG AIR", `${ev.landed.toFixed(1)}s${dist > 8 ? `  •  ${Math.round(dist)} m` : ""}  •  +${pts}`, "cyan", ev.landed > 1);
      if (dist > 12) this.jumpResult(dist);
      this.bumpCombo(1);
      this.camShake = 0.7;
      this.audio.land();
      this.particles.burst("dust", p.x, p.y + 0.3, p.z, 14, 6);
    }

    this.smashProps();
    this.vehicleCollisions();
    const mates = this.crew?.online ? this.remotes.nearCount(p.x, p.z, 42) : 0;
    if (mates > 0 && speed > 20) {
      this.convoyT += dt;
      if (this.convoyT > 6) {
        this.convoyT = 0;
        const pts = 350 * mates;
        this.award(pts, pts / 2);
        this.popup("CONVOY BONUS", `+${pts}  •  ${mates + 1} in formation`, "cyan");
        this.bumpCombo(1);
      }
    } else this.convoyT = Math.max(0, this.convoyT - dt * 0.5);
    this.police.update(dt, this.time, { x: p.x, z: p.z, vx: p.vx, vz: p.vz, yaw: p.yaw, speed }, this.traffic, true);
    if (this.police.spikeCheck(p.x, p.z)) {
      p.tires = 7;
      this.damage(8, p.x, p.z, 12);
      this.popup("SPIKE STRIP", "tyres shredded — hang on", "red", true);
      this.say("UNIT 12", "Spikes connected! Suspect is slowing down.");
    }
    this.driveEffects(dt, input);
    this.updateActivities(dt, ev.impact);

    if (p.drifting) {
      this.driftCombo += speed * dt * 2.4;
      r.drift += speed * dt;
    } else if (this.driftCombo > 0) {
      if (this.driftCombo > 45) {
        const pts = Math.round(this.driftCombo);
        this.award(pts, pts / 6);
        this.noteActivity(2);
        this.popup("DRIFT", `+${pts}`, "cyan");
        if (this.police.stars > 0) this.police.addHeat(1.2);
        this.bumpCombo(1);
      }
      this.driftCombo = 0;
    }

    this.repairCd -= dt;
    for (const spot of this.city.repairSpots) {
      if (this.repairCd > 0 || Math.hypot(p.x - spot.x, p.z - spot.z) > 4.4) continue;
      this.repairCd = 18;
      p.health = p.nitro = 100;
      p.tires = 0;
      p.repaint(PAINTS[Math.floor(Math.random() * PAINTS.length)]);
      this.police.addHeat(-16);
      if (this.police.pursuit === "cooldown" || this.police.pursuit === "searching") this.police.assistEscape(0.55);
      this.popup("REPAIRED & RESPRAYED", "fresh paint, cooler heat", "green", true);
      this.particles.burst("water", p.x, 3, p.z, 40, 5);
      this.audio.pickup();
    }

    this.updatePickups();
    for (const c of this.speedCams) {
      c.cd -= dt;
      const along = 3 + speed * dt;
      if (c.cd > 0 || kmh < 130 || Math.hypot(p.x - c.x, p.z - c.z) > 8 + along) continue;
      const horizontal = TRAPS.find((t) => t.id === c.id)!.axis === "x";
      if (Math.abs(horizontal ? p.z - c.z : p.x - c.x) > 8 || Math.abs(horizontal ? p.x - c.x : p.z - c.z) > along) continue;
      c.cd = 14;
      const bonus = Math.round(kmh * 5);
      this.award(bonus, bonus);
      this.police.addHeat(7);
      this.bumpCombo(1);
      this.dmgFlash = 0;
      const prevBest = this.progress.best(`trap:${c.id}`);
      const isBest = this.progress.record(`trap:${c.id}`, Math.round(kmh));
      this.progress.stat("speedCams", 1);
      this.director.speedTrap(c.id, kmh);
      this.noteActivity(6);
      this.popup("SPEED TRAP", `${Math.round(kmh)} km/h${isBest ? "  •  NEW BEST" : ""}  •  +${bonus}`, isBest ? "gold" : "white", isBest);
      const tier = medalFor(kmh, TRAP_TIERS);
      if (tier > medalFor(prevBest, TRAP_TIERS)) {
        const cash = [0, 400, 900, 1800][tier];
        this.award(cash, cash);
        this.reward(`${MEDAL_NAME[tier].toUpperCase()} SPEED TRAP`, `${Math.round(kmh)} km/h  •  +$${cash}`);
        if (tier === 3) this.progress.stat("trapGold", 1);
      }
      this.say("DISPATCH", `Camera just clocked ${Math.round(kmh)} on ${this.city.streetName(p.x, p.z)}.`);
    }

    if (this.settings.mode === "checkpoint" && this.cpIndex < this.checkpoints.length) {
      this.cpTime -= dt;
      const c = this.checkpoints[this.cpIndex];
      if (this.nav.arrived(p.x, p.y, p.z, c)) {
        this.cpIndex++;
        this.award(1000, 750);
        p.nitro = 100;
        this.police.addHeat(9);
        this.audio.pickup();
        this.bumpCombo(1);
        if (this.cpIndex >= this.checkpoints.length) {
          this.award(this.cpTime * 100, this.cpTime * 50);
          this.finish("finished");
          return;
        }
        const n = this.checkpoints[this.cpIndex];
        const bonus = Math.round(7 + (Math.abs(n.x - c.x) + Math.abs(n.z - c.z)) / 24);
        this.cpTime += bonus;
        this.popup(`CHECKPOINT ${this.cpIndex}/${this.checkpoints.length}`, `+${bonus}s`, "cyan", true);
      }
      if (this.cpTime <= 0) {
        this.finish("timeout");
        return;
      }
    }

    const cornered = this.police.cops.some((c) => c.active && !c.down && c.chasing && Math.hypot(c.x - p.x, c.z - p.z) < 9.5);
    if (this.police.stars > 0 && speed < 3.2 && cornered) this.bustT += dt;
    else this.bustT = Math.max(0, this.bustT - dt * 1.6);

    if (p.health <= 0) this.startWreck();
    else if (this.bustT > 2.8) this.startArrest();
  }

  // ------------------------------------------------------------------ track racing
  /** Puts this car on the grid of a circuit. `goAt` is the shared start moment on this device's clock. */
  startRace(o: { track: string; laps: number; slot: number; goAt: number; careerEvent?: string; championship?: { id: string; round: number } }): boolean {
    this.setShowroom(false);
    const track = getTracks().get(o.track);
    if (!track) return false;
    // Career circuits and championship rounds are solo-only. Multiplayer uses
    // RaceSession's host-refereed result path and must never feed this referee.
    if (this.crew?.online && (o.careerEvent || o.championship)) return false;
    const careerEvent = o.careerEvent ? MISSIONS.find((m) => m.id === o.careerEvent) ?? null : null;
    this.audio.start();
    this.resetWorld();
    this.setCar();
    // a closed circuit: no traffic, no police, no free-roam activities
    this.police.enabled = false;
    this.traffic.enabled = false;
    for (const c of this.traffic.cars) {
      c.active = false;
      c.model.root.visible = false;
    }
    for (const part of this.parts) part.mesh.visible = false;
    this.zoneMeshes.forEach((m) => (m.visible = false));
    const side = buildTrackside(track, this.city);
    this.scene.add(side.group);
    this.city.colliders.setDynamic(side.colliders);
    side.setTarget(1);
    const g = track.grid(Math.max(0, o.slot));
    this.player.reset(g.x, g.z, g.yaw);
    this.player.y = this.city.ground(g.x, g.z).y;
    this.camYaw = g.yaw;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
    // outline for the track map, scaled into a 100-unit box
    const pts = track.outline(10);
    const xs = pts.map((q) => q[0]), zs = pts.map((q) => q[1]);
    const ox = Math.min(...xs), oz = Math.min(...zs), w = Math.max(...xs) - ox, h = Math.max(...zs) - oz;
    const k = 100 / Math.max(w, h);
    const d = pts.map((q, i) => `${i ? "L" : "M"}${((q[0] - ox) * k).toFixed(1)} ${((q[1] - oz) * k).toFixed(1)}`).join("") + "Z";
    this.race = {
      track, laps: o.laps, goAt: o.goAt, tracker: new Tracker(track, g.s, o.laps), side, go: 0, wrongT: 0, finished: false, gate: 1, resetCd: 0,
      map: { d, ox, oz, k, w: w * k, h: h * k }, careerEvent, careerDoneAt: 0, championship: o.championship ?? null,
      playerFinished: false, playerFinish: 0, finishDeadline: 0, finalized: false,
      lapSeen: 0, overtakesSeen: 0,
    };
    if (careerEvent) this.director.beginCircuit(careerEvent, track, g, o.laps, this.settings.raceDifficulty ?? "normal", o.championship ?? null);
    this.sky.phase = this.sky.probed = track.def.phase;
    this.sky.weather = "clear";
    this.sky.rain = this.sky.mist = 0;
    this.pushSky(true);
    this.phase = "countdown";
    this.countdown = 3.6;
    this.lastCount = 0;
    this.popup(track.def.name.toUpperCase(), `${o.laps} laps  •  get ready`, "gold", true);
    return true;
  }

  /** Start the next validated round of a saved championship, or resume its grid. */
  startChampionshipRound(id: string, round?: number): boolean {
    if (this.crew?.online) return false;
    // A result screen can retry immediately; tear down its finished scene first.
    // An active race can never be replaced by a championship round.
    if (this.race) {
      if (this.phase !== "over" && this.phase !== "menu") return false;
      this.resetWorld();
    }
    const save = this.progress.championship(id) ?? this.progress.startChampionship(id);
    const def = championshipById(id);
    if (!save || !def || save.completed) return false;
    const index = round ?? save.nextRound;
    if (index !== save.nextRound || !def.rounds[index]) return false;
    const spec = def.rounds[index];
    const mission = MISSIONS.find((m) => m.id === spec.missionId && m.kind === "circuit");
    const track = getTracks().get(spec.track);
    if (!mission || !track) return false;
    return this.startRace({ track: track.id, laps: spec.laps, slot: 0, goAt: this.clockNow() + 3600, careerEvent: mission.id, championship: { id, round: index } });
  }

  private endRaceScene() {
    if (!this.race) return;
    this.race.side.dispose();
    this.city.colliders.setDynamic([]);
    this.race = null;
    this.police.enabled = this.traffic.enabled = true;
    this.zoneMeshes.forEach((m) => (m.visible = true));
    this.applyEnvironment();
  }

  private updateRace(dt: number, ev: DriveEvents, input: Input) {
    const p = this.player, race = this.race!;
    race.go = Math.max(0, race.go - dt);
    race.resetCd = Math.max(0, race.resetCd - dt);
    if (ev.impact > 6.5) this.damage((ev.impact - 5.5) * 0.5, ev.ix, ev.iz, ev.impact);
    if (ev.landed > 0.4) {
      this.camShake = 0.6;
      this.audio.land();
    }
    this.smashProps();
    this.vehicleCollisions();
    this.driveEffects(dt, input);
    // our own copy of the lap tracker drives the gates, wrong-way warning and reset point;
    // lap counts and results always come from the host
    race.tracker.update(p.x, p.z, this.clockNow() - race.goAt);
    if (race.careerEvent && race.tracker.lap > race.lapSeen) {
      race.lapSeen = race.tracker.lap;
      this.audio.lap(race.tracker.lap >= race.laps);
    }
    if (race.careerEvent) {
      const next = (race.tracker.checkpoint + 1) % race.track.checkpoints.length;
      if (next !== race.gate) {
        race.gate = next;
        race.side.setTarget(next);
        this.audio.ui();
      }
      if (p.health <= 0 && !race.playerFinished) {
        race.resetCd = 0;
        this.raceReset();
        this.popup("CAR REPAIRED", "back on the track", "white");
      }
      const here = race.track.at(race.tracker.cur);
      const against = p.speed > 4 && Math.cos(here.yaw - Math.atan2(p.vx, p.vz)) < -0.3;
      race.wrongT = against ? race.wrongT + dt : 0;
      const total = race.laps * race.track.len;
      const playerRemaining = Math.max(0, total - race.tracker.best);
      if (race.tracker.finish && !race.playerFinished) {
        race.playerFinished = true;
        race.playerFinish = race.tracker.finish;
        race.finishDeadline = this.clockNow() + 12000;
        if (race.tracker.bestLap) this.progress.record(`lap:${race.track.id}`, race.tracker.bestLap, false);
        // The validated lap transition above plays the final-lap/finish cue.
        this.popup("FINISH", "waiting for the field", "gold", true);
      }
      const raceTimeMs = Math.max(0, this.clockNow() - race.goAt);
      this.director.updateRivals(dt, playerRemaining, raceTimeMs, race.playerFinished, race.playerFinish);
      if (this.director.overtakes > race.overtakesSeen) {
        race.overtakesSeen = this.director.overtakes;
        this.audio.ui();
      }
      const position = this.director.position;
      this.run.position = position;
      const fieldDone = this.director.rivals.every((r) => (r.done && !r.retired) || r.retired);
      if (race.playerFinished) {
        if (fieldDone || this.clockNow() >= race.finishDeadline) this.finalizeSoloRace(raceTimeMs);
      } else if (this.director.rivals.length && fieldDone) {
        if (!race.careerDoneAt) race.careerDoneAt = this.clockNow();
        else if (this.clockNow() - race.careerDoneAt > 15000) this.finalizeSoloRace(raceTimeMs);
      }
      return;
    }
    const here = race.track.at(race.tracker.cur);
    const against = p.speed > 4 && Math.cos(here.yaw - Math.atan2(p.vx, p.vz)) < -0.3;
    race.wrongT = against ? race.wrongT + dt : 0;
    const next = (race.tracker.checkpoint + 1) % race.track.checkpoints.length;
    if (next !== race.gate) {
      race.gate = next;
      race.side.setTarget(next);
      this.audio.ui();
    }
    if (p.health <= 0) {
      race.resetCd = 0;
      this.raceReset();
      this.popup("CAR REPAIRED", "back on the track", "white");
    }
    const me = this.session?.mine();
    if (me && me.status !== "racing" && !race.finished) this.finishRace(me);
  }

  private soloRaceSummary(finalTimeMs: number): RaceSummary {
    const race = this.race!;
    const finalTime = Math.max(1, Math.round(finalTimeMs));
    const total = race.laps * race.track.len;
    type Row = {
      id: string; name: string; status: "finished" | "dnf"; retired: boolean; finish: number; remaining: number;
      bestLap: number; lastLap: number;
    };
    const rows: Row[] = [{
      id: "player", name: this.progress.data.name, status: race.playerFinished ? "finished" : "dnf", retired: false,
      finish: race.playerFinished ? race.playerFinish || finalTime : finalTime,
      remaining: Math.max(0, total - race.tracker.best), bestLap: race.tracker.bestLap / 1000, lastLap: race.tracker.lastLap / 1000,
    }, ...this.director.rivals.map((r): Row => ({
      id: r.id, name: r.name, status: r.done && !r.retired ? "finished" : "dnf", retired: r.retired, finish: r.done && !r.retired ? r.finishAt || finalTime : finalTime,
      remaining: r.remaining, bestLap: r.bestLap / 1000, lastLap: r.lastLap / 1000,
    }))];
    rows.sort((a, b) => {
      if (a.status === "finished" && b.status === "finished") return a.finish - b.finish;
      if (a.status === "finished") return -1;
      if (b.status === "finished") return 1;
      if (a.retired !== b.retired) return a.retired ? 1 : -1;
      return a.remaining - b.remaining || a.name.localeCompare(b.name);
    });
    const leaderFinish = rows[0]?.status === "finished" ? rows[0].finish : 0;
    const resultRows = rows.map((row, index) => ({
      id: row.id, name: row.name, position: index + 1,
      time: row.status === "finished" ? row.finish / 1000 : finalTime / 1000,
      gap: row.status === "finished" && leaderFinish ? Math.max(0, (row.finish - leaderFinish) / 1000) : 0,
      bestLap: row.bestLap, lastLap: row.lastLap, status: row.status,
    }));
    const player = resultRows.find((row) => row.id === "player")!;
    return normalizeCircuitSummary({ position: player.position, field: resultRows.length, bestLap: player.bestLap, lastLap: player.lastLap, overtakes: this.director.overtakes, rows: resultRows });
  }

  private finalizeSoloRace(finalTimeMs: number) {
    const race = this.race;
    // This referee is exclusively for a local career circuit. If a crew joins
    // mid-race, do not let its RaceSession result enter championship progress.
    if (!race?.careerEvent || race.finalized || this.crew?.online) return;
    race.finalized = race.finished = true;
    const summary = this.soloRaceSummary(finalTimeMs);
    this.run.position = summary.position;
    const player = summary.rows.find((row) => row.id === "player")!;
    this.director.finishCircuit(summary.position, player.time, summary);
    if (race.championship && this.director.championshipSummary?.completed && !this.director.championshipSummary.rewardClaimed) {
      this.audio.championship();
    }
  }

  /** Back onto the circuit at the last valid position (R key, or after wrecking the car). */
  private raceReset() {
    const race = this.race, p = this.player;
    if (!race || race.resetCd > 0 || this.phase !== "playing") return;
    race.resetCd = 3;
    const q = race.track.at(race.tracker.cur);
    const nitro = p.nitro;
    p.reset(q.x, q.z, q.yaw);
    p.y = q.y;
    p.nitro = nitro;
    this.camYaw = q.yaw;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
  }

  private finishRace(me: Standing) {
    const race = this.race!;
    race.finished = true;
    const pos = me.status === "finished" ? me.pos : 0;
    const field = this.session?.info?.grid.length ?? 1;
    this.run.position = pos || field;
    const prize = pos ? [3000, 2000, 1400, 1000, 800][pos - 1] ?? 600 : 200;
    this.run.cash += prize;
    this.run.score += prize * 2;
    this.progress.stat("races", 1);
    if (pos === 1 && field > 1) this.progress.stat("raceWins", 1);
    if (me.best) this.progress.record(`lap:${race.track.id}`, me.best, false);
    this.audio.evaded();
    this.finish("race");
  }

  private raceHud(): RaceHud | null {
    const race = this.race, ses = this.session, net = this.crew;
    if (!race) return null;
    const p = this.player;
    const dot = (x: number, z: number): [number, number] => [(x - race.map.ox) * race.map.k, (z - race.map.oz) * race.map.k];
    const gate = race.track.at(race.track.checkpoints[race.gate]);
    if (race.careerEvent) {
      const total = race.laps * race.track.len;
      const playerRemaining = Math.max(0, total - race.tracker.best);
      const playerProgress = Math.max(0, Math.min(1, 1 - playerRemaining / total));
      type Row = { id: string; name: string; color: string; me: boolean; lap: number; prog: number; status: string; fin: number; best: number; last: number; x: number; z: number };
      const rows: Row[] = [{
        id: "career-player", name: this.progress.data.name, color: "#f0a400", me: true, lap: Math.min(race.laps, race.tracker.lap + 1), prog: playerProgress,
        status: race.playerFinished ? "finished" : "racing", fin: race.playerFinish || race.tracker.finish, best: race.tracker.bestLap, last: race.tracker.lastLap, x: p.x, z: p.z,
      }, ...this.director.rivals.map((r): Row => ({
        id: r.id, name: r.name, color: `#${(rivalProfile(r.id)?.color ?? 0xff4f81).toString(16).padStart(6, "0")}`, me: false,
        lap: Math.min(race.laps, r.lap), prog: Math.max(0, Math.min(1, 1 - r.remaining / total)), status: r.done ? "finished" : r.retired ? "dnf" : "racing", fin: r.finishAt, best: r.bestLap, last: r.lastLap, x: r.x, z: r.z,
      }))];
      const rank = (row: Row) => row.status === "finished" ? 0 : row.status === "racing" ? 1 : 2;
      rows.sort((a, b) => rank(a) - rank(b) || (rank(a) === 0 ? a.fin - b.fin : b.prog - a.prog));
      const me = rows.find((r) => r.me)!, leader = rows[0];
      return {
        track: race.track.def.name, pos: rows.indexOf(me) + 1, of: rows.length, lap: me.lap, laps: race.laps,
        time: me.fin || (this.phase === "countdown" ? 0 : Math.max(0, this.clockNow() - race.goAt)), best: me.best, last: me.last,
        wrongWay: race.wrongT > 0.8, offTrack: race.tracker.off, finished: race.finished, ends: 0,
        board: rows.map((r) => ({ id: r.id, name: r.name, color: r.color, me: r.me, lap: r.lap, status: r.status,
          gap: r.status === "finished" ? raceTime(r.fin) : r === leader ? "LEADER" : `+${Math.max(0, Math.round((leader.prog - r.prog) * total))} m` })),
        map: race.map.d, mapW: race.map.w, mapH: race.map.h,
        dots: rows.map((r) => { const [x, y] = dot(r.x, r.z); return { x, y, color: r.color, me: r.me }; }), gate: dot(gate.x, gate.z),
        difficulty: this.settings.raceDifficulty ?? "normal", assist: this.director.assist, overtakes: this.director.overtakes, battle: this.director.battle,
        startNote: race.playerFinished ? "FINISH • field completing" : undefined,
      };
    }
    if (!ses?.info || !net) return null;
    const st = ses.standings, me = ses.mine(), leader = st[0];
    const dots: RaceHud["dots"] = [];
    for (const r of st) {
      if (r.status === "left" || r.status === "dnf") continue;
      const mine = r.id === net.myId;
      const v = mine ? p : net.view(r.id);
      if (!v) continue;
      const [x, y] = dot(v.x, v.z);
      dots.push({ x, y, color: SLOT_COLORS[r.slot % SLOT_COLORS.length], me: mine });
    }
    return {
      track: race.track.def.name, pos: me?.pos ?? 1, of: st.length,
      lap: Math.min(race.laps, Math.max(me?.lap ?? 0, race.tracker.lap) + 1), laps: race.laps,
      time: me?.fin || (this.phase === "countdown" ? 0 : Math.max(0, this.clockNow() - race.goAt)),
      best: me?.best ?? 0, last: me?.last ?? 0,
      wrongWay: race.wrongT > 0.8, offTrack: race.tracker.off, finished: race.finished,
      ends: ses.deadline && !race.finished ? Math.max(0, Math.ceil((ses.deadline - ses.clock()) / 1000)) : 0,
      board: st.map((r) => ({
        id: r.id, name: r.name, color: SLOT_COLORS[r.slot % SLOT_COLORS.length], me: r.id === net.myId, lap: Math.min(race.laps, r.lap + 1), status: r.status,
        gap: r.status === "finished" ? raceTime(r.fin) : r.status === "left" ? "LEFT" : r.status === "dnf" ? "DNF" : r === leader ? "LEADER" : `+${Math.max(0, Math.round(leader.prog - r.prog))} m`,
      })),
      map: race.map.d, mapW: race.map.w, mapH: race.map.h, dots, gate: dot(gate.x, gate.z),
    };
  }

  private fakeNow: number | null = null;
  /** Race timing normally follows the real clock; tests can switch it to simulated time. */
  private clockNow() {
    return this.fakeNow ?? performance.now();
  }
  debugClock(on: boolean) {
    this.fakeNow = on ? performance.now() : null;
  }

  /** Test hook: where the race currently stands for this car. */
  debugRace() {
    const r = this.race;
    return r ? { cur: r.tracker.cur, best: r.tracker.best, lap: r.tracker.lap, off: r.tracker.off, len: r.track.len, goIn: r.goAt - this.clockNow() } : null;
  }

  // ------------------------------------------------------------------ world activities
  private updateActivities(dt: number, impact: number) {
    const p = this.player, pr = this.progress;
    const kmh = p.speed * 3.6;
    if (this.police.pursuit === "none") this.pursuitPeak = 0;
    else this.pursuitPeak = Math.max(this.pursuitPeak, this.police.stars);
    if (kmh > (pr.data.stats.topSpeed ?? 0) + 4) pr.stat("topSpeed", Math.round(kmh));

    // longest single drift
    if (p.drifting) {
      this.driftRun += p.speed * dt;
      this.driftGap = 0;
      if (this.driftRun - this.driftReported > 20) {
        this.driftReported = this.driftRun;
        pr.stat("driftBest", Math.round(this.driftRun));
      }
    } else if (this.driftRun > 0 && (this.driftGap += dt) > 0.7) this.driftRun = this.driftReported = 0;

    // Drift zones are reusable activities; a career drift event enables only its named zone.
    const careerZone = this.director.mission?.kind === "drift" ? DRIFT_ZONES.find((q) => q.id === careerMeta(this.director.mission!).zone) : undefined;
    const z = careerZone && Math.hypot(p.x - careerZone.x, p.z - careerZone.z) < careerZone.r
      ? careerZone
      : this.director.mission ? undefined : DRIFT_ZONES.find((q) => Math.hypot(p.x - q.x, p.z - q.z) < q.r);
    if (z) {
      if (this.zone.id !== z.id) {
        this.endZone();
        this.zone = { id: z.id, score: 0 };
        this.zoneBest = pr.best(`drift:${z.id}`) ?? 0;
        this.popup("DRIFT ZONE", z.name, "gold");
      }
      if (impact > 8) this.zone.score = 0;
      else if (p.drifting) this.zone.score += p.speed * dt * (4 + Math.min(4, Math.abs(p.lateral) / 4));
    } else if (this.zone.id) this.endZone();

    // long jumps
    if (p.airborne && !this.jump.on) this.jump = { on: true, x: p.x, z: p.z };
    else if (!p.airborne) this.jump.on = false;

    // collectable car parts
    for (const part of this.parts) {
      if (part.got) continue;
      part.mesh.visible = Math.abs(p.x - part.x) < 150 && Math.abs(p.z - part.z) < 150;
      if (!part.mesh.visible) continue;
      part.gear.rotation.y += dt * 2.2;
      part.gear.position.y = 1.3 + Math.sin(this.time * 2.5 + part.x) * 0.15;
      if (Math.hypot(p.x - part.x, p.z - part.z) < 3.4 && p.y - part.mesh.position.y < 2.5) {
        part.got = true;
        part.mesh.visible = false;
        if (pr.collectPart(part.id)) {
          this.award(400, 400);
          this.popup("CAR PART", `${pr.data.parts.length} / ${PART_SPOTS.length} collected`, "gold");
          this.audio.pickup();
          this.bumpCombo(1);
        }
      }
    }

    // exploration: discover landmarks
    if ((this.discT -= dt) <= 0) {
      this.discT = 0.4;
      for (const d of this.city.discoveries) {
        if (Math.hypot(p.x - d.x, p.z - d.z) < d.r && pr.discover(d.id)) {
          this.award(500, 500);
          this.popup("DISCOVERED", d.name, "cyan", true);
          this.reward("LANDMARK FOUND", `${d.name}  •  +$500`);
        }
      }
    }
  }

  private endZone() {
    const id = this.zone.id, s = Math.round(this.zone.score);
    this.zone = { id: "", score: 0 };
    if (!id || s < 150) return;
    const isBest = this.progress.record(`drift:${id}`, s);
    this.progress.stat("zoneBest", s);
    this.award(s, s / 6);
    this.popup("ZONE SCORE", `${s.toLocaleString()}${isBest ? "  •  NEW BEST" : ""}`, isBest ? "gold" : "cyan", true);
    const tier = medalFor(s, ZONE_TIERS);
    if (tier > medalFor(this.zoneBest, ZONE_TIERS)) {
      const cash = [0, 500, 1200, 2500][tier];
      this.award(cash, cash);
      this.reward(`${MEDAL_NAME[tier].toUpperCase()} DRIFT ZONE`, `${s.toLocaleString()} pts  •  +$${cash}`);
    }
  }

  private jumpResult(dist: number) {
    const d = Math.round(dist), prev = this.progress.best("jump");
    const isBest = this.progress.record("jump", d);
    this.progress.stat("jumpBest", d);
    const tier = medalFor(d, JUMP_TIERS);
    if (tier > medalFor(prev, JUMP_TIERS)) {
      const cash = [0, 400, 1000, 2200][tier];
      this.award(cash, cash);
      this.reward(`${MEDAL_NAME[tier].toUpperCase()} LONG JUMP`, `${d} m  •  +$${cash}`);
    } else if (isBest) this.popup("JUMP RECORD", `${d} m`, "gold", true);
  }

  private activityHud(): ActivityHud | null {
    const pr = this.progress, p = this.player;
    if (this.zone.id) {
      const z = DRIFT_ZONES.find((q) => q.id === this.zone.id)!;
      return { title: z.name.toUpperCase(), value: Math.round(this.zone.score).toLocaleString(), sub: `DRIFT ZONE  •  BEST ${(pr.best(`drift:${z.id}`) ?? 0).toLocaleString()}` };
    }
    let near: { id: string; d: number } | null = null;
    for (const c of this.speedCams) {
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 170 && (!near || d < near.d)) near = { id: c.id, d };
    }
    if (near) return { title: "SPEED TRAP AHEAD", value: `${Math.round(near.d)} m`, sub: `BEST ${pr.best(`trap:${near.id}`) ?? "—"} km/h  •  GOLD ${TRAP_TIERS[2]}` };
    let dz: { name: string; d: number } | null = null;
    for (const z of DRIFT_ZONES) {
      const d = Math.hypot(z.x - p.x, z.z - p.z) - z.r;
      if (d < 140 && (!dz || d < dz.d)) dz = { name: z.name, d };
    }
    if (dz) return { title: "DRIFT ZONE NEARBY", value: `${Math.max(0, Math.round(dz.d))} m`, sub: dz.name.toUpperCase() };
    return null;
  }

  private hudExtras() {
    const p = this.player;
    const lp = this.progress.levelProgress(this.run.score * 0.1);
    let copDist = -1, copAngle = 0;
    for (const c of this.police.cops) {
      if (!c.active || c.down) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < 140 && (copDist < 0 || d < copDist)) {
        copDist = d;
        copAngle = wrap(Math.atan2(c.x - p.x, c.z - p.z) - p.yaw);
      }
    }
    return {
      level: lp.level, xpFrac: lp.frac, xpTotal: Math.round(this.progress.data.xp + this.run.score * 0.1),
      wallet: this.progress.data.cash + Math.round(this.run.cash), activity: this.activityHud(),
      hidden: this.police.hidden && this.police.stars > 0, grace: Math.ceil(this.police.grace),
      copDist: Math.round(copDist), copAngle, highway: this.city.isHighway(p.x, p.z),
      toasts: this.getToasts(), partsFound: this.progress.data.parts.length,
    };
  }

  /** Height of the car above the surface beneath it (0 on any road, hill or bridge). */
  private airHeight() {
    const p = this.player;
    return p.y - this.city.ground(p.x, p.z).y;
  }

  private smashProps() {
    const p = this.player;
    if (p.speed < 2.5 || this.airHeight() > 2) return;
    const fx = Math.sin(p.yaw) * 1.5, fz = Math.cos(p.yaw) * 1.5;
    for (const sign of [1, -1]) {
      for (const { item, keep } of this.city.props.hit(p.x + fx * sign, p.z + fz * sign, 1.05, p.vx, p.vz)) {
        p.vx *= keep;
        p.vz *= keep;
        this.run.smashed++;
        this.noteActivity(1.5);
        this.award(40, 10);
        this.audio.smash();
        this.camShake = Math.min(1, this.camShake + 0.14);
        this.particles.burst("debris", item.hx, 0.8, item.hz, 6, 7);
        if (item.kind === "lamp") this.damage(3, item.hx, item.hz, 8);
        if (item.kind === "hydrant") this.geysers.push({ x: item.hx, z: item.hz, t: 10 });
        if (item.kind === "billboard") {
          this.progress.stat("billboards", 1);
          this.award(350, 200);
          this.popup("BILLBOARD SMASHED", "+350", "gold");
        }
        if (item.kind === "gate") {
          this.progress.stat("gates", 1);
          this.award(600, 400);
          this.popup("GATE SMASHED", "shortcut bonus  •  +600", "gold");
        }
        if (item.kind !== "gate") this.police.addHeat(this.police.stars > 0 ? 0.8 : 2.1);
      }
    }
  }

  private vehicleCollisions() {
    const p = this.player;
    if (this.airHeight() > 1.5) return;
    const hit = this.hit;
    for (const car of this.traffic.cars) {
      if (!car.active) continue;
      const dx = car.x - p.x, dz = car.z - p.z;
      if (dx * dx + dz * dz > 60) continue;
      if (vehicleContact(p.x, p.z, p.yaw, car.x, car.z, car.yaw, hit)) {
        const cvx = car.state === "knocked" ? car.vx : Math.sin(car.yaw) * car.speed;
        const cvz = car.state === "knocked" ? car.vz : Math.cos(car.yaw) * car.speed;
        const rel = (p.vx - cvx) * hit.nx + (p.vz - cvz) * hit.nz;
        p.x += hit.nx * hit.pen * 0.55;
        p.z += hit.nz * hit.pen * 0.55;
        car.x -= hit.nx * hit.pen * 0.45;
        car.z -= hit.nz * hit.pen * 0.45;
        if (rel < -0.5) {
          const j = -rel;
          p.vx += hit.nx * j * 0.42;
          p.vz += hit.nz * j * 0.42;
          this.traffic.knock(car, -hit.nx * j * 0.85, -hit.nz * j * 0.85, (Math.random() - 0.5) * j * 0.2);
          if (j > 7) {
            this.damage((j - 6) * 0.55, car.x, car.z, j);
            this.police.addHeat(3.5);
          }
        }
        car.nearCd = 3;
      } else if (car.state === "drive" && car.nearCd <= 0 && p.speed > 22) {
        const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
        if (Math.abs(dx * fx + dz * fz) < 1.8 && Math.abs(dx * fz - dz * fx) < 4) {
          car.nearCd = 5;
          this.run.nearMisses++;
          this.noteActivity(3);
          this.award(250, 60);
          p.nitro = Math.min(100, p.nitro + 9);
          this.popup("NEAR MISS", "+250  •  nitro up", "gold");
          this.bumpCombo(1);
          this.police.addHeat(1.4);
          this.audio.horn(0.07);
        }
      }
    }
    for (const r of this.remotes.active()) {
      // a car that has finished (or is stale) is not an obstacle
      if (!r.solid || !vehicleContact(p.x, p.z, p.yaw, r.x, r.z, r.yaw, hit)) continue;
      const rel = (p.vx - r.vx) * hit.nx + (p.vz - r.vz) * hit.nz;
      p.x += hit.nx * hit.pen * 0.5;
      p.z += hit.nz * hit.pen * 0.5;
      if (rel >= -0.5) continue;
      p.vx += hit.nx * -rel * 0.35;
      p.vz += hit.nz * -rel * 0.35;
      if (-rel > 6) {
        this.audio.crash(-rel / 60);
        this.camShake = Math.min(1, this.camShake + 0.08);
        this.particles.burst("spark", (p.x + r.x) / 2, 0.8, (p.z + r.z) / 2, 6, 7);
      }
    }
    for (const list of [this.police.cops, this.police.blockers]) {
      const blocker = list === this.police.blockers;
      for (const cop of list) {
        if (!cop.active || !vehicleContact(p.x, p.z, p.yaw, cop.x, cop.z, cop.yaw, hit)) continue;
        const rel = (p.vx - cop.vx) * hit.nx + (p.vz - cop.vz) * hit.nz;
        p.x += hit.nx * hit.pen * 0.5;
        p.z += hit.nz * hit.pen * 0.5;
        cop.x -= hit.nx * hit.pen * 0.5;
        cop.z -= hit.nz * hit.pen * 0.5;
        if (rel >= -0.5) continue;
        const j = -rel;
        const mine = -(p.vx * hit.nx + p.vz * hit.nz); // how hard you drove into them
        p.vx += hit.nx * j * (blocker ? 0.32 : 0.45);
        p.vz += hit.nz * j * (blocker ? 0.32 : 0.45);
        cop.vx -= hit.nx * j * 0.8;
        cop.vz -= hit.nz * j * 0.8;
        cop.speed *= 0.7;
        cop.spin += (Math.random() - 0.5) * j * (blocker ? 0.2 : 0.14);
        if (cop.hitCd > 0 || j < 4) continue;
        cop.hitCd = 0.55;
        this.audio.crash(j / 30);
        this.camShake = Math.min(1.2, this.camShake + j * 0.022);
        this.particles.burst("spark", (p.x + cop.x) / 2, 0.8, (p.z + cop.z) / 2, 14, 10);
        if (j > 8) this.damage((j - 7) * (mine > 10 ? 0.3 : 0.6), cop.x, cop.z, j);
        if (!blocker) {
          if (mine > 9) this.police.damage(cop, (mine - 4) * 2.6 * (p.nitroOn ? 1.35 : 1));
          this.police.addHeat(3.5);
        } else if (j > 15) {
          cop.hitCd = 6;
          this.police.bounty += 1500;
          this.award(800, 500);
          this.popup("ROADBLOCK SMASHED", "+1500 bounty", "gold", true);
        }
      }
    }
  }

  private driveEffects(dt: number, input: Input) {
    const p = this.player;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw), rx = -fz, rz = fx;
    const skidding = !p.airborne && p.speed > 7 && (p.drifting || input.handbrake || (p.braking && p.speed > 22) || p.tires > 0);
    for (let w = 0; w < 2; w++) {
      const side = w ? -0.82 : 0.82;
      const wx = p.x - fx * 1.4 + rx * side, wz = p.z - fz * 1.4 + rz * side;
      if (skidding) {
        if (!p.offroad) this.skids.add(w, wx, p.y + 0.028, wz);
        if (Math.random() < dt * 26) this.particles.emit(p.offroad ? "dust" : "smoke", wx, p.y + 0.25, wz, p.vx * 0.12, 0.5, p.vz * 0.12, 0.9);
        if (p.tires > 0 && Math.random() < dt * 30) this.particles.emit("spark", wx, p.y + 0.1, wz, -p.vx * 0.1, 2, -p.vz * 0.1);
      } else if (p.offroad && p.speed > 8 && Math.random() < dt * 18) this.particles.emit("dust", wx, p.y + 0.2, wz, 0, 0.6, 0, 0.8);
      else if (this.atmos.wet > 0 && p.speed > 14 && Math.random() < dt * 40) {
        this.particles.emit("water", wx, p.y + 0.25, wz, p.vx * 0.35, 1.6 + Math.random(), p.vz * 0.35, 0.7);
      }
      if (p.nitroOn) {
        for (let i = 0; i < 2; i++) {
          this.particles.emit("flame", p.x - fx * (2.35 + i * 0.25) + rx * side * 0.58, p.y + 0.42, p.z - fz * (2.35 + i * 0.25) + rz * side * 0.58, p.vx * 0.92, 0, p.vz * 0.92, 1 - i * 0.3);
        }
      }
    }
    // A restrained exhaust trail responds to throttle and nitro without
    // changing the vehicle's acceleration or nitro specification.
    if (input.throttle && Math.random() < dt * 13) {
      const side = Math.random() < 0.5 ? -0.45 : 0.45;
      this.particles.emit("exhaust", p.x - fx * 2.3 + rx * side, p.y + 0.34, p.z - fz * 2.3 + rz * side, -fx * 1.4 + p.vx * 0.08, 0.45, -fz * 1.4 + p.vz * 0.08, 0.65);
    }
    if (p.nitroOn && Math.random() < dt * 24) this.particles.emit("flame", p.x - fx * 2.42, p.y + 0.4, p.z - fz * 2.42, p.vx * 0.94, 0.1, p.vz * 0.94, 0.8);
    if (!skidding || p.offroad) this.skids.lift();
    if (p.health < 45 && Math.random() < dt * (45 - p.health) * 0.35) this.particles.emit("smoke", p.x + fx * 1.7, p.y + 1, p.z + fz * 1.7, p.vx * 0.4, 1.2, p.vz * 0.4, 0.7);
  }

  private placePickup(pk: Pickup, min: number) {
    const p = this.player;
    for (let tries = 0; tries < 30; tries++) {
      const q = this.city.net.randomPoint(p.x, p.z, min, 240);
      if (!q) continue;
      const off = Math.random() < 0.5 ? 1.75 : -1.75;
      pk.x = q.x - Math.cos(q.yaw) * off;
      pk.z = q.z + Math.sin(q.yaw) * off;
      const d = Math.hypot(pk.x - p.x, pk.z - p.z);
      if (d > min && d < 240) break;
    }
    pk.alive = true;
    pk.group.visible = true;
    pk.group.position.set(pk.x, this.city.ground(pk.x, pk.z).y, pk.z);
  }

  private updatePickups() {
    const p = this.player;
    for (const pk of this.pickups) {
      if (!pk.alive) {
        this.placePickup(pk, 90);
        continue;
      }
      const core = pk.group.children[0];
      core.rotation.y = this.time * 2.4;
      core.position.y = 1.1 + Math.sin(this.time * 3 + pk.x) * 0.18;
      const d = Math.hypot(p.x - pk.x, p.z - pk.z);
      if (d > 270) pk.alive = false;
      if (d > 2.8 || this.airHeight() > 2) continue;
      pk.alive = false;
      pk.group.visible = false;
      if (pk.kind === "nitro") {
        p.nitro = 100;
        this.popup("NITRO FULL", "", "cyan");
      } else if (pk.kind === "repair") {
        p.health = Math.min(100, p.health + 30);
        this.popup("REPAIR +30", "", "green");
      } else {
        this.award(500, 500);
        this.popup("CASH +$500", "", "gold");
      }
      this.audio.pickup();
    }
  }

  private startArrest() {
    this.phase = "arrest";
    this.phaseT = 0;
    this.photo = false;
    this.takedownCam = null;
    this.slowT = 0;
    this.timeScale = 1;
    const p = this.player;
    p.vx = p.vz = 0;
    this.orbit = p.yaw + 2.3;
    this.police.startArrest({ x: p.x, z: p.z, vx: 0, vz: 0, yaw: p.yaw, speed: 0 });
    this.popup("ARRESTED", "hands where we can see them", "red", true);
    this.audio.arrested();
    this.arrow.visible = this.marker.visible = false;
  }

  private startWreck() {
    this.phase = "wreck";
    this.phaseT = 0;
    this.photo = false;
    this.takedownCam = null;
    this.slowT = 1.6;
    this.timeScale = 0.35;
    const p = this.player;
    this.orbit = p.yaw + 2.4;
    this.popup("TOTALED", "your ride is finished", "red", true);
    this.particles.burst("fire", p.x, 1, p.z, 34, 6);
    this.particles.burst("debris", p.x, 1, p.z, 40, 13);
    this.audio.crash(1);
    this.arrow.visible = this.marker.visible = false;
  }

  private updateEnding(dt: number, raw: number) {
    this.phaseT += raw;
    this.police.sirenOnly(dt, this.time);
    const p = this.player;
    if (this.phase === "wreck") {
      const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
      if (Math.random() < dt * 30) this.particles.emit("fire", p.x + fx * 1.6, p.y + 0.9, p.z + fz * 1.6, 0, 1.2, 0, 0.9);
      if (Math.random() < dt * 14) this.particles.emit("smoke", p.x + fx * 1.6, p.y + 1.3, p.z + fz * 1.6, 0, 1.8, 0, 1.4);
    }
    if (this.phaseT > (this.phase === "arrest" ? 5.5 : 3.6)) this.finish(this.phase === "arrest" ? "arrested" : "totaled");
  }

  // ------------------------------------------------------------------ world
  private addThreat(x: number, z: number, vx: number, vz: number) {
    const i = this.threats.length;
    const t = this.threatPool[i] ?? (this.threatPool[i] = { x: 0, z: 0, vx: 0, vz: 0 });
    t.x = x; t.z = z; t.vx = vx; t.vz = vz;
    this.threats.push(t);
  }

  private updateWorld(dt: number) {
    const p = this.player;
    if (p.speed > 0.8) this.addThreat(p.x, p.z, p.vx, p.vz);
    for (const c of this.police.cops) if (c.active && Math.hypot(c.vx, c.vz) > 1.5) this.addThreat(c.x, c.z, c.vx, c.vz);
    for (const c of this.traffic.cars) if (c.active && c.state === "knocked" && Math.hypot(c.vx, c.vz) > 1.5) this.addThreat(c.x, c.z, c.vx, c.vz);

    const siren = this.police.stars > 0 ? this.police.nearest(p.x, p.z) : null;
    this.worldActivity = Math.max(0, this.worldActivity - dt * 2);
    const activityDistrict = districtAt(p.x, p.z);
    const ambience = this.localFreeRoam();
    const activity = this.director.activityAt(activityDistrict);
    this.traffic.setAmbience(this.atmos.night, activity, ambience);
    this.people.setAmbience(this.atmos.night, activity, ambience);
    this.traffic.update(dt, { x: p.x, z: p.z, speed: p.speed, yaw: p.yaw }, siren, this.camera, 0, ambience ? this.people.pedestrians() : []);
    const focus = this.worldFocus.set(p.x, p.y, p.z);
    this.people.update(dt, this.camera, focus, this.threats, this.city);
    this.wildlife.update(dt, this.threats, focus);
    this.threats.length = 0;
    this.updateSky(dt);
    this.city.update(dt, this.atmos, this.scene.fog as THREE.Fog);
    if ((this.cullT -= dt) <= 0) {
      this.cullT = 0.4;
      const far = this.settings.quality === "ultra" ? 760 : this.settings.quality === "high" ? 640 : this.settings.quality === "medium" ? 520 : 380;
      this.city.cull(this.camera.position.x, this.camera.position.z, Math.min(far, (this.scene.fog as THREE.Fog).far + 40));
    }
    for (const c of this.city.chimneys) {
      if (Math.random() < dt * 5 && Math.hypot(c.x - p.x, c.z - p.z) < 260) this.particles.emit("smoke", c.x, c.y, c.z, 1.2, 2.2, 0.4, 4.5);
    }
    this.city.props.update(dt, p.x, p.z);

    for (const f of this.city.fountains) {
      if (Math.abs(f.x - p.x) > 80 || Math.abs(f.z - p.z) > 80) continue;
      for (let i = 0; i < 2; i++) {
        if (Math.random() < dt * 34) this.particles.emit("water", f.x, f.y + 0.1, f.z, (Math.random() - 0.5) * 2.6, 4 + Math.random() * 1.5, (Math.random() - 0.5) * 2.6);
      }
    }
    this.geysers = this.geysers.filter((g) => (g.t -= dt) > 0);
    for (const g of this.geysers) {
      for (let i = 0; i < 3; i++) {
        if (Math.random() < dt * 30) this.particles.emit("water", g.x, 0.5, g.z, (Math.random() - 0.5) * 2, 9 + Math.random() * 3, (Math.random() - 0.5) * 2, 1.5);
      }
    }
    this.particles.update(dt);
    this.atmos.update(dt, this.time, focus, this.camera);
    this.updateLights(dt);

    const playing = this.phase === "playing" || this.phase === "countdown";
    this.director.update(dt, this.phase === "playing", this.localFreeRoam(), this.localFreeRoam(), this.nav.info?.remaining ?? 0);
    const dest = this.destination();
    if (playing && dest) this.nav.update(dt, p.x, p.z, p.yaw, p.speed, dest, dest.name, this.police.roadblock);
    else if (playing && this.nav.destination) this.nav.clear();
    this.updateChevrons(playing && !!dest && !this.photo);
    this.marker.visible = this.arrow.visible = playing && !!dest && !this.photo;
    if (dest && playing) {
      this.marker.position.set(dest.x, this.city.ground(dest.x, dest.z).y, dest.z);
      this.marker.children[0].rotation.y += dt * 1.4;
      this.arrow.position.set(p.x, p.y + 2.9, p.z);
      // point along the road route (a little way ahead), not straight at the beacon
      const aim = this.nav.route.length > 1 ? this.nav.pointAt(this.nav.progress + 20) : dest;
      this.arrow.rotation.y = Math.atan2(aim.x - p.x, aim.z - p.z);
    }

    const skid = p.drifting || (this.phase === "playing" && p.speed > 10 && (this.keys.has(" ") || this.touch.handbrake)) ? Math.min(1, Math.abs(p.lateral) / 10 + 0.25) : 0;
    const gear = this.gear();
    if (this.phase === "playing" && gear.g > this.lastGear && this.input().throttle) this.audio.shift();
    this.lastGear = gear.g;
    const active = this.phase === "playing" || this.phase === "countdown" || this.phase === "arrest" || this.phase === "wreck";
    const near = this.police.stars > 0 || this.phase === "arrest" || this.phase === "countdown" ? this.police.cops.reduce((m, c) => (c.active && !c.down ? Math.min(m, Math.hypot(c.x - p.x, c.z - p.z)) : m), 999) : 999;
    this.audio.update({
      pitch: ENGINE_PITCH[this.player.spec?.body ?? "coupe"] ?? 1,
      rpm: this.phase === "countdown" ? (this.input().throttle ? 0.75 + Math.sin(this.time * 30) * 0.05 : 0.2) : gear.rpm,
      speed: p.speed,
      throttle: this.phase === "playing" && this.input().throttle,
      nitro: p.nitroOn,
      skid: p.airborne ? 0 : skid,
      siren: this.settings.mode !== "pursuit" && this.police.stars === 0 ? 0 : Math.max(0, 1 - near / 75),
      heli: this.police.heliOn ? Math.max(0, 1 - this.police.heliPos.distanceTo(this.camera.position) / 120) : 0,
      rain: this.atmos.wet,
      night: this.atmos.night,
      district: districtAt(p.x, p.z),
      intensity: this.phase === "playing" ? clamp(0.25 + this.police.stars * 0.17 + (p.speed > 45 ? 0.15 : 0), 0, 1) : this.phase === "countdown" ? 0.45 : 0.1,
      running: active && !this.paused,
      menu: this.phase === "menu",
    });
  }

  private destination(): { x: number; z: number; name: string } | null {
    const cp = this.checkpoints[this.cpIndex];
    if (cp) return { x: cp.x, z: cp.z, name: this.city.junctionName(cp.x, cp.z) };
    return this.director.goal();
  }

  private updateChevrons(show: boolean) {
    const n = this.nav;
    this.chevrons.visible = show && n.route.length > 1;
    if (!this.chevrons.visible) return;
    const d = this.chevronDummy;
    const first = Math.ceil((n.progress + 7) / 7) * 7;
    for (let i = 0; i < this.chevrons.count; i++) {
      const s = first + i * 7;
      if (s > n.total - 6) d.scale.setScalar(0);
      else {
        const q = n.pointAt(s);
        // drawn in the right-hand lane of each street
        const x = q.x - Math.cos(q.yaw) * 1.75, z = q.z + Math.sin(q.yaw) * 1.75;
        d.position.set(x, this.city.ground(x, z).y + 0.09, z);
        d.rotation.set(0, q.yaw, 0);
        d.scale.setScalar(1 + 0.12 * Math.sin(this.time * 5 - i * 0.7));
      }
      d.updateMatrix();
      this.chevrons.setMatrixAt(i, d.matrix);
    }
    this.chevrons.instanceMatrix.needsUpdate = true;
  }

  private gear() {
    const speed = this.player.speed;
    let g = 1;
    while (g < 6 && speed > GEARS[g]) g++;
    const rpm = clamp(0.24 + (0.76 * (speed - GEARS[g - 1])) / (GEARS[g] - GEARS[g - 1]), 0.18, 1);
    return { g: this.player.forward < -0.5 ? -1 : g, rpm };
  }

  private updateLights(dt: number) {
    const p = this.player, night = this.atmos.night;
    p.lights(night, this.settings.quality);
    this.lightT -= dt;
    if (this.lightT <= 0) {
      this.lightT = 0.15;
      const near = night > 0.2 ? this.city.props.nearestLamps(p.x + Math.sin(p.yaw) * 10, p.z + Math.cos(p.yaw) * 10, 4) : [];
      this.lampLights.forEach((l, i) => {
        const n = near[i];
        if (n) {
          // Lamp heads sit above the local ground; easing toward a nearby
          // reassignment (and fading intensity) keeps pools from popping as
          // the nearest-lamp set changes while driving.
          const ty = this.city.ground(n.x, n.z).y + 5.8;
          const dx = l.position.x - n.x, dy = l.position.y - ty, dz = l.position.z - n.z;
          if (dt <= 0 || dx * dx + dy * dy + dz * dz > 144) l.position.set(n.x, ty, n.z);
          else l.position.lerp(new THREE.Vector3(n.x, ty, n.z), 0.55);
          const goal = night * 55;
          l.intensity = dt <= 0 ? goal : l.intensity + (goal - l.intensity) * (1 - Math.exp(-7 * 0.15));
        } else {
          l.intensity = dt <= 0 ? 0 : l.intensity * Math.exp(-7 * 0.15);
        }
      });
    }
    // Emergency pools anchor to the nearest pursuing unit's light bar and
    // strobe on the same phase as that unit's bar, so the road wash always
    // matches the visible bar color. Intensity and reach stay at spill-over
    // levels: the wash should read as light coming from the car, and the
    // non-dominant side only idles so the road luminance does not strobe.
    let nearest: (typeof this.police.cops)[number] | null = null;
    let nearestBlocker = false;
    let nearestD = 90;
    for (const c of this.police.cops) {
      if (!c.active || c.down || (!c.chasing && this.phase !== "arrest")) continue;
      const d = Math.hypot(c.x - p.x, c.z - p.z);
      if (d < nearestD) { nearestD = d; nearest = c; nearestBlocker = false; }
    }
    if (!nearest) {
      for (const c of this.police.blockers) {
        if (!c.active || c.down) continue;
        const d = Math.hypot(c.x - p.x, c.z - p.z);
        if (d < nearestD) { nearestD = d; nearest = c; nearestBlocker = true; }
      }
    }
    const sirenActive = !!nearest && (this.police.stars > 0 || this.phase === "arrest" || this.phase === "countdown");
    this.sirenLights.forEach((l, i) => {
      if (!sirenActive || !nearest) {
        l.intensity = dt <= 0 ? 0 : l.intensity * Math.exp(-10 * dt);
        return;
      }
      // Match the bar phase source: patrol units offset by id*0.37, blockade
      // units by id*0.21 while the blockade drives them (0.37 in endings).
      const offset = nearestBlocker && (this.phase === "playing" || this.phase === "countdown") ? 0.21 : 0.37;
      const phase = Math.floor((this.time + nearest.id * offset) * 7) % 4;
      const dominant = i === 0 ? phase < 2 : phase >= 2;
      // Close up, even a small opposite-color idle at the same pool position
      // mixes additively into a magenta wash, so fade the idle down as the
      // anchored unit approaches (dominant intensity/phase unchanged).
      const idle = 0.03 + 0.12 * clamp((nearestD - 6) / 19, 0, 1);
      const goal = (14 + night * 46) * (dominant ? 1 : idle);
      const tx = nearest.x, ty = nearest.y + 1.55, tz = nearest.z;
      const dx = l.position.x - tx, dy = l.position.y - ty, dz = l.position.z - tz;
      if (dt <= 0 || l.intensity < 0.05 || dx * dx + dy * dy + dz * dz > 625) {
        l.position.set(tx, ty, tz);
        l.intensity = goal;
      } else {
        const kp = 1 - Math.exp(-14 * dt), ki = 1 - Math.exp(-20 * dt);
        l.position.x += dx * -kp; l.position.y += dy * -kp; l.position.z += dz * -kp;
        l.intensity += (goal - l.intensity) * ki;
      }
    });
  }

  // ------------------------------------------------------------------ camera
  private smoothCameraFocus(target: THREE.Vector3, raw: number) {
    if (!this.camFocusValid || this.focusVec.distanceToSquared(target) > 400) {
      this.focusVec.copy(target);
      this.camFocusValid = true;
    } else {
      this.focusVec.lerp(target, 1 - Math.exp(-raw * 24));
    }
  }

  private updateCamera(raw: number) {
    const p = this.player, cam = this.camera;
    const fx = Math.sin(p.yaw), fz = Math.cos(p.yaw);
    let fov = 62;
    const clip = (fromY: number, x: number, y: number, z: number, ox = p.x, oz = p.z) => this.city.colliders.clipCamera(ox, fromY, oz, x, y, z);
    // Cinematic cameras own the view directly. Invalidate the chase look target
    // so returning to driving cannot interpolate from an old location.
    if (this.photo || this.phase === "menu" || this.phase === "over" || this.phase === "arrest" || this.phase === "wreck" || this.takedownCam) {
      this.camFocusValid = false;
    }
    if (this.photo) {
      const o = this.photoCam, k = this.keys;
      if (k.has("a") || k.has("arrowleft")) o.yaw -= raw * 1.3;
      if (k.has("d") || k.has("arrowright")) o.yaw += raw * 1.3;
      if (k.has("w") || k.has("arrowup")) o.dist -= raw * 8;
      if (k.has("s") || k.has("arrowdown")) o.dist += raw * 8;
      if (k.has("q")) o.pitch += raw * 0.8;
      if (k.has("e")) o.pitch -= raw * 0.8;
      o.pitch = clamp(o.pitch, 0, 1.35);
      o.dist = clamp(o.dist, 3.6, 45);
      cam.position.set(p.x + Math.sin(o.yaw) * Math.cos(o.pitch) * o.dist, p.y + 0.8 + Math.sin(o.pitch) * o.dist, p.z + Math.cos(o.yaw) * Math.cos(o.pitch) * o.dist);
      cam.lookAt(p.x, p.y + 0.7, p.z);
      fov = 48;
    } else if (this.phase === "menu" || this.phase === "over" || this.phase === "arrest" || this.phase === "wreck") {
      const menu = this.phase === "menu";
      this.orbit += raw * (menu ? 0.085 : 0.18);
      const r = menu ? 8.2 : this.phase === "arrest" ? 9.5 : 8.5;
      const h = menu ? 1.85 + Math.sin(this.orbit * 0.9) * 0.55 : 3.2;
      let x = p.x + Math.sin(this.orbit) * r, z = p.z + Math.cos(this.orbit) * r;
      const t = clip(p.y + 1.3, x, p.y + h, z);
      x = p.x + (x - p.x) * t;
      z = p.z + (z - p.z) * t;
      cam.position.set(x, p.y + h, z);
      // keep the car clear of the menu panel on wide screens
      const shift = menu && cam.aspect > 1.15 ? 2.5 : 0;
      cam.lookAt(p.x - Math.cos(this.orbit) * shift, p.y + 0.85, p.z + Math.sin(this.orbit) * shift);
      fov = menu ? 46 : 52;
    } else if (this.takedownCam) {
      const c = this.takedownCam;
      const dx = p.x - c.x, dz = p.z - c.z, d = Math.hypot(dx, dz) || 1;
      let x = c.x - (dz / d) * 8 + (dx / d) * 3, z = c.z + (dx / d) * 8 + (dz / d) * 3;
      const t = clip(1.5, x, 3, z, c.x, c.z);
      x = c.x + (x - c.x) * t;
      z = c.z + (z - c.z) * t;
      cam.position.set(x, 2.9, z);
      cam.lookAt((c.x + p.x) / 2, 0.9, (c.z + p.z) / 2);
      fov = 52;
    } else {
      const speed = p.speed;
      const velYaw = speed > 6 && p.forward > 0 ? Math.atan2(p.vx, p.vz) : p.yaw;
      const rawSlip = wrap(velYaw - p.yaw);
      // Filter the velocity heading separately from the car. A countersteer can
      // remove slip quickly; the camera should follow that recovery smoothly.
      if (!this.camFocusValid) this.camSlip = rawSlip;
      else this.camSlip += wrap(rawSlip - this.camSlip) * (1 - Math.exp(-raw * 10));
      const slip = this.camSlip;
      // While drifting the camera trails the *velocity* direction so the nose is visible
      // swinging through the corner; when it settles it smoothly recentres behind the car.
      // During a sustained slide the drift blend holds the lead instead of snapping back each frame.
      const driftTarget = p.drifting ? 1 : 0;
      this.driftCamBlend += (driftTarget - this.driftCamBlend) * (1 - Math.exp(-raw * (driftTarget > this.driftCamBlend ? 5.5 : 6.5)));
      const velFactor = 0.52 + 0.32 * this.driftCamBlend;
      let target = p.yaw + slip * velFactor + p.steer * 0.06 * Math.min(1, speed / 25);
      // hold the camera steady while reversing so backing up doesn't whip it round
      if (p.forward < -2) target = this.camYaw;
      if (this.keys.has("v")) target += Math.PI;
      const camRate = this.camMode >= 2 ? 26 : 10.5 - 1.5 * clamp(speed / 70, 0, 1);
      this.camYaw += wrap(target - this.camYaw) * (1 - Math.exp(-raw * camRate));
      const cs = Math.sin(this.camYaw), cc = Math.cos(this.camYaw);
      const focusLead = 5 + clamp(speed * 0.01, 0, 1) + this.driftCamBlend * 1.5;
      if (this.camMode >= 2) {
        const ahead = this.camMode === 2 ? 0.45 : 2.45, up = this.camMode === 2 ? 1.42 : 0.72;
        const back = this.keys.has("v") ? -1 : 1;
        // smoothed cockpit/hood mounts so acceleration pitch and bumps don't jitter the view
        this.camHeightSmooth += (up - this.camHeightSmooth) * (1 - Math.exp(-raw * 22));
        this.camDistSmooth += (ahead * back - this.camDistSmooth) * (1 - Math.exp(-raw * 18));
        // Keep the chase focus current even while the hood camera owns lookAt;
        // switching back therefore does not cut to an old target.
        this.focusTargetVec.set(p.x + cs * focusLead, p.y + 1.15, p.z + cc * focusLead);
        this.smoothCameraFocus(this.focusTargetVec, raw);
        cam.position.set(p.x + fx * this.camDistSmooth, p.y + this.camHeightSmooth, p.z + fz * this.camDistSmooth);
        cam.lookAt(p.x + fx * 30 * back, p.y + this.camHeightSmooth - 1, p.z + fz * 30 * back);
        fov = 70;
      } else {
        const far = this.camMode === 1;
        // the camera lags on hard acceleration and closes up under braking (smoothed so it breathes, not steps)
        const distT = (far ? 11 : 6.8) + Math.min(2.1, speed * 0.028) + clamp(p.accel * 0.045, -0.9, 0.55)
          + (p.drifting ? 0.9 : 0) + (p.nitroOn ? 0.5 : 0);
        const heightT = (far ? 4.5 : 2.55) + clamp(p.accel * 0.055, -0.5, 0.9) + (p.airborne ? 0.7 : 0) + (p.drifting ? 0.25 : 0);
        this.camDistSmooth += (distT - this.camDistSmooth) * (1 - Math.exp(-raw * 5));
        this.camHeightSmooth += (heightT - this.camHeightSmooth) * (1 - Math.exp(-raw * 5.5));
        let x = p.x - cs * this.camDistSmooth, y = p.y + this.camHeightSmooth, z = p.z - cc * this.camDistSmooth;
        const t = clip(p.y + 1.5, x, y, z);
        if (t < 1) {
          x = p.x + (x - p.x) * t;
          z = p.z + (z - p.z) * t;
          y += (1 - t) * 2.4;
        }
        cam.position.set(x, y, z);
        // Lead the look target so fast corners keep the road ahead in frame.
        // The shared focus smoother also keeps mode transitions continuous.
        this.focusTargetVec.set(p.x + cs * focusLead, p.y + 1.15, p.z + cc * focusLead);
        this.smoothCameraFocus(this.focusTargetVec, raw);
        cam.lookAt(this.focusVec);
      }
      fov += Math.min(1, speed / 75) * 15 + (p.nitroOn ? 8 : 0) - (this.timeScale < 1 ? 7 : 0);
      if (this.phase === "countdown") {
        const k = THREE.MathUtils.smoothstep(this.countdown, 0.7, 3.6);
        const a = p.yaw + Math.PI + k * 2.5, rad = 6.8 + k * 1.4;
        cam.position.set(p.x + Math.sin(a) * rad, p.y + 2.55 - k * 1.3, p.z + Math.cos(a) * rad);
        cam.lookAt(p.x + fx * 5 * (1 - k), p.y + 1.15 - k * 0.45, p.z + fz * 5 * (1 - k));
        this.focusTargetVec.set(p.x + cs * focusLead, p.y + 1.15, p.z + cc * focusLead);
        this.smoothCameraFocus(this.focusTargetVec, raw);
        fov = 62 - k * 14;
      }
      const shake = (this.camShake * 0.26 + Math.max(0, speed - 50) * 0.0008 + (p.nitroOn ? 0.012 : 0) + (p.offroad && speed > 10 ? 0.025 : 0)) * this.settings.shake;
      if (shake > 0.002) {
        cam.position.x += (Math.random() - 0.5) * shake;
        cam.position.y += (Math.random() - 0.5) * shake;
        cam.position.z += (Math.random() - 0.5) * shake;
      }
    }
    const floor = this.city.ground(cam.position.x, cam.position.z).y + 0.7;
    if (cam.position.y < floor) cam.position.y = floor;
    cam.fov += (fov - cam.fov) * (1 - Math.exp(-raw * 6));
    cam.updateProjectionMatrix();
    this.particles.setViewport(this.renderer.domElement.height, cam.fov);
  }

  // ------------------------------------------------------------------ rendering
  private render(raw: number) {
    const q = this.settings.quality;
    this.speedLines.update(raw, this.player.speed, this.player.nitroOn,
      !this.showroomActive && !this.photo && this.phase !== "menu" && this.phase !== "over" && (q === "high" || q === "ultra"));
    if (this.showroomActive) {
      this.renderer.render(this.showroom.scene, this.camera);
      return;
    }
    if (!this.post) {
      this.renderer.render(this.scene, this.camera);
      return;
    }
    const playing = this.phase === "playing" && !this.photo;
    const u = this.post.grade.uniforms;
    // Medium keeps the grade, damage and vignette without the multi-sample
    // speed blur; High/Ultra retain the full cinematic effect.
    const speedFx = q === "high" || q === "ultra";
    u.uSpeed.value = playing && speedFx ? clamp((this.player.speed - 34) / 42, 0, 1) * 0.7 + (this.player.nitroOn ? 0.42 : 0) : 0;
    const low = playing && this.player.health < 28 ? 0.3 + Math.sin(this.time * 6) * 0.12 : 0;
    u.uDamage.value = Math.min(1, this.dmgFlash + low);
    u.uCool.value = this.atmos.night;
    this.post.bloom.strength = this.atmos.bloom * (this.atmos.night > 0.5 ? 1 : 0.7);
    this.post.bloom.threshold = 1.2 - this.atmos.night * 0.25;
    this.post.render(raw);
  }

  private adapt(raw: number) {
    this.frameAvg += (raw * 1000 - this.frameAvg) * 0.05;
    this.frameT += raw;
    if (this.frameT < 2.5 || document.hidden || this.frozen) return;
    this.frameT = 0;
    let pr = this.pixelRatio;
    if (this.frameAvg > 27) pr = Math.max(0.6, pr * 0.85);
    else if (this.frameAvg < 17.5) pr = Math.min(this.maxPixelRatio, pr * 1.1);
    if (Math.abs(pr - this.pixelRatio) > 0.03) {
      this.pixelRatio = pr;
      this.resize();
    }
  }

  private loop = () => {
    if (this.disposed) return;
    this.raf = requestAnimationFrame(this.loop);
    const now = performance.now();
    const raw = Math.min((now - this.lastFrame) / 1000, 1 / 20);
    this.lastFrame = now;
    if (this.frozen) return;
    this.adapt(raw);
    if (this.paused) return;
    if (this.photo) this.updateCamera(raw);
    else this.update(raw);
    this.render(raw);
    if (!this.showroomActive) this.drawMinimap();
  };

  // ------------------------------------------------------------------ HUD
  getHud(): HudState {
    const p = this.player, now = performance.now();
    this.popups = this.popups.filter((x) => now - x.born < 2600);
    if (this.radio && now - this.radio.born > 5200) this.radio = null;
    const gear = this.gear();
    const cp = this.checkpoints[this.cpIndex];
    return {
      phase: this.phase,
      paused: this.paused,
      speed: Math.round(p.speed * 3.6),
      rpm: gear.rpm,
      gear: gear.g,
      heat: this.police.heat,
      stars: this.police.stars,
      pursuit: this.police.pursuit,
      pursuitProgress: this.police.pursuitProgress,
      cooldown: this.police.cooldown,
      bounty: Math.round(this.police.bounty),
      cash: Math.round(this.run.cash),
      rep: Math.round(this.run.score / 40),
      score: Math.round(this.run.score),
      nitro: p.nitro,
      health: p.health,
      cops: this.police.cops.filter((c) => c.active && !c.down && c.chasing).length,
      heli: this.police.heliOn,
      time: this.run.time,
      distance: this.run.distance,
      takedowns: this.run.takedowns,
      nearMisses: this.run.nearMisses,
      drift: Math.round(this.driftCombo),
      driftTotal: Math.round(this.run.drift),
      maxSpeed: Math.round(this.run.maxSpeed),
      smashed: this.run.smashed,
      escapes: this.run.escapes,
      topStars: this.run.topStars,
      busted: clamp(this.bustT / 2.8, 0, 1),
      nitroActive: p.nitroOn,
      combo: this.combo,
      comboMult: this.comboMult(),
      drifting: p.drifting,
      slowmo: this.timeScale < 1,
      photo: this.photo,
      camera: this.camMode,
      tiresBlown: p.tires > 0,
      offroad: p.offroad,
      muted: this.audio.muted,
      street: this.city.streetName(p.x, p.z),
      countdown: this.phase === "countdown" ? this.lastCount : this.race && this.race.go > 0 ? -1 : 0,
      popups: [...this.popups],
      ...this.hudExtras(),
      crew: this.crewHud(),
      teamScore: Math.round(this.crewHud().reduce((a, m) => a + m.score, 0)),
      radio: this.radio,
      nav: this.destination() && this.nav.info ? { ...this.nav.info } : null,
      mission: this.director.hud(),
      race: this.raceHud(),
      prompt: this.director.prompt ? { id: this.director.prompt.id, name: this.director.prompt.name, kind: KIND_LABEL[this.director.prompt.kind], icon: KIND_ICON[this.director.prompt.kind], brief: this.director.prompt.brief } : null,
      worldPrompt: this.director.worldPrompt,
      district: DISTRICT_NAMES[districtAt(p.x, p.z)],
      worldActivity: this.worldActivity / 100,
      districtActivity: this.director.activityAt(districtAt(p.x, p.z)),
      worldMapAvailable: this.localFreeRoam(),
      checkpoint: this.settings.mode === "checkpoint" && cp ? { index: this.cpIndex, total: this.checkpoints.length, distance: this.nav.info?.remaining ?? 0, timeLeft: this.cpTime } : null,
    };
  }

  private crewHud() {
    const net = this.crew;
    if (!net || !net.online || net.players.length < 2) return [];
    const p = this.player;
    return net.players.map((pl) => {
      const me = pl.id === net.myId;
      const st = net.states.get(pl.id)?.s;
      const color = SLOT_COLORS[pl.slot % SLOT_COLORS.length];
      if (me) return { id: pl.id, name: pl.name, color, score: Math.round(this.run.score), stars: this.police.stars, hp: Math.round(p.health), status: this.phase === "menu" ? "lobby" : this.phase, me, host: pl.host, cp: this.cpIndex, dist: 0 };
      return {
        id: pl.id, name: pl.name, color, score: st?.score ?? 0, stars: st?.stars ?? 0, hp: st?.hp ?? 100, status: st?.ph ?? "lobby", me, host: pl.host, cp: st?.cp ?? 0,
        dist: st ? Math.round(Math.hypot(st.x - p.x, st.z - p.z)) : 0,
      };
    });
  }

  private drawMinimap() {
    const c = this.minimap;
    if (!c || this.phase === "menu") return;
    const ctx = c.getContext("2d");
    if (!ctx) return;
    const S = c.width, p = this.player;
    const k = S / 210;
    const rot = p.yaw - Math.PI;
    ctx.save();
    ctx.clearRect(0, 0, S, S);
    ctx.beginPath();
    ctx.arc(S / 2, S / 2, S / 2 - 3, 0, Math.PI * 2);
    ctx.clip();
    ctx.fillStyle = "#14231b";
    ctx.fillRect(0, 0, S, S);
    ctx.translate(S / 2, S / 2);
    ctx.rotate(rot);
    ctx.scale(k, k);
    ctx.translate(-p.x, -p.z);
    ctx.drawImage(this.city.map, MAP.minX, MAP.minZ, MAP.maxX - MAP.minX, MAP.maxZ - MAP.minZ);
    const dot = (x: number, z: number, r: number, color: string) => {
      ctx.fillStyle = color;
      ctx.beginPath();
      ctx.arc(x, z, r / k, 0, Math.PI * 2);
      ctx.fill();
    };
    for (const s of this.city.repairSpots) {
      dot(s.x, s.z, 9, "#16c46a");
      ctx.fillStyle = "#fff";
      ctx.fillRect(s.x - 5 / k, s.z - 1.6 / k, 10 / k, 3.2 / k);
      ctx.fillRect(s.x - 1.6 / k, s.z - 5 / k, 3.2 / k, 10 / k);
    }
    for (const pk of this.pickups) if (pk.alive) dot(pk.x, pk.z, 3.4, pk.kind === "nitro" ? "#35d4ff" : pk.kind === "repair" ? "#43ee7d" : "#ffc933");
    ctx.strokeStyle = "#ff8a2a";
    ctx.lineWidth = 3 / k;
    for (const z of DRIFT_ZONES) {
      ctx.beginPath();
      ctx.arc(z.x, z.z, z.r, 0, Math.PI * 2);
      ctx.stroke();
    }
    for (const pt of this.parts) if (!pt.got) dot(pt.x, pt.z, 3.2, "#ffd34d");
    for (const rp of this.city.ramps) dot(rp.x, rp.z, 3.6, "#9ad0ff");
    for (const r of this.remotes.active()) {
      dot(r.x, r.z, 8, "#ffffff");
      dot(r.x, r.z, 5.6, r.color);
    }
    const flash = Math.floor(performance.now() / 230) % 2 === 0;
    for (const list of [this.police.cops, this.police.blockers]) {
      for (const cop of list) {
        if (!cop.active) continue;
        const hot = cop.chasing || list === this.police.blockers;
        dot(cop.x, cop.z, 6.5, cop.down ? "#666" : hot ? (flash ? "#ff2d45" : "#2f6bff") : "#8fb6ff");
      }
    }
    if (this.police.heliOn) {
      ctx.strokeStyle = "#ffe45c";
      ctx.lineWidth = 3 / k;
      ctx.beginPath();
      ctx.arc(this.police.heliPos.x, this.police.heliPos.z, 11 / k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.fillStyle = "#22ff9a";
    for (const h of this.city.safehouses) {
      ctx.beginPath();
      ctx.moveTo(h.x, h.z - 8 / k);
      ctx.lineTo(h.x + 7 / k, h.z - 1 / k);
      ctx.lineTo(h.x + 7 / k, h.z + 6 / k);
      ctx.lineTo(h.x - 7 / k, h.z + 6 / k);
      ctx.lineTo(h.x - 7 / k, h.z - 1 / k);
      ctx.fill();
    }
    if (this.localFreeRoam()) for (const m of this.director.startMarkers()) {
      dot(m.x, m.z, 7, "#ffffff");
      dot(m.x, m.z, 5, m.rival ? "#ff3b6b" : "#b06bff");
    }
    for (const r of this.director.rivals) dot(r.x, r.z, 6, "#ff3b6b");
    const ev = this.director.event;
    if (ev) dot(ev.x, ev.z, 8, ev.kind === "courier" ? "#ff3b3b" : "#ffb020");
    const cp = this.destination();
    const route = cp ? this.nav.route : [];
    // the part of the route still ahead, in world coordinates (same transform as the map itself)
    const ahead = route.length ? [this.nav.pointAt(this.nav.progress), ...route.filter((q) => q.s > this.nav.progress)] : [];
    if (ahead.length > 1) {
      ctx.lineJoin = ctx.lineCap = "round";
      const trace = () => {
        ctx.beginPath();
        ahead.forEach((q, i) => (i ? ctx.lineTo(q.x, q.z) : ctx.moveTo(q.x, q.z)));
        ctx.stroke();
      };
      ctx.strokeStyle = "rgba(3,12,20,0.85)";
      ctx.lineWidth = 9.5 / k;
      trace();
      ctx.strokeStyle = "#20e0ff";
      ctx.lineWidth = 5.5 / k;
      trace();
      if (this.nav.off > 3) {
        ctx.setLineDash([4 / k, 5 / k]);
        ctx.lineWidth = 3 / k;
        ctx.beginPath();
        ctx.moveTo(p.x, p.z);
        ctx.lineTo(ahead[0].x, ahead[0].z);
        ctx.stroke();
        ctx.setLineDash([]);
      }
      this.nav.turns().forEach((t, i) => {
        const q = route[t.k];
        dot(q.x, q.z, i ? 4 : 7, "#ffffff");
        if (!i) dot(q.x, q.z, 4, "#ff8a2a");
      });
    }
    if (cp) {
      dot(cp.x, cp.z, 8, "#20e0ff");
      ctx.strokeStyle = "#20e0ff";
      ctx.lineWidth = 2.5 / k;
      ctx.beginPath();
      ctx.arc(cp.x, cp.z, 14 / k, 0, Math.PI * 2);
      ctx.stroke();
    }
    ctx.restore();
    // beacon off the map: mark where the ROUTE leaves the circle, not the straight-line bearing
    if (cp && Math.hypot(cp.x - p.x, cp.z - p.z) * k > S / 2 - 14 && route.length > 1) {
      const reach = (S / 2 - 12) / k;
      let q = this.nav.pointAt(this.nav.progress);
      for (let d = this.nav.progress; d <= this.nav.total; d += 4) {
        const n = this.nav.pointAt(d);
        if (Math.hypot(n.x - p.x, n.z - p.z) > reach) break;
        q = n;
      }
      const dx = (q.x - p.x) * k, dz = (q.z - p.z) * k;
      ctx.fillStyle = "#20e0ff";
      ctx.strokeStyle = "#04202a";
      ctx.lineWidth = 3;
      ctx.beginPath();
      ctx.arc(S / 2 + dx * Math.cos(rot) - dz * Math.sin(rot), S / 2 + dx * Math.sin(rot) + dz * Math.cos(rot), 8, 0, Math.PI * 2);
      ctx.fill();
      ctx.stroke();
    }
    ctx.save();
    ctx.translate(S / 2, S / 2);
    ctx.fillStyle = "#fff";
    ctx.strokeStyle = "#0b0f18";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(0, -13);
    ctx.lineTo(9, 10);
    ctx.lineTo(0, 5);
    ctx.lineTo(-9, 10);
    ctx.closePath();
    ctx.stroke();
    ctx.fill();
    ctx.restore();
    ctx.font = "800 17px Arial";
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    ctx.fillStyle = "#fff";
    ctx.fillText("N", S / 2 + Math.sin(rot) * (S / 2 - 15), S / 2 - Math.cos(rot) * (S / 2 - 15));
  }

  /** Deterministic stepping for automated screenshots/tests. */
  debugStep(seconds: number, input: Partial<Input> = {}) {
    this.frozen = true;
    this.touch = { ...NO_INPUT, ...input };
    const n = Math.round(seconds * 60);
    for (let i = 0; i < n; i++) this.update(1 / 60);
    this.render(1 / 60);
    this.drawMinimap();
  }
  debugTeleport(x: number, z: number, yaw: number) {
    this.player.x = x;
    this.player.z = z;
    this.player.yaw = this.camYaw = yaw;
    this.player.vx = this.player.vz = 0;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
  }
  debugHeat(v: number) {
    this.police.addHeat(v);
  }
  /** Render from an explicit viewpoint (tests only). */
  debugView(pos: number[], look: number[], fov = 55) {
    this.frozen = true;
    this.camera.position.set(pos[0], pos[1], pos[2]);
    this.camera.lookAt(look[0], look[1], look[2]);
    this.camera.fov = fov;
    this.camera.updateProjectionMatrix();
    this.camFocusValid = false;
    this.atmos.update(0, this.time, new THREE.Vector3(look[0], 0, look[2]), this.camera);
    this.particles.setViewport(this.renderer.domElement.height, fov);
    const f = new THREE.Vector3(look[0], 0, look[2]);
    this.people.update(0.001, this.camera, f, [], this.city);
    this.render(1 / 60);
  }
  /** Parks traffic and disables police so handling tests are not disturbed. */
  debugState() {
    const p = this.player;
    return { x: p.x, z: p.z, yaw: p.yaw, vF: p.forward, vR: p.lateral, speed: p.speed, hp: p.health, wheel: p.wheel, w: p.yawRate };
  }
  debugWorld(solid: boolean) {
    this.city.colliders.enabled = solid;
  }
  debugIsolate(on: boolean) {
    this.frozen = true;
    this.police.enabled = !on;
    this.traffic.enabled = !on;
    this.director.eventsEnabled = !on;
    for (const c of this.traffic.cars) {
      c.active = !on && c.active;
      c.model.root.visible = !on;
    }
  }
  debugPlace(x: number, z: number, yaw: number, speed: number) {
    const p = this.player;
    p.reset(x, z, yaw);
    p.y = this.city.ground(x, z).y;
    p.vx = Math.sin(yaw) * speed;
    p.vz = Math.cos(yaw) * speed;
    this.phase = "playing";
    this.camYaw = yaw;
    this.camFocusValid = false;
    this.driftCamBlend = 0;
  }
  /** Runs the simulation without rendering and returns samples of the player's state. */
  debugTrace(seconds: number, input: Partial<Input>, every = 0.1) {
    this.frozen = true;
    this.touch = { ...NO_INPUT, ...input };
    const out: number[][] = [];
    const p = this.player;
    const n = Math.round(seconds * 60), k = Math.round(every * 60);
    let hp0 = p.health;
    for (let i = 0; i <= n; i++) {
      if (i % k === 0) out.push([+(i / 60).toFixed(2), +p.x.toFixed(2), +p.z.toFixed(2), +p.yaw.toFixed(3), +(p.speed * 3.6).toFixed(0), +p.forward.toFixed(1), +p.lateral.toFixed(1), +p.wheel.toFixed(2), +(hp0 - p.health).toFixed(0)]);
      this.update(1 / 60);
    }
    return out;
  }
  debugInfo() {
    const p = this.player;
    const info = this.renderer.info;
    info.autoReset = false;
    info.reset();
    this.render(1 / 60);
    const perf = { calls: info.render.calls, tris: info.render.triangles };
    info.autoReset = true;
    return {
      x: +p.x.toFixed(1), z: +p.z.toFixed(1), yaw: +p.yaw.toFixed(2), speed: +(p.speed * 3.6).toFixed(0), health: +p.health.toFixed(0),
      phase: this.phase, stars: this.police.stars, pursuit: this.police.pursuit,
      cops: this.police.cops.filter((c) => c.active).map((c) => [Math.round(c.x), Math.round(c.z), Math.round(Math.hypot(c.x - p.x, c.z - p.z))]),
      ...perf,
    };
  }

  dispose() {
    this.disposed = true;
    this.setShowroom(false);
    cancelAnimationFrame(this.raf);
    window.removeEventListener("pointerdown", this.onShowroomPointerDown);
    window.removeEventListener("wheel", this.onShowroomWheel);
    window.removeEventListener("pointermove", this.onShowroomPointerMove);
    window.removeEventListener("pointerup", this.onShowroomPointerUp);
    window.removeEventListener("keydown", this.onKeyDown);
    window.removeEventListener("keyup", this.onKeyUp);
    window.removeEventListener("blur", this.onBlur);
    window.removeEventListener("resize", this.resize);
    this.audio.stop();
    this.post?.dispose();
    this.post = null;
    this.atmos.dispose();
    this.speedLines.dispose();
    // Collect the live scene before subsystem cleanup removes individual models.
    // This catches invisible traffic, race scenery and crew tags as well as static batches.
    disposeObjectTree(this.scene);
    this.showroom.dispose();
    this.remotes.dispose();
    this.director.reset();
    this.race?.side.dispose();
    this.race = null;
    this.player.model?.dispose();
    this.factory.dispose();
    this.scene.clear();
    this.renderer.dispose();
    this.renderer.forceContextLoss();
    this.renderer.domElement.remove();
  }
}
