import type { Difficulty, RaceDifficulty, RivalPersonality } from "./types";

export interface RaceDifficultyProfile {
  id: RaceDifficulty; label: string; reaction: number; precision: number; aggression: number;
  recovery: number; targetPace: number; nitro: boolean;
}

/**
 * Difficulty changes driver decisions, not the car specification. In particular,
 * targetPace never exceeds the physical top speed supplied by Player/performanceStats.
 */
export const RACE_DIFFICULTIES: readonly RaceDifficultyProfile[] = [
  { id: "easy", label: "Easy", reaction: 0.18, precision: 0.68, aggression: 0.25, recovery: 1.5, targetPace: 0.88, nitro: false },
  { id: "normal", label: "Normal", reaction: 0.11, precision: 0.84, aggression: 0.5, recovery: 1, targetPace: 0.94, nitro: false },
  { id: "hard", label: "Hard", reaction: 0.07, precision: 0.94, aggression: 0.72, recovery: 0.75, targetPace: 1, nitro: true },
  { id: "expert", label: "Expert", reaction: 0.04, precision: 1, aggression: 0.9, recovery: 0.5, targetPace: 1, nitro: true },
];

export const raceDifficultyProfile = (value?: Difficulty | RaceDifficulty): RaceDifficultyProfile => {
  const id: RaceDifficulty = value === "easy" || value === "rookie" ? "easy"
    : value === "hard" ? "hard" : value === "expert" || value === "legend" ? "expert"
      : value === "normal" || value === "pro" || !value ? "normal" : "normal";
  return RACE_DIFFICULTIES.find((d) => d.id === id) ?? RACE_DIFFICULTIES[1];
};

export interface PersonalityProfile {
  corner: number; straight: number; lane: number; overtake: number; defence: number; variation: number;
}

export const personalityProfile = (personality: RivalPersonality): PersonalityProfile => {
  switch (personality) {
    case "aggressive": return { corner: 1.08, straight: 1.04, lane: 0.8, overtake: 1.2, defence: 0.25, variation: 0.15 };
    case "defensive": return { corner: 0.96, straight: 0.98, lane: 0.45, overtake: 0.55, defence: 1, variation: 0.1 };
    case "technical": return { corner: 1.12, straight: 0.94, lane: 0.2, overtake: 0.75, defence: 0.65, variation: 0.05 };
    case "opportunistic": return { corner: 1.02, straight: 1, lane: 0.7, overtake: 1.1, defence: 0.45, variation: 0.25 };
    case "unpredictable": return { corner: 1.04, straight: 1.02, lane: 1, overtake: 0.9, defence: 0.35, variation: 0.8 };
    case "speed": return { corner: 0.9, straight: 1.1, lane: 0.65, overtake: 0.9, defence: 0.3, variation: 0.2 };
    default: return { corner: 1, straight: 1, lane: 0.55, overtake: 0.85, defence: 0.5, variation: 0.15 };
  }
};

export const ASSIST_LIMIT = 0.045;
export const clamp = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));
export const wrapAngle = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/**
 * Smooth, bounded driving-target assistance. Positive gap means the AI is ahead;
 * it slightly lifts off the target, while a chasing AI gets a small increase.
 * This function never writes velocity, position, acceleration or a CarSpec.
 */
export function assistedPace(gapMetres: number, current: number, dt: number): number {
  const target = clamp(-gapMetres * 0.0015, -ASSIST_LIMIT, ASSIST_LIMIT);
  const next = current + (target - current) * (1 - Math.exp(-Math.max(0, dt) * 1.4));
  return clamp(next, -ASSIST_LIMIT, ASSIST_LIMIT);
}
