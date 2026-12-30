/** Runs destination missions, in-world start markers and random street events. */
import * as THREE from "three";
import type { City } from "./city";
import { vehicleContact, type Hit } from "./collision";
import type { Particles } from "./effects";
import { KIND_ICON, KIND_LABEL, MISSIONS, type Mission } from "./missions";
import { Navigator } from "./nav";
import type { Player } from "./player";
import type { Police } from "./police";
import type { Progress } from "./progress";
import { RailCar } from "./rivals";
import { glowTex } from "./textures";
import type { Traffic } from "./traffic";
import type { CarFactory } from "./vehicles";
import type { ChampionshipResultSummary, Difficulty, MissionHud, MissionResult, RaceDifficulty, RaceSummary, RivalPersonality, Tone, WorldEventKind, WorldMapEvent, WorldOpportunity, WorldPrompt } from "./types";
import { championshipById, championshipPersonality } from "./championships";
import { assistedPace } from "./race-ai";
import { CAREER_RIVALS, bossDefeated, bossDifficultyFloor, bossUnlocked, careerMeta, eventUnlocked, rivalProfile, syncCareerProgress } from "./career";
import { BOSSES, bossById, bossByMissionId, bossDriveProfile, isBossId, type BossTier } from "./bosses";
import { DRIFT_ZONES, TRAPS } from "./activities";
import { districtAt, type District } from "./roads";
import type { Track } from "./tracks";

export interface DirectorHost {
  city: City; factory: CarFactory; scene: THREE.Scene; player: Player; police: Police; traffic: Traffic;
  particles: Particles; progress: Progress;
  popup(title: string, sub?: string, tone?: Tone, big?: boolean): void;
  reward(title: string, sub: string): void;
  say(who: string, text: string): void;
  award(score: number, cash: number): void;
  chime(): void;
  impact(speed: number): void;
  finishMission(): void;
  takedowns(): number;
  score(): number;
  driftScore(): number;
  /** Fixed speed cameras notify the active camera challenge without a second trigger system. */
  speedTrap?(id: string, kmh: number): void;
  wet?(): number;
  /** True when the active circuit is refereed by a multiplayer RaceSession. */
  multiplayer?(): boolean;
}

interface Goal { x: number; z: number; name: string }
interface WorldEvent extends WorldOpportunity {
  t: number; elapsed: number; x: number; z: number; car: RailCar | null; meter: number; hits: number; cd: number;
  mesh: THREE.Object3D | null; routeLength: number; rivalsHome: number; slow: number; baselineTakedowns: number;
  hadPursuit: boolean; score: number;
}

const ROUTE_KINDS = new Set<WorldEventKind>(["race", "sprint", "timetrial", "highway", "rival"]);
const WORLD_ICON: Record<WorldEventKind, string> = {
  drop: "📦", racer: "🏎️", courier: "🚐", race: "🏁", sprint: "⚡", camera: "📸", drift: "🌀",
  timetrial: "⏱️", highway: "🛣️", rival: "⚔️", police: "🚔",
};
const WORLD_LABEL: Record<WorldEventKind, string> = {
  drop: "Supply drop", racer: "Street challenge", courier: "Runaway courier", race: "Street race", sprint: "Sprint",
  camera: "Camera challenge", drift: "Drift zone", timetrial: "Time trial", highway: "Highway challenge", rival: "Rival encounter", police: "Police challenge",
};

export const isUnlocked = (m: Mission, progress: Progress) => eventUnlocked(m, progress);

/**
 * Keep DNF classifications out of the finishing-order win path. A player who
 * did not finish is placed behind the other classified drivers, while their
 * relative order is preserved. This also makes the saved best position safe
 * when every car in a race is a DNF.
 */
export function normalizeCircuitSummary(race: RaceSummary): RaceSummary {
  const player = race.rows.find((row) => row.id === "player");
  if (!player || player.status !== "dnf" || player.position === race.field) return race;
  const others = race.rows
    .filter((row) => row.id !== "player")
    .sort((a, b) => a.position - b.position)
    .map((row, index) => ({ ...row, position: index + 1 }));
  const rows = [...others, { ...player, position: race.field }]
    .sort((a, b) => a.position - b.position);
  return { ...race, position: race.field, rows };
}

function circuitOrdinal(position: number): string {
  const mod100 = position % 100;
  const suffix = mod100 >= 11 && mod100 <= 13 ? "th" : position % 10 === 1 ? "st" : position % 10 === 2 ? "nd" : position % 10 === 3 ? "rd" : "th";
  return `${position}${suffix}`;
}

/** Validate the local circuit summary before it can become a saved result. */
function validCircuitSummary(race: RaceSummary | undefined, expectedIds: Set<string>, position: number): race is RaceSummary {
  if (!race || !Array.isArray(race.rows) || !Number.isInteger(race.field) || race.field !== race.rows.length || race.field !== expectedIds.size) return false;
  if (!Number.isInteger(race.position) || race.position !== position || !Number.isFinite(race.bestLap) || race.bestLap < 0 || !Number.isFinite(race.lastLap) || race.lastLap < 0 || !Number.isFinite(race.overtakes) || race.overtakes < 0) return false;
  const ids = new Set<string>(), positions = new Set<number>();
  let playerPosition = 0;
  for (const row of race.rows) {
    if (!row || typeof row.id !== "string" || !expectedIds.has(row.id) || ids.has(row.id)) return false;
    if (!Number.isInteger(row.position) || row.position < 1 || row.position > race.field || positions.has(row.position)) return false;
    if (row.status !== "finished" && row.status !== "dnf") return false;
    if (![row.time, row.gap, row.bestLap, row.lastLap].every((n) => Number.isFinite(n) && n >= 0)) return false;
    ids.add(row.id); positions.add(row.position);
    if (row.id === "player") playerPosition = row.position;
  }
  return ids.size === expectedIds.size && positions.size === race.field && playerPosition === race.position;
}

export class Director {
  mission: Mission | null = null;
  result: MissionResult | null = null;
  eventsEnabled = true;
  event: WorldEvent | null = null;
  prompt: Mission | null = null;
  worldPrompt: WorldPrompt | null = null;
  private navigation: string | null = null;
  private worldNavigation: string | null = null;
  private offers = new Map<string, WorldOpportunity>();
  private offerTimer = 3;
  private activity = 0;
  private activityDistrict: District | null = null;
  rivals: RailCar[] = [];
  difficulty: Difficulty | RaceDifficulty = "normal";
  assistEnabled = true;
  overtakes = 0;
  battle = false;
  assist = 0;
  championship: { id: string; round: number } | null = null;
  championshipSummary: ChampionshipResultSummary | null = null;
  private previousPosition = 1;
  private assists = new Map<string, number>();
  private host: DirectorHost;
  private planner: Navigator;
  private markers = new Map<string, THREE.Group>();
  private spots = new Map<string, { start: { x: number; z: number; yaw: number }; finish: Goal }>();
  private elapsed = 0;
  private crate = 100;
  private driftBest = 0;
  private slow = 0;
  private lastHp = 100;
  private rivalsHome = 0;
  position = 1;
  private lost = false;
  private hit: Hit = { nx: 0, nz: 0, pen: 0 };
  private glow = glowTex();

  constructor(host: DirectorHost) {
    this.host = host;
    this.planner = new Navigator(host.city.colliders, host.city.net);
    // Mission spots (route-planned start/finish) and start markers are built
    // lazily on first use: with 60 career missions, planning every route at
    // boot was a measurable main-thread hitch before the first frame.
  }

