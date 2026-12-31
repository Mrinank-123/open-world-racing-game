import { CARS } from "./vehicles";
import { MISSIONS } from "./missions";
import { CAREER_RIVALS } from "./career";
import { BOSSES } from "./bosses";
import {
  RIM_COLORS, UPGRADE_COST, UPGRADE_KEYS, UPGRADE_LABEL, appearanceFromSettings, defaultAppearance,
  canonicalUpgradeKey, normalizeAppearanceForBody, normalizeUpgrades, upgradePriceFor, upgradeLevel, withUpgradeLevel, type UpgradeInput, type UpgradeKey,
} from "./garage";
import type { CarAppearance, CarId, Difficulty, Mode, Quality, RaceDifficulty, RunStats, Settings, TimeOfDay, Upgrades, Weather, WorldEventKind } from "./types";
import {
  CHAMPIONSHIPS, championshipById, championshipPoints, championshipResultsValid, championshipReward, championshipStandings, championshipUnlocked,
  createChampionshipSave, normalizeChampionshipSave, type ChampionshipHistory, type ChampionshipResult, type ChampionshipSave, type ChampionshipStanding,
} from "./championships";

export { RIM_COLORS, UPGRADE_COST, UPGRADE_KEYS, UPGRADE_LABEL };
export type { UpgradeKey };
const STORE = "fugitive-coast-save-v2";
const BACKUP_STORE = "fugitive-coast-save-v2-backup";
const OLD_STORE = "fugitive-coast-save";
const CAR_IDS = new Set<CarId>(CARS.map((c) => c.id));

interface CarSave { upgrades: Upgrades; color: string; rim: number; rimColor: string; appearance: CarAppearance }
interface Prefs { mode: Mode; difficulty: Difficulty; raceDifficulty: RaceDifficulty; raceAssist: boolean; timeOfDay: TimeOfDay; weather: Weather; traffic: number; policeRaces: boolean; quality: Quality; master: number; music: number; sfx: number; shake: number }
export interface PurchaseRecord {
  id: string; kind: "car" | "upgrade"; carId: CarId; key?: UpgradeKey; name: string; cost: number; at: number;
}
export interface CareerEventSave {
  attempts: number; wins: number; bestTime: number | null; bestScore: number; bestPosition: number; lastPlayed: number; lastResult: "won" | "lost" | null;
}
export interface RivalSave {
  defeated: boolean; wins: number; losses: number; reputation: number;
  encounters?: number; bestTime?: number | null; lastPlayed?: number; lastResult?: "won" | "lost" | null;
}
export interface WorldEventSave {
  kind: WorldEventKind; attempts: number; wins: number; bestTime: number | null; bestScore: number; lastPlayed: number; lastResult: "won" | "lost" | null;
}
export interface WorldSave { events: Record<string, WorldEventSave> }
export const WORLD_REPLAY_LIMIT = 3;
export const WORLD_COOLDOWN_MS = 120_000;
const WORLD_KINDS: WorldEventKind[] = ["drop", "racer", "courier", "race", "sprint", "camera", "drift", "timetrial", "highway", "rival", "police"];
export interface CareerRace {
  id: string; eventId: string; name: string; kind: string; won: boolean; position: number; time: number; score: number;
  cash: number; reputation: number; carId: CarId; at: number; rivals: string[];
}
export interface CareerSave {
  events: Record<string, CareerEventSave>; rivals: Record<string, RivalSave>; milestones: string[];
  /** One paid police escape per UTC day prevents repeat-farming without hiding later escapes. */
  policeDay: string; policeEscapes: number;
}
export interface SaveData {
  v: 2; name: string; cash: number; xp: number; reputation: number; sel: CarId; owned: CarId[]; cars: Partial<Record<CarId, CarSave>>; prefs: Prefs;
  stats: Record<string, number>; ach: Record<string, number>; rec: Record<string, number>; parts: string[]; found: string[]; best: number;
  career: CareerSave; world: WorldSave; races: CareerRace[]; purchases: PurchaseRecord[];
  /** Persistent multi-race championships, separate from single-event career records. */
  championships: Record<string, ChampionshipSave>; championshipHistory: ChampionshipHistory[];
}
export interface Notice { kind: "achievement" | "level" | "reward"; title: string; sub: string }

