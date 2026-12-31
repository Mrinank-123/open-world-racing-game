import type { BodyModId, BodyStyle, CarAppearance, CarSpec, DecalId, PaintFinish, Settings, Upgrades, WheelFinish } from "./types";

/** Shared garage vocabulary. Keep this module independent of Three.js and the UI. */
export const PAINTS = ["#c3102f", "#ff5a1f", "#f0a400", "#1e9e5a", "#0b6fe0", "#7a3fd1", "#e9edf3", "#15171c", "#ff4fa3", "#12b8b0"];
export const RIM_STYLES = ["Classic", "Mesh", "Turbine", "Disc"] as const;
export const RIM_COLORS = ["#c4cad3", "#15171c", "#d6a935", "#f4f4f4", "#d42a3a", "#2a8bff"];

export const PAINT_FINISHES: readonly { id: PaintFinish; label: string; description: string }[] = [
  { id: "solid", label: "Solid", description: "Clean, classic paint" },
  { id: "metallic", label: "Metallic", description: "Deep metallic flake" },
  { id: "pearl", label: "Pearl", description: "High-gloss light shift" },
  { id: "matte", label: "Matte", description: "Low-gloss satin finish" },
];
export const WHEEL_FINISHES: readonly { id: WheelFinish; label: string; description: string }[] = [
  { id: "chrome", label: "Chrome", description: "Mirror polished" },
  { id: "satin", label: "Satin", description: "Soft brushed metal" },
  { id: "black", label: "Black", description: "Dark metallic" },
  { id: "gold", label: "Gold", description: "Warm metallic" },
];

const ALL_STYLES: BodyStyle[] = ["coupe", "hatch", "muscle", "super", "sedan", "suv", "van", "exotic", "hyper"];
export const BODY_MODS: readonly { id: BodyModId; label: string; description: string; styles: readonly BodyStyle[] }[] = [
  { id: "stock", label: "Factory", description: "Original bodywork", styles: ALL_STYLES },
  { id: "splitter", label: "Front splitter", description: "A low front lip fitted to the bumper", styles: ["coupe", "hatch", "muscle", "super", "sedan", "exotic", "hyper"] },
  { id: "skirts", label: "Side skirts", description: "Body-coloured side extensions", styles: ALL_STYLES },
  { id: "wing", label: "Rear wing", description: "A rear deck wing with proper mounts", styles: ["muscle", "sedan", "exotic", "hyper"] },
];
export const DECALS: readonly { id: DecalId; label: string; description: string; styles: readonly BodyStyle[] }[] = [
  { id: "none", label: "Clean", description: "No racing decal", styles: ALL_STYLES },
  { id: "stripe", label: "Racing stripe", description: "Twin stripes on the door panels", styles: ALL_STYLES },
  { id: "flame", label: "Flames", description: "Side flame graphics", styles: ["coupe", "hatch", "muscle", "super", "sedan", "exotic"] },
  { id: "number", label: "Number 07", description: "Door number roundel", styles: ALL_STYLES },
];

export const UPGRADE_KEYS = ["engine", "transmission", "suspension", "tyres", "brakes", "nitro"] as const;
export type UpgradeKey = (typeof UPGRADE_KEYS)[number];
export type UpgradeInput = UpgradeKey | "speed" | "handling";
export function canonicalUpgradeKey(key: UpgradeInput): UpgradeKey {
  if (key === "speed") return "transmission";
  if (key === "handling") return "suspension";
  return key;
}
export const UPGRADE_LABEL: Record<UpgradeInput, string> = {
  engine: "Engine", transmission: "Transmission", suspension: "Suspension", tyres: "Tyres", brakes: "Brakes", nitro: "Nitrous",
  speed: "Transmission", handling: "Suspension",
};
export const UPGRADE_COST = [1500, 3500, 6500, 10500];
export const MAX_UPGRADE_LEVEL = 4;

/**
 * Upgrade price for one level of one car. Cars at or below the Halcyon GT
 * price keep the original flat ladder exactly; pricier exotics scale up to
 * a 5x ceiling so a hypercar build stays a meaningful investment.
 */
export function upgradePriceFor(spec: Pick<CarSpec, "price">, level: number): number {
  const base = UPGRADE_COST[Math.max(0, Math.min(MAX_UPGRADE_LEVEL - 1, level))] ?? 0;
  if (spec.price <= 42000) return base;
  const factor = Math.min(5, Math.round((spec.price / 42000) * 2) / 2);
  return Math.round(base * factor);
}

const object = (value: unknown): Record<string, unknown> => value && typeof value === "object" && !Array.isArray(value) ? value as Record<string, unknown> : {};
const color = (value: unknown, fallback: string) => typeof value === "string" && /^#[0-9a-f]{6}$/i.test(value) ? value.toLowerCase() : fallback;
const choice = <T extends string>(value: unknown, values: readonly T[], fallback: T): T => values.includes(value as T) ? value as T : fallback;
const level = (value: unknown) => typeof value === "number" && Number.isFinite(value) ? Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.floor(value))) : 0;

