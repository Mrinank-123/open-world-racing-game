import type { Mission } from "./missions";
import { personalityProfile, type PersonalityProfile } from "./race-ai";
import type { District } from "./roads";
import type { BodyStyle, CarId, RaceDifficulty, RivalPersonality } from "./types";
import type { TrackId } from "./tracks";

/**
 * The 50-boss Underground Ladder. Data only: progression rules live in career.ts,
 * race execution in director.ts/race-ai.ts. The original five rivals (Rook, Vega,
 * Juno, Atlas, Sable) keep their ids, personalities, vehicles and legacy mission
 * payouts; their entries here mirror CAREER_RIVALS (asserted by tests).
 *
 * `firstWinCash` / `firstWinReputation` are TOTAL first-win payouts including the
 * director's named-boss bonus (+$750 / +50 rep). Generated missions store the base
 * values (total minus that bonus); the five legacy missions keep their original
 * base values untouched, so their totals are identical to before.
 */
export type BossChallengeKind = "sprint" | "circuit" | "drift" | "timetrial" | "heat" | "championship";
export type BossTier = 1 | 2 | 3 | 4;

export interface BossChallenge {
  kind: BossChallengeKind;
  missionId: string;
  track?: TrackId;
  laps?: number;
  zone?: string;
  /** Drift score target or time-trial par time (seconds). */
  target?: number;
  heat?: number;
  /** Championship definition id for milestone/final bosses (implemented in Phase C). */
  championshipId?: string;
}

export interface BossProfile {
  number: number;
  id: string;
  name: string;
  title: string;
  district: District;
  carId: CarId;
  body: BodyStyle;
  /** Paint colour as a hex number (factory/RailCar colour). */
  color: number;
  rimStyle: number;
  rimColor: string;
  personality: RivalPersonality;
  skill: number;
  /** AI difficulty floor for the boss (wired in Phase C). */
  difficulty: RaceDifficulty;
  firstWinCash: number;
  firstWinReputation: number;
  unlockLevel: number;
  unlockReputation: number;
  bio: string;
  behavior: string;
  quote: string;
  tier: BossTier;
  challenge: BossChallenge;
  /** Route for generated missions; null for the five legacy rival missions. */
  route: { start: [number, number]; finish: [number, number]; brief: string; time?: number; heat?: number } | null;
}

export interface BossTitleTier {
  count: number;
  milestoneId: string;
  title: string;
  cash: number;
  reputation: number;
}

export const BOSS_TITLES: BossTitleTier[] = [
  { count: 10, milestoneId: "boss-title-contender", title: "STREET CONTENDER", cash: 10000, reputation: 500 },
  { count: 25, milestoneId: "boss-title-legend", title: "UNDERGROUND LEGEND", cash: 25000, reputation: 750 },
  { count: 49, milestoneId: "boss-title-untouchable", title: "UNTOUCHABLE", cash: 15000, reputation: 500 },
  { count: 50, milestoneId: "boss-title-king", title: "KING OF FUGITIVE COAST", cash: 25000, reputation: 1000 },
];

export const BOSS_TIER_LABEL: Record<BossTier, string> = {
  1: "Street Contender", 2: "Underground Legend", 3: "Untouchable", 4: "The Crown",
};

const B = (b: BossProfile): BossProfile => b;

