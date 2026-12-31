import { MISSIONS, type CareerEventMeta, type Mission, type Rival } from "./missions";
import { BOSSES, BOSS_TITLES, bossById, bossByMissionId, bossByNumber, type BossProfile } from "./bosses";
import { DISTRICT_NAMES } from "./roads";
import type { Progress } from "./progress";
import type { BodyStyle, CarId, Difficulty, RaceDifficulty, RivalPersonality } from "./types";
import { raceDifficultyProfile } from "./race-ai";
import { CARS } from "./vehicles";

export type { RivalPersonality } from "./types";
export interface RivalProfile {
  id: string; name: string; title: string; carId: CarId; body: BodyStyle; color: number; skill: number;
  personality: RivalPersonality; reputation: number; bio: string; behavior: string;
  unlock: { level: number; rivals?: string[] };
}

/**
 * The district ladder. Car IDs refer to the six shipped vehicles; no new handling or performance
 * specifications are introduced here. `skill` only scales the computer driver's route pace.
 */
export const CAREER_RIVALS: RivalProfile[] = [
  { id: "rook", name: "Rook", title: "King of Ironside", carId: "brutus", body: "muscle", color: 0xc0392b, skill: 0.78, personality: "aggressive", reputation: 120, bio: "Freight-yard enforcer who believes the racing line is whatever gets him there first.", behavior: "Higher corner entry speed and late braking; leaves space for a patient driver to counterattack.", unlock: { level: 3 } },
  { id: "vega", name: "Vega", title: "Queen of Maple", carId: "kestrel", body: "hatch", color: 0x8e44ad, skill: 0.82, personality: "technical", reputation: 160, bio: "Maple Heights' precise corner artist, always one apex ahead of the pack.", behavior: "Brake-late through tight corners and hold a clean line; vulnerable on long straights.", unlock: { level: 4, rivals: ["rook"] } },
  { id: "juno", name: "Juno", title: "Pelican Ace", carId: "meridian", body: "sedan", color: 0x16a085, skill: 0.86, personality: "balanced", reputation: 200, bio: "A causeway specialist with no obvious weakness and a very short memory for losses.", behavior: "Consistent pace and measured corner braking; rewards a well-managed race rather than one risky move.", unlock: { level: 5, rivals: ["vega"] } },
  { id: "atlas", name: "Atlas", title: "Mountain Ghost", carId: "halcyon", body: "super", color: 0xecf0f1, skill: 0.9, personality: "speed", reputation: 260, bio: "The summit's fastest ghost, chasing the horizon rather than the inside line.", behavior: "Highest straightaway pace and strong acceleration; corners demand patience and nitro discipline.", unlock: { level: 6, rivals: ["juno"] } },
  { id: "sable", name: "Sable", title: "The Untouchable", carId: "vesper", body: "coupe", color: 0x111114, skill: 0.94, personality: "defensive", reputation: 350, bio: "The coast's closest thing to a closed door. Beat the district ladder to earn an invitation.", behavior: "Protects the racing line, responds to pressure, and makes every mistake expensive.", unlock: { level: 7, rivals: ["rook", "vega", "juno", "atlas"] } },
];

export const rivalProfile = (rival: Rival | string): RivalProfile | null => {
  const id = typeof rival === "string" ? rival : rival.id ?? rival.name.toLowerCase();
  const legacy = CAREER_RIVALS.find((r) => r.id === id.toLowerCase() || r.name.toLowerCase() === id.toLowerCase());
  if (legacy) return legacy;
  const boss = bossById(id) ?? BOSSES.find((b) => b.name.toLowerCase() === id.toLowerCase());
  if (!boss) return null;
  return {
    id: boss.id, name: boss.name, title: boss.title, carId: boss.carId, body: boss.body, color: boss.color,
    skill: boss.skill, personality: boss.personality, reputation: boss.firstWinReputation - 50,
    bio: boss.bio, behavior: boss.behavior, unlock: { level: boss.unlockLevel },
  };
};