  private computeSpot(m: Mission) {
    const a = this.snap(m.start), b = this.snap(m.finish);
    this.planner.clear();
    this.planner.update(1 / 60, a.x, a.z, a.yaw, 0, b, "", null);
    const next = this.planner.route.length > 1 ? this.planner.pointAt(Math.min(14, this.planner.total)) : null;
    const yaw = next && Math.cos(Math.atan2(next.x - a.x, next.z - a.z) - a.yaw) < 0 ? a.yaw + Math.PI : a.yaw;
    const spot = { start: { x: a.x, z: a.z, yaw }, finish: { x: b.x, z: b.z, name: this.host.city.junctionName(b.x, b.z) } };
    this.spots.set(m.id, spot);
    return spot;
  }

  /** Start marker positioned from the cheap road snap only (no route planning). */
  private markerFor(m: Mission): THREE.Group {
    const existing = this.markers.get(m.id);
    if (existing) return existing;
    const a = this.snap(m.start);
    const g = new THREE.Group();
    const color = m.kind === "rival" ? 0xff3b6b : 0xb06bff;
    const beam = new THREE.Mesh(new THREE.CylinderGeometry(3, 3, 26, 20, 1, true), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.16, blending: THREE.AdditiveBlending, depthWrite: false, side: THREE.DoubleSide }));
    beam.position.y = 13;
    const ring = new THREE.Mesh(new THREE.RingGeometry(2.6, 3.4, 32).rotateX(-Math.PI / 2), new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.85, depthWrite: false }));
    ring.position.y = 0.12;
    g.add(beam, ring);
    const road = this.host.city.net.under(a.x, a.z, 2);
    g.position.set(a.x - Math.cos(a.yaw) * 3.6, road?.y ?? 0, a.z + Math.sin(a.yaw) * 3.6);
    g.visible = false;
    this.host.scene.add(g);
    this.markers.set(m.id, g);
    return g;
  }

  private snap(p: [number, number]) {
    const q = this.host.city.net.nearest(p[0], p[1], 2000)!;
    // keep clear of the junction itself
    const s = Math.max(Math.min(14, q.e.len / 2), Math.min(q.e.len - Math.min(14, q.e.len / 2), q.s));
    return this.host.city.net.at(q.e, s);
  }

  spot(id: string) {
    const cached = this.spots.get(id);
    if (cached) return cached;
    const mission = MISSIONS.find((m) => m.id === id)!;
    return this.computeSpot(mission);
  }
  navigate(id: string) {
    const mission = MISSIONS.find((m) => m.id === id);
    if (mission && eventUnlocked(mission, this.host.progress)) this.navigation = id;
  }
  navigateWorld(id: string) {
    if (this.offers.has(id) || this.event?.id === id) this.worldNavigation = id;
  }
  clearNavigation() { this.navigation = this.worldNavigation = null; }
  startMarkers() {
    return MISSIONS.filter((m) => isUnlocked(m, this.host.progress)).map((m) => ({ ...this.markerFor(m).position, rival: m.kind === "rival" }));
  }

  /**
   * Boss Ladder challenges for the world map: only bosses the player can
   * currently enter (available or defeated-and-replayable) get a marker, so
   * locked ladder rungs never clutter the map. Positions come from the cheap
   * road snap used by the in-world markers (no route planning on map draws).
   */
  bossMapMarkers(): { id: string; missionId: string; bossId: string; x: number; z: number; tier: BossTier; defeated: boolean }[] {
    const out: { id: string; missionId: string; bossId: string; x: number; z: number; tier: BossTier; defeated: boolean }[] = [];
    for (const boss of BOSSES) {
      if (!bossUnlocked(boss, this.host.progress)) continue;
      const mission = MISSIONS.find((m) => m.id === boss.challenge.missionId)!;
      const pos = this.markerFor(mission).position;
      out.push({
        id: `boss:${mission.id}`, missionId: mission.id, bossId: boss.id,
        x: pos.x, z: pos.z, tier: boss.tier, defeated: bossDefeated(boss, this.host.progress),
      });
    }
    return out;
  }

  setRaceSettings(difficulty: Difficulty | RaceDifficulty, assist: boolean) {
    this.difficulty = difficulty;
    this.assistEnabled = assist;
    if (!assist) {
      this.assist = 0;
      this.assists.clear();
    }
  }

  reset() {
    this.rivals.forEach((r) => r.dispose());
    this.rivals = [];
    this.endEvent();
    this.mission = this.result = this.prompt = this.worldPrompt = null;
    this.navigation = this.worldNavigation = null;
    this.offers.clear();
    this.offerTimer = 3;
    this.activity = 0;
    this.activityDistrict = null;
    this.elapsed = this.rivalsHome = this.slow = 0;
    this.crate = 100;
    this.driftBest = 0;
    this.position = 1;
    this.previousPosition = 1;
    this.overtakes = 0;
    this.battle = false;
    this.assist = 0;
    this.assists.clear();
    this.championship = null;
    this.championshipSummary = null;
    this.lost = false;
    this.markers.forEach((m) => (m.visible = false));
  }

  /** Boss driving character for a roster id (undefined for the legacy five and generic drivers). */
  private driveFor(id: string | undefined, personality: RivalPersonality) {
    const boss = id ? bossById(id) : null;
    return boss ? bossDriveProfile(boss, personality) : undefined;
  }

  /** Called while the countdown is set up: lines the rivals up beside the player. */
  begin(m: Mission, difficulty: Difficulty | RaceDifficulty = "normal") {
    // Audited boss floors: a ladder boss never races below their tier's difficulty.
    difficulty = bossDifficultyFloor(m, difficulty);
    this.difficulty = difficulty;
    this.mission = m;
    this.navigation = null;
    this.championship = null;
    this.championshipSummary = null;
    this.previousPosition = 1;
    this.overtakes = 0;
    const { start, finish } = this.spot(m.id);
    this.lastHp = this.host.player.health;
    (m.rivals ?? []).forEach((r, i) => {
      const profile = rivalProfile(r);
      const body = profile?.body ?? r.body, color = profile?.color ?? r.color;
      const rivalSkill = profile?.skill ?? r.skill, personality = profile?.personality ?? "balanced";
      const car = new RailCar(this.host.factory, this.host.city, this.host.scene, r.name, body, color, 47 * rivalSkill, i % 2 ? 1.75 : -1.9, personality, difficulty, r.id ?? profile?.id, this.driveFor(r.id ?? profile?.id, personality));
      const lead = i === 0 ? 1 : 11;
      car.drive(this.planner, { x: start.x + Math.sin(start.yaw) * lead, z: start.z + Math.cos(start.yaw) * lead, yaw: start.yaw }, finish);
      this.rivals.push(car);
    });
  }

  /** Solo career grid on a validated closed circuit. Multiplayer never calls this path. */
  beginCircuit(m: Mission, track: Track, _grid: { s: number }, laps: number, difficulty: Difficulty | RaceDifficulty = "normal", championship: { id: string; round: number } | null = null) {
    difficulty = bossDifficultyFloor(m, difficulty);
    this.difficulty = difficulty;
    this.mission = m;
    this.result = null;
    this.championship = championship;
    this.championshipSummary = null;
    this.elapsed = this.rivalsHome = this.slow = this.driftBest = 0;
    this.position = this.previousPosition = 1;
    this.overtakes = 0;
    this.assist = 0;
    this.assists.clear();
    this.lastHp = this.host.player.health;
    const def = championship ? championshipById(championship.id) : null;
    const specs = def && championship && def.rounds[championship.round]
      ? def.roster.map((id, i) => {
        const profile = rivalProfile(id);
        const personality = championshipPersonality(id, profile?.personality ?? "balanced", championship.round);
        return { id, name: profile?.name ?? id, body: profile?.body ?? ("coupe" as const), color: profile?.color ?? [0x20a4f3, 0xff4f81, 0x2ee66b][i % 3], skill: profile?.skill ?? 0.8, personality, drive: this.driveFor(id, personality) };
      })
      : (m.rivals ?? []).map((r) => {
        const profile = rivalProfile(r);
        const personality = profile?.personality ?? "balanced";
        return { id: r.id ?? r.name.toLowerCase(), name: r.name, body: profile?.body ?? r.body, color: profile?.color ?? r.color, skill: profile?.skill ?? r.skill, personality, drive: this.driveFor(r.id ?? profile?.id, personality) };
      });
    specs.forEach((r, i) => {
      const car = new RailCar(this.host.factory, this.host.city, this.host.scene, r.name, r.body, r.color, 47 * r.skill, i % 2 ? 2.4 : -2.4, r.personality, difficulty, r.id, "drive" in r ? r.drive : undefined);
      // Each AI car gets a real grid slot; sharing the player's transform caused overlaps.
      car.driveLoop(track, track.grid(i + 1), laps);
      this.rivals.push(car);
    });
  }

  /** Called only after the local Tracker validates the final lap. */
  finishCircuit(position: number, time: number, race?: RaceSummary) {
    if (!this.mission || this.result) return;
    this.elapsed = time;
    const def = this.championship ? championshipById(this.championship.id) : null;
    const expectedIds = new Set(this.championship && def ? ["player", ...def.roster] : ["player", ...this.rivals.map((r) => r.id)]);
    // An omitted summary is not evidence of a finish. In particular, never
    // turn a legacy/direct call into a win or a championship round.
    const supplied = !this.host.multiplayer?.() && race && validCircuitSummary(race, expectedIds, position) ? normalizeCircuitSummary(race) : undefined;
    const raceValid = !!supplied && validCircuitSummary(supplied, expectedIds, supplied.position);
    if (this.championship && supplied && raceValid && def) {
      const saved = this.host.progress.recordChampionshipRound(this.championship.id, this.championship.round, supplied.rows.map((row) => ({
        id: row.id, name: row.name, position: row.position, points: 0, time: row.time, bestLap: row.bestLap, lastLap: row.lastLap, status: row.status,
      })));
      if (saved) {
        const standings = this.host.progress.championshipStandings(saved.id);
        const player = standings.find((row) => row.id === "player");
        this.championshipSummary = {
          id: saved.id, name: def.name, round: saved.nextRound, rounds: def.rounds.length,
          points: player?.points ?? 0, position: player?.position ?? 99, standings: standings.map((row) => ({ id: row.id, name: row.name, points: row.points, position: row.position })),
          cash: 0, reputation: 0, completed: saved.completed, rewardClaimed: saved.rewardClaimed,
        };
      }
    }
    const playerRace = supplied?.rows.find((row) => row.id === "player");
    const championshipValid = !this.championship || (!!supplied && raceValid && !!this.championshipSummary);
    const valid = raceValid && championshipValid;
    // Invalid input must not become a best-position record either. A DNF is
    // classified last, but can never be a finished P1 win.
    this.position = valid && supplied ? supplied.position : expectedIds.size;
    const won = valid && this.position === 1 && playerRace?.status === "finished";
    const resultLabel = playerRace?.status === "dnf" ? `DNF • P${this.position}` : `Finished ${circuitOrdinal(this.position)}`;
    const detail = this.championship
      ? this.championshipSummary && raceValid
        ? `${this.championshipSummary.name} • round ${this.championshipSummary.round}/${this.championshipSummary.rounds} • ${resultLabel}`
        : "Championship result could not be validated"
      : !raceValid ? "Circuit result could not be validated"
        : won ? "You won the career circuit" : resultLabel;
    this.end(won, detail, valid ? supplied : undefined, valid);
  }

  /** Police setup once the countdown ends. */
  go() {
    const m = this.mission;
    if (!m) return;
    if (m.heat) this.host.police.addHeat(m.heat);
    else if (m.kind === "pursuit" || m.kind === "escape") this.host.police.addHeat(30);
    else if (this.host.progress.data.prefs.policeRaces && careerMeta(m).police !== false && (m.kind === "sprint" || m.kind === "rival")) this.host.police.addHeat(18);
    const sub = m.kind === "pursuit" ? `disable ${m.takedowns} police units` : m.kind === "escape" ? "lose them first, then deliver" : m.kind === "highspeed" ? `hold ${m.minKmh}+ km/h` : m.kind === "drift" ? `score ${careerMeta(m).target} drift points in ${careerMeta(m).location}` : m.kind === "circuit" ? "follow the circuit gates" : "follow the GPS to the finish";
    this.host.popup(m.name.toUpperCase(), sub, "gold", true);
  }

  /** Where the GPS should lead right now. */
  goal(): Goal | null {
    const m = this.mission;
    if (m) {
      // Circuits are guided by their trackside gates and race HUD, not a
      // destination-mission beacon at the grid.
      if (m.kind === "pursuit" || m.kind === "circuit") return null;
      if (m.kind === "drift") {
        const zone = DRIFT_ZONES.find((z) => z.id === careerMeta(m).zone);
        if (zone) return { x: zone.x, z: zone.z, name: zone.name };
      }
      return this.spot(m.id).finish;
    }
    if (this.event) {
      const e = this.event;
      if (ROUTE_KINDS.has(e.kind)) return e.finish;
      if (e.kind === "police") return null;
      return { x: e.x, z: e.z, name: e.name };
    }
    if (this.worldNavigation) {
      const offer = this.offers.get(this.worldNavigation);
      if (offer) return { x: offer.start.x, z: offer.start.z, name: `${offer.name} start` };
    }
    if (this.navigation) {
      const mission = MISSIONS.find((m) => m.id === this.navigation);
      if (mission) {
        const start = this.spot(mission.id).start;
        return { x: start.x, z: start.z, name: `${mission.name} start` };
      }
    }
    return null;
  }

  private end(won: boolean, detail: string, race?: RaceSummary, record = true) {
    const m = this.mission;
    if (!m || this.result) return;
    const pr = this.host.progress, meta = careerMeta(m), key = `mission:${m.id}`;
    const rivalIds = this.rivals.map((r) => r.id);
    // Point-to-point wins are decided at the player's arrival. On a circuit,
    // use the validated final order instead: rivals may have finished after
    // the player and are still beaten.
    const defeated = m.kind === "circuit" && race
      ? race.rows.filter((row) => row.id !== "player" && row.position > this.position).map((row) => row.id)
      : this.rivals.filter((r) => !r.done).map((r) => r.id);
    // Boss challenges without a rival car (drift score / time trial) still
    // record the boss themselves: beating their score or clock defeats them.
    const boss = bossByMissionId(m.id);
    const allRivalIds = boss && !rivalIds.includes(boss.id) ? [...rivalIds, boss.id] : rivalIds;
    const allDefeated = boss && won && !defeated.includes(boss.id) ? [...defeated, boss.id] : defeated;
    const beforeMilestones = new Set(pr.data.career.milestones);
    const outcome = record ? pr.completeEvent(m.id, won, this.elapsed, this.position, allRivalIds, won ? allDefeated : [], m.kind === "drift" ? this.driftBest : this.host.score()) : null;
    const newNamedRivals = outcome?.newRivals.filter((id) => isBossId(id)) ?? [];
    let cash = 0, reputation = 0, rivalCash = 0, newBest = false;
    if (won && outcome) {
      cash = outcome.firstWin ? m.cash : Math.round(m.cash * 0.3);
      // The one-time named-boss bonus ($750 / +50 rep) applies to all 50 ladder bosses.
      rivalCash = newNamedRivals.length * 750;
      reputation = (outcome.firstWin ? meta.reputation : 0) + newNamedRivals.length * 50;
      newBest = m.kind === "drift" ? pr.record(`mission:${m.id}:score`, this.driftBest) : pr.record(key, +Math.max(0.1, this.elapsed).toFixed(1), false);
      this.host.award(cash * 1.5 + rivalCash * 1.5 + reputation * 4, cash + rivalCash);
      pr.addReputation(reputation);
      pr.discover(`event:${m.id}`);
      pr.stat("missions", 1);
      const namedRivals = outcome.newRivals.filter((id) => isBossId(id)).length;
      if (namedRivals) pr.stat("rivals", namedRivals);
    }
    if (newNamedRivals.length) this.host.reward("RIVAL DEFEATED", newNamedRivals.map((id) => rivalProfile(id)?.name ?? id).join(", "));
    if (outcome?.newCars.length) this.host.reward("GARAGE UNLOCK", outcome.newCars.map((id) => id[0].toUpperCase() + id.slice(1)).join(", "));
    if (reputation) this.host.reward("CAREER REPUTATION", `+${reputation} rep`);
    if (record) syncCareerProgress(pr);
    const milestones = record ? pr.data.career.milestones.filter((id) => !beforeMilestones.has(id)) : [];
    this.result = {
      id: m.id, name: m.name, kind: KIND_LABEL[m.kind], won: won && record, detail, cash: cash + rivalCash, time: this.elapsed,
      best: m.kind === "drift" ? pr.best(`mission:${m.id}:score`) ?? null : pr.best(key) ?? null, newBest,
      first: outcome?.firstWin ?? false, reputation, position: this.position, rivalDefeated: won && record ? allDefeated : [],
      unlockedCar: outcome?.newCars[0], milestones, recorded: record, race: race ? { ...race, championship: this.championshipSummary ?? race.championship } : undefined,
    };
    this.host.finishMission();
  }

  /** Update the existing rival set with physics, contacts and transparent race telemetry. */
  updateRivals(dt: number, playerRemaining: number, time: number, playerDone = false, playerFinish = 0) {
    const p = this.host.player;
    const playerPose = { id: "player", x: p.x, z: p.z, yaw: p.yaw, speed: p.speed, vx: p.vx, vz: p.vz };
    const poses = this.rivals.map((r) => r.pose());
    let assistTotal = 0, assistCount = 0;
    for (const r of this.rivals) {
      const wasDone = r.done;
      const gap = playerRemaining - r.remaining;
      const previous = this.assists.get(r.id) ?? 0;
      const offset = this.assistEnabled && !r.done ? assistedPace(gap, previous, dt) : 0;
      this.assists.set(r.id, offset);
      assistTotal += offset; assistCount++;
      r.update(dt, 1 + offset, { time, player: playerPose, rivals: poses, wet: this.host.wet?.() ?? 0 });
      if (!wasDone && r.done) {
        this.rivalsHome++;
        if (!r.finishAt) r.finishAt = Math.max(1, Math.round(time));
        this.host.say("RADIO", `${r.name} has crossed the line.`);
      }
    }
    this.assist = assistCount ? assistTotal / assistCount : 0;

    // AI-vs-AI contacts use the same vehicle primitive as the player. Corrections
    // are limited to penetration depth; no route-position or race-result edits.
    for (let i = 0; i < this.rivals.length; i++) for (let j = i + 1; j < this.rivals.length; j++) {
      const a = this.rivals[i], b = this.rivals[j];
      if (!vehicleContact(a.x, a.z, a.yaw, b.x, b.z, b.yaw, this.hit)) continue;
      const { nx, nz, pen } = this.hit;
      const rel = (a.vx - b.vx) * nx + (a.vz - b.vz) * nz;
      a.resolveContact(nx, nz, pen, rel);
      b.resolveContact(-nx, -nz, pen, rel);
    }

    let ahead = 0;
    for (const r of this.rivals) {
      const isAhead = playerDone
        ? !r.retired && r.done ? r.finishAt > 0 && r.finishAt < playerFinish : false
        : !r.retired && (r.done || r.remaining < playerRemaining);
      if (isAhead) ahead++;
    }
    this.position = 1 + ahead;
    if (!playerDone && this.position < this.previousPosition) this.overtakes += this.previousPosition - this.position;
    this.previousPosition = this.position;
    this.battle = this.rivals.some((r) => !r.done && Math.hypot(p.x - r.x, p.z - r.z) < 16 && Math.abs(playerRemaining - r.remaining) < 35);
  }

  private updateMission(dt: number, remaining: number) {
    const m = this.mission!, p = this.host.player;
    this.elapsed += dt;
    if (m.kind === "drift") this.driftBest = Math.max(this.driftBest, this.host.driftScore());
    const lostHp = Math.max(0, this.lastHp - p.health);
    this.lastHp = p.health;
    const { finish } = this.spot(m.id);
    const there = m.kind !== "pursuit" && this.planner.arrived(p.x, p.y, p.z, finish, 10);

    this.updateRivals(dt, remaining, this.elapsed * 1000);

    switch (m.kind) {
      case "sprint":
      case "rival": {
        if (there) this.end(this.rivalsHome === 0, this.rivalsHome === 0 ? "You crossed the line first" : `Finished ${this.rivalsHome + 1}${["st", "nd", "rd"][this.rivalsHome] ?? "th"}`);
        else if (this.rivalsHome >= this.rivals.length) this.end(false, "Everyone else has finished");
        break;
      }
      case "timetrial":
        if (there) this.end(true, `Finished with ${(m.time! - this.elapsed).toFixed(1)} s to spare`);
        else if (this.elapsed >= m.time!) this.end(false, "Out of time");
        break;
      case "delivery":
        this.crate = Math.max(0, this.crate - lostHp * 4);
        if (this.crate <= 0) this.end(false, "The cargo was destroyed");
        else if (there) this.end(true, `Delivered in ${this.crate >= 99 ? "perfect" : `${Math.round(this.crate)}%`} condition`);
        else if (this.elapsed >= m.time!) this.end(false, "The delivery was late");
        break;
      case "escape":
        if (!this.lost && this.elapsed > 3 && this.host.police.pursuit === "none") {
          this.lost = true;
          this.host.popup("HEAT LOST", "now reach the safehouse", "green", true);
        }
        if (there && this.host.police.pursuit === "none") this.end(true, "Goods delivered, no tail");
        break;
      case "pursuit": {
        const n = this.host.takedowns();
        if (n >= m.takedowns!) this.end(true, `${n} units disabled`);
        else if (this.elapsed >= m.time!) this.end(false, `Only ${n} of ${m.takedowns} disabled`);
        break;
      }
      case "drift": {
        const target = careerMeta(m).target ?? 1200;
        if (this.driftBest >= target) this.end(true, `${this.driftBest.toLocaleString()} drift points banked`);
        else if (this.elapsed >= (m.time ?? careerMeta(m).time ?? 75)) this.end(false, `${this.driftBest.toLocaleString()} of ${target} points`);
        break;
      }
      case "highspeed": {
        const slow = this.elapsed > 9 && p.speed * 3.6 < m.minKmh!;
        this.slow = slow ? this.slow + dt : Math.max(0, this.slow - dt * 0.5);
        if (this.slow > 5) this.end(false, "Speed dropped for too long");
        else if (there) this.end(true, "Held the pace all the way");
        break;
      }
    }
  }

  // ------------------------------------------------------------------ free-roam opportunities
  private endEvent() {
    const e = this.event;
    if (!e) return;
    e.car?.dispose();
    if (e.mesh) {
      e.mesh.removeFromParent();
      e.mesh.traverse((o) => {
        const mesh = o as THREE.Mesh;
        mesh.geometry?.dispose();
        (mesh.material as THREE.Material | undefined)?.dispose();
      });
    }
    this.event = null;
  }

  private laneStart(p: { x: number; z: number; yaw: number }) {
    return { x: p.x - Math.cos(p.yaw) * 1.75, z: p.z + Math.sin(p.yaw) * 1.75, yaw: p.yaw };
  }

  private eventMarker(x: number, z: number, color: number, crate = false) {
    const g = new THREE.Group();
    const ring = new THREE.Mesh(
      new THREE.RingGeometry(2.4, 3.2, 28).rotateX(-Math.PI / 2),
      new THREE.MeshBasicMaterial({ color, transparent: true, opacity: 0.82, depthWrite: false, side: THREE.DoubleSide }),
    );
    ring.position.y = 0.16;
    g.add(ring);
    if (crate) {
      const box = new THREE.Mesh(new THREE.BoxGeometry(1.6, 1.6, 1.6), new THREE.MeshStandardMaterial({ color, emissive: color, emissiveIntensity: 0.7, metalness: 0.6, roughness: 0.3 }));
      box.position.y = 1.2;
      g.add(box);
    }
    const beam = new THREE.Sprite(new THREE.SpriteMaterial({ map: this.glow, color, transparent: true, opacity: 0.65, blending: THREE.AdditiveBlending, depthWrite: false }));
    beam.scale.set(3.5, crate ? 34 : 20, 1);
    beam.position.y = crate ? 15 : 9;
    g.add(beam);
    g.position.set(x, this.host.city.ground(x, z).y, z);
    this.host.scene.add(g);
    return g;
  }

  /** Build a bounded offer from real road/fixed-activity locations. */
  private makeOffer(kind: WorldEventKind, force = false): WorldOpportunity | null {
    const city = this.host.city, p = this.host.player, pr = this.host.progress;
    const difficulty = Math.max(1, Math.min(5, 1 + Math.floor(pr.level / 3) + Math.floor(Math.random() * 2))) as 1 | 2 | 3 | 4 | 5;
    let id = "", start: { x: number; z: number; yaw: number } | null = null;
    let finish: Goal | null = null, x = p.x, z = p.z, rivalId: string | undefined;
    let target: number | undefined, timeLimit = 90, minKmh: number | undefined, zoneId: string | undefined, cameraId: string | undefined;
    let name = "", reward = 1000, reputation = 20;

    if (kind === "camera") {
      const traps = TRAPS.map((t) => ({ t, d: Math.hypot(t.x - p.x, t.z - p.z) })).filter((q) => q.d < 700).sort((a, b) => a.d - b.d);
      const trap = (traps[Math.floor(Math.random() * Math.min(4, traps.length))] ?? { t: TRAPS[0] }).t;
      const approach = trap.axis === "z" ? { x: trap.x, z: trap.z - 80 } : { x: trap.x - 80, z: trap.z };
      const q = city.net.nearest(approach.x, approach.z, 120);
      if (!q) return null;
      const a = this.snap([q.x, q.z]);
      start = this.laneStart(a); x = trap.x; z = trap.z;
      finish = { x: trap.x, z: trap.z, name: city.streetName(trap.x, trap.z) };
      id = `world:camera:${trap.id}`; cameraId = trap.id; name = `Camera Challenge — ${trap.id}`;
      target = 125 + difficulty * 15; timeLimit = 50; reward = 900 + difficulty * 180; reputation = 12 + difficulty * 4;
    } else if (kind === "drift") {
      const zones = DRIFT_ZONES.map((q) => ({ q, d: Math.hypot(q.x - p.x, q.z - p.z) })).filter((q) => q.d < 700).sort((a, b) => a.d - b.d);
      const zone = (zones[Math.floor(Math.random() * Math.min(4, zones.length))] ?? { q: DRIFT_ZONES[0] }).q;
      const approach = zone.id === "dz3" ? { x: zone.x + 70, z: zone.z } : { x: zone.x - 60, z: zone.z };
      const q = city.net.nearest(approach.x, approach.z, 140) ?? city.net.nearest(zone.x, zone.z, 140);
      if (!q) return null;
      const a = this.snap([q.x, q.z]);
      start = this.laneStart(a); x = zone.x; z = zone.z; zoneId = zone.id;
      finish = { x: zone.x, z: zone.z, name: zone.name };
      id = `world:drift:${zone.id}`; name = `Drift Challenge — ${zone.name}`;
      target = 650 + difficulty * 300; timeLimit = 75; reward = 1000 + difficulty * 220; reputation = 15 + difficulty * 5;
    } else {
      let a: { x: number; z: number; yaw: number } | null = null, b: { x: number; z: number; yaw: number } | null = null;
      if (kind === "police" || kind === "drop" || kind === "racer" || kind === "courier" || ROUTE_KINDS.has(kind)) {
        for (let tries = 0; tries < 60; tries++) {
          const q = city.net.randomPoint(p.x, p.z, kind === "drop" ? 140 : 90, kind === "drop" ? 330 : 480, 30);
          if (!q || (kind !== "drop" && q.e.kind === "track")) continue;
          if (kind === "highway" && q.e.kind !== "highway" && q.e.kind !== "industrial") continue;
          a = this.snap([q.x, q.z]);
          if (ROUTE_KINDS.has(kind) || kind === "racer" || kind === "courier" || kind === "drop") {
            const far = city.net.randomPoint(q.x, q.z, 240, 720, 40);
            if (!far || (kind !== "highway" && far.e.kind === "track")) continue;
            if (kind === "highway" && far.e.kind !== "highway" && far.e.kind !== "industrial") continue;
            b = this.snap([far.x, far.z]);
          }
          break;
        }
      }
      if (!a) return null;
      start = this.laneStart(a); x = a.x; z = a.z;
      if (b) finish = { x: b.x, z: b.z, name: city.junctionName(b.x, b.z) };
      else finish = { x: a.x, z: a.z, name: city.junctionName(a.x, a.z) };
      // A supply drop is a destination, not a crate in the player's grid slot.
      if (kind === "drop" && b) { x = b.x; z = b.z; }
      const place = city.junctionName(a.x, a.z);
      id = `world:${kind}:${city.net.under(a.x, a.z, 2)?.e.id ?? 0}:${Math.round(a.x)}:${Math.round(a.z)}${b ? `:${Math.round(b.x)}:${Math.round(b.z)}` : ""}`;
      name = `${WORLD_LABEL[kind]} — ${place}`;
      if (kind === "rival") {
        const eligible = CAREER_RIVALS.filter((r) => pr.level >= r.unlock.level && (r.unlock.rivals ?? []).every((id) => pr.data.career.rivals[id]?.defeated));
        if (!eligible.length) return null;
        const profile = eligible[Math.floor(Math.random() * eligible.length)];
        rivalId = profile.id; id += `:${profile.id}`; name = `${profile.name} — ${place}`;
        reward = 1800 + difficulty * 350; reputation = 35 + difficulty * 12;
      } else {
        const base: Partial<Record<WorldEventKind, number>> = { race: 1400, sprint: 1000, timetrial: 1200, highway: 1500, police: 1600, drop: 1200, racer: 1500, courier: 2000 };
        reward = (base[kind] ?? 1000) + difficulty * 160; reputation = 12 + difficulty * 5;
      }
      if (kind === "police") { target = 1 + (difficulty >= 4 ? 1 : 0); timeLimit = 100; }
      if (kind === "drop") timeLimit = 70;
      if (kind === "racer" || kind === "courier") timeLimit = 75;
      if (ROUTE_KINDS.has(kind)) {
        const distance = Math.hypot(finish.x - start.x, finish.z - start.z);
        timeLimit = Math.max(55, Math.round(distance / 13) + 30);
      }
      if (kind === "highway") minKmh = 90 + difficulty * 10;
    }
    if (!start || !finish) return null;
    if (!force && !pr.worldEventReady(id)) return null;
    const offer: WorldOpportunity = {
      id, kind, name, district: districtAt(x, z), brief: "", icon: WORLD_ICON[kind], x, z, start, finish,
      reward, reputation, difficulty, expires: Date.now() + 180_000, rivalId, target, timeLimit, minKmh, zoneId, cameraId,
    };
    offer.brief = kind === "race" ? "Beat the street racers to the finish." : kind === "rival" ? `Race ${rivalId ? CAREER_RIVALS.find((r) => r.id === rivalId)?.name : "the rival"} to the finish.` :
      kind === "sprint" ? "Reach the finish before the clock expires." : kind === "timetrial" ? "Set a clean time against the clock." :
      kind === "highway" ? `Hold ${minKmh}+ km/h and reach the finish.` : kind === "camera" ? `Trigger this camera above ${target} km/h.` :
      kind === "drift" ? `Bank ${target} points inside ${finish.name}.` : kind === "police" ? `Disable ${target} unit${target === 1 ? "" : "s"}, or lose the pursuit.` :
      kind === "drop" ? "Reach the supply crate before it disappears." : kind === "racer" ? "Stay close to the orange racer." : "Ram the courier three times.";
    return offer;
  }

  /** Add an offer to the small map catalogue; fixed camera/drift IDs retain their saved records. */
  private registerOffer(offer: WorldOpportunity | null, force = false): WorldOpportunity | null {
    if (!offer) return null;
    if (!force && !this.host.progress.worldEventReady(offer.id)) return null;
    const old = this.offers.get(offer.id);
    if (old) return old;
    this.offers.set(offer.id, offer);
    if (this.offers.size > 4) {
      const oldest = this.offers.keys().next().value as string | undefined;
      if (oldest) this.offers.delete(oldest);
    }
    return offer;
  }

  offerEvent(kind?: WorldEventKind, force = false): WorldOpportunity | null {
    const kinds = kind ? [kind] : (["drop", "racer", "courier", "race", "sprint", "camera", "drift", "timetrial", "highway", "police", "rival"] as WorldEventKind[]);
    for (let i = 0; i < 8; i++) {
      const k = kinds[Math.floor(Math.random() * kinds.length)];
      const offer = this.registerOffer(this.makeOffer(k, force), force);
      if (offer) return offer;
    }
    return null;
  }

  /** Immediate entry point retained for the original street-event tests and debug tools. */
  startEvent(kind: WorldEventKind) {
    if (!this.eventsEnabled || this.mission) return false;
    const offer = this.makeOffer(kind, true);
    if (!offer) return false;
    this.offers.delete(offer.id);
    return this.activate(offer);
  }

  private activate(offer: WorldOpportunity): boolean {
    this.endEvent();
    this.rivals.forEach((r) => r.dispose());
    this.rivals = [];
    const { city, factory, scene } = this.host;
    const e: WorldEvent = {
      ...offer, t: offer.timeLimit ?? 90, elapsed: 0, x: offer.x, z: offer.z, car: null, meter: 0, hits: 0, cd: 0, mesh: null,
      routeLength: 0, rivalsHome: 0, slow: 0, baselineTakedowns: this.host.takedowns(), hadPursuit: false, score: 0,
    };
    if (ROUTE_KINDS.has(offer.kind) || offer.kind === "racer" || offer.kind === "courier") {
      this.planner.clear();
      this.planner.update(1 / 60, offer.start.x, offer.start.z, offer.start.yaw, 0, offer.finish, "", null);
      if (this.planner.route.length < 2 || this.planner.total < 60) { this.endEvent(); return false; }
      e.routeLength = this.planner.total;
      if (offer.kind === "race" || offer.kind === "rival") {
        const profile = offer.rivalId ? rivalProfile(offer.rivalId) : null;
        const specs = profile ? [{ id: profile.id, name: profile.name, body: profile.body, color: profile.color, skill: profile.skill, personality: profile.personality }] : [
          { id: "pico", name: "Pico", body: "hatch" as const, color: 0x20a4f3, skill: 0.72, personality: "aggressive" as const },
          { id: "dahlia", name: "Dahlia", body: "coupe" as const, color: 0xff4f81, skill: 0.76, personality: "technical" as const },
        ];
        specs.forEach((r, i) => {
          const car = new RailCar(factory, city, scene, r.name, r.body, r.color, 47 * r.skill * (0.88 + offer.difficulty * 0.04), i % 2 ? 1.8 : -1.8, r.personality, "normal", r.id, this.driveFor(r.id, r.personality));
          const lead = i === 0 ? 3 : 10;
          car.drive(this.planner, { x: offer.start.x + Math.sin(offer.start.yaw) * lead, z: offer.start.z + Math.cos(offer.start.yaw) * lead, yaw: offer.start.yaw }, offer.finish);
          this.rivals.push(car);
        });
      } else {
        const racer = offer.kind === "racer";
        const car = new RailCar(factory, city, scene, racer ? "Blur" : "Courier", racer ? "super" : "van", racer ? 0xff7a00 : 0x2b2b33, racer ? 36 : 22, -1.75);
        car.drive(this.planner, offer.start, offer.finish);
        e.car = car;
      }
    }
    if (offer.kind === "drop") e.mesh = this.eventMarker(offer.x, offer.z, 0xffc83a, true);
    else if (offer.kind === "camera" || offer.kind === "drift") e.mesh = this.eventMarker(offer.x, offer.z, offer.kind === "camera" ? 0x20e0ff : 0xff8a2a);
    this.event = e;
    this.worldNavigation = null;
    this.host.popup(WORLD_LABEL[offer.kind].toUpperCase(), `${"★".repeat(offer.difficulty)}  •  $${offer.reward}`, offer.kind === "police" ? "red" : offer.kind === "rival" ? "gold" : "cyan", true);
    return true;
  }

  /** Start an offered event from its marker/map. The engine owns the countdown and player placement. */
  beginWorldEvent(id: string): WorldOpportunity | null {
    if (!this.eventsEnabled || this.mission || this.event || this.host.police.stars > 0 || !this.host.progress.worldEventReady(id)) return null;
    const offer = this.offers.get(id);
    if (!offer) return null;
    this.offers.delete(id);
    return this.activate(offer) ? offer : null;
  }

  goWorld() {
    const e = this.event;
    if (!e) return;
    e.baselineTakedowns = this.host.takedowns();
    e.hadPursuit = this.host.police.stars > 0;
    if (e.kind === "police") {
      this.host.police.addHeat(35 + e.difficulty * 5);
      e.hadPursuit = this.host.police.stars > 0;
    } else if ((e.kind === "race" || e.kind === "rival") && this.host.progress.data.prefs.policeRaces) this.host.police.addHeat(12);
    else if (e.kind === "highway") this.host.police.addHeat(6);
    this.host.popup(WORLD_LABEL[e.kind].toUpperCase(), e.brief, e.kind === "police" ? "red" : "gold", true);
  }

  speedTrap(id: string, kmh: number) {
    const e = this.event;
    if (e?.kind === "camera" && e.cameraId === id && kmh >= (e.target ?? 999)) this.finishWorld(true, `${Math.round(kmh)} km/h on camera`);
  }

  noteActivity(amount: number, district = districtAt(this.host.player.x, this.host.player.z)) {
    this.activity = Math.min(100, this.activity + amount);
    this.activityDistrict = district;
  }

  activityAt(district: District) {
    const base: Record<District, number> = { downtown: 0.65, midtown: 0.5, commercial: 0.55, industrial: 0.35, residential: 0.3, mountain: 0.15, coast: 0.4 };
    return Math.max(0, Math.min(1, base[district] + this.activity / 180 + (this.activityDistrict === district ? this.activity / 250 : 0)));
  }

  worldMapEvents(): WorldMapEvent[] {
    const p = this.host.player, now = Date.now();
    const list: WorldMapEvent[] = [];
    for (const [id, offer] of this.offers) {
      if (offer.expires <= now) { this.offers.delete(id); continue; }
      list.push({ ...offer, distance: Math.hypot(offer.start.x - p.x, offer.start.z - p.z), active: false, rewardFactor: this.host.progress.worldRewardFactor(id) });
    }
    if (this.event) {
      const e = this.event;
      const x = ROUTE_KINDS.has(e.kind) ? e.finish.x : e.x;
      const z = ROUTE_KINDS.has(e.kind) ? e.finish.z : e.z;
      list.push({ ...e, x, z, distance: Math.hypot(x - p.x, z - p.z), active: true, rewardFactor: this.host.progress.worldRewardFactor(e.id) });
    }
    return list.sort((a, b) => a.distance - b.distance).slice(0, 8);
  }

  private finishWorld(won: boolean, detail: string) {
    const e = this.event;
    if (!e) return;
    const outcome = this.host.progress.completeWorldEvent(e.id, e.kind, won, e.elapsed, e.score, e.rivalId);
    const cash = won ? Math.round(e.reward * outcome.rewardFactor) : 0;
    const reputation = won ? Math.round(e.reputation * outcome.rewardFactor) + outcome.rivalReputation : 0;
    if (won) {
      if (cash || reputation) this.host.award(cash * 1.5 + reputation * 4, cash);
      if (reputation) this.host.progress.addReputation(reputation);
      this.host.progress.stat("events", 1);
      this.host.progress.stat("worldEvents", 1);
      this.host.progress.discover(`event:${e.id}`);
      if (outcome.newRival) this.host.progress.stat("rivals", 1);
      this.host.chime();
      this.host.popup("EVENT COMPLETE", `${detail}${cash ? `  •  +$${cash.toLocaleString()}` : "  •  practice replay"}${reputation ? `  •  +${reputation} rep` : ""}`, "gold", true);
      if (cash || reputation) this.host.reward(WORLD_LABEL[e.kind].toUpperCase(), `${detail}  •  +$${cash.toLocaleString()}  •  +${reputation} rep`);
      if (outcome.newRival && e.rivalId) this.host.reward("RIVAL DEFEATED", CAREER_RIVALS.find((r) => r.id === e.rivalId)?.name ?? e.rivalId);
      syncCareerProgress(this.host.progress);
    } else this.host.popup("EVENT FAILED", detail, "white", true);
    this.offers.delete(e.id);
    if (this.worldNavigation === e.id) this.worldNavigation = null;
    this.rivals.forEach((r) => r.dispose());
    this.rivals = [];
    this.endEvent();
  }

  private updateOffers(dt: number, freeroam: boolean, events: boolean) {
    if (!freeroam || !events || !this.eventsEnabled || this.mission || this.host.police.stars > 0) { this.worldPrompt = null; return; }
    this.offerTimer -= dt;
    const now = Date.now();
    for (const [id, offer] of this.offers) if (offer.expires <= now) this.offers.delete(id);
    if (this.offerTimer <= 0) {
      this.offerTimer = 7 + Math.random() * 5;
      if (this.offers.size < 4) this.offerEvent();
    }
    if (this.event) { this.worldPrompt = null; return; }
    const p = this.host.player;
    let nearest: { offer: WorldOpportunity; d: number } | null = null;
    for (const offer of this.offers.values()) {
      const d = Math.hypot(offer.start.x - p.x, offer.start.z - p.z);
      if (d < 11 && p.speed < 5 && (!nearest || d < nearest.d)) nearest = { offer, d };
    }
    this.worldPrompt = nearest ? {
      id: nearest.offer.id, name: nearest.offer.name, kind: WORLD_LABEL[nearest.offer.kind], icon: nearest.offer.icon,
      brief: nearest.offer.brief, reward: nearest.offer.reward, rewardFactor: this.host.progress.worldRewardFactor(nearest.offer.id), difficulty: nearest.offer.difficulty,
    } : null;
  }

  private routeRemaining(x: number, z: number, fallback: number) {
    const route = this.planner.route;
    if (route.length < 2) return fallback;
    let best = { s: 0, d: Infinity };
    for (let i = 0; i + 1 < route.length; i++) {
      const a = route[i], b = route[i + 1], length = b.s - a.s || 1;
      const t = Math.max(0, Math.min(1, ((x - a.x) * (b.x - a.x) + (z - a.z) * (b.z - a.z)) / (length * length)));
      const d = Math.hypot(x - a.x - (b.x - a.x) * t, z - a.z - (b.z - a.z) * t);
      if (d < best.d) best = { s: a.s + length * t, d };
    }
    return best.d < 24 ? Math.max(0, this.planner.total - best.s) : fallback;
  }

  private updateEvent(dt: number) {
    const e = this.event!, p = this.host.player;
    e.t -= dt; e.elapsed += dt; e.cd -= dt;
    if (e.car) { e.car.update(dt); e.x = e.car.x; e.z = e.car.z; }
    const d = Math.hypot(p.x - e.x, p.z - e.z);
    const there = ROUTE_KINDS.has(e.kind) && this.planner.arrived(p.x, p.y, p.z, e.finish, 10);

    if (e.kind === "drop") {
      if (e.mesh) {
        e.mesh.children[0].rotation.y += dt * 2;
        const crate = e.mesh.children[1];
        if (crate) crate.rotation.y += dt * 2;
      }
      if (d < 4.5) {
        p.health = Math.min(100, p.health + 40); p.nitro = 100;
        this.finishWorld(true, "Supply drop secured • repair + nitro");
        return;
      }
    } else if (e.kind === "racer" || e.kind === "courier") {
      if (!e.car) return;
      if (e.kind === "racer") {
        e.meter = d < 30 ? e.meter + dt : Math.max(0, e.meter - dt);
        if (e.meter >= 7) {
          e.score = e.meter;
          this.finishWorld(true, "Stayed close for 7 seconds");
          return;
        }
      } else if (d < 6 && e.cd <= 0 && vehicleContact(p.x, p.z, p.yaw, e.car.x, e.car.z, e.car.yaw, this.hit) && p.speed > 8) {
        e.cd = 1.2; e.hits++; this.host.impact(p.speed);
        this.host.particles.burst("spark", (p.x + e.car.x) / 2, e.car.y + 1, (p.z + e.car.z) / 2, 16, 10);
        this.host.police.addHeat(5);
        if (e.hits >= 3) {
          e.score = e.hits;
          this.host.particles.burst("debris", e.car.x, e.car.y + 1, e.car.z, 30, 12);
          this.finishWorld(true, "Courier stopped");
          return;
        }
        this.host.popup(`HIT ${e.hits}/3`, "", "red");
      }
    } else if (e.kind === "race" || e.kind === "rival") {
      const playerRemaining = this.routeRemaining(p.x, p.z, e.routeLength - e.elapsed * Math.max(4, p.speed));
      this.updateRivals(dt, playerRemaining, e.elapsed * 1000);
      e.rivalsHome = this.rivalsHome;
      if (there) this.finishWorld(e.rivalsHome === 0, e.rivalsHome === 0 ? "You crossed the line first" : "A rival reached the finish first");
      else if (this.rivals.some((r) => r.done)) this.finishWorld(false, "A rival reached the finish first");
    } else if (e.kind === "sprint" || e.kind === "timetrial") {
      if (there) this.finishWorld(e.elapsed <= (e.timeLimit ?? 90), `Finished in ${e.elapsed.toFixed(1)}s`);
    } else if (e.kind === "highway") {
      const slow = e.elapsed > 5 && p.speed * 3.6 < (e.minKmh ?? 90);
      e.slow = slow ? e.slow + dt : Math.max(0, e.slow - dt * 0.5);
      if (e.slow > 5) this.finishWorld(false, "Speed dropped for too long");
      else if (there) this.finishWorld(true, "Held the highway pace");
    } else if (e.kind === "camera") {
      if (d < 13 && p.speed * 3.6 >= (e.target ?? 999)) this.finishWorld(true, `${Math.round(p.speed * 3.6)} km/h on camera`);
    } else if (e.kind === "drift") {
      const zone = DRIFT_ZONES.find((q) => q.id === e.zoneId);
      if (zone && Math.hypot(p.x - zone.x, p.z - zone.z) < zone.r) e.score = Math.max(e.score, this.host.driftScore());
      if (e.score >= (e.target ?? 9999)) this.finishWorld(true, `${Math.round(e.score).toLocaleString()} drift points banked`);
    } else if (e.kind === "police") {
      const n = Math.max(0, this.host.takedowns() - e.baselineTakedowns);
      e.score = n;
      if (this.host.police.stars > 0) e.hadPursuit = true;
      if (n >= (e.target ?? 1)) this.finishWorld(true, `${n} police unit${n === 1 ? "" : "s"} disabled`);
      else if (e.hadPursuit && this.host.police.pursuit === "none" && e.elapsed > 5) this.finishWorld(true, "Pursuit escaped");
    }
    if (this.event !== e) return;
    if (e.t <= 0 || (e.car && (e.car.done || d > 520)) || d > 650) this.finishWorld(false, e.t <= 0 ? "Time expired" : "You left the event area");
  }

  // ------------------------------------------------------------------ per frame
  /** `active` = the player is in control. */
  update(dt: number, active: boolean, freeroam: boolean, events: boolean, remaining: number) {
    const p = this.host.player;
    this.prompt = null;
    this.worldPrompt = null;
    this.activity = Math.max(0, this.activity - dt * 1.8);
    for (const [id, marker] of this.markers) {
      const m = MISSIONS.find((q) => q.id === id)!;
      marker.visible = freeroam && active && !this.mission && !this.event && isUnlocked(m, this.host.progress) && Math.hypot(marker.position.x - p.x, marker.position.z - p.z) < 320;
      if (!marker.visible) continue;
      if (Math.hypot(marker.position.x - p.x, marker.position.z - p.z) < 8 && p.speed < 9 && this.host.police.stars === 0) this.prompt = m;
    }
    if (!active) return;
    this.updateOffers(dt, freeroam, events);
    if (this.mission?.kind === "circuit" && !this.result) this.elapsed += dt;
    if (this.mission && this.mission.kind !== "circuit" && !this.result) this.updateMission(dt, remaining);
    if (events && this.eventsEnabled && !this.mission) {
      if (this.event) this.updateEvent(dt);
    } else if (this.event) {
      this.rivals.forEach((r) => r.dispose());
      this.rivals = [];
      this.endEvent();
    }
    // rival and event cars are solid
    for (const car of [...this.rivals, ...(this.event?.car ? [this.event.car] : [])]) {
      if (!vehicleContact(p.x, p.z, p.yaw, car.x, car.z, car.yaw, this.hit)) continue;
      const { nx, nz, pen } = this.hit;
      const rel = (p.vx - car.vx) * nx + (p.vz - car.vz) * nz;
      p.x += nx * pen * 0.6;
      p.z += nz * pen * 0.6;
      car.resolveContact(-nx, -nz, pen, rel);
      if (rel < -0.5) {
        p.vx += nx * -rel * 0.4;
        p.vz += nz * -rel * 0.4;
      }
    }
    // and traffic gets shoved aside by rivals
    for (const car of this.rivals) {
      for (const t of this.host.traffic.cars) {
        if (t.active && t.state !== "knocked" && vehicleContact(car.x, car.z, car.yaw, t.x, t.z, t.yaw, this.hit)) {
          this.host.traffic.knock(t, -this.hit.nx * 7, -this.hit.nz * 7, (Math.random() - 0.5) * 2);
          car.speed *= 0.8;
        }
      }
    }
  }

  private worldHud(): MissionHud | null {
    const e = this.event;
    if (!e) return null;
    const base = { brief: e.brief, kind: WORLD_LABEL[e.kind], title: e.name.toUpperCase(), icon: e.icon, bar: null as number | null, danger: e.t < 10 };
    const clock = `${Math.max(0, e.t).toFixed(0)}s`, speed = Math.round(this.host.player.speed * 3.6);
    switch (e.kind) {
      case "drop": return { ...base, line: "Reach the crate", value: clock };
      case "racer": return { ...base, line: "Stay within 30 m", value: clock, bar: e.meter / 7 };
      case "courier": return { ...base, line: `Ram the van (${e.hits}/3)`, value: clock };
      case "race":
      case "rival": return { ...base, line: e.rivalId ? `Beat ${CAREER_RIVALS.find((r) => r.id === e.rivalId)?.name ?? "the rival"}` : "Beat the street racers", value: `${e.elapsed.toFixed(1)}s`, bar: this.rivals[0] ? 1 - this.rivals[0].remaining / Math.max(1, e.routeLength) : null };
      case "sprint":
      case "timetrial": return { ...base, line: "Reach the finish", value: clock };
      case "highway": return { ...base, line: e.slow > 0.2 ? "TOO SLOW!" : `Hold ${e.minKmh}+ km/h`, value: `${speed} km/h`, bar: 1 - e.slow / 5, danger: e.slow > 0.2 };
      case "camera": return { ...base, line: `Camera target ${e.target} km/h`, value: `${speed} km/h`, bar: speed / Math.max(1, e.target ?? 1) };
      case "drift": return { ...base, line: `Bank ${e.target} points`, value: `${Math.round(e.score).toLocaleString()} pts`, bar: e.score / Math.max(1, e.target ?? 1) };
      case "police": return { ...base, line: `Takedowns ${e.score}/${e.target ?? 1} • or escape`, value: clock };
    }
  }

  hud(): MissionHud | null {
    const m = this.mission;
    if (!m) return this.worldHud();
    const base = { brief: m.brief, kind: KIND_LABEL[m.kind], title: m.name.toUpperCase(), icon: KIND_ICON[m.kind], bar: null as number | null, danger: false };
    const clock = m.time ? Math.max(0, m.time - this.elapsed) : null;
    switch (m.kind) {
      case "sprint":
      case "rival":
        return { ...base, line: `Position ${this.position} of ${this.rivals.length + 1}`, value: `${this.elapsed.toFixed(1)}s` };
      case "timetrial":
        return { ...base, line: "Beat the clock", value: `${clock!.toFixed(1)}s`, danger: clock! < 10 };
      case "delivery":
        return { ...base, line: `Cargo ${Math.round(this.crate)}%`, value: `${clock!.toFixed(1)}s`, bar: this.crate / 100, danger: this.crate < 35 || clock! < 12 };
      case "escape":
        return { ...base, line: this.lost ? "Reach the safehouse" : "Lose the police", value: `${this.elapsed.toFixed(0)}s` };
      case "pursuit":
        return { ...base, line: `Takedowns ${this.host.takedowns()}/${m.takedowns}`, value: `${clock!.toFixed(0)}s`, danger: clock! < 20 };
      case "highspeed":
        return { ...base, line: this.slow > 0.2 ? "TOO SLOW!" : `Hold ${m.minKmh}+ km/h`, value: `${this.elapsed.toFixed(1)}s`, bar: 1 - this.slow / 5, danger: this.slow > 0.2 };
      case "drift": {
        const target = careerMeta(m).target ?? 1200, clock = Math.max(0, (m.time ?? 75) - this.elapsed);
        return { ...base, line: `Bank ${target} points in ${careerMeta(m).location}`, value: `${this.driftBest.toLocaleString()} pts`, bar: this.driftBest / target, danger: clock < 10 };
      }
      case "circuit":
        return { ...base, line: "Follow the circuit gates", value: `${this.elapsed.toFixed(1)}s` };
    }
  }
}