export const BOSSES: BossProfile[] = [
  // ------------------------------------------------------------ Tier 1: Street Contender (1-10)
  B({ number: 1, id: "pico", name: "Pico", title: "The Errand Boy", district: "downtown", carId: "kestrel", body: "hatch", color: 0x20a4f3, rimStyle: 0, rimColor: "#c0c6ce", personality: "aggressive", skill: 0.62, difficulty: "easy", firstWinCash: 1500, firstWinReputation: 40, unlockLevel: 1, unlockReputation: 0, bio: "Courier kid who treats red lights as suggestions and shortcuts as birthrights.", behavior: "Dives up the inside and brakes late; pressure him into mistakes.", quote: "Shortcuts are just roads nobody claimed yet.", tier: 1, challenge: { kind: "sprint", missionId: "pico" }, route: { start: [0, 128], finish: [192, -128], brief: "Pico knows every alley between here and the harbour. Show him one he doesn't." } }),
  B({ number: 2, id: "tess-mallory", name: "Tess Mallory", title: "Mall Apex", district: "commercial", carId: "meridian", body: "sedan", color: 0xc7ccd4, rimStyle: 1, rimColor: "#8a8f98", personality: "balanced", skill: 0.65, difficulty: "easy", firstWinCash: 1800, firstWinReputation: 50, unlockLevel: 1, unlockReputation: 0, bio: "Westfield's parking-structure prodigy. Smooth, exact, never flustered.", behavior: "Consistent lines and clean exits; beats impatient drivers.", quote: "Speed is what you do between the corners I own.", tier: 1, challenge: { kind: "sprint", missionId: "tess-mallory" }, route: { start: [-648, 448], finish: [-320, 500], brief: "Through Westfield's loading roads to Maple Heights. Tess owns both ends." } }),
  B({ number: 3, id: "dex-ferro", name: "Dex Ferro", title: "Rust Saint", district: "industrial", carId: "brutus", body: "muscle", color: 0x9a4a2b, rimStyle: 2, rimColor: "#5a4a38", personality: "opportunistic", skill: 0.68, difficulty: "normal", firstWinCash: 2000, firstWinReputation: 60, unlockLevel: 2, unlockReputation: 20, bio: "Ironside yard rat who built his muscle from what the freight yards threw away.", behavior: "Waits, watches, then lunges at one gap. Don't give him one.", quote: "Every wreck is a parts catalog.", tier: 1, challenge: { kind: "sprint", missionId: "dex-ferro" }, route: { start: [-576, 192], finish: [-320, 64], brief: "Yard roads and dock straights. Dex is counting on your mistakes." } }),
  B({ number: 4, id: "nadia-frost", name: "Nadia Frost", title: "Glacier", district: "residential", carId: "vesper", body: "coupe", color: 0x2a9db8, rimStyle: 3, rimColor: "#d7dde2", personality: "technical", skill: 0.7, difficulty: "normal", firstWinCash: 2200, firstWinReputation: 70, unlockLevel: 2, unlockReputation: 30, bio: "Maple Heights' ice-cold precision driver. Her brake pedal is a rumour.", behavior: "Brakes a car-length later than looks possible; loses only on long straights.", quote: "Nobody has ever out-braked me. Try to be the first.", tier: 1, challenge: { kind: "sprint", missionId: "nadia-frost" }, route: { start: [64, 520], finish: [320, 390], brief: "Maple's crescents at rush hour. Nadia will not make the first mistake." } }),
  B({ number: 5, id: "ollie-brand", name: "Ollie Brand", title: "Slipstream", district: "coast", carId: "kestrel", body: "hatch", color: 0xf0a400, rimStyle: 0, rimColor: "#2a2d33", personality: "speed", skill: 0.72, difficulty: "normal", firstWinCash: 2400, firstWinReputation: 80, unlockLevel: 2, unlockReputation: 40, bio: "Causeway cannonball who races the horizon and ignores the mirrors.", behavior: "Enormous straight-line pace; corners are where you catch him.", quote: "Catch me if the road runs out first.", tier: 1, challenge: { kind: "sprint", missionId: "ollie-brand" }, route: { start: [320, -192], finish: [480, 192], brief: "Flat-out over the North Span. Ollie will be gone before the second bridge." } }),
  // #6 Rook — legacy values mirror CAREER_RIVALS exactly.
  B({ number: 6, id: "rook", name: "Rook", title: "King of Ironside", district: "industrial", carId: "brutus", body: "muscle", color: 0xc0392b, rimStyle: 0, rimColor: "#c0c6ce", personality: "aggressive", skill: 0.78, difficulty: "normal", firstWinCash: 4750, firstWinReputation: 170, unlockLevel: 3, unlockReputation: 40, bio: "Freight-yard enforcer who believes the racing line is whatever gets him there first.", behavior: "Higher corner entry speed and late braking; leaves space for a patient driver to counterattack.", quote: "The yards make kings. Prove it.", tier: 1, challenge: { kind: "sprint", missionId: "rook" }, route: null }),
  B({ number: 7, id: "greta-lindqvist", name: "Greta Lindqvist", title: "The Metronome", district: "mountain", carId: "meridian", body: "sedan", color: 0x8a939c, rimStyle: 1, rimColor: "#3a3f46", personality: "defensive", skill: 0.74, difficulty: "normal", firstWinCash: 2800, firstWinReputation: 90, unlockLevel: 3, unlockReputation: 60, bio: "Summit toll-road veteran who has set the pass record eleven times. She keeps count.", behavior: "A defensive, metronome-clean run. Beat her clock, not just her car.", quote: "The mountain keeps the same time for everyone.", tier: 1, challenge: { kind: "timetrial", missionId: "greta-lindqvist", target: 72 }, route: { start: [-192, -256], finish: [40, -800], brief: "Beat Greta's summit time before the clock runs out.", time: 72 } }),
  B({ number: 8, id: "dahlia", name: "Dahlia", title: "Petal Cutter", district: "midtown", carId: "vesper", body: "coupe", color: 0xff4f81, rimStyle: 2, rimColor: "#e8e2ea", personality: "technical", skill: 0.76, difficulty: "normal", firstWinCash: 3000, firstWinReputation: 100, unlockLevel: 3, unlockReputation: 80, bio: "Old Town's scalpel. She dissects a circuit corner by corner.", behavior: "Perfect apex discipline in tight streets; hunt her on the quick sections.", quote: "Every corner has a soft side. I find it first.", tier: 1, challenge: { kind: "circuit", missionId: "dahlia", track: "downtown", laps: 2 }, route: { start: [192, 192], finish: [192, 192], brief: "Two laps of the Downtown Circuit against Dahlia's scalpel." } }),
  B({ number: 9, id: "remy-castellan", name: "Remy Castellan", title: "Harbour Rat", district: "coast", carId: "halcyon", body: "super", color: 0xd86a2b, rimStyle: 3, rimColor: "#24262b", personality: "opportunistic", skill: 0.78, difficulty: "normal", firstWinCash: 3200, firstWinReputation: 110, unlockLevel: 4, unlockReputation: 100, bio: "Harbour-front opportunist who has never met a gap he wouldn't take.", behavior: "Lunges at any opening, even half a chance. Defend the inside.", quote: "Gaps are promises. I collect.", tier: 1, challenge: { kind: "circuit", missionId: "remy-castellan", track: "coastal", laps: 2 }, route: { start: [320, 192], finish: [320, 192], brief: "Two laps of the Coastal GP. Remy will take every gap you leave." } }),
  B({ number: 10, id: "vera-kaine", name: "Vera Kaine", title: "The Tollkeeper", district: "downtown", carId: "halcyon", body: "super", color: 0x8e44ad, rimStyle: 1, rimColor: "#d9c8e8", personality: "speed", skill: 0.8, difficulty: "hard", firstWinCash: 5000, firstWinReputation: 300, unlockLevel: 4, unlockReputation: 150, bio: "She collects tolls on the downtown grid in reputation. No one passes free.", behavior: "Relentless top-end speed. This is also a two-round title championship.", quote: "Everyone pays to pass. Everyone.", tier: 1, challenge: { kind: "championship", missionId: "vera-kaine", track: "neon", laps: 2, championshipId: "tollkeeper-title" }, route: { start: [-576, 192], finish: [-576, 192], brief: "Vera's Neon Night GP. Beat the Tollkeeper to earn Street Contender." } }),
  // ------------------------------------------------------------ Tier 2: Underground Legend (11-25)
  B({ number: 11, id: "jun-ho-park", name: "Jun-ho Park", title: "Apex Kid", district: "residential", carId: "kestrel", body: "hatch", color: 0xe8ebf0, rimStyle: 0, rimColor: "#7a8290", personality: "technical", skill: 0.8, difficulty: "normal", firstWinCash: 3800, firstWinReputation: 130, unlockLevel: 4, unlockReputation: 200, bio: "Maple Heights' prodigy who learned apexes from racing games and perfected them on the street.", behavior: "Clinical lines; his only weakness is raw grunt.", quote: "The apex is always there. Be there first.", tier: 2, challenge: { kind: "sprint", missionId: "jun-ho-park" }, route: { start: [-320, 500], finish: [64, 520], brief: "Westfield to Maple Heights. Jun-ho will not miss a single apex." } }),
  B({ number: 12, id: "mara-voss", name: "Mara Voss", title: "The Foreman", district: "industrial", carId: "bastion", body: "suv", color: 0xf0a400, rimStyle: 2, rimColor: "#3a3a32", personality: "defensive", skill: 0.82, difficulty: "normal", firstWinCash: 4000, firstWinReputation: 140, unlockLevel: 4, unlockReputation: 240, bio: "Yard foreman who treats the Neon grid like a worksite she manages.", behavior: "Blocks the line with heavy, planted precision. Patience or nothing.", quote: "My yard, my rules, my exit speed.", tier: 2, challenge: { kind: "circuit", missionId: "mara-voss", track: "neon", laps: 2 }, route: { start: [-576, 192], finish: [-576, 192], brief: "Two laps at Neon Night. Mara will manage your race for you." } }),
  B({ number: 13, id: "silas-crowe", name: "Silas Crowe", title: "Blackwater", district: "coast", carId: "brutus", body: "muscle", color: 0x17181c, rimStyle: 3, rimColor: "#4a4d55", personality: "aggressive", skill: 0.84, difficulty: "hard", firstWinCash: 4200, firstWinReputation: 150, unlockLevel: 4, unlockReputation: 280, bio: "Night courier who races with a heat pack habit and a death wish.", behavior: "Attacks from the first corner with police pressure building behind you.", quote: "Cops up ahead? Then it's a real race.", tier: 2, challenge: { kind: "heat", missionId: "silas-crowe", heat: 36 }, route: { start: [480, 192], finish: [670, 0], brief: "Lagoon Loop to the Lighthouse with heat on your tail. Silas won't lift.", heat: 36 } }),
  // #14 Vega — legacy values mirror CAREER_RIVALS exactly.
  B({ number: 14, id: "vega", name: "Vega", title: "Queen of Maple", district: "residential", carId: "kestrel", body: "hatch", color: 0x8e44ad, rimStyle: 0, rimColor: "#c0c6ce", personality: "technical", skill: 0.82, difficulty: "hard", firstWinCash: 5250, firstWinReputation: 210, unlockLevel: 4, unlockReputation: 100, bio: "Maple Heights' precise corner artist, always one apex ahead of the pack.", behavior: "Brake-late through tight corners and hold a clean line; vulnerable on long straights.", quote: "Elegance is just speed that learned manners.", tier: 2, challenge: { kind: "sprint", missionId: "vega" }, route: null }),
  B({ number: 15, id: "ines-duarte", name: "Ines Duarte", title: "Causeway Keeper", district: "coast", carId: "meridian", body: "sedan", color: 0x16a085, rimStyle: 1, rimColor: "#c8d4d0", personality: "balanced", skill: 0.85, difficulty: "hard", firstWinCash: 4600, firstWinReputation: 170, unlockLevel: 5, unlockReputation: 320, bio: "The causeway is hers by custom; her time is the toll everyone quotes.", behavior: "Flawless rhythm over the spans. Beat her split times, sector by sector.", quote: "The tide keeps my laps. Try keeping up.", tier: 2, challenge: { kind: "timetrial", missionId: "ines-duarte", target: 66 }, route: { start: [192, 576], finish: [320, -192], brief: "Causeway to the island and back. Beat Ines' time.", time: 66 } }),
  B({ number: 16, id: "kofi-asante", name: "Kofi Asante", title: "Greenline", district: "downtown", carId: "vesper", body: "coupe", color: 0x1e9e5a, rimStyle: 2, rimColor: "#20242b", personality: "opportunistic", skill: 0.86, difficulty: "hard", firstWinCash: 4800, firstWinReputation: 180, unlockLevel: 5, unlockReputation: 360, bio: "Downtown's quiet opportunist. You only notice him when he's already past.", behavior: "Invisible until the lunge. Watch the mirrors, not the road ahead.", quote: "You don't lose to me. You notice afterwards.", tier: 2, challenge: { kind: "sprint", missionId: "kofi-asante" }, route: { start: [-128, -64], finish: [192, 64], brief: "Through Old Town's grid. Kofi strikes once, cleanly." } }),
  B({ number: 17, id: "marlo", name: "Marlo", title: "Lagoon Runner", district: "coast", carId: "meridian", body: "sedan", color: 0x2ee66b, rimStyle: 0, rimColor: "#d7dde2", personality: "balanced", skill: 0.87, difficulty: "hard", firstWinCash: 5000, firstWinReputation: 190, unlockLevel: 5, unlockReputation: 400, bio: "Harbour GP regular who treats the Lagoon Loop like a driveway.", behavior: "Even pace everywhere; wears you down over two laps.", quote: "Laps are just commas. I write paragraphs.", tier: 2, challenge: { kind: "circuit", missionId: "marlo", track: "coastal", laps: 2 }, route: { start: [320, 192], finish: [320, 192], brief: "Two laps of the Coastal GP against Marlo's even rhythm." } }),
  B({ number: 18, id: "petra-hollis", name: "Petra Hollis", title: "Ridge Warden", district: "mountain", carId: "bastion", body: "suv", color: 0x6a7078, rimStyle: 3, rimColor: "#c7a24a", personality: "defensive", skill: 0.88, difficulty: "hard", firstWinCash: 5200, firstWinReputation: 200, unlockLevel: 5, unlockReputation: 450, bio: "Ridge-road warden; her SUV climbs like weather and brakes like bedrock.", behavior: "An immovable clock on the summit road. Every sector must count.", quote: "The ridge accepts few gifts. Earn yours.", tier: 2, challenge: { kind: "timetrial", missionId: "petra-hollis", target: 76 }, route: { start: [-192, -256], finish: [40, -800], brief: "Beat Petra's summit time. The ridge is watching.", time: 76 } }),
  B({ number: 19, id: "quinn", name: "Quinn", title: "Ampersand", district: "industrial", carId: "brutus", body: "muscle", color: 0xf0a400, rimStyle: 1, rimColor: "#24262b", personality: "aggressive", skill: 0.89, difficulty: "hard", firstWinCash: 5400, firstWinReputation: 210, unlockLevel: 5, unlockReputation: 500, bio: "Ironside brawler who races like he's settling an argument.", behavior: "Shoulder-to-shoulder aggression on the GP. Give no gap.", quote: "I don't overtake. I collect positions.", tier: 2, challenge: { kind: "circuit", missionId: "quinn", track: "coastal", laps: 3 }, route: { start: [320, 192], finish: [320, 192], brief: "Three laps of the Coastal GP. Quinn brings his argument." } }),
  B({ number: 20, id: "tobias-wren", name: "Tobias Wren", title: "Sideways", district: "commercial", carId: "kestrel", body: "hatch", color: 0xc3102f, rimStyle: 2, rimColor: "#e8e2ea", personality: "unpredictable", skill: 0.88, difficulty: "hard", firstWinCash: 4400, firstWinReputation: 160, unlockLevel: 5, unlockReputation: 550, bio: "Westgate slide artist. Nobody knows which way he'll enter a corner, least of all him.", behavior: "Bank 1,600 drift points in his zone — his score, his rules.", quote: "Straight is just sideways that gave up.", tier: 2, challenge: { kind: "drift", missionId: "tobias-wren", zone: "dz0", target: 1600 }, route: { start: [-128, -160], finish: [-128, -64], brief: "Bank 1,600 points at Westgate Slide before the clock expires.", time: 75 } }),
  B({ number: 21, id: "alba-reyes", name: "Alba Reyes", title: "White Noise", district: "downtown", carId: "vesper", body: "coupe", color: 0xe9edf3, rimStyle: 3, rimColor: "#8e44ad", personality: "technical", skill: 0.9, difficulty: "hard", firstWinCash: 4800, firstWinReputation: 180, unlockLevel: 5, unlockReputation: 600, bio: "Union Square's silent metronome of slide. Her scores read like sheet music.", behavior: "Bank 1,900 drift points at Union Square. Precision over party tricks.", quote: "Listen. The tires are keeping time.", tier: 2, challenge: { kind: "drift", missionId: "alba-reyes", zone: "dz2", target: 1900 }, route: { start: [0, 68], finish: [0, 128], brief: "Bank 1,900 points at Union Square Skid.", time: 75 } }),
  // #22 Juno — legacy values mirror CAREER_RIVALS exactly.
  B({ number: 22, id: "juno", name: "Juno", title: "Pelican Ace", district: "coast", carId: "meridian", body: "sedan", color: 0x16a085, rimStyle: 0, rimColor: "#c0c6ce", personality: "balanced", skill: 0.86, difficulty: "hard", firstWinCash: 5750, firstWinReputation: 250, unlockLevel: 5, unlockReputation: 180, bio: "A causeway specialist with no obvious weakness and a very short memory for losses.", behavior: "Consistent pace and measured corner braking; rewards a well-managed race rather than one risky move.", quote: "The causeway forgets nothing. Neither do I.", tier: 2, challenge: { kind: "sprint", missionId: "juno" }, route: null }),
  B({ number: 23, id: "hartmut-berger", name: "Hartmut Berger", title: "Duke of Diesel", district: "industrial", carId: "brutus", body: "muscle", color: 0x3a3f46, rimStyle: 1, rimColor: "#c7a24a", personality: "defensive", skill: 0.9, difficulty: "hard", firstWinCash: 5600, firstWinReputation: 220, unlockLevel: 6, unlockReputation: 650, bio: "Ironside freight royal who blocks lanes like roadworks and finishes like taxes.", behavior: "Parked on the racing line in heavy traffic, heat building behind you both.", quote: "Yield to freight. That is the whole lesson.", tier: 2, challenge: { kind: "heat", missionId: "hartmut-berger", heat: 42 }, route: { start: [-720, -128], finish: [64, 576], brief: "Expressway to Southfield with the Duke ahead and heat behind. Don't lift.", heat: 42 } }),
  B({ number: 24, id: "yuki-amamiya", name: "Yuki Amamiya", title: "Late Apex", district: "mountain", carId: "vesper", body: "coupe", color: 0x3a4a8a, rimStyle: 2, rimColor: "#d7dde2", personality: "technical", skill: 0.91, difficulty: "hard", firstWinCash: 5800, firstWinReputation: 230, unlockLevel: 6, unlockReputation: 700, bio: "Summit-circuit surgeon. Her laps look slow until the timing screen disagrees.", behavior: "Surgical circuit pace on the Mountain Run. No wasted anything.", quote: "Late is early, if you know where the apex sleeps.", tier: 2, challenge: { kind: "circuit", missionId: "yuki-amamiya", track: "mountain", laps: 2 }, route: { start: [192, -320], finish: [192, -320], brief: "Two laps of the Mountain Run against Yuki's scalpel." } }),
  B({ number: 25, id: "selene-ward", name: "Selene Ward", title: "Saint of the Straight", district: "coast", carId: "halcyon", body: "super", color: 0xd7dde2, rimStyle: 3, rimColor: "#2a9db8", personality: "speed", skill: 0.93, difficulty: "expert", firstWinCash: 7000, firstWinReputation: 400, unlockLevel: 6, unlockReputation: 800, bio: "The straights saint. Two circuits between you and the Underground Legend title.", behavior: "Blistering top speed across two circuits. This is also a championship.", quote: "Kneel to no corner. Straight lines are honest.", tier: 2, challenge: { kind: "championship", missionId: "selene-ward", track: "coastal", laps: 2, championshipId: "saint-title" }, route: { start: [320, 192], finish: [320, 192], brief: "Selene's Coastal GP. Beat the Saint to earn Underground Legend." } }),
  // ------------------------------------------------------------ Tier 3: Untouchable (26-49)
  B({ number: 26, id: "dorian-vale", name: "Dorian Vale", title: "Velvet Blade", district: "downtown", carId: "halcyon", body: "super", color: 0x17181c, rimStyle: 0, rimColor: "#8e44ad", personality: "opportunistic", skill: 0.92, difficulty: "expert", firstWinCash: 6200, firstWinReputation: 240, unlockLevel: 7, unlockReputation: 900, bio: "Downtown's velvet-gloved knife. The cut arrives before the sound.", behavior: "One perfect lunge per race. Defend like it's the only one.", quote: "I don't chase. I collect rent.", tier: 3, challenge: { kind: "sprint", missionId: "dorian-vale" }, route: { start: [192, 64], finish: [-128, -64], brief: "Old Town's grid at expert pace. Dorian waits for one opening." } }),
  B({ number: 27, id: "mireille-fontaine", name: "Mireille Fontaine", title: "The Metronome II", district: "residential", carId: "meridian", body: "sedan", color: 0xe8ddc8, rimStyle: 1, rimColor: "#3a3f46", personality: "technical", skill: 0.93, difficulty: "expert", firstWinCash: 6400, firstWinReputation: 250, unlockLevel: 7, unlockReputation: 1000, bio: "Greta's heir on the Maple loops. Her splits are published; nobody matches them.", behavior: "A published time to beat on Maple's tightest loop.", quote: "I keep time the way others keep promises.", tier: 3, challenge: { kind: "timetrial", missionId: "mireille-fontaine", target: 58 }, route: { start: [-320, 500], finish: [320, 390], brief: "Beat Mireille's Maple Heights time.", time: 58 } }),
  B({ number: 28, id: "anders-beck", name: "Anders Beck", title: "Loadbearer", district: "industrial", carId: "bastion", body: "suv", color: 0x9a4a2b, rimStyle: 2, rimColor: "#20242b", personality: "defensive", skill: 0.94, difficulty: "expert", firstWinCash: 6600, firstWinReputation: 260, unlockLevel: 7, unlockReputation: 1100, bio: "Neon grid's heaviest argument. The SUV simply declines to move aside.", behavior: "A rolling wall at night. Every pass must be earned twice.", quote: "Loads shift. I don't.", tier: 3, challenge: { kind: "circuit", missionId: "anders-beck", track: "neon", laps: 3 }, route: { start: [-576, 192], finish: [-576, 192], brief: "Three laps at Neon Night. Anders is the wall in the middle." } }),
  B({ number: 29, id: "noor-haddad", name: "Noor Haddad", title: "Neon Widow", district: "coast", carId: "kestrel", body: "hatch", color: 0xff2a93, rimStyle: 3, rimColor: "#17181c", personality: "unpredictable", skill: 0.94, difficulty: "expert", firstWinCash: 5800, firstWinReputation: 220, unlockLevel: 7, unlockReputation: 1200, bio: "Pelican drifts after dark. Her slide angle has its own fan club.", behavior: "Bank 2,200 points at the Pelican Roundabout. Style and speed.", quote: "Widows mourn. I drift.", tier: 3, challenge: { kind: "drift", missionId: "noor-haddad", zone: "dz5", target: 2200 }, route: { start: [418, 0], finish: [480, 0], brief: "Bank 2,200 points at Pelican Roundabout.", time: 75 } }),
  B({ number: 30, id: "viktor-saric", name: "Viktor Saric", title: "Mountain Hammer", district: "mountain", carId: "brutus", body: "muscle", color: 0x5a6644, rimStyle: 0, rimColor: "#c7a24a", personality: "aggressive", skill: 0.95, difficulty: "expert", firstWinCash: 6800, firstWinReputation: 270, unlockLevel: 7, unlockReputation: 1300, bio: "Summit brawler who treats hairpins as opinions to be overruled.", behavior: "Hammering attacks on mountain roads with heat in the mirrors.", quote: "Mountains submit. So will you.", tier: 3, challenge: { kind: "heat", missionId: "viktor-saric", heat: 48 }, route: { start: [-192, -320], finish: [180, -600], brief: "Valley Run to Ridge Road, hot. Viktor brings the hammer.", heat: 48 } }),
  // #31 Atlas — legacy values mirror CAREER_RIVALS exactly.
  B({ number: 31, id: "atlas", name: "Atlas", title: "Mountain Ghost", district: "mountain", carId: "halcyon", body: "super", color: 0xecf0f1, rimStyle: 0, rimColor: "#c0c6ce", personality: "speed", skill: 0.9, difficulty: "expert", firstWinCash: 6750, firstWinReputation: 310, unlockLevel: 6, unlockReputation: 260, bio: "The summit's fastest ghost, chasing the horizon rather than the inside line.", behavior: "Highest straightaway pace and strong acceleration; corners demand patience and nitro discipline.", quote: "The summit is just the start of the straight.", tier: 3, challenge: { kind: "sprint", missionId: "atlas" }, route: null }),
  B({ number: 32, id: "lucia-ferrer", name: "Lucia Ferrer", title: "Crimson Line", district: "commercial", carId: "vesper", body: "coupe", color: 0xc3102f, rimStyle: 1, rimColor: "#24262b", personality: "technical", skill: 0.95, difficulty: "expert", firstWinCash: 7000, firstWinReputation: 280, unlockLevel: 8, unlockReputation: 1400, bio: "Westfield's crimson perfectionist. Her downtown laps are taught in driving schools.", behavior: "Textbook downtown pace. Learn it or lose to it.", quote: "Perfection is just repetition with witnesses.", tier: 3, challenge: { kind: "circuit", missionId: "lucia-ferrer", track: "downtown", laps: 3 }, route: { start: [192, 192], finish: [192, 192], brief: "Three laps downtown. Lucia sets the curriculum." } }),
  B({ number: 33, id: "emeka-obi", name: "Emeka Obi", title: "Blue Hour", district: "downtown", carId: "meridian", body: "sedan", color: 0x0b6fe0, rimStyle: 2, rimColor: "#d7dde2", personality: "balanced", skill: 0.95, difficulty: "expert", firstWinCash: 7200, firstWinReputation: 290, unlockLevel: 8, unlockReputation: 1500, bio: "The dusk shift's most consistent driver. Sunsets are scheduled around his laps.", behavior: "No mistakes, no gifts. Out-race the metronome.", quote: "Steady wins. Watch.", tier: 3, challenge: { kind: "sprint", missionId: "emeka-obi" }, route: { start: [-64, -128], finish: [128, 64], brief: "Downtown at blue hour. Emeka never blinks first." } }),
  B({ number: 34, id: "ragna-solberg", name: "Ragna Solberg", title: "North Glare", district: "mountain", carId: "halcyon", body: "super", color: 0xa8d8ea, rimStyle: 3, rimColor: "#17181c", personality: "speed", skill: 0.96, difficulty: "expert", firstWinCash: 7400, firstWinReputation: 300, unlockLevel: 8, unlockReputation: 1600, bio: "A summit time so fast the timing screens asked for a second opinion.", behavior: "An elite summit clock. Perfection required, luck insufficient.", quote: "Glare is just light with intent.", tier: 3, challenge: { kind: "timetrial", missionId: "ragna-solberg", target: 68 }, route: { start: [-192, -256], finish: [40, -800], brief: "Beat Ragna's summit record. Bring everything.", time: 68 } }),
  B({ number: 35, id: "casper-lind", name: "Casper Lind", title: "Wake Thief", district: "coast", carId: "brutus", body: "muscle", color: 0x16a085, rimStyle: 0, rimColor: "#e8e2ea", personality: "aggressive", skill: 0.96, difficulty: "expert", firstWinCash: 7600, firstWinReputation: 310, unlockLevel: 8, unlockReputation: 1700, bio: "Coastal GP menace who steals positions in the wake of faster cars.", behavior: "Three laps of coastal aggression. He feeds on other people's pace.", quote: "Your wake. My road. Thanks.", tier: 3, challenge: { kind: "circuit", missionId: "casper-lind", track: "coastal", laps: 3 }, route: { start: [320, 192], finish: [320, 192], brief: "Three coastal laps. Casper is already in your mirrors." } }),
  B({ number: 36, id: "odette-marchand", name: "Odette Marchand", title: "Silk Drift", district: "residential", carId: "kestrel", body: "hatch", color: 0x7a3fd1, rimStyle: 1, rimColor: "#c8d4d0", personality: "technical", skill: 0.96, difficulty: "expert", firstWinCash: 6600, firstWinReputation: 260, unlockLevel: 8, unlockReputation: 1800, bio: "Summit Sweeper's silk-gloved scorer. Her 2,500-point runs are legend on the pass.", behavior: "Bank 2,500 points at Summit Sweeper. Grace under gravity.", quote: "Silk slides beautifully. So do I.", tier: 3, challenge: { kind: "drift", missionId: "odette-marchand", zone: "dz3", target: 2500 }, route: { start: [118, -793], finish: [40, -800], brief: "Bank 2,500 points at Summit Sweeper.", time: 75 } }),
  B({ number: 37, id: "renji-kurosawa", name: "Renji Kurosawa", title: "Ghost Shift", district: "industrial", carId: "vesper", body: "coupe", color: 0x4a4d55, rimStyle: 2, rimColor: "#9fb7c9", personality: "opportunistic", skill: 0.97, difficulty: "expert", firstWinCash: 7800, firstWinReputation: 320, unlockLevel: 9, unlockReputation: 1900, bio: "Ironside's phantom. Rivals report being passed by nobody, from nowhere.", behavior: "Silent, sudden attacks with heat closing in. Trust nothing.", quote: "You felt that? Then it was me.", tier: 3, challenge: { kind: "heat", missionId: "renji-kurosawa", heat: 52 }, route: { start: [-576, -128], finish: [-384, 320], brief: "Cargo Road under heat. Renji shifts through you.", heat: 52 } }),
  B({ number: 38, id: "tallulah-grey", name: "Tallulah Grey", title: "Pearl Wall", district: "downtown", carId: "bastion", body: "suv", color: 0xe8e2ea, rimStyle: 3, rimColor: "#3a3f46", personality: "defensive", skill: 0.97, difficulty: "expert", firstWinCash: 8000, firstWinReputation: 330, unlockLevel: 9, unlockReputation: 2000, bio: "A pearl-white wall on the Neon grid. Beautiful, immovable, undefeated at night.", behavior: "Three night laps behind a wall that brakes like a building.", quote: "Walls don't argue. They end arguments.", tier: 3, challenge: { kind: "circuit", missionId: "tallulah-grey", track: "neon", laps: 3 }, route: { start: [-576, 192], finish: [-576, 192], brief: "Three Neon laps. Tallulah is the wall." } }),
  B({ number: 39, id: "mikhail-antonov", name: "Mikhail Antonov", title: "Long Winter", district: "mountain", carId: "halcyon", body: "super", color: 0x2e3138, rimStyle: 0, rimColor: "#9fb7c9", personality: "speed", skill: 0.97, difficulty: "expert", firstWinCash: 8200, firstWinReputation: 340, unlockLevel: 9, unlockReputation: 2100, bio: "Valley-to-summit endurance ghost. His long runs have ended seasons.", behavior: "The longest sprint on the ladder. Pace endurance beats bravery.", quote: "Winter is long. So is my straight.", tier: 3, challenge: { kind: "sprint", missionId: "mikhail-antonov" }, route: { start: [-720, -240], finish: [40, -800], brief: "Valley Run to the summit. Mikhail owns the long way up." } }),
  B({ number: 40, id: "bishop-cole", name: "Bishop Cole", title: "The Deacon", district: "downtown", carId: "meridian", body: "sedan", color: 0x17181c, rimStyle: 1, rimColor: "#c7a24a", personality: "defensive", skill: 0.97, difficulty: "expert", firstWinCash: 9000, firstWinReputation: 450, unlockLevel: 9, unlockReputation: 2300, bio: "He speaks of the ladder like scripture and of the Kingmaker like weather. Three rounds to his blessing.", behavior: "A three-round championship gate. He defends every line like doctrine.", quote: "The ladder ends somewhere. I polish the steps.", tier: 3, challenge: { kind: "championship", missionId: "bishop-cole", track: "downtown", laps: 2, championshipId: "deacon-title" }, route: { start: [192, 192], finish: [192, 192], brief: "Beat Bishop Cole downtown to open his three-round trial." } }),
  B({ number: 41, id: "hana-yoshida", name: "Hana Yoshida", title: "Petal Storm", district: "coast", carId: "vesper", body: "coupe", color: 0xff8ab0, rimStyle: 2, rimColor: "#e8e2ea", personality: "technical", skill: 0.98, difficulty: "expert", firstWinCash: 8400, firstWinReputation: 350, unlockLevel: 9, unlockReputation: 2400, bio: "Causeway technician whose storm-quiet laps reset the island record every spring.", behavior: "An elite causeway clock. Storm-clean or nothing.", quote: "Petals fall fastest in a storm.", tier: 3, challenge: { kind: "timetrial", missionId: "hana-yoshida", target: 60 }, route: { start: [192, 576], finish: [480, -192], brief: "Beat Hana's causeway time.", time: 60 } }),
  // #42 Sable — legacy values mirror CAREER_RIVALS exactly.
  B({ number: 42, id: "sable", name: "Sable", title: "The Untouchable", district: "downtown", carId: "vesper", body: "coupe", color: 0x111114, rimStyle: 0, rimColor: "#c0c6ce", personality: "defensive", skill: 0.94, difficulty: "expert", firstWinCash: 12750, firstWinReputation: 400, unlockLevel: 7, unlockReputation: 400, bio: "The coast's closest thing to a closed door. Beat the district ladder to earn an invitation.", behavior: "Protects the racing line, responds to pressure, and makes every mistake expensive.", quote: "Doors close for a reason. Respect mine.", tier: 3, challenge: { kind: "sprint", missionId: "sable" }, route: null }),
  B({ number: 43, id: "idris-kane", name: "Idris Kane", title: "Dust Devil", district: "industrial", carId: "halcyon", body: "super", color: 0xc7a24a, rimStyle: 3, rimColor: "#17181c", personality: "aggressive", skill: 0.98, difficulty: "expert", firstWinCash: 8800, firstWinReputation: 360, unlockLevel: 10, unlockReputation: 2600, bio: "A desert-tan devil on the mountain circuit. He attacks uphill like it's downhill.", behavior: "Mountain circuit violence at expert pace.", quote: "Storms don't climb. I do.", tier: 3, challenge: { kind: "circuit", missionId: "idris-kane", track: "mountain", laps: 2 }, route: { start: [192, -320], finish: [192, -320], brief: "Two Mountain Run laps. Idris brings the storm up." } }),
  B({ number: 44, id: "corvina-ash", name: "Corvina Ash", title: "Midnight Tax", district: "coast", carId: "halcyon", body: "super", color: 0x3a2a5a, rimStyle: 1, rimColor: "#c8b8e8", personality: "unpredictable", skill: 0.98, difficulty: "expert", firstWinCash: 9000, firstWinReputation: 370, unlockLevel: 10, unlockReputation: 2700, bio: "She taxes midnight runners on the coast road and pays out in fear.", behavior: "Night heat sprint, expert pace, no pattern to learn.", quote: "Midnight always collects.", tier: 3, challenge: { kind: "heat", missionId: "corvina-ash", heat: 55 }, route: { start: [670, 0], finish: [320, 192], brief: "Lighthouse Loop home under heat. Corvina collects at midnight.", heat: 55 } }),
  B({ number: 45, id: "gideon-marsh", name: "Gideon Marsh", title: "Cargo Pope", district: "industrial", carId: "brutus", body: "muscle", color: 0x2f6d55, rimStyle: 2, rimColor: "#e8e2ea", personality: "defensive", skill: 0.98, difficulty: "expert", firstWinCash: 8000, firstWinReputation: 330, unlockLevel: 10, unlockReputation: 2800, bio: "Cargo Spin's pontiff of slide. His 2,400-point sermons draw crowds to the yards.", behavior: "Bank 2,400 points at Cargo Spin. Heavy car, heavier expectations.", quote: "Slide is a sacrament. Sideways, brothers.", tier: 3, challenge: { kind: "drift", missionId: "gideon-marsh", zone: "dz4", target: 2400 }, route: { start: [-640, 192], finish: [-576, 192], brief: "Bank 2,400 points at Cargo Spin.", time: 75 } }),
  B({ number: 46, id: "saskia-vandermeer", name: "Saskia van der Meer", title: "Tide Royal", district: "coast", carId: "halcyon", body: "super", color: 0xe9edf3, rimStyle: 3, rimColor: "#2a9db8", personality: "technical", skill: 0.98, difficulty: "expert", firstWinCash: 9200, firstWinReputation: 380, unlockLevel: 10, unlockReputation: 2900, bio: "Coastal GP royalty. Three laps at her court, verdict pre-written.", behavior: "Three-lap coastal masterclass. Beat the crown jewel.", quote: "The tide always returns. So do I.", tier: 3, challenge: { kind: "circuit", missionId: "saskia-vandermeer", track: "coastal", laps: 3 }, route: { start: [320, 192], finish: [320, 192], brief: "Three Coastal GP laps against the Tide Royal." } }),
  B({ number: 47, id: "orlando-reyes", name: "Orlando Reyes", title: "Green Fuse", district: "downtown", carId: "kestrel", body: "hatch", color: 0x2ee66b, rimStyle: 0, rimColor: "#17181c", personality: "opportunistic", skill: 0.99, difficulty: "expert", firstWinCash: 9400, firstWinReputation: 390, unlockLevel: 10, unlockReputation: 3000, bio: "A lit fuse in a hatchback. Downtown sprints end when Orlando decides.", behavior: "Expert sprint. The fuse burns for exactly one mistake.", quote: "Light me and try to keep up.", tier: 3, challenge: { kind: "sprint", missionId: "orlando-reyes" }, route: { start: [256, -192], finish: [0, 128], brief: "Harbour road to downtown. Orlando is the fuse." } }),
  B({ number: 48, id: "anouk-ferreira", name: "Anouk Ferreira", title: "The Widow", district: "residential", carId: "halcyon", body: "super", color: 0x24262b, rimStyle: 1, rimColor: "#e8e2ea", personality: "speed", skill: 0.99, difficulty: "expert", firstWinCash: 9600, firstWinReputation: 400, unlockLevel: 10, unlockReputation: 3200, bio: "She outlived three champions' challenges on the summit road. The road misses them.", behavior: "An elite summit clock in widow black. Mourning is optional; pace is not.", quote: "I bury records. Politely.", tier: 3, challenge: { kind: "timetrial", missionId: "anouk-ferreira", target: 64 }, route: { start: [-192, -256], finish: [40, -800], brief: "Beat the Widow's summit time.", time: 64 } }),
  B({ number: 49, id: "aurelian-cross", name: "Aurelian Cross", title: "The Last Knight", district: "downtown", carId: "halcyon", body: "super", color: 0xc7a24a, rimStyle: 2, rimColor: "#17181c", personality: "defensive", skill: 0.99, difficulty: "expert", firstWinCash: 12000, firstWinReputation: 500, unlockLevel: 10, unlockReputation: 3500, bio: "The Kingmaker's last knight. He has guarded the empty throne for a decade, waiting.", behavior: "A three-round championship for the throne's antechamber. He kneels to no one.", quote: "One throne. One knight. One you. Not for long.", tier: 3, challenge: { kind: "championship", missionId: "aurelian-cross", track: "neon", laps: 2, championshipId: "last-knight-title" }, route: { start: [-576, 192], finish: [-576, 192], brief: "Beat the Last Knight at Neon Night to face the vacancy." } }),
  // ------------------------------------------------------------ Tier 4: The Crown (50)
  B({ number: 50, id: "kingmaker", name: "Solene Voss", title: "THE KINGMAKER", district: "downtown", carId: "halcyon", body: "super", color: 0x1c1e26, rimStyle: 3, rimColor: "#c7a24a", personality: "balanced", skill: 0.99, difficulty: "expert", firstWinCash: 25000, firstWinReputation: 1000, unlockLevel: 10, unlockReputation: 4000, bio: "The first King of Fugitive Coast, hidden in plain sight for a decade. The Coronation is four rounds: Neon, Mountain, Coastal, Downtown. Win overall and take the crown.", behavior: "Adaptive champion: unpredictable at Neon, pure speed on the Mountain, defensive downtown. Beat her overall.", quote: "You have climbed my ladder beautifully. Now finish it.", tier: 4, challenge: { kind: "championship", missionId: "kingmaker", track: "neon", laps: 2, championshipId: "coronation" }, route: { start: [-576, 192], finish: [-576, 192], brief: "The Coronation opens at Neon Night. Four rounds. One crown." } }),
];

