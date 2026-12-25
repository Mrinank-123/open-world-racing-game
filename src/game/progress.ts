import { CARS } from "./vehicles";
import type { CarId, Difficulty, Mode, Quality, RunStats, Settings, TimeOfDay, Upgrades, Weather } from "./types";

export const UPGRADE_KEYS = ["engine", "speed", "handling", "brakes", "nitro"] as const;
export const UPGRADE_LABEL: Record<keyof Upgrades, string> = { engine: "Engine", speed: "Gearbox", handling: "Handling", brakes: "Brakes", nitro: "Nitrous" };
export const UPGRADE_COST = [1500, 3500, 6500, 10500];
export const RIM_COLORS = ["#c4cad3", "#15171c", "#d6a935", "#f4f4f4", "#d42a3a", "#2a8bff"];

const NO_UP: Upgrades = { engine: 0, speed: 0, handling: 0, brakes: 0, nitro: 0 };
const STORE = "fugitive-coast-save-v2";
const OLD_STORE = "fugitive-coast-save";

interface CarSave { upgrades: Upgrades; color: string; rim: number; rimColor: string }
interface Prefs { mode: Mode; difficulty: Difficulty; timeOfDay: TimeOfDay; weather: Weather; traffic: number; quality: Quality; master: number; music: number; sfx: number; shake: number }
export interface SaveData {
  v: 2; name: string; cash: number; xp: number; sel: CarId; owned: CarId[]; cars: Partial<Record<CarId, CarSave>>; prefs: Prefs;
  stats: Record<string, number>; ach: Record<string, number>; rec: Record<string, number>; parts: string[]; found: string[]; best: number;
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
  { id: "rival1", name: "Rival Down", desc: "Beat a district rival", key: "rivals", target: 1, cash: 1500, xp: 400, icon: "⚔️" },
  { id: "rival5", name: "Coast Champion", desc: "Beat all five rivals, Sable included", key: "rivals", target: 5, cash: 10000, xp: 2000, icon: "🏆" },
  { id: "events5", name: "Opportunist", desc: "Win five random street events", key: "events", target: 5, cash: 2500, xp: 600, icon: "🎲" },
  { id: "tourAll", name: "Cartographer", desc: "Discover 14 landmarks", key: "foundCount", target: 14, cash: 5000, xp: 1200, icon: "🌍" },
  { id: "parts30", name: "Scavenger", desc: "Collect 28 car parts", key: "partsCount", target: 28, cash: 6000, xp: 1200, icon: "🔩" },
  { id: "race1", name: "Green Light", desc: "Finish a multiplayer track race", key: "races", target: 1, cash: 1000, xp: 300, icon: "🏁" },
  { id: "raceWin", name: "Top Step", desc: "Win a multiplayer track race", key: "raceWins", target: 1, cash: 2500, xp: 600, icon: "🥇" },
  { id: "crew", name: "Better Together", desc: "Finish a run with a crew", key: "crewRuns", target: 1, cash: 1000, xp: 300, icon: "👥" },
  { id: "cars3", name: "Garage Party", desc: "Own three cars", key: "carsOwned", target: 3, cash: 2500, xp: 600, icon: "🏎️" },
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

const defaults = (): SaveData => ({
  v: 2, name: `Driver${100 + Math.floor(Math.random() * 900)}`, cash: 2500, xp: 0, sel: "vesper", owned: ["vesper"], cars: {},
  prefs: {
    mode: "freeroam", difficulty: "pro", timeOfDay: "golden", weather: "clear", traffic: 0.5,
    quality: typeof window !== "undefined" && window.matchMedia("(pointer: coarse)").matches ? "low" : (navigator.hardwareConcurrency || 4) >= 8 ? "high" : "medium",
    master: 0.9, music: 0.7, sfx: 0.9, shake: 1,
  },
  stats: {}, ach: {}, rec: {}, parts: [], found: [], best: 0,
});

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
      localStorage.setItem(STORE, JSON.stringify(this.data));
    } catch {
      /* private mode */
    }
  }
  flush() {
    window.clearTimeout(this.saveTimer);
    this.save();
  }

  private load(): SaveData {
    const base = defaults();
    try {
      const raw = localStorage.getItem(STORE);
      if (raw) {
        const s = JSON.parse(raw) as Partial<SaveData>;
        return { ...base, ...s, prefs: { ...base.prefs, ...s.prefs }, stats: s.stats ?? {}, ach: s.ach ?? {}, rec: s.rec ?? {}, parts: s.parts ?? [], found: s.found ?? [], cars: s.cars ?? {}, owned: s.owned?.length ? s.owned : ["vesper"] };
      }
      // carry a few things over from the first version of the save
      const old = JSON.parse(localStorage.getItem(OLD_STORE) || "null") as { name?: string; best?: number; rep?: number } | null;
      if (old) {
        base.name = old.name || base.name;
        base.best = old.best ?? 0;
        base.cash += (old.rep ?? 0) * 40;
        base.xp = (old.rep ?? 0) * 4;
      }
    } catch {
      /* corrupt save: start fresh */
    }
    return base;
  }

  reset() {
    const keepName = this.data.name;
    this.data = defaults();
    this.data.name = keepName;
    this.data.stats.level = 1;
    this.data.stats.carsOwned = 1;
    this.touch();
    this.flush();
  }

  // ------------------------------------------------------------------ settings bridge
  private look(id: CarId): CarSave {
    const spec = CARS.find((c) => c.id === id) ?? CARS[0];
    return this.data.cars[id] ?? { upgrades: { ...NO_UP }, color: spec.color, rim: 0, rimColor: RIM_COLORS[0] };
  }
  settings(): Settings {
    const d = this.data, c = this.look(d.sel);
    return { ...d.prefs, carId: d.sel, color: c.color, rim: c.rim, rimColor: c.rimColor, upgrades: { ...NO_UP, ...c.upgrades } };
  }
  /** Splits a Settings object coming from the UI back into preferences and the selected car's look. */
  update(s: Settings) {
    const d = this.data;
    const { carId, color, rim, rimColor, upgrades: _u, ...prefs } = s;
    void _u;
    d.prefs = { ...d.prefs, ...prefs };
    if (d.owned.includes(carId)) d.sel = carId;
    const c = this.look(d.sel);
    d.cars[d.sel] = { ...c, color, rim, rimColor };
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
  buyCar(id: CarId): string | null {
    const spec = CARS.find((c) => c.id === id);
    if (!spec) return "Unknown car";
    if (this.owns(id)) return null;
    if (this.level < spec.level) return `Reach level ${spec.level} to unlock`;
    if (this.data.cash < spec.price) return "Not enough cash";
    this.data.cash -= spec.price;
    this.data.owned.push(id);
    this.data.sel = id;
    this.stat("carsOwned", this.data.owned.length, "max");
    this.touch();
    return null;
  }
  upgradeCost(id: CarId, key: keyof Upgrades) {
    const lvl = this.look(id).upgrades[key] ?? 0;
    return lvl >= 4 ? null : UPGRADE_COST[lvl];
  }
  buyUpgrade(id: CarId, key: keyof Upgrades): string | null {
    const cost = this.upgradeCost(id, key);
    if (cost === null) return "Already maxed";
    if (this.data.cash < cost) return "Not enough cash";
    const c = this.look(id);
    this.data.cash -= cost;
    this.data.cars[id] = { ...c, upgrades: { ...NO_UP, ...c.upgrades, [key]: (c.upgrades[key] ?? 0) + 1 } };
    this.touch();
    return null;
  }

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
      this.onNotify?.({ kind: "level", title: `LEVEL ${now}`, sub: CARS.filter((c) => c.level === now).map((c) => `${c.name} unlocked`).join(" • ") || "keep driving" });
    }
    this.touch();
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

  /** Banks the cash and XP of a finished (or abandoned) run. */
  commitRun(r: RunStats) {
    const xp = Math.round(r.score * 0.1 + r.escapes * 150 + r.takedowns * 40);
    const before = this.level;
    this.data.cash += r.cash;
    this.data.best = Math.max(this.data.best, r.score);
    this.stat("runs", 1);
    this.stat("distanceKm", r.distance / 1000);
    this.addXp(xp);
    this.touch();
    this.flush();
    return { xp, levelUp: this.level > before ? this.level : null };
  }
}
