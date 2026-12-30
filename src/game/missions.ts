/** Destination missions. Start and finish points are snapped to the road network at run time. */
import type { District } from "./roads";
import type { BodyStyle, CarId } from "./types";
import { BOSS_MISSIONS } from "./bosses";

export type MissionKind = "sprint" | "circuit" | "timetrial" | "delivery" | "escape" | "pursuit" | "rival" | "highspeed" | "drift";
export type CareerEventCategory = "sprint" | "circuit" | "pointToPoint" | "timeTrial" | "speed" | "drift" | "rival" | "escape" | "pursuit" | "delivery";
export interface CareerEventMeta {
  category: CareerEventCategory;
  location: string;
  difficulty: 1 | 2 | 3 | 4 | 5;
  reputation: number;
  entry?: { level?: number; reputation?: number; events?: string[]; rivals?: string[] };
  track?: string;
  laps?: number;
  zone?: string;
  target?: number;
  time?: number;
  police?: boolean;
  unlock?: CarId;
}
export interface Rival { name: string; color: number; body: BodyStyle; skill: number; id?: string; carId?: CarId }
export interface Mission {
  id: string; name: string; kind: MissionKind; district: District; brief: string;
  start: [number, number]; finish: [number, number];
  cash: number; level?: number; needs?: string[];
  rivals?: Rival[]; time?: number; heat?: number; takedowns?: number; minKmh?: number;
  career?: CareerEventMeta;
}


export const KIND_LABEL: Record<MissionKind, string> = {
  sprint: "Street race", circuit: "Circuit race", timetrial: "Time trial", delivery: "Delivery", escape: "Escape run",
  pursuit: "Pursuit challenge", rival: "Rival duel", highspeed: "Speed event", drift: "Drift challenge",
};
export const KIND_ICON: Record<MissionKind, string> = {
  sprint: "🏁", circuit: "🔁", timetrial: "⏱️", delivery: "📦", escape: "🏃", pursuit: "💥", rival: "⚔️", highspeed: "⚡", drift: "🌀",
};

const R = (name: string, color: number, body: BodyStyle, skill: number): Rival => ({ name, color, body, skill, id: name.toLowerCase() });

export const MISSIONS: Mission[] = [
  { id: "dash", name: "Downtown Dash", kind: "sprint", district: "downtown", brief: "Three cars, twelve blocks. First to the harbour road wins.", start: [0, 128], finish: [256, -192], cash: 1800, rivals: [R("Pico", 0x20a4f3, "hatch", 0.62), R("Dahlia", 0xff4f81, "coupe", 0.66)] },
  { id: "parcel", name: "Fragile Freight", kind: "delivery", district: "commercial", brief: "Get the crate from Westfield to Maple Heights. Every hit damages it.", start: [-648, 448], finish: [64, 520], cash: 2200, time: 100 },
  { id: "coast", name: "Coastline Sprint", kind: "sprint", district: "coast", brief: "Over the North Span and round the Lighthouse Loop.", start: [256, -192], finish: [480, 192], cash: 2400, level: 2, rivals: [R("Marlo", 0x2ee66b, "sedan", 0.68), R("Quinn", 0xf0a400, "muscle", 0.7)] },
  { id: "climb", name: "Summit Time Attack", kind: "timetrial", district: "mountain", brief: "Climb Summit Pass before the clock runs out.", start: [-192, -256], finish: [40, -800], cash: 2600, level: 2, time: 58 },
  { id: "getaway", name: "Hot Goods", kind: "escape", district: "industrial", brief: "The police are already on you. Shake them, then reach the Ironside safehouse.", start: [0, -64], finish: [-576, 120], cash: 3200, level: 3, heat: 50 },
  { id: "blitz", name: "Expressway Blitz", kind: "highspeed", district: "industrial", brief: "Stay above 110 km/h on the expressway. Drop below for too long and you're out.", start: [-720, -128], finish: [64, 576], cash: 3000, level: 3, minKmh: 110 },
  { id: "wreck", name: "Roadblock Rumble", kind: "pursuit", district: "midtown", brief: "Disable three police units before time runs out.", start: [-128, 0], finish: [-128, 0], cash: 3500, level: 4, time: 150, heat: 55, takedowns: 3 },
  { id: "rook", name: "Rook — King of Ironside", kind: "rival", district: "industrial", brief: "Beat Rook from the freight yards to the far end of Cargo Road.", start: [-576, -128], finish: [-384, 320], cash: 4000, level: 3, rivals: [R("Rook", 0xc0392b, "muscle", 0.74)] },
  { id: "vega", name: "Vega — Queen of Maple", kind: "rival", district: "residential", brief: "Tight streets and crescents. Vega knows every one.", start: [-320, 500], finish: [320, 390], cash: 4500, level: 4, rivals: [R("Vega", 0x8e44ad, "coupe", 0.77)] },
  { id: "juno", name: "Juno — Pelican Ace", kind: "rival", district: "coast", brief: "Causeway to the island and back to the shore.", start: [192, 576], finish: [320, -192], cash: 5000, level: 5, rivals: [R("Juno", 0x16a085, "super", 0.76)] },
  { id: "atlas", name: "Atlas — Mountain Ghost", kind: "rival", district: "mountain", brief: "Valley Run to the summit, down to the city. Don't blink.", start: [-720, -240], finish: [192, -320], cash: 6000, level: 6, rivals: [R("Atlas", 0xecf0f1, "super", 0.8)] },
  { id: "sable", name: "Sable — The Untouchable", kind: "rival", district: "downtown", brief: "Beat all four district rivals to earn a shot at Sable.", start: [-448, -192], finish: [480, 0], cash: 12000, level: 7, needs: ["rook", "vega", "juno", "atlas"], rivals: [R("Sable", 0x111114, "super", 0.86)] },
  { id: "harbour-gp", name: "Harbour Grand Prix", kind: "circuit", district: "coast", brief: "Two laps of the Coastal GP. Marlo and Quinn bring their own brand of speed.", start: [320, 192], finish: [320, 192], cash: 3600, level: 2, rivals: [R("Marlo", 0x2ee66b, "sedan", 0.68), R("Quinn", 0xf0a400, "muscle", 0.7)] },
  { id: "midtown-gp", name: "Midtown Masters", kind: "circuit", district: "midtown", brief: "A two-lap downtown circuit against Pico and Dahlia. No police, just racing.", start: [192, 192], finish: [192, 192], cash: 4200, level: 3, rivals: [R("Pico", 0x20a4f3, "hatch", 0.62), R("Dahlia", 0xff4f81, "coupe", 0.66)] },
  { id: "downtown-drift", name: "Union Square Slide", kind: "drift", district: "downtown", brief: "Bank 1,200 drift points inside Union Square before the clock expires.", start: [0, 68], finish: [0, 128], cash: 2800, level: 2, time: 75 },
  // The 45 generated Underground Ladder boss challenges (bosses.ts). The five
  // legacy rival missions above keep their original definitions and payouts.
  ...BOSS_MISSIONS,
];