/** Event metadata is shared by the director, dashboard, map and garage unlock checks. */
export const CAREER_EVENT_META: Record<string, CareerEventMeta> = {
  dash: { category: "sprint", location: "Downtown", difficulty: 1, reputation: 25, police: true },
  parcel: { category: "delivery", location: "Westfield → Maple Heights", difficulty: 1, reputation: 30 },
  coast: { category: "pointToPoint", location: "North Span → Lighthouse Loop", difficulty: 2, reputation: 45, police: true },
  climb: { category: "timeTrial", location: "Summit Pass", difficulty: 2, reputation: 55, target: 58 },
  getaway: { category: "escape", location: "Ironside safehouse", difficulty: 3, reputation: 75, police: true },
  blitz: { category: "speed", location: "Expressway", difficulty: 3, reputation: 80, target: 110, police: true },
  wreck: { category: "pursuit", location: "Midtown", difficulty: 4, reputation: 100, target: 3, police: true },
  rook: { category: "rival", location: "Cargo Road", difficulty: 3, reputation: 120, police: false },
  vega: { category: "rival", location: "Maple Heights", difficulty: 4, reputation: 160, police: false },
  juno: { category: "rival", location: "Pelican Causeway", difficulty: 4, reputation: 200, police: false },
  atlas: { category: "rival", location: "Summit Pass", difficulty: 5, reputation: 260, police: false },
  sable: { category: "rival", location: "Downtown", difficulty: 5, reputation: 350, police: false },
  "harbour-gp": { category: "circuit", location: "Coastal GP", difficulty: 2, reputation: 70, track: "coastal", laps: 2, police: false },
  "midtown-gp": { category: "circuit", location: "Downtown Circuit", difficulty: 3, reputation: 100, track: "downtown", laps: 2, police: false },
  "downtown-drift": { category: "drift", location: "Union Square Skid", difficulty: 2, reputation: 60, zone: "dz2", target: 1200, time: 75, police: false },
};

// The drift event uses the existing activity's time limit as its gameplay requirement.
export const CAREER_EVENT_REQUIREMENTS: Record<string, { level: number; reputation?: number; events?: string[]; rivals?: string[] }> = {
  dash: { level: 1 }, parcel: { level: 1 }, coast: { level: 2, reputation: 20 }, climb: { level: 2, reputation: 30 },
  getaway: { level: 3, reputation: 60 }, blitz: { level: 3, reputation: 80 }, wreck: { level: 4, reputation: 100 },
  rook: { level: 3, reputation: 40 }, vega: { level: 4, reputation: 100, rivals: ["rook"] },
  juno: { level: 5, reputation: 180, rivals: ["vega"] }, atlas: { level: 6, reputation: 260, rivals: ["juno"] },
  sable: { level: 7, reputation: 400, rivals: ["rook", "vega", "juno", "atlas"] },
  "harbour-gp": { level: 2, reputation: 40 }, "midtown-gp": { level: 3, reputation: 100, events: ["harbour-gp"] },
  "downtown-drift": { level: 2, reputation: 30 },
};

// Generated metadata/requirements for the 45 new boss challenges. The five
// legacy rival missions keep their hand-written entries above untouched.
const bossDifficultyStars = (boss: BossProfile): CareerEventMeta["difficulty"] =>
  boss.tier === 4 ? 5 : boss.tier === 3 ? (boss.number >= 37 ? 5 : 4)
    : boss.tier === 2 ? (boss.number >= 20 ? 4 : 3)
      : boss.number <= 3 ? 1 : boss.number <= 7 ? 2 : 3;
for (const boss of BOSSES) {
  const missionId = boss.challenge.missionId;
  if (CAREER_EVENT_META[missionId]) continue;
  const category: CareerEventMeta["category"] = boss.challenge.kind === "drift" ? "drift"
    : boss.challenge.kind === "timetrial" ? "timeTrial"
      : boss.challenge.kind === "circuit" || boss.challenge.kind === "championship" ? "circuit" : "sprint";
  CAREER_EVENT_META[missionId] = {
    category, location: DISTRICT_NAMES[boss.district], difficulty: bossDifficultyStars(boss),
    reputation: Math.max(0, boss.firstWinReputation - 50),
    track: boss.challenge.track, laps: boss.challenge.laps, zone: boss.challenge.zone,
    target: boss.challenge.target, time: boss.challenge.kind === "timetrial" ? boss.challenge.target as number | undefined : undefined, police: boss.challenge.kind === "heat" ? true : undefined,
  };
  const prev = bossByNumber(boss.number - 1);
  CAREER_EVENT_REQUIREMENTS[missionId] = {
    level: boss.unlockLevel, reputation: boss.unlockReputation, rivals: prev ? [prev.id] : undefined,
  };
}

/** A boss counts as defeated via their rival record or their challenge event record. */
export function bossDefeated(boss: BossProfile, progress: Progress): boolean {
  return progress.data.career.rivals[boss.id]?.defeated === true
    || (progress.data.career.events[boss.challenge.missionId]?.wins ?? 0) > 0;
}

export const bossDefeatedCount = (progress: Progress): number => BOSSES.filter((b) => bossDefeated(b, progress)).length;