export interface Achievement { id: string; name: string; desc: string; key: string; target: number; cash: number; xp: number; icon: string }
export const ACHIEVEMENTS: Achievement[] = [
  { id: "esc1", name: "First Getaway", desc: "Escape your first police pursuit", key: "escapes", target: 1, cash: 500, xp: 150, icon: "🚓" },
  { id: "esc5", name: "Ghost Rider", desc: "Escape five police pursuits", key: "escapes", target: 5, cash: 2500, xp: 600, icon: "👻" },
  { id: "escHot", name: "Heat Seeker", desc: "Escape a pursuit at Heat 4 or higher", key: "escapesHot", target: 1, cash: 3000, xp: 800, icon: "🔥" },
  { id: "spd250", name: "Redline", desc: "Reach 250 km/h", key: "topSpeed", target: 250, cash: 2000, xp: 500, icon: "⚡" },
  { id: "drift150", name: "Long Slide", desc: "Hold one drift for 150 m", key: "driftBest", target: 150, cash: 1500, xp: 400, icon: "🌀" },
  { id: "zone", name: "Zone Master", desc: "Score 2,000 in a drift zone", key: "zoneBest", target: 2000, cash: 2000, xp: 500, icon: "🏁" },
  { id: "cams5", name: "Flash Bang", desc: "Trigger 5 speed cameras", key: "speedCams", target: 5, cash: 1500, xp: 400, icon: "📸" },
  { id: "trapGold", name: "Gold Trap", desc: "Earn a gold medal at a speed trap", key: "trapGold", target: 1, cash: 2000, xp: 500, icon: "🥇" },
  { id: "take10", name: "Cop Crusher", desc: "Disable 10 police units", key: "takedowns", target: 10, cash: 3000, xp: 700, icon: "💥" },
  { id: "jump40", name: "Airtime", desc: "Jump 40 m in one go", key: "jumpBest", target: 40, cash: 1500, xp: 400, icon: "🛫" },
  { id: "parts8", name: "Parts Hunter", desc: "Collect 8 car parts", key: "partsCount", target: 8, cash: 2000, xp: 500, icon: "⚙️" },
  { id: "bb10", name: "Brand Breaker", desc: "Smash 10 billboards", key: "billboards", target: 10, cash: 1500, xp: 400, icon: "🪧" },
  { id: "gate5", name: "Shortcut King", desc: "Smash through 5 gates", key: "gates", target: 5, cash: 1500, xp: 400, icon: "🚧" },
  { id: "tour", name: "Tourist", desc: "Discover 6 landmarks", key: "foundCount", target: 6, cash: 2000, xp: 500, icon: "🧭" },
  { id: "beacon", name: "Beacon Runner", desc: "Finish a Beacon Run", key: "beacons", target: 1, cash: 1500, xp: 400, icon: "📍" },
  { id: "job1", name: "Open for Business", desc: "Complete your first mission", key: "missions", target: 1, cash: 800, xp: 200, icon: "🗺️" },
  { id: "job10", name: "Professional", desc: "Win ten missions", key: "missions", target: 10, cash: 4000, xp: 900, icon: "💼" },
  { id: "rival1", name: "Rival Down", desc: "Beat an underground boss", key: "rivals", target: 1, cash: 1500, xp: 400, icon: "⚔️" },
  { id: "rival5", name: "Coast Champion", desc: "Beat five underground bosses", key: "rivals", target: 5, cash: 10000, xp: 2000, icon: "🏆" },
  { id: "events5", name: "Opportunist", desc: "Win five random street events", key: "events", target: 5, cash: 2500, xp: 600, icon: "🎲" },
  { id: "tourAll", name: "Cartographer", desc: "Discover 14 landmarks", key: "foundCount", target: 14, cash: 5000, xp: 1200, icon: "🌍" },
  { id: "parts30", name: "Scavenger", desc: "Collect 28 car parts", key: "partsCount", target: 28, cash: 6000, xp: 1200, icon: "🔩" },
  { id: "race1", name: "Green Light", desc: "Finish a multiplayer track race", key: "races", target: 1, cash: 1000, xp: 300, icon: "🏁" },
  { id: "raceWin", name: "Top Step", desc: "Win a multiplayer track race", key: "raceWins", target: 1, cash: 2500, xp: 600, icon: "🥇" },
  { id: "crew", name: "Better Together", desc: "Finish a run with a crew", key: "crewRuns", target: 1, cash: 1000, xp: 300, icon: "👥" },
  { id: "cars3", name: "Garage Party", desc: "Own three cars", key: "carsOwned", target: 3, cash: 2500, xp: 600, icon: "🏎️" },
  { id: "cars8", name: "Street Cred Fleet", desc: "Own eight cars", key: "carsOwned", target: 8, cash: 8000, xp: 1200, icon: "🚗" },
  { id: "cars15", name: "Half the Showroom", desc: "Own fifteen cars", key: "carsOwned", target: 15, cash: 20000, xp: 2500, icon: "🏙️" },
  { id: "cars24", name: "Collection Royalty", desc: "Own twenty-four cars", key: "carsOwned", target: 24, cash: 50000, xp: 4000, icon: "👑" },
  { id: "lvl5", name: "Rising Star", desc: "Reach level 5", key: "level", target: 5, cash: 2500, xp: 0, icon: "⭐" },
  { id: "lvl10", name: "Legend of the Coast", desc: "Reach level 10", key: "level", target: 10, cash: 8000, xp: 0, icon: "👑" },
];
/** Stats that keep the highest value instead of adding up. */
const MAX_STATS = new Set(["topSpeed", "driftBest", "jumpBest", "zoneBest", "level", "partsCount", "foundCount", "carsOwned"]);

export const xpForLevel = (l: number) => 250 * l * (l - 1);
export const levelFor = (xp: number) => {
  let l = 1;
  while (xp >= xpForLevel(l + 1)) l++;
  return l;
};

const emptyCareer = (): CareerSave => ({ events: {}, rivals: {}, milestones: [], policeDay: "", policeEscapes: 0 });
const emptyWorld = (): WorldSave => ({ events: {} });
const defaults = (): SaveData => ({
  v: 2, name: `Driver${100 + Math.floor(Math.random() * 900)}`, cash: 2500, xp: 0, reputation: 0, sel: "vesper", owned: ["vesper"], cars: {},
  prefs: {
    mode: "freeroam", difficulty: "pro", raceDifficulty: "normal", raceAssist: true, timeOfDay: "golden", weather: "clear", traffic: 0.5, policeRaces: false,
    quality: typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "low" : (navigator.hardwareConcurrency || 4) >= 8 ? "high" : "medium",
    master: 0.9, music: 0.7, sfx: 0.9, shake: 1,
  },
  stats: {}, ach: {}, rec: {}, parts: [], found: [], best: 0,
  career: emptyCareer(), world: emptyWorld(), races: [], purchases: [], championships: {}, championshipHistory: [],
});

const object = (v: unknown): Record<string, unknown> => v && typeof v === "object" && !Array.isArray(v) ? v as Record<string, unknown> : {};
const number = (v: unknown, fallback = 0) => typeof v === "number" && Number.isFinite(v) ? v : fallback;
const nonNegative = (v: unknown, fallback = 0) => Math.max(0, number(v, fallback));
const stringList = (v: unknown) => Array.isArray(v) ? [...new Set(v.filter((x): x is string => typeof x === "string"))] : [];
const choice = <T extends string>(v: unknown, values: readonly T[], fallback: T): T => values.includes(v as T) ? v as T : fallback;
const clampNumber = (v: unknown, fallback: number, min: number, max: number) => Math.max(min, Math.min(max, number(v, fallback)));
const SAVE_KEYS = ["v", "name", "cash", "xp", "reputation", "owned", "sel", "cars", "prefs", "stats", "ach", "rec", "parts", "found", "best", "career", "world", "races", "purchases", "championships", "championshipHistory", "rep"] as const;
const looksLikeSave = (value: unknown): boolean => {
  if (!value || typeof value !== "object" || Array.isArray(value)) return false;
  const save = value as Record<string, unknown>;
  return SAVE_KEYS.some((key) => key in save);
};

