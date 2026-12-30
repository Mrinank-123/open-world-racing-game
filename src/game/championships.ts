/**
 * Race World championships use the existing career events and circuit referee.
 * This module is deliberately save/data oriented: no second race manager or economy.
 */
import type { RivalPersonality } from "./types";
import type { TrackId } from "./tracks";

export interface ChampionshipRound {
  missionId: string;
  track: TrackId;
  laps: number;
  name: string;
  brief: string;
}
export interface ChampionshipDef {
  id: string;
  name: string;
  subtitle: string;
  level: number;
  reward: number;
  reputation: number;
  /** Named career rivals are resolved through rivalProfile; ids may also be generic drivers. */
  roster: string[];
  rounds: ChampionshipRound[];
  requiresChampionship?: string;
  /** Underground Ladder gate: this boss must be defeated before the title opens. */
  requiresBoss?: string;
}

export const CHAMPIONSHIPS: ChampionshipDef[] = [
  {
    id: "coast-crown", name: "Coast Crown", subtitle: "Three circuits. One coast-wide title.", level: 2,
    reward: 6000, reputation: 150, roster: ["rook", "vega", "juno"],
    rounds: [
      { missionId: "harbour-gp", track: "coastal", laps: 2, name: "Harbour Opener", brief: "Open the title on the Coastal GP with the district rivals." },
      { missionId: "midtown-gp", track: "downtown", laps: 2, name: "Downtown Clash", brief: "Take the fight into the tight Downtown Circuit." },
      { missionId: "harbour-gp", track: "coastal", laps: 3, name: "Coast Finale", brief: "Three laps decide the Coast Crown." },
    ],
  },
  {
    id: "rival-invitational", name: "Rival Invitational", subtitle: "The district ladder invites its finalists.", level: 4,
    reward: 10000, reputation: 240, roster: ["vega", "atlas", "sable"], requiresChampionship: "coast-crown",
    rounds: [
      { missionId: "midtown-gp", track: "downtown", laps: 2, name: "Invitation Sprint", brief: "An invitational grid of technical and aggressive drivers." },
      { missionId: "harbour-gp", track: "coastal", laps: 3, name: "Rival Grand Prix", brief: "The named rivals race for the invitational trophy." },
      { missionId: "midtown-gp", track: "neon", laps: 2, name: "Neon Final", brief: "A floodlit downtown finale under Race World rules." },
    ],
  },
  // ---------------------------------------------------------- Underground Ladder boss titles.
  // Each title opens only after its boss falls on the ladder; winning the title
  // overall records the boss again (idempotent) and pays through the normal claim path.
  {
    id: "tollkeeper-title", name: "Tollkeeper's Trial", subtitle: "Vera Kaine collects. Two rounds decide who passes free.", level: 4,
    reward: 6000, reputation: 300, roster: ["vera-kaine", "dahlia", "remy-castellan"], requiresBoss: "vera-kaine",
    rounds: [
      { missionId: "vera-kaine", track: "neon", laps: 2, name: "Toll Plaza Sprint", brief: "Vera's home grid under the neon. No one passes free." },
      { missionId: "vera-kaine", track: "downtown", laps: 2, name: "Downtown Toll", brief: "Two laps through downtown to settle the toll — for good." },
    ],
  },
  {
    id: "saint-title", name: "The Saint's Straight", subtitle: "Two circuits stand between you and Selene Ward's blessing.", level: 6,
    reward: 9000, reputation: 400, roster: ["selene-ward", "yuki-amamiya", "viktor-saric"], requiresBoss: "selene-ward",
    rounds: [
      { missionId: "selene-ward", track: "coastal", laps: 2, name: "Saint's Straight", brief: "Blistering top speed where the saint is strongest." },
      { missionId: "selene-ward", track: "neon", laps: 2, name: "Night Litany", brief: "A floodlit second circuit. Pray for pace." },
    ],
  },
  {
    id: "deacon-title", name: "The Deacon's Blessing", subtitle: "Three rounds of scripture and slipstream from Bishop Cole.", level: 9,
    reward: 12000, reputation: 450, roster: ["bishop-cole", "corvina-ash", "idris-kane"], requiresBoss: "bishop-cole",
    rounds: [
      { missionId: "bishop-cole", track: "downtown", laps: 2, name: "First Scripture", brief: "Bishop Cole defends downtown like doctrine." },
      { missionId: "bishop-cole", track: "mountain", laps: 2, name: "Summit Sermon", brief: "The mountain pass, preached at full throttle." },
      { missionId: "bishop-cole", track: "coastal", laps: 2, name: "Final Blessing", brief: "Three rounds to his blessing. Earn it on the coast." },
    ],
  },
  {
    id: "last-knight-title", name: "The Last Knight", subtitle: "Aurelian Cross guards the antechamber of the throne.", level: 10,
    reward: 15000, reputation: 500, roster: ["aurelian-cross", "orlando-reyes", "saskia-vandermeer"], requiresBoss: "aurelian-cross",
    rounds: [
      { missionId: "aurelian-cross", track: "neon", laps: 2, name: "The Vigil", brief: "The Last Knight has waited a decade. One vigil, two laps." },
      { missionId: "aurelian-cross", track: "downtown", laps: 2, name: "The Oath", brief: "He kneels to no one. Prove the throne is worth guarding." },
      { missionId: "aurelian-cross", track: "coastal", laps: 3, name: "The Farewell", brief: "Three coastal laps decide who passes the antechamber." },
    ],
  },
  {
    id: "coronation", name: "The Coronation", subtitle: "Four rounds. One crown. Solene Voss decides who wears it.", level: 10,
    reward: 25000, reputation: 1000, roster: ["kingmaker", "aurelian-cross", "sable", "orlando-reyes"],
    requiresBoss: "kingmaker", requiresChampionship: "last-knight-title",
    rounds: [
      { missionId: "kingmaker", track: "neon", laps: 2, name: "Round I — Neon", brief: "Solene is unpredictable under the neon. Survive the opener." },
      { missionId: "kingmaker", track: "mountain", laps: 2, name: "Round II — Mountain", brief: "Pure speed on the pass. She wrote the record book here." },
      { missionId: "kingmaker", track: "coastal", laps: 2, name: "Round III — Coastal", brief: "The coast circuit, with the crown in sight." },
      { missionId: "kingmaker", track: "downtown", laps: 3, name: "Round IV — Downtown", brief: "Three laps home. Win overall and take the crown of Fugitive Coast." },
    ],
  },
];