const bossForMission = (mission: Mission): BossProfile | null => bossByMissionId(mission.id);

/**
 * Ladder availability: already-defeated bosses stay replayable; otherwise the
 * previous boss must be defeated and the boss's level/reputation gates met.
 * Migrated saves with non-contiguous victories keep their records and can
 * advance from any defeated boss (the predecessor rule is per-boss, not global).
 */
export function bossUnlocked(boss: BossProfile, progress: Progress): boolean {
  if (bossDefeated(boss, progress)) return true;
  if (progress.level < boss.unlockLevel || progress.data.reputation < boss.unlockReputation) return false;
  const prev = bossByNumber(boss.number - 1);
  return !prev || bossDefeated(prev, progress);
}

/** Solene Voss stays sealed until the Last Knight falls. */
export function kingmakerRevealed(progress: Progress): boolean {
  const knight = bossById("aurelian-cross");
  return !!knight && bossDefeated(knight, progress);
}

/** The player's current objective: lowest-numbered undefeated boss that is available, else the next undefeated boss. */
export function nextBoss(progress: Progress): BossProfile | null {
  return BOSSES.find((b) => !bossDefeated(b, progress) && bossUnlocked(b, progress))
    ?? BOSSES.find((b) => !bossDefeated(b, progress))
    ?? null;
}

export function bossRequirementText(boss: BossProfile, progress: Progress): string {
  if (bossDefeated(boss, progress)) return "Defeated";
  const missing: string[] = [];
  const prev = bossByNumber(boss.number - 1);
  if (prev && !bossDefeated(prev, progress)) missing.push(`Beat ${prev.name}`);
  if (progress.level < boss.unlockLevel) missing.push(`Level ${boss.unlockLevel}`);
  if (progress.data.reputation < boss.unlockReputation) missing.push(`${boss.unlockReputation} rep`);
  return missing[0] ?? "Locked";
}

export const careerMeta = (mission: Mission): CareerEventMeta => CAREER_EVENT_META[mission.id] ?? {
  category: mission.kind === "highspeed" ? "speed" : mission.kind === "timetrial" ? "timeTrial" : mission.kind === "drift" ? "drift" : mission.kind === "rival" ? "rival" : "sprint",
  location: mission.district, difficulty: 1, reputation: 20,
};
export const careerRequirement = (mission: Mission) => CAREER_EVENT_REQUIREMENTS[mission.id] ?? { level: mission.level ?? 1 };

/** True for both current career records and legacy time/score records. */
export function eventCompleted(mission: Mission, progress: Progress): boolean {
  return (progress.data.career.events[mission.id]?.wins ?? 0) > 0
    || progress.best(`mission:${mission.id}`) !== undefined
    || (mission.kind === "drift" && progress.best(`mission:${mission.id}:score`) !== undefined);
}

export function eventUnlocked(mission: Mission, progress: Progress): boolean {
  const boss = bossForMission(mission);
  if (boss) return bossUnlocked(boss, progress);
  const req = careerRequirement(mission);
  if (progress.level < req.level || progress.data.reputation < (req.reputation ?? 0)) return false;
  if ((req.events ?? []).some((id) => !progress.data.career.events[id]?.wins)) return false;
  if ((req.rivals ?? []).some((id) => !progress.data.career.rivals[id]?.defeated)) return false;
  return (mission.needs ?? []).every((id) => {
    const needed = MISSIONS.find((m) => m.id === id);
    return (needed ? eventCompleted(needed, progress) : false) || progress.data.career.rivals[id]?.defeated === true;
  });
}

export function eventRequirementText(mission: Mission, progress: Progress): string {
  const boss = bossForMission(mission);
  if (boss) return bossRequirementText(boss, progress);
  const req = careerRequirement(mission), missing: string[] = [];
  if (progress.level < req.level) missing.push(`Level ${req.level}`);
  if (progress.data.reputation < (req.reputation ?? 0)) missing.push(`${req.reputation} rep`);
  for (const id of req.events ?? []) if (!progress.data.career.events[id]?.wins) missing.push(`Win ${id.replace(/-/g, " ")}`);
  for (const id of req.rivals ?? []) if (!progress.data.career.rivals[id]?.defeated) missing.push(`Beat ${id[0].toUpperCase()}${id.slice(1)}`);
  return missing[0] ?? "Locked";
}

/** The original 15 career events, preserved exactly for the "all-events" milestone. */
export const LEGACY_EVENT_IDS = [
  "dash", "parcel", "coast", "climb", "getaway", "blitz", "wreck", "rook", "vega", "juno",
  "atlas", "sable", "harbour-gp", "midtown-gp", "downtown-drift",
] as const;