function normalizePrefs(value: unknown, base: Prefs): Prefs {
  const p = object(value);
  return {
    mode: choice(p.mode, ["freeroam", "pursuit", "checkpoint", "mission", "race"] as const, base.mode),
    difficulty: choice(p.difficulty, ["rookie", "pro", "legend"] as const, base.difficulty),
    raceDifficulty: choice(p.raceDifficulty, ["easy", "normal", "hard", "expert"] as const, base.raceDifficulty),
    raceAssist: typeof p.raceAssist === "boolean" ? p.raceAssist : base.raceAssist,
    timeOfDay: choice(p.timeOfDay, ["day", "golden", "night", "cycle"] as const, base.timeOfDay),
    weather: choice(p.weather, ["clear", "rain", "fog", "dynamic"] as const, base.weather),
    traffic: clampNumber(p.traffic, base.traffic, 0, 1), policeRaces: typeof p.policeRaces === "boolean" ? p.policeRaces : base.policeRaces,
    quality: choice(p.quality, ["low", "medium", "high", "ultra"] as const, base.quality),
    master: clampNumber(p.master, base.master, 0, 1), music: clampNumber(p.music, base.music, 0, 1),
    sfx: clampNumber(p.sfx, base.sfx, 0, 1), shake: clampNumber(p.shake, base.shake, 0, 1.5),
  };
}

function normalizeCareer(value: unknown): CareerSave {
  const c = object(value), events: CareerSave["events"] = {}, rivals: CareerSave["rivals"] = {};
  for (const [id, raw] of Object.entries(object(c.events))) {
    const e = object(raw);
    events[id] = {
      attempts: Math.floor(nonNegative(e.attempts)), wins: Math.floor(nonNegative(e.wins)),
      bestTime: typeof e.bestTime === "number" && Number.isFinite(e.bestTime) && e.bestTime > 0 ? e.bestTime : null,
      bestScore: nonNegative(e.bestScore), bestPosition: Math.max(1, Math.floor(nonNegative(e.bestPosition, 999))), lastPlayed: nonNegative(e.lastPlayed),
      lastResult: e.lastResult === "won" || e.lastResult === "lost" ? e.lastResult : null,
    };
  }
  for (const [id, raw] of Object.entries(object(c.rivals))) {
    const r = object(raw);
    rivals[id] = {
      defeated: r.defeated === true, wins: Math.floor(nonNegative(r.wins)), losses: Math.floor(nonNegative(r.losses)), reputation: nonNegative(r.reputation),
      encounters: Math.floor(nonNegative(r.encounters)), bestTime: typeof r.bestTime === "number" && Number.isFinite(r.bestTime) && r.bestTime > 0 ? r.bestTime : null,
      lastPlayed: nonNegative(r.lastPlayed), lastResult: r.lastResult === "won" || r.lastResult === "lost" ? r.lastResult : null,
    };
  }
  return {
    events, rivals, milestones: stringList(c.milestones), policeDay: typeof c.policeDay === "string" ? c.policeDay.slice(0, 10) : "",
    policeEscapes: Math.floor(nonNegative(c.policeEscapes)),
  };
}

function normalizeWorld(value: unknown): WorldSave {
  const events: WorldSave["events"] = {};
  const entries = Object.entries(object(object(value).events)).sort((a, b) => nonNegative(object(b[1]).lastPlayed) - nonNegative(object(a[1]).lastPlayed)).slice(0, 120);
  for (const [id, raw] of entries) {
    const e = object(raw);
    events[id.slice(0, 100)] = {
      kind: choice(e.kind, WORLD_KINDS, "race"),
      attempts: Math.floor(nonNegative(e.attempts)), wins: Math.floor(nonNegative(e.wins)),
      bestTime: typeof e.bestTime === "number" && Number.isFinite(e.bestTime) && e.bestTime > 0 ? e.bestTime : null,
      bestScore: nonNegative(e.bestScore), lastPlayed: nonNegative(e.lastPlayed),
      lastResult: e.lastResult === "won" || e.lastResult === "lost" ? e.lastResult : null,
    };
  }
  return { events };
}

function normalizePurchases(value: unknown): PurchaseRecord[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw, index) => {
    const p = object(raw), carId = p.carId as CarId;
    const kind: PurchaseRecord["kind"] | null = p.kind === "car" ? "car" : p.kind === "upgrade" ? "upgrade" : null;
    if (!CAR_IDS.has(carId) || !kind) return [];
    const key = UPGRADE_KEYS.includes(p.key as UpgradeKey) ? p.key as UpgradeKey : undefined;
    return [{
      id: typeof p.id === "string" && p.id ? p.id.slice(0, 100) : `purchase-${index}-${nonNegative(p.at)}`,
      kind, carId, key, name: typeof p.name === "string" ? p.name.slice(0, 80) : carId,
      cost: Math.floor(nonNegative(p.cost)), at: Math.floor(nonNegative(p.at)),
    }];
  }).slice(-100);
}

function normalizeChampionships(value: unknown): Record<string, ChampionshipSave> {
  const out: Record<string, ChampionshipSave> = {};
  for (const [id, raw] of Object.entries(object(value)).slice(0, CHAMPIONSHIPS.length)) {
    const save = normalizeChampionshipSave(raw);
    if (save && save.id === id) out[id] = save;
  }
  return out;
}

function normalizeChampionshipHistory(value: unknown): ChampionshipHistory[] {
  if (!Array.isArray(value)) return [];
  return value.flatMap((raw, index) => {
    const h = object(raw), def = championshipById(typeof h.championshipId === "string" ? h.championshipId : "");
    if (!def) return [];
    const position = Math.max(1, Math.floor(nonNegative(h.position, 99)));
    return [{
      id: typeof h.id === "string" && h.id ? h.id.slice(0, 120) : `championship-${index}-${nonNegative(h.completedAt)}`,
      championshipId: def.id, name: typeof h.name === "string" && h.name ? h.name.slice(0, 100) : def.name,
      position, points: nonNegative(h.points), cash: nonNegative(h.cash), reputation: nonNegative(h.reputation),
      startedAt: nonNegative(h.startedAt), completedAt: nonNegative(h.completedAt),
    }];
  }).slice(-100);
}