export function defaultAppearance(spec?: Pick<CarSpec, "color">): CarAppearance {
  return { color: spec?.color ?? PAINTS[0], finish: "solid", rim: 0, rimColor: RIM_COLORS[0], rimFinish: "chrome", bodyMod: "stock", decal: "none" };
}

/** Normalise both current and legacy appearance records; never trust arbitrary save/network strings. */
export function normalizeAppearance(value: unknown, fallback: CarAppearance = defaultAppearance()): CarAppearance {
  const v = object(value);
  const rimValue = typeof v.rim === "number" && Number.isFinite(v.rim) ? Math.floor(v.rim) : fallback.rim;
  return {
    color: color(v.color, fallback.color),
    finish: choice(v.finish, PAINT_FINISHES.map((x) => x.id), fallback.finish),
    rim: Math.max(0, Math.min(RIM_STYLES.length - 1, rimValue)),
    rimColor: color(v.rimColor, fallback.rimColor),
    rimFinish: choice(v.rimFinish, WHEEL_FINISHES.map((x) => x.id), fallback.rimFinish),
    bodyMod: choice(v.bodyMod, BODY_MODS.map((x) => x.id), fallback.bodyMod),
    decal: choice(v.decal, DECALS.map((x) => x.id), fallback.decal),
  };
}

/** Unsupported parts are removed at the boundary as well as hidden in the UI. */
export function normalizeAppearanceForBody(value: unknown, body: BodyStyle, fallback: CarAppearance = defaultAppearance()): CarAppearance {
  const a = normalizeAppearance(value, fallback);
  const mod = BODY_MODS.find((x) => x.id === a.bodyMod);
  const decal = DECALS.find((x) => x.id === a.decal);
  if (!mod?.styles.includes(body)) a.bodyMod = "stock";
  if (!decal?.styles.includes(body)) a.decal = "none";
  return a;
}

export function appearanceFromSettings(s: Settings): CarAppearance {
  const legacy = { color: s.color, rim: s.rim, rimColor: s.rimColor };
  return normalizeAppearance({ ...legacy, ...(s.appearance ?? {}) }, defaultAppearance());
}

/** Update both the new appearance record and the old fields used by existing callers. */
export function withAppearance(s: Settings, patch: Partial<CarAppearance>, body?: BodyStyle): Settings {
  const current = appearanceFromSettings(s);
  const appearance = body ? normalizeAppearanceForBody({ ...current, ...patch }, body, current) : normalizeAppearance({ ...current, ...patch }, current);
  return { ...s, appearance, color: appearance.color, rim: appearance.rim, rimColor: appearance.rimColor };
}

/**
 * Old saves called transmission `speed` and suspension `handling`. Keep those
 * fields for compatibility, but expose one bounded effective level per system.
 */
export function normalizeUpgrades(value: unknown): Upgrades {
  const v = object(value);
  const speed = level(v.speed), handling = level(v.handling);
  return {
    engine: level(v.engine), speed, handling, brakes: level(v.brakes), nitro: level(v.nitro),
    transmission: Math.max(level(v.transmission), speed),
    suspension: Math.max(level(v.suspension), handling),
    tyres: level(v.tyres),
  };
}

export function upgradeLevel(upgrades: Upgrades, key: UpgradeKey): number {
  const u = normalizeUpgrades(upgrades);
  return u[key] ?? 0;
}

export function withUpgradeLevel(upgrades: Upgrades, key: UpgradeKey, value: number): Upgrades {
  const next = normalizeUpgrades(upgrades);
  const n = Math.max(0, Math.min(MAX_UPGRADE_LEVEL, Math.floor(value)));
  next[key] = n;
  // Keep the legacy mirror in sync so old saves and old callers see the same car.
  if (key === "transmission") next.speed = n;
  if (key === "suspension") next.handling = n;
  return next;
}

/** The same bounded formulas are used by the physics model and garage comparison. */
/** Launch traction by drivetrain: AWD puts power down harder off the line,
 *  FWD spins up sooner. Legacy cars (no drive field) stay neutral. */
export const DRIVE_TRACTION: Record<string, number> = { fwd: 0.97, rwd: 1.0, awd: 1.06 };

export function performanceStats(spec: CarSpec, upgrades: Upgrades) {
  const u = normalizeUpgrades(upgrades);
  return {
    topSpeed: spec.topSpeed * (1 + (u.transmission ?? 0) * 0.035),
    accel: spec.accel * 0.5 * (1 + u.engine * 0.06) * (DRIVE_TRACTION[spec.drive ?? "rwd"] ?? 1),
    handling: spec.handling * (1 + (u.suspension ?? 0) * 0.05),
    brake: 32 * spec.brake * (1 + u.brakes * 0.08),
    grip: spec.grip * (1 + (u.tyres ?? 0) * 0.04),
    nitro: spec.nitro + u.nitro * 0.1,
  };
}