export const championshipById = (id: string) => CHAMPIONSHIPS.find((c) => c.id === id) ?? null;
export const championshipPoints = (position: number) => [10, 7, 5, 3, 2, 1][Math.max(0, position - 1)] ?? 0;

export function championshipReward(def: Pick<ChampionshipDef, "reward" | "reputation">, position: number) {
  const fraction = position === 1 ? 1 : position === 2 ? 0.75 : position === 3 ? 0.5 : 0.25;
  return { cash: Math.round(def.reward * fraction), reputation: Math.round(def.reputation * fraction) };
}

export interface ChampionshipResult {
  id: string; name: string; position: number; points: number; time: number; bestLap: number; lastLap: number; status: string;
}
export interface ChampionshipRoundSave {
  round: number; at: number; playerPosition: number; results: ChampionshipResult[];
}
export interface ChampionshipStanding {
  id: string; name: string; points: number; wins: number; podiums: number;
}
export interface ChampionshipHistory {
  id: string; championshipId: string; name: string; position: number; points: number;
  cash: number; reputation: number; startedAt: number; completedAt: number;
}
export interface ChampionshipSave {
  id: string; startedAt: number; nextRound: number;
  standings: Record<string, ChampionshipStanding>;
  rounds: ChampionshipRoundSave[];
  completed: boolean; finalPosition: number; rewardClaimed: boolean;
}