export const BOSS_IDS = new Set(BOSSES.map((b) => b.id));
export const bossById = (id: string): BossProfile | null => BOSSES.find((b) => b.id === id.toLowerCase()) ?? null;
export const bossByNumber = (n: number): BossProfile | null => BOSSES.find((b) => b.number === n) ?? null;
export const bossByMissionId = (missionId: string): BossProfile | null => BOSSES.find((b) => b.challenge.missionId === missionId) ?? null;
export const isBossId = (id: string): boolean => BOSS_IDS.has(id);

export const bossTierFor = (count: number): BossTier => count >= 50 ? 4 : count >= 26 ? 3 : count >= 11 ? 2 : 1;
export const titleTierForCount = (count: number): BossTitleTier | null => {
  let best: BossTitleTier | null = null;
  for (const t of BOSS_TITLES) if (count >= t.count) best = t;
  return best;
};

export type BossDriveProfile = PersonalityProfile;

const clampDrive = (v: number, lo: number, hi: number) => Math.max(lo, Math.min(hi, v));

/**
 * Per-boss driving character layered on the shared personality table: each new
 * boss brakes, corners and fights differently in ways the physics AI can feel.
 * The five legacy rivals intentionally return undefined so their established
 * behaviour is preserved bit-for-bit. `personality` may differ from the boss's
 * base personality in championship rounds (e.g. the Kingmaker adapts by track).
 */
