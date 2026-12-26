export type TimeOfDay = "day" | "golden" | "night" | "cycle";
export type Weather = "clear" | "rain" | "fog" | "dynamic";
export type Quality = "low" | "medium" | "high";
import type { Guidance } from "./nav";
import type { District } from "./roads";

export type Mode = "pursuit" | "checkpoint" | "freeroam" | "mission" | "race";
export type Difficulty = "rookie" | "pro" | "legend";
export type CarId = "vesper" | "kestrel" | "brutus" | "meridian" | "bastion" | "halcyon";
export type BodyStyle = "coupe" | "hatch" | "muscle" | "super" | "sedan" | "suv" | "van";
export type Tone = "gold" | "red" | "cyan" | "green" | "white";
export type PursuitState = "none" | "chase" | "searching" | "cooldown" | "escape";
export type GamePhase = "menu" | "countdown" | "playing" | "arrest" | "wreck" | "over";
export type RunResult = "arrested" | "totaled" | "finished" | "timeout" | "mission" | "race";
export interface RaceRow { id: string; name: string; color: string; me: boolean; lap: number; status: string; gap: string }
export interface RaceHud {
  track: string; pos: number; of: number; lap: number; laps: number; time: number; best: number; last: number;
  wrongWay: boolean; offTrack: boolean; finished: boolean; ends: number; board: RaceRow[];
  map: string; mapW: number; mapH: number; dots: { x: number; y: number; color: string; me: boolean }[]; gate: [number, number];
}
export interface MissionHud { brief: string; kind: string; title: string; icon: string; line: string; value: string; bar: number | null; danger: boolean }
export interface MissionResult {
  id: string; name: string; kind: string; won: boolean; detail: string; cash: number; time: number; best: number | null; newBest: boolean; first: boolean;
  reputation?: number; position?: number; rivalDefeated?: string[]; unlockedCar?: CarId; milestones?: string[];
}

/** Free-roam opportunities use the same road, vehicle, police and reward systems as career events. */
export type WorldEventKind = "drop" | "racer" | "courier" | "race" | "sprint" | "camera" | "drift" | "timetrial" | "highway" | "rival" | "police";
export interface WorldOpportunity {
  id: string; kind: WorldEventKind; name: string; district: District; brief: string; icon: string;
  x: number; z: number; start: { x: number; z: number; yaw: number }; finish: { x: number; z: number; name: string };
  reward: number; reputation: number; difficulty: 1 | 2 | 3 | 4 | 5; expires: number;
  rivalId?: string; target?: number; timeLimit?: number; minKmh?: number; zoneId?: string; cameraId?: string;
}
export interface WorldMapEvent extends WorldOpportunity { distance: number; active: boolean; rewardFactor: number }
export interface WorldPrompt {
  id: string; name: string; kind: string; icon: string; brief: string; reward: number; rewardFactor: number; difficulty: number;
}

export interface CarSpec {
  id: CarId;
  name: string;
  tagline: string;
  body: BodyStyle;
  topSpeed: number; // m/s
  accel: number;
  handling: number;
  nitro: number;
  brake: number;
  mass: number;
  grip: number;
  drift: number;
  color: string;
  price: number;
  level: number;
  /** Career-only unlocks; handling and performance values remain unchanged. */
  unlockEvents?: string[];
  unlockRivals?: string[];
}

export type PaintFinish = "solid" | "metallic" | "pearl" | "matte";
export type WheelFinish = "chrome" | "satin" | "black" | "gold";
export type BodyModId = "stock" | "splitter" | "skirts" | "wing";
export type DecalId = "none" | "stripe" | "flame" | "number";

export interface CarAppearance {
  color: string;
  finish: PaintFinish;
  rim: number;
  rimColor: string;
  rimFinish: WheelFinish;
  bodyMod: BodyModId;
  decal: DecalId;
}

/** The first five fields are the original save format. New fields are optional
 * so older callers can still construct a Settings object; all are normalised on load. */