/** A championship grid is complete, unique and ordered; points are always derived later. */
export function championshipResultsValid(def: Pick<ChampionshipDef, "roster">, input: unknown): input is ChampionshipResult[] {
  if (!Array.isArray(input)) return false;
  const expected = new Set(["player", ...def.roster]);
  if (input.length !== expected.size) return false;
  const ids = new Set<string>(), positions = new Set<number>();
  for (const raw of input) {
    if (!raw || typeof raw !== "object" || Array.isArray(raw)) return false;
    const r = raw as ChampionshipResult;
    if (typeof r.id !== "string" || !expected.has(r.id) || ids.has(r.id)) return false;
    if (!Number.isInteger(r.position) || r.position < 1 || r.position > input.length || positions.has(r.position)) return false;
    if (r.status !== "finished" && r.status !== "dnf") return false;
    if (![r.time, r.bestLap, r.lastLap].every((n) => Number.isFinite(n) && n >= 0)) return false;
    ids.add(r.id); positions.add(r.position);
  }
  return ids.size === expected.size && positions.size === input.length;
}

const finite = (v: unknown, fallback = 0) => typeof v === "number" && Number.isFinite(v) ? v : fallback;
const nonNegative = (v: unknown) => Math.max(0, Math.floor(finite(v)));
const text = (v: unknown, fallback: string, max = 80) => typeof v === "string" && v.trim() ? v.trim().slice(0, max) : fallback;

export function createChampionshipSave(def: ChampionshipDef, playerName: string, names: Record<string, string> = {}, now = Date.now()): ChampionshipSave {
  const standings: Record<string, ChampionshipStanding> = {};
  const add = (id: string, name: string) => { standings[id] = { id, name: name.slice(0, 80), points: 0, wins: 0, podiums: 0 }; };
  add("player", playerName);
  for (const id of def.roster) add(id, names[id] ?? id[0].toUpperCase() + id.slice(1));
  return { id: def.id, startedAt: now, nextRound: 0, standings, rounds: [], completed: false, finalPosition: 0, rewardClaimed: false };
}