function normalizeSave(value: unknown, base: SaveData): SaveData {
  const s = object(value), owned = stringList(s.owned).filter((id): id is CarId => CAR_IDS.has(id as CarId));
  if (!owned.includes("vesper")) owned.unshift("vesper");
  const cars: SaveData["cars"] = {};
  for (const [id, raw] of Object.entries(object(s.cars))) {
    if (!CAR_IDS.has(id as CarId)) continue;
    const carId = id as CarId, c = object(raw), spec = CARS.find((car) => car.id === carId) ?? CARS[0];
    const fallback = defaultAppearance(spec);
    const legacy = {
      color: typeof c.color === "string" ? c.color : fallback.color,
      rim: typeof c.rim === "number" ? c.rim : fallback.rim,
      rimColor: typeof c.rimColor === "string" ? c.rimColor : fallback.rimColor,
    };
    const appearance = normalizeAppearanceForBody({ ...legacy, ...object(c.appearance) }, spec.body, fallback);
    cars[carId] = {
      upgrades: normalizeUpgrades(c.upgrades), color: appearance.color, rim: appearance.rim, rimColor: appearance.rimColor, appearance,
    };
  }
  const numeric = (v: unknown) => Object.fromEntries(Object.entries(object(v)).filter(([, n]) => typeof n === "number" && Number.isFinite(n)) as [string, number][]);
  const races: CareerRace[] = Array.isArray(s.races) ? s.races.flatMap((raw) => {
    const r = object(raw), carId = r.carId as CarId;
    if (typeof r.eventId !== "string" || typeof r.name !== "string" || !CAR_IDS.has(carId)) return [];
    return [{ id: typeof r.id === "string" ? r.id.slice(0, 80) : `${Date.now()}-${Math.random()}`, eventId: r.eventId.slice(0, 80), name: r.name.slice(0, 100), kind: typeof r.kind === "string" ? r.kind.slice(0, 40) : "race", won: r.won === true, position: Math.max(1, Math.floor(nonNegative(r.position, 1))), time: nonNegative(r.time), score: nonNegative(r.score), cash: nonNegative(r.cash), reputation: nonNegative(r.reputation), carId, at: nonNegative(r.at), rivals: stringList(r.rivals).slice(0, 12) }];
  }).slice(-100) : [];
  return {
    ...base, name: typeof s.name === "string" && s.name.trim() ? s.name.slice(0, 14) : base.name,
    cash: nonNegative(s.cash, base.cash), xp: nonNegative(s.xp, base.xp), reputation: nonNegative(s.reputation, base.reputation), best: nonNegative(s.best, base.best),
    owned, sel: owned.includes(s.sel as CarId) ? s.sel as CarId : "vesper", cars, prefs: normalizePrefs(s.prefs, base.prefs),
    stats: { ...numeric(s.stats), level: levelFor(nonNegative(s.xp, base.xp)), carsOwned: owned.length, partsCount: stringList(s.parts).length, foundCount: stringList(s.found).length }, ach: numeric(s.ach), rec: numeric(s.rec), parts: stringList(s.parts), found: stringList(s.found),
    career: normalizeCareer(s.career), world: normalizeWorld(s.world), races, purchases: normalizePurchases(s.purchases),
    championships: normalizeChampionships(s.championships), championshipHistory: normalizeChampionshipHistory(s.championshipHistory),
  };
}

export class Progress {
  data: SaveData;
  onNotify: ((n: Notice) => void) | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private saveTimer = 0;

  constructor() {
    this.data = this.load();
    this.data.stats.level = levelFor(this.data.xp);
    this.data.stats.carsOwned = this.data.owned.length;
    this.data.stats.partsCount = this.data.parts.length;
    this.data.stats.foundCount = this.data.found.length;
    this.migrateLegacyCareer();
  }