export interface Upgrades {
  engine: number; speed: number; handling: number; brakes: number; nitro: number;
  transmission?: number; suspension?: number; tyres?: number;
}

export interface Settings {
  carId: CarId;
  /** New shared appearance record; legacy fields remain for save/peer compatibility. */
  appearance?: CarAppearance;
  color: string;
  mode: Mode;
  difficulty: Difficulty;
  timeOfDay: TimeOfDay;
  weather: Weather;
  traffic: number;
  /** Optional ambient pressure in ordinary street races; scripted pursuits always override it. */
  policeRaces: boolean;
  quality: Quality;
  upgrades: Upgrades;
  rim: number;
  rimColor: string;
  master: number;
  music: number;
  sfx: number;
  shake: number;
}

export interface Input {
  throttle: boolean;
  brake: boolean;
  left: boolean;
  right: boolean;
  nitro: boolean;
  handbrake: boolean;
}

export interface Popup { id: number; title: string; sub: string; tone: Tone; big: boolean; born: number }
export interface RadioLine { id: number; who: string; text: string; born: number }

export interface CrewMember {
  id: string; name: string; color: string; score: number; stars: number; hp: number;
  status: string; me: boolean; host: boolean; cp: number; dist: number;
}

export interface Toast { id: number; kind: "achievement" | "level" | "reward"; title: string; sub: string; born: number }
export interface ActivityHud { title: string; value: string; sub: string }

export interface HudState {
  phase: GamePhase;
  paused: boolean;
  speed: number;
  rpm: number;
  gear: number;
  heat: number;
  stars: number;
  pursuit: PursuitState;
  /** 0..1 search or escape progress, depending on the current pursuit state. */
  pursuitProgress: number;
  cooldown: number;
  bounty: number;
  cash: number;
  rep: number;
  score: number;
  nitro: number;
  health: number;
  cops: number;
  heli: boolean;
  time: number;
  distance: number;
  takedowns: number;
  nearMisses: number;
  drift: number;
  driftTotal: number;
  maxSpeed: number;
  smashed: number;
  escapes: number;
  topStars: number;
  busted: number;
  combo: number;
  comboMult: number;
  nitroActive: boolean;
  drifting: boolean;
  slowmo: boolean;
  photo: boolean;
  camera: number;
  tiresBlown: boolean;
  offroad: boolean;
  muted: boolean;
  street: string;
  countdown: number;
  popups: Popup[];
  crew: CrewMember[];
  teamScore: number;
  level: number;
  xpFrac: number;
  xpTotal: number;
  wallet: number;
  activity: ActivityHud | null;
  hidden: boolean;
  grace: number;
  copDist: number;
  copAngle: number;
  highway: boolean;
  toasts: Toast[];
  partsFound: number;
  radio: RadioLine | null;
  checkpoint: { index: number; total: number; distance: number; timeLeft: number } | null;
  nav: Guidance | null;
  mission: MissionHud | null;
  race: RaceHud | null;
  prompt: { id: string; name: string; kind: string; icon: string; brief: string } | null;
  worldPrompt: WorldPrompt | null;
  district: string;
  /** Recent player activity and the current district's relative bustle, 0..1. */
  worldActivity: number;
  districtActivity: number;
  /** Dynamic opportunities and their map are local free-roam content only. */
  worldMapAvailable: boolean;
}

export interface RunStats {
  result: RunResult;
  levelUp?: number | null;
  mission?: MissionResult | null;
  score: number;
  cash: number;
  rep: number;
  time: number;
  distance: number;
  takedowns: number;
  nearMisses: number;
  maxSpeed: number;
  bounty: number;
  drift: number;
  smashed: number;
  escapes: number;
  topStars: number;
  /** Police rewards are claimed once per UTC day; these fields carry that bonus into the result screen. */
  bonusXp?: number;
  bonusReputation?: number;
  position?: number;
}