export function bossDriveProfile(boss: BossProfile, personality: RivalPersonality = boss.personality): PersonalityProfile | undefined {
  if (!boss.route) return undefined;
  const base = personalityProfile(personality);
  const r = (n: number) => { const x = Math.sin(n * 127.1 + boss.number * 311.7) * 43758.5453; return x - Math.floor(x); };
  let { corner, straight, lane, overtake, defence, variation } = base;
  // Deterministic per-boss character within bounded, fair ranges.
  corner += (r(1) - 0.5) * 0.08;
  straight += (r(2) - 0.5) * 0.07;
  lane += (r(3) - 0.5) * 0.3;
  overtake += (r(4) - 0.5) * 0.16;
  defence += (r(5) - 0.5) * 0.18;
  variation += (r(6) - 0.5) * 0.18;
  // Signature-challenge adjustments: the way they race is the way they challenge.
  switch (boss.challenge.kind) {
    case "drift": variation += 0.22; corner += 0.03; break;
    case "heat": overtake += 0.14; straight += 0.03; break;
    case "timetrial": corner += 0.06; variation *= 0.55; break;
    case "circuit": defence += 0.08; lane += 0.08; break;
    case "championship": defence += 0.1; overtake += 0.05; break;
    default: break;
  }
  return {
    corner: clampDrive(corner, 0.86, 1.18),
    straight: clampDrive(straight, 0.9, 1.12),
    lane: clampDrive(lane, 0.15, 1),
    overtake: clampDrive(overtake, 0.5, 1.3),
    defence: clampDrive(defence, 0.2, 1),
    variation: clampDrive(variation, 0.05, 0.95),
  };
}