/** Accept only known championship ids and bounded, finite save fields. */
export function normalizeChampionshipSave(value: unknown): ChampionshipSave | null {
  if (!value || typeof value !== "object" || Array.isArray(value)) return null;
  const v = value as Record<string, unknown>;
  const def = championshipById(text(v.id, ""));
  if (!def) return null;
  const expectedIds = new Set(["player", ...def.roster]);
  const standings: Record<string, ChampionshipStanding> = {};
  const source = v.standings && typeof v.standings === "object" && !Array.isArray(v.standings) ? v.standings as Record<string, unknown> : {};
  for (const [id, raw] of Object.entries(source).slice(0, 12)) {
    if (!expectedIds.has(id)) continue;
    const r = raw && typeof raw === "object" && !Array.isArray(raw) ? raw as Record<string, unknown> : {};
    standings[id] = { id, name: text(r.name, id === "player" ? "Driver" : id), points: 0, wins: 0, podiums: 0 };
  }
  if (!standings.player) standings.player = { id: "player", name: "Driver", points: 0, wins: 0, podiums: 0 };
  for (const id of def.roster) if (!standings[id]) standings[id] = { id, name: id, points: 0, wins: 0, podiums: 0 };
  const rounds: ChampionshipRoundSave[] = [];
  if (Array.isArray(v.rounds)) {
    for (const raw of v.rounds.slice(0, def.rounds.length)) {
      if (!raw || typeof raw !== "object" || Array.isArray(raw)) continue;
      const r = raw as Record<string, unknown>;
      const round = Math.floor(finite(r.round, -1)), at = Math.floor(finite(r.at, -1));
      if (round < 0 || round >= def.rounds.length || at < 0 || rounds.some((q) => q.round === round)) continue;
      const results: ChampionshipResult[] = [];
      if (Array.isArray(r.results)) for (const item of r.results.slice(0, 12)) {
        if (!item || typeof item !== "object" || Array.isArray(item)) continue;
        const q = item as Record<string, unknown>, id = text(q.id, "");
        const position = Math.floor(finite(q.position, 99));
        const status = q.status === "finished" || q.status === "dnf" ? q.status : null;
        const time = finite(q.time, -1), bestLap = finite(q.bestLap, -1), lastLap = finite(q.lastLap, -1);
        if (!expectedIds.has(id) || results.some((x) => x.id === id) || !status || !Number.isInteger(position) || position < 1 || position > def.roster.length + 1 || time < 0 || bestLap < 0 || lastLap < 0) continue;
        results.push({
          id, name: text(q.name, id), position, points: status === "finished" ? championshipPoints(position) : 0,
          time: Math.round(time * 1000) / 1000, bestLap: Math.round(bestLap * 1000) / 1000, lastLap: Math.round(lastLap * 1000) / 1000, status,
        });
      }
      const positions = new Set(results.map((result) => result.position));
      const player = results.find((result) => result.id === "player");
      const playerPosition = Math.floor(finite(r.playerPosition, -1));
      if (results.length !== expectedIds.size || positions.size !== results.length || !player || playerPosition !== player.position) continue;
      results.sort((a, b) => a.position - b.position);
      rounds.push({ round, at, playerPosition, results });
    }
  }
  rounds.sort((a, b) => a.round - b.round);
  // A season is a contiguous sequence of validated rounds. Ignore cached totals
  // and reconstruct them so a partial or hand-edited save cannot skip a round.
  const normalizedRounds: ChampionshipRoundSave[] = [];
  for (let round = 0; round < def.rounds.length; round++) {
    const saved = rounds.find((candidate) => candidate.round === round);
    if (!saved) break;
    normalizedRounds.push(saved);
  }
  for (const standing of Object.values(standings)) {
    standing.points = standing.wins = standing.podiums = 0;
  }
  for (const round of normalizedRounds) for (const result of round.results) {
    const standing = standings[result.id];
    if (!standing) continue;
    result.points = result.status === "finished" ? championshipPoints(result.position) : 0;
    standing.points += result.points;
    if (result.status === "finished" && result.position === 1) standing.wins++;
    if (result.status === "finished" && result.position <= 3) standing.podiums++;
  }
  const completed = normalizedRounds.length === def.rounds.length;
  const finalPosition = completed ? championshipStandings({ standings }).find((row) => row.id === "player")?.position ?? 99 : 0;
  return {
    id: def.id, startedAt: nonNegative(v.startedAt), nextRound: normalizedRounds.length,
    standings, rounds: normalizedRounds, completed, finalPosition,
    rewardClaimed: completed && v.rewardClaimed === true,
  };
}

export function championshipStandings(save: Pick<ChampionshipSave, "standings">): (ChampionshipStanding & { position: number })[] {
  return Object.values(save.standings)
    .sort((a, b) => b.points - a.points || b.wins - a.wins || b.podiums - a.podiums || a.name.localeCompare(b.name) || a.id.localeCompare(b.id))
    .map((row, i) => ({ ...row, position: i + 1 }));
}

export function championshipUnlocked(def: ChampionshipDef, level: number, completed: Record<string, boolean>, bossDefeated: Record<string, boolean> = {}): boolean {
  if (level < def.level) return false;
  if (def.requiresBoss && bossDefeated[def.requiresBoss] !== true) return false;
  return !def.requiresChampionship || completed[def.requiresChampionship] === true;
}

/** A rival's personality is data, not a second AI implementation. */
export const championshipPersonality = (id: string, fallback: RivalPersonality = "balanced", round?: number): RivalPersonality => {
  const known: Record<string, RivalPersonality> = { rook: "aggressive", vega: "technical", juno: "opportunistic", atlas: "unpredictable", sable: "defensive" };
  // The Kingmaker adapts by round: unpredictable at Neon, pure speed on the
  // Mountain, balanced on the Coastal GP, defensive downtown.
  if (id === "kingmaker") {
    const byRound: RivalPersonality[] = ["unpredictable", "speed", "balanced", "defensive"];
    return byRound[round ?? -1] ?? fallback;
  }
  return known[id] ?? fallback;
};