  private migrateLegacyCareer() {
    const now = Date.now();
    for (const mission of MISSIONS) {
      const legacy = mission.kind === "drift"
        ? this.data.rec[`mission:${mission.id}:score`] ?? this.data.rec[`mission:${mission.id}`]
        : this.data.rec[`mission:${mission.id}`];
      if (legacy === undefined) continue;
      if (!this.data.career.events[mission.id]) this.data.career.events[mission.id] = {
        attempts: 1, wins: 1, bestTime: mission.kind === "drift" ? null : legacy,
        bestScore: mission.kind === "drift" ? legacy : 0, bestPosition: 1, lastPlayed: now, lastResult: "won",
      };
      if (mission.kind === "rival" && !this.data.career.rivals[mission.id]) this.data.career.rivals[mission.id] = {
        defeated: true, wins: 1, losses: 0, reputation: 50,
      };
    }
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private touch() {
    this.version++;
    this.listeners.forEach((f) => f());
    window.clearTimeout(this.saveTimer);
    this.saveTimer = window.setTimeout(() => this.save(), 250);
  }
  private save() {
    try {
      const serialized = JSON.stringify(this.data);
      const previous = localStorage.getItem(STORE);
      if (previous) {
        try {
          if (looksLikeSave(JSON.parse(previous))) localStorage.setItem(BACKUP_STORE, previous);
        } catch { /* retain the last known-good backup */ }
      } else localStorage.setItem(BACKUP_STORE, serialized);
      localStorage.setItem(STORE, serialized);
    } catch {
      /* private mode or storage quota: the in-memory profile remains usable */
    }
  }
  flush() {
    window.clearTimeout(this.saveTimer);
    this.save();
  }

  private load(): SaveData {
    const base = defaults();
    // Try the current save, its last-known-good copy, then the original v1 profile.
    for (const key of [STORE, BACKUP_STORE, OLD_STORE]) {
      let raw: string | null = null;
      try { raw = localStorage.getItem(key); } catch { return base; }
      if (!raw) continue;
      try {
        const parsed = JSON.parse(raw) as unknown;
        if (!looksLikeSave(parsed)) continue;
        if (key === OLD_STORE) {
          const old = object(parsed);
          base.name = typeof old.name === "string" && old.name ? old.name.slice(0, 14) : base.name;
          base.best = nonNegative(old.best, base.best);
          base.cash += nonNegative(old.rep) * 40;
          base.xp = nonNegative(old.rep) * 4;
        }
        return normalizeSave(parsed, base);
      } catch {
        // A damaged primary save must not hide a valid backup or old profile.
      }
    }
    return base;
  }

  reset() {
    const keepName = this.data.name, keepPrefs = this.data.prefs;
    this.data = defaults();
    this.data.name = keepName;
    this.data.prefs = keepPrefs;
    this.data.stats.level = 1;
    this.data.stats.carsOwned = 1;
    this.touch();
    this.flush();
    // A deliberate new game must not leave the old profile recoverable as a backup.
    try { localStorage.setItem(BACKUP_STORE, JSON.stringify(this.data)); } catch { /* storage unavailable */ }
  }

  // ------------------------------------------------------------------ settings bridge
  private look(id: CarId): CarSave {
    const spec = CARS.find((c) => c.id === id) ?? CARS[0];
    const fallback = defaultAppearance(spec);
    const saved = this.data.cars[id];
    if (!saved) return { upgrades: normalizeUpgrades({}), color: fallback.color, rim: fallback.rim, rimColor: fallback.rimColor, appearance: fallback };
    const appearance = normalizeAppearanceForBody(saved.appearance ?? { color: saved.color, rim: saved.rim, rimColor: saved.rimColor }, spec.body, fallback);
    return { ...saved, upgrades: normalizeUpgrades(saved.upgrades), color: appearance.color, rim: appearance.rim, rimColor: appearance.rimColor, appearance };
  }
  settings(): Settings {
    const d = this.data, c = this.look(d.sel);
    return { ...d.prefs, carId: d.sel, color: c.color, rim: c.rim, rimColor: c.rimColor, appearance: { ...c.appearance }, upgrades: normalizeUpgrades(c.upgrades) };
  }
  /** Splits a Settings object coming from the UI back into preferences and the selected car's look. */
  update(s: Settings) {
    const d = this.data;
    const { carId, color: _color, rim: _rim, rimColor: _rimColor, appearance: _appearance, upgrades: _u, ...prefs } = s;
    void _color; void _rim; void _rimColor; void _appearance; void _u;
    d.prefs = { ...d.prefs, ...prefs };
    if (d.owned.includes(carId)) d.sel = carId;
    const c = this.look(d.sel), spec = CARS.find((car) => car.id === d.sel) ?? CARS[0];
    const appearance = normalizeAppearanceForBody(appearanceFromSettings(s), spec.body, defaultAppearance(spec));
    d.cars[d.sel] = { ...c, color: appearance.color, rim: appearance.rim, rimColor: appearance.rimColor, appearance, upgrades: normalizeUpgrades(c.upgrades) };
    this.touch();
  }
  select(id: CarId) {
    if (!this.data.owned.includes(id)) return;
    this.data.sel = id;
    this.touch();
  }
  setName(name: string) {
    this.data.name = name;
    this.touch();
  }

  // ------------------------------------------------------------------ economy
  get level() {
    return levelFor(this.data.xp);
  }
  levelProgress(extraXp = 0) {
    const xp = this.data.xp + extraXp, l = levelFor(xp);
    const a = xpForLevel(l), b = xpForLevel(l + 1);
    return { level: l, into: xp - a, need: b - a, frac: (xp - a) / (b - a) };
  }
  owns(id: CarId) {
    return this.data.owned.includes(id);
  }
  /** Vehicle requirements are career gates only; CARS performance values are never changed. */
  carUnlocked(id: CarId) {
    const spec = CARS.find((c) => c.id === id);
    if (!spec || this.level < spec.level) return false;
    if ((spec.unlockEvents ?? []).some((event) => !this.data.career.events[event]?.wins)) return false;
    if ((spec.unlockRivals ?? []).some((rival) => !this.data.career.rivals[rival]?.defeated)) return false;
    return true;
  }
  carLockReason(id: CarId): string | null {
    const spec = CARS.find((c) => c.id === id);
    if (!spec) return "Unknown car";
    if (this.level < spec.level) return `Reach level ${spec.level}`;
    const event = spec.unlockEvents?.find((id) => !this.data.career.events[id]?.wins);
    if (event) return `Win ${event.replace(/-/g, " ")}`;
    const rival = spec.unlockRivals?.find((id) => !this.data.career.rivals[id]?.defeated);
    if (rival) return `Defeat ${rival[0].toUpperCase()}${rival.slice(1)}`;
    return null;
  }
  private recordPurchase(kind: PurchaseRecord["kind"], carId: CarId, cost: number, key?: UpgradeKey) {
    const spec = CARS.find((c) => c.id === carId);
    const record: PurchaseRecord = {
      id: `${kind}-${carId}-${Date.now()}-${Math.random().toString(36).slice(2, 7)}`,
      kind, carId, key, cost, at: Date.now(), name: kind === "car" ? spec?.name ?? carId : `${spec?.name ?? carId} ${UPGRADE_LABEL[key!] ?? key}`,
    };
    this.data.purchases = [...this.data.purchases, record].slice(-100);
  }
  buyCar(id: CarId): string | null {
    const spec = CARS.find((c) => c.id === id);
    if (!spec) return "Unknown car";
    if (this.owns(id)) return "Already owned";
    const locked = this.carLockReason(id);
    if (locked) return locked;
    if (this.data.cash < spec.price) return "Not enough cash";
    // All checks happen before the first mutation: a failed purchase is atomic.
    this.data.cash -= spec.price;
    this.data.owned.push(id);
    this.data.sel = id;
    this.recordPurchase("car", id, spec.price);
    this.stat("carsOwned", this.data.owned.length, "max");
    this.touch();
    return null;
  }
  upgradeCost(id: CarId, key: UpgradeInput) {
    const canonical = canonicalUpgradeKey(key);
    if (!UPGRADE_KEYS.includes(canonical)) return null;
    const lvl = upgradeLevel(this.look(id).upgrades, canonical);
    if (lvl >= 4) return null;
    const spec = CARS.find((c) => c.id === id);
    return spec ? upgradePriceFor(spec, lvl) : UPGRADE_COST[lvl];
  }
  buyUpgrade(id: CarId, key: UpgradeInput): string | null {
    if (!this.owns(id)) return "Purchase this car first";
    const canonical = canonicalUpgradeKey(key);
    if (!UPGRADE_KEYS.includes(canonical)) return "Unknown upgrade";
    const cost = this.upgradeCost(id, canonical);
    if (cost === null) return "Already maxed";
    if (this.data.cash < cost) return "Not enough cash";
    const c = this.look(id), current = upgradeLevel(c.upgrades, canonical);
    const upgrades = withUpgradeLevel(c.upgrades, canonical, current + 1);
    this.data.cash -= cost;
    this.data.cars[id] = { ...c, upgrades };
    this.recordPurchase("upgrade", id, cost, canonical);
    this.touch();
    return null;
  }

  /** Sell a non-starter car without touching career events, XP, reputation or race history. */
  sellCar(id: CarId): string | null {
    const spec = CARS.find((c) => c.id === id);
    if (!spec || id === "vesper") return "The starter car cannot be sold";
    if (!this.owns(id)) return "You do not own this car";
    if (this.data.owned.length <= 1) return "Keep at least one car";
    // The refund is deliberately below the purchase price: repeated buy/sell
    // cycles cannot be used to manufacture career currency.
    const refund = Math.floor(spec.price * 0.35);
    this.data.cash += refund;
    this.data.owned = this.data.owned.filter((car) => car !== id);
    delete this.data.cars[id];
    if (this.data.sel === id) this.data.sel = "vesper";
    this.stat("carsOwned", this.data.owned.length, "max");
    this.touch();
    return null;
  }

  /** Reset only garage look/upgrade records; career and ownership remain intact. */
  resetCustomizations() {
    for (const id of this.data.owned) {
      const spec = CARS.find((car) => car.id === id) ?? CARS[0], appearance = defaultAppearance(spec);
      this.data.cars[id] = { upgrades: normalizeUpgrades({}), color: appearance.color, rim: appearance.rim, rimColor: appearance.rimColor, appearance };
    }
    this.touch();
  }
  resetGarage() { this.resetCustomizations(); }

  addCash(n: number) {
    this.data.cash += Math.round(n);
    this.touch();
  }
  addXp(n: number) {
    const before = this.level;
    this.data.xp += Math.round(n);
    const now = this.level;
    if (now > before) {
      this.stat("level", now, "max");
      const available = CARS.filter((c) => c.level === now && this.carUnlocked(c.id));
      this.onNotify?.({ kind: "level", title: `LEVEL ${now}`, sub: available.length ? `${available.map((c) => c.name).join(" • ")} available in garage` : "keep driving" });
    }
    this.touch();
  }
  addReputation(n: number) {
    this.data.reputation = Math.max(0, this.data.reputation + Math.round(n));
    this.touch();
  }

  // ------------------------------------------------------------------ championships
  championship(id: string): ChampionshipSave | null {
    return this.data.championships[id] ?? null;
  }

  championshipAvailable(id: string): { def: NonNullable<ReturnType<typeof championshipById>>; unlocked: boolean; reason: string | null } | null {
    const def = championshipById(id);
    if (!def) return null;
    const bossDefeated = Object.fromEntries(BOSSES.map((b) => [b.id,
      this.data.career.rivals[b.id]?.defeated === true || (this.data.career.events[b.challenge.missionId]?.wins ?? 0) > 0]));
    const unlocked = championshipUnlocked(def, this.level,
      Object.fromEntries(Object.entries(this.data.championships).map(([key, save]) => [key, save.completed])), bossDefeated);
    const bossGate = def.requiresBoss && !bossDefeated[def.requiresBoss]
      ? `Beat ${BOSSES.find((b) => b.id === def.requiresBoss)?.name ?? def.requiresBoss} on the ladder first` : null;
    const prerequisite = def.requiresChampionship && !this.data.championships[def.requiresChampionship]?.completed
      ? `Finish ${championshipById(def.requiresChampionship)?.name ?? def.requiresChampionship}` : null;
    return { def, unlocked, reason: !unlocked ? bossGate ?? prerequisite ?? `Reach career level ${def.level}` : null };
  }

  /** Start or resume a championship. Completed seasons are immutable and cannot be farmed. */
  startChampionship(id: string, now = Date.now()): ChampionshipSave | null {
    const available = this.championshipAvailable(id);
    if (!available?.unlocked) return null;
    const existing = this.data.championships[id];
    if (existing) return existing;
    const names = Object.fromEntries([...CAREER_RIVALS, ...BOSSES].map((rival) => [rival.id, rival.name]));
    const save = createChampionshipSave(available.def, this.data.name, names, now);
    this.data.championships[id] = save;
    this.touch();
    return save;
  }

  /**
   * Record one locally validated circuit result. The expected next round and a
   * complete, unique grid are mandatory; client-supplied points are never trusted.
   */
  recordChampionshipRound(id: string, round: number, input: ChampionshipResult[], now = Date.now()): ChampionshipSave | null {
    const def = championshipById(id), save = this.data.championships[id];
    if (!def || !save || save.completed || round !== save.nextRound || round < 0 || round >= def.rounds.length) return null;
    if (save.rounds.length !== round || save.rounds.some((entry, index) => entry.round !== index)) return null;
    if (!championshipResultsValid(def, input)) return null;
    const expected = new Set(["player", ...def.roster]);
    if (Object.keys(save.standings).length !== expected.size || [...expected].some((id) => !save.standings[id])) return null;
    const results: ChampionshipResult[] = input.map((r) => ({
      id: r.id, name: save.standings[r.id].name, position: r.position,
      points: r.status === "finished" ? championshipPoints(r.position) : 0,
      time: Math.round(r.time * 1000) / 1000, bestLap: Math.round(r.bestLap * 1000) / 1000, lastLap: Math.round(r.lastLap * 1000) / 1000,
      status: r.status,
    })).sort((a, b) => a.position - b.position);
    for (const result of results) {
      const standing = save.standings[result.id];
      standing.points += result.points;
      if (result.status === "finished" && result.position === 1) standing.wins++;
      if (result.status === "finished" && result.position <= 3) standing.podiums++;
    }
    save.rounds.push({ round, at: now, playerPosition: results.find((r) => r.id === "player")!.position, results });
    save.nextRound = round + 1;
    if (save.nextRound >= def.rounds.length) {
      save.completed = true;
      save.finalPosition = championshipStandings(save).find((r) => r.id === "player")?.position ?? 99;
      // Winning a boss-gated title records the boss as defeated (idempotent:
      // the gate event normally records it first, and replaying pays nothing twice).
      if (save.finalPosition === 1 && def.requiresBoss) {
        const rec = this.data.career.rivals[def.requiresBoss];
        if (rec) rec.defeated = true;
        else this.data.career.rivals[def.requiresBoss] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
      }
    }
    this.touch();
    return save;
  }

  /** Claim a finished title once, using the existing cash/reputation economy. */
  claimChampionship(id: string, now = Date.now()): { cash: number; reputation: number } | null {
    const def = championshipById(id), save = this.data.championships[id];
    if (!def || !save?.completed || save.rewardClaimed || save.nextRound !== def.rounds.length || save.rounds.length !== def.rounds.length) return null;
    for (let index = 0; index < save.rounds.length; index++) {
      const entry = save.rounds[index];
      if (!entry || entry.round !== index || !Number.isFinite(entry.at) || entry.at < 0 || !championshipResultsValid(def, entry.results)) return null;
      const player = entry.results.find((row) => row.id === "player");
      if (!player || entry.playerPosition !== player.position) return null;
    }
    const normalized = normalizeChampionshipSave(save);
    if (!normalized?.completed || normalized.rewardClaimed || normalized.nextRound !== def.rounds.length) return null;
    const expected = new Set(["player", ...def.roster]);
    if (Object.keys(save.standings).length !== expected.size) return null;
    for (const id of expected) {
      const actual = save.standings[id], reconstructed = normalized.standings[id];
      if (!actual || !reconstructed || actual.points !== reconstructed.points || actual.wins !== reconstructed.wins || actual.podiums !== reconstructed.podiums) return null;
    }
    const standing = championshipStandings(normalized).find((row) => row.id === "player");
    if (!standing || standing.position < 1 || standing.position > expected.size || save.finalPosition !== standing.position) return null;
    const position = standing.position;
    const { cash, reputation } = championshipReward(def, position);
    // Mark first: a re-entrant notification or a second click cannot pay twice.
    save.rewardClaimed = true;
    save.finalPosition = position;
    this.data.cash += cash;
    this.data.reputation += reputation;
    this.stat("championships", 1);
    this.milestone(`championship:${id}`, def.name);
    if (position === 1) this.milestone(`champion:${id}`, `${def.name} champion`);
    const historyId = `${id}:${save.startedAt}`;
    if (!this.data.championshipHistory.some((h) => h.id === historyId)) {
      this.data.championshipHistory.push({
        id: historyId, championshipId: id, name: def.name, position, points: save.standings.player?.points ?? 0,
        cash, reputation, startedAt: save.startedAt, completedAt: now,
      });
      this.data.championshipHistory = this.data.championshipHistory.slice(-100);
    }
    this.touch();
    return { cash, reputation };
  }

  championshipStandings(id: string): (ChampionshipStanding & { position: number })[] {
    const save = this.data.championships[id];
    return save ? championshipStandings(save) : [];
  }

  // ------------------------------------------------------------------ career progression
  /** Records an actual completed/failed event and returns only newly earned unlocks. */
  completeEvent(eventId: string, won: boolean, time: number, position: number, rivalIds: string[], defeatedRivals: string[] = won ? rivalIds : [], score = 0): { firstWin: boolean; newRivals: string[]; newCars: CarId[] } {
    const beforeCars = new Set(CARS.filter((c) => this.carUnlocked(c.id)).map((c) => c.id));
    const old = this.data.career.events[eventId] ?? { attempts: 0, wins: 0, bestTime: null, bestScore: 0, bestPosition: 999, lastPlayed: 0, lastResult: null as "won" | "lost" | null };
    const legacyComplete = this.best(`mission:${eventId}`) !== undefined || this.best(`mission:${eventId}:score`) !== undefined;
    const firstWin = won && old.wins === 0 && !legacyComplete;
    this.data.career.events[eventId] = {
      attempts: old.attempts + 1, wins: old.wins + (won ? 1 : 0),
      bestTime: won && time > 0 && (old.bestTime === null || time < old.bestTime) ? time : old.bestTime,
      bestScore: Math.max(old.bestScore, Math.round(score)), bestPosition: Math.min(old.bestPosition, Math.max(1, position)), lastPlayed: Date.now(), lastResult: won ? "won" : "lost",
    };
    const newRivals: string[] = [];
    for (const id of new Set(rivalIds)) {
      const rival = this.data.career.rivals[id] ?? { defeated: false, wins: 0, losses: 0, reputation: 0 };
      const defeated = defeatedRivals.includes(id);
      if (defeated) {
        rival.wins++;
        if (!rival.defeated) { rival.defeated = true; newRivals.push(id); rival.reputation += 50; }
      } else rival.losses++;
      this.data.career.rivals[id] = rival;
    }
    const newCars = CARS.filter((c) => !beforeCars.has(c.id) && this.carUnlocked(c.id)).map((c) => c.id);
    this.touch();
    return { firstWin, newRivals, newCars };
  }

  /** Whether a free-roam opportunity is outside its saved cooldown. */
  worldEventReady(id: string, now = Date.now()) {
    const record = this.data.world.events[id];
    return !record || now - record.lastPlayed >= WORLD_COOLDOWN_MS;
  }

  /** Current payout multiplier for an opportunity, before its next attempt. */
  worldRewardFactor(id: string) {
    const wins = this.data.world.events[id]?.wins ?? 0;
    return wins === 0 ? 1 : wins < WORLD_REPLAY_LIMIT ? 0.25 : 0;
  }

  /**
   * Persist a free-roam attempt and calculate its bounded reward multiplier.
   * Named rivals use the existing career rival record, not a second rival save.
   */
  completeWorldEvent(id: string, kind: WorldEventKind, won: boolean, time: number, score: number, rivalId?: string): {
    firstWin: boolean; newRival: boolean; rewardFactor: number; rivalReputation: number;
  } {
    const old = this.data.world.events[id] ?? {
      kind, attempts: 0, wins: 0, bestTime: null as number | null, bestScore: 0, lastPlayed: 0, lastResult: null as "won" | "lost" | null,
    };
    const firstWin = won && old.wins === 0;
    const rewardFactor = won ? this.worldRewardFactor(id) : 0;
    const now = Date.now();
    this.data.world.events[id] = {
      kind, attempts: old.attempts + 1, wins: old.wins + (won ? 1 : 0),
      bestTime: won && time > 0 && (old.bestTime === null || time < old.bestTime) ? time : old.bestTime,
      bestScore: Math.max(old.bestScore, Math.round(score)), lastPlayed: now, lastResult: won ? "won" : "lost",
    };
    // Keep the save bounded even if a player visits hundreds of generated locations.
    const entries = Object.entries(this.data.world.events).sort((a, b) => b[1].lastPlayed - a[1].lastPlayed).slice(0, 120);
    this.data.world.events = Object.fromEntries(entries);

    let newRival = false, rivalReputation = 0;
    if (rivalId) {
      const previous = this.data.career.rivals[rivalId];
      const rival: RivalSave = previous ?? { defeated: false, wins: 0, losses: 0, reputation: 0 };
      if (won) {
        rival.wins++;
        if (!rival.defeated) { rival.defeated = true; newRival = true; }
      } else rival.losses++;
      rival.encounters = (rival.encounters ?? 0) + 1;
      rival.bestTime = won && time > 0 && (rival.bestTime == null || time < rival.bestTime) ? time : rival.bestTime ?? null;
      rival.lastPlayed = now;
      rival.lastResult = won ? "won" : "lost";
      rivalReputation = won && rewardFactor > 0 ? Math.round((newRival ? 50 : 10) * rewardFactor) : 0;
      rival.reputation += rivalReputation;
      this.data.career.rivals[rivalId] = rival;
    }
    this.touch();
    return { firstWin, newRival, rewardFactor, rivalReputation };
  }

  /** The first paid escape each UTC day; later escapes still count in stats/achievements. */
  claimPoliceEscape(bounty: number): { cash: number; xp: number; reputation: number; first: boolean } {
    if (!(bounty > 0)) return { cash: 0, xp: 0, reputation: 0, first: false };
    const day = new Date().toISOString().slice(0, 10);
    const first = this.data.career.policeDay !== day;
    if (first) {
      this.data.career.policeDay = day;
      this.data.career.policeEscapes = 1;
    } else this.data.career.policeEscapes++;
    const cash = first ? Math.min(1200, Math.max(250, Math.round(bounty))) : 0;
    const xp = first ? Math.min(150, Math.max(40, Math.round(bounty / 20))) : 0;
    const reputation = first ? 10 : 0;
    this.touch();
    return { cash, xp, reputation, first };
  }

  milestone(id: string, title: string): boolean {
    if (this.data.career.milestones.includes(id)) return false;
    this.data.career.milestones.push(id);
    this.onNotify?.({ kind: "reward", title: `MILESTONE: ${title}`, sub: "career progress saved" });
    this.touch();
    return true;
  }

  // ------------------------------------------------------------------ stats, records, achievements
  stat(key: string, value: number, mode: "add" | "max" = MAX_STATS.has(key) ? "max" : "add") {
    const s = this.data.stats;
    s[key] = mode === "add" ? (s[key] ?? 0) + value : Math.max(s[key] ?? 0, value);
    for (const a of ACHIEVEMENTS) {
      if (a.key !== key || this.data.ach[a.id] || s[key] < a.target) continue;
      this.data.ach[a.id] = Date.now();
      this.data.cash += a.cash;
      this.onNotify?.({ kind: "achievement", title: a.name, sub: `${a.desc}  •  +$${a.cash.toLocaleString()}` });
      if (a.xp) this.addXp(a.xp);
    }
    this.touch();
  }
  record(key: string, value: number, higher = true) {
    const old = this.data.rec[key];
    const better = old === undefined || (higher ? value > old : value < old);
    if (better) {
      this.data.rec[key] = value;
      this.touch();
    }
    return better;
  }
  best(key: string) {
    return this.data.rec[key];
  }
  collectPart(id: string) {
    if (this.data.parts.includes(id)) return false;
    this.data.parts.push(id);
    this.stat("partsCount", this.data.parts.length, "max");
    return true;
  }
  discover(id: string) {
    if (this.data.found.includes(id)) return false;
    this.data.found.push(id);
    this.stat("foundCount", this.data.found.length, "max");
    return true;
  }

  /** Banks the cash and XP of a finished (or abandoned) run and keeps a bounded history. */
  commitRun(r: RunStats) {
    const xp = Math.round(r.score * 0.1 + (r.bonusXp ?? 0) + r.takedowns * 40);
    const before = this.level;
    this.data.cash += r.cash;
    this.data.reputation = Math.max(0, this.data.reputation + Math.round(r.bonusReputation ?? 0));
    this.data.best = Math.max(this.data.best, r.score);
    this.stat("runs", 1);
    this.stat("distanceKm", r.distance / 1000);
    this.addXp(xp);
    const mission = r.mission;
    this.data.races.push({
      id: `${Date.now()}-${Math.random().toString(36).slice(2, 7)}`, eventId: mission?.id ?? (r.result === "race" ? "multiplayer" : "freeroam"),
      name: mission?.name ?? (r.result === "race" ? "Multiplayer circuit" : "Open-world run"), kind: mission?.kind ?? r.result,
      won: mission ? mission.won : r.result === "race" ? r.position === 1 : r.result === "finished", position: mission?.position ?? r.position ?? 1,
      time: mission?.time ?? r.time, score: Math.round(r.score), cash: Math.round(r.cash), reputation: Math.round((mission?.reputation ?? 0) + (r.bonusReputation ?? 0)), carId: this.data.sel,
      at: Date.now(), rivals: mission?.rivalDefeated ?? [],
    });
    this.data.races = this.data.races.slice(-100);
    this.touch();
    this.flush();
    return { xp, reputation: Math.round(r.bonusReputation ?? 0), levelUp: this.level > before ? this.level : null };
  }
}