/** Separate achievement for clearing the full expanded 60-event career. */
export const GRAND_TOUR = { milestoneId: "grand-tour", title: "Grand Tour", cash: 30000, reputation: 1000 } as const;

/** One-time fleet-size grants, from the first paddock to the full 28-car collection. */
export const COLLECTION_TIERS: { count: number; milestoneId: string; title: string; cash: number; reputation: number }[] = [
  { count: 10, milestoneId: "collection-10", title: "Car Collector", cash: 10000, reputation: 150 },
  { count: 20, milestoneId: "collection-20", title: "Fleet Baron", cash: 40000, reputation: 400 },
  { count: 28, milestoneId: "collection-28", title: "Showroom Sovereign", cash: 110000, reputation: 800 },
];

const DIFFICULTY_ORDER: RaceDifficulty[] = ["easy", "normal", "hard", "expert"];

/**
 * A boss's audited difficulty floor: career boss races never run below it,
 * whatever the player selected. Non-boss missions keep the requested setting.
 */
export function bossDifficultyFloor(mission: Mission, requested: Difficulty | RaceDifficulty): RaceDifficulty {
  const boss = bossByMissionId(mission.id);
  const want = raceDifficultyProfile(requested).id;
  if (!boss) return want;
  return DIFFICULTY_ORDER.indexOf(boss.difficulty) > DIFFICULTY_ORDER.indexOf(want) ? boss.difficulty : want;
}

/** Milestones are derived from saved gameplay, never from opening a menu or pressing a button. */
export function syncCareerProgress(progress: Progress) {
  const events = Object.values(progress.data.career.events);
  const won = events.filter((e) => e.wins > 0);
  const categories = new Set(MISSIONS.filter((m) => (progress.data.career.events[m.id]?.wins ?? 0) > 0).map((m) => careerMeta(m).category));
  if (won.length) progress.milestone("first-event", "First Career Win");
  if (["sprint", "circuit", "pointToPoint", "timeTrial", "speed", "drift", "rival"].every((c) => categories.has(c as CareerEventMeta["category"]))) progress.milestone("all-disciplines", "Coast-wide Driver");
  const rivals = CAREER_RIVALS.filter((r) => progress.data.career.rivals[r.id]?.defeated).length;
  if (rivals >= 1) progress.milestone("first-rival", "Rival Down");
  if (rivals === CAREER_RIVALS.length) progress.milestone("rival-ladder", "King of the Coast");
  // Underground Ladder titles: each tier grant fires exactly once, when its
  // milestone is first recorded (milestone() is idempotent across saves).
  const bossCount = bossDefeatedCount(progress);
  for (const tier of BOSS_TITLES) {
    if (bossCount >= tier.count && progress.milestone(tier.milestoneId, tier.title)) {
      progress.addCash(tier.cash);
      progress.addReputation(tier.reputation);
    }
  }
  if (progress.data.owned.length >= 3) progress.milestone("garage-three", "Garage Party");
  // Collection milestones: one-time grants at fleet-size thresholds. The
  // milestone() guard makes sell/rebuy cycles unable to farm them.
  for (const tier of COLLECTION_TIERS) {
    if (progress.data.owned.length >= tier.count && progress.milestone(tier.milestoneId, tier.title)) {
      progress.addCash(tier.cash);
      progress.addReputation(tier.reputation);
    }
  }
  if (progress.level >= 5) progress.milestone("level-five", "Rising Star");
  if (progress.level >= 10) progress.milestone("level-ten", "Coast Legend");
  if ((progress.data.stats.escapes ?? 0) >= 5) progress.milestone("police-ghost", "Ghost Rider");
  // "all-events" keeps its original 15-event requirement for migrated saves;
  // the expanded 60-event career has its own one-time Grand Tour grant.
  if (LEGACY_EVENT_IDS.every((id) => (progress.data.career.events[id]?.wins ?? 0) > 0)) progress.milestone("all-events", "Fugitive Coast Champion");
  if (MISSIONS.every((m) => (progress.data.career.events[m.id]?.wins ?? 0) > 0)
    && progress.milestone(GRAND_TOUR.milestoneId, GRAND_TOUR.title)) {
    progress.addCash(GRAND_TOUR.cash);
    progress.addReputation(GRAND_TOUR.reputation);
  }
}

export const rivalCar = (profile: RivalProfile) => CARS.find((c) => c.id === profile.carId) ?? CARS[0];