/** Total first-win payout for a boss (mission base + named-boss bonus), for previews. */
export const bossFirstWinPayout = (boss: BossProfile) => ({ cash: boss.firstWinCash, reputation: boss.firstWinReputation });

const KIND_OF: Record<BossChallengeKind, Mission["kind"]> = {
  sprint: "sprint", circuit: "circuit", drift: "drift", timetrial: "timetrial", heat: "sprint", championship: "circuit",
};

/**
 * Generated career missions for the 45 non-legacy bosses. Cash/reputation stored
 * here are BASE values: the director adds the named-boss bonus (+750 / +50) on a
 * first defeat, so base = firstWin total − bonus. The five legacy rival missions
 * already exist in missions.ts and are not regenerated.
 */
export const BOSS_MISSIONS: Mission[] = BOSSES.filter((b) => b.route).map((b) => {
  const route = b.route!;
  const kind = KIND_OF[b.challenge.kind];
  const spawnsRival = kind === "sprint" || kind === "circuit";
  return {
    id: b.challenge.missionId,
    name: `${b.name} — ${b.title}`,
    kind,
    district: b.district,
    brief: route.brief,
    start: route.start,
    finish: route.finish,
    cash: Math.max(0, b.firstWinCash - 750),
    level: b.unlockLevel,
    time: route.time ?? (b.challenge.target as number | undefined),
    heat: route.heat ?? b.challenge.heat,
    rivals: spawnsRival ? [{ name: b.name, color: b.color, body: b.body, skill: b.skill, id: b.id, carId: b.carId }] : undefined,
  } satisfies Mission;
});
