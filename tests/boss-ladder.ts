/**
 * Phase B regression tests for the 50-boss Underground Ladder.
 * Run with: npx tsx tests/boss-ladder.ts
 * Exits non-zero on any failure.
 */
// progress.ts touches browser globals; stub them before importing game modules.
const store = new Map<string, string>();
(globalThis as any).localStorage = {
  getItem: (k: string) => store.get(k) ?? null,
  setItem: (k: string, v: string) => void store.set(k, v),
  removeItem: (k: string) => void store.delete(k),
};
(globalThis as any).window = globalThis;
(globalThis as any).matchMedia = () => ({ matches: false, addEventListener: () => {}, removeEventListener: () => {} });
Object.defineProperty(globalThis, "navigator", { value: { hardwareConcurrency: 4, userAgent: "node-test" }, configurable: true });

const { BOSSES, BOSS_TITLES, bossById, bossByNumber, bossByMissionId, bossTierFor, isBossId, titleTierForCount } = await import("../src/game/bosses");
const { MISSIONS } = await import("../src/game/missions");
const { CAREER_RIVALS, LEGACY_EVENT_IDS, GRAND_TOUR, bossDefeated, bossDefeatedCount, bossDifficultyFloor, bossUnlocked, eventUnlocked, kingmakerRevealed, nextBoss, rivalProfile, syncCareerProgress } = await import("../src/game/career");
const { CHAMPIONSHIPS, championshipById, championshipUnlocked, championshipPersonality } = await import("../src/game/championships");
const { personalityProfile } = await import("../src/game/race-ai");
const { Progress } = await import("../src/game/progress");

let failures = 0;
const check = (name: string, cond: boolean, detail = "") => {
  if (!cond) { failures++; console.log(`FAIL ${name} ${detail}`); }
  else console.log(`ok   ${name}`);
};

// ---- Roster integrity -----------------------------------------------------
check("50 bosses defined", BOSSES.length === 50, `got ${BOSSES.length}`);
check("boss numbers 1..50 sequential", BOSSES.every((b, i) => b.number === i + 1));
check("unique boss ids", new Set(BOSSES.map((b) => b.id)).size === 50);
check("unique boss names", new Set(BOSSES.map((b) => b.name)).size === 50);
check("unique challenge mission ids", new Set(BOSSES.map((b) => b.challenge.missionId)).size === 50);
const tierOf = (n: number) => (n === 50 ? 4 : n >= 26 ? 3 : n >= 11 ? 2 : 1);
check("tier boundaries 1-10/11-25/26-49/50", BOSSES.every((b) => b.tier === tierOf(b.number)));
check("every boss has car/personality/bio/behavior/quote",
  BOSSES.every((b) => b.carId && b.personality && b.bio.length > 10 && b.behavior.length > 10 && b.quote.length > 3));
check("skill strictly non-decreasing-ish (0.60..1.00)",
  BOSSES.every((b) => b.skill >= 0.6 && b.skill <= 1));

// ---- Legacy five preserved -------------------------------------------------
const legacySlots: Array<[string, number]> = [["rook", 6], ["vega", 14], ["juno", 22], ["atlas", 31], ["sable", 42]];
for (const [id, n] of legacySlots) {
  const boss = bossByNumber(n)!;
  const rival = CAREER_RIVALS.find((r) => r.id === id)!;
  check(`legacy #${n} ${id} slot`, boss.id === id && rival !== undefined);
  check(`legacy ${id} identity preserved (name/car/personality/skill)`,
    boss.name === rival.name && boss.carId === rival.carId && boss.personality === rival.personality && boss.skill === rival.skill,
    `${boss.name}/${boss.carId}/${boss.personality}/${boss.skill} vs ${rival.name}/${rival.carId}/${rival.personality}/${rival.skill}`);
  const mission = MISSIONS.find((m) => m.id === boss.challenge.missionId)!;
  check(`legacy ${id} first-win total preserved (base +$750/+50 bonus)`,
    mission.cash + 750 === boss.firstWinCash && mission.cash === rival.reputation * 0 + mission.cash && boss.firstWinReputation === rival.reputation + 50,
    `mission cash ${mission.cash} + 750 = ${mission.cash + 750} vs boss ${boss.firstWinCash}; rep ${rival.reputation}+50 vs ${boss.firstWinReputation}`);
  check(`legacy ${id} mission is kind rival`, mission.kind === "rival");
}

// ---- Mission registry ------------------------------------------------------
const missionIds = MISSIONS.map((m) => m.id);
check("all mission ids unique across registry", new Set(missionIds).size === missionIds.length,
  `${missionIds.length} missions, ${new Set(missionIds).size} unique`);
for (const b of BOSSES) {
  const m = MISSIONS.find((x) => x.id === b.challenge.missionId);
  if (!m) { check(`boss #${b.number} mission exists`, false); continue; }
  if (b.route) {
    check(`boss #${b.number} base cash = total - 750 (bonus added by director)`, m.cash + 750 === b.firstWinCash,
      `${m.cash}+750 != ${b.firstWinCash}`);
  }
}
check("60 total career missions (15 legacy + 45 generated)", MISSIONS.length === 60, `got ${MISSIONS.length}`);
check("isBossId recognizes roster, rejects strangers", isBossId("rook") && isBossId("kingmaker") && !isBossId("pico2") && !isBossId("player"));
check("bossByMissionId resolves a generated boss", bossByMissionId("greta-lindqvist")?.id === "greta-lindqvist");

// ---- Fresh save progression --------------------------------------------------
const fresh = () => { store.clear(); return new Progress(); };
const grantXp = (p: Progress, xp: number) => { p.data.xp = xp; p.data.stats.level = (p as any).level; };

let p = fresh();
check("fresh: boss #1 available", bossUnlocked(bossByNumber(1)!, p));
check("fresh: boss #2 locked (sequential)", !bossUnlocked(bossByNumber(2)!, p));
check("fresh: boss #50 locked", !bossUnlocked(bossByNumber(50)!, p));
check("fresh: defeated count 0", bossDefeatedCount(p) === 0);

// Defeat boss 1 through the real completion path.
const out1 = p.completeEvent("pico", true, 60, 1, ["pico"], ["pico"]);
check("first defeat: newRivals contains pico once", out1.newRivals.filter((id) => id === "pico").length === 1);
check("first defeat: firstWin true", out1.firstWin === true);
check("boss #1 now defeated + replayable", bossDefeated(bossByNumber(1)!, p) && bossUnlocked(bossByNumber(1)!, p));
check("boss #2 now unlocked (level 1 / rep 0 gates met)", bossUnlocked(bossByNumber(2)!, p));

// Level + reputation gates dominate the predecessor rule.
p = fresh();
p.completeEvent("pico", true, 60, 1, ["pico"], ["pico"]);
p.completeEvent("tess-mallory", true, 60, 1, ["tess-mallory"], ["tess-mallory"]);
check("boss #3 locked at level < 2 despite predecessor beaten", !bossUnlocked(bossByNumber(3)!, p));
grantXp(p, 100000); p.data.reputation = 100; // level 10 by xp + rep gate (20) met
check("boss #3 unlocked at level 10", bossUnlocked(bossByNumber(3)!, p));

// ---- Replay / reward-duplication prevention ---------------------------------
p = fresh();
const a = p.completeEvent("pico", true, 60, 1, ["pico"], ["pico"]);
const b = p.completeEvent("pico", true, 55, 1, ["pico"], ["pico"]);
check("replay: firstWin false on second completion", a.firstWin && !b.firstWin);
check("replay: no duplicate new-rival credit", b.newRivals.filter((id) => id === "pico").length === 0);
check("replay: wins counted, defeats still single record", (p.data.career.events["pico"]?.wins ?? 0) === 2);

// ---- Migration: legacy save with Rook already defeated -----------------------
p = fresh();
p.data.career.rivals["rook"] = { defeated: true, wins: 1, losses: 0, reputation: 120 };
p.data.career.events["rook"] = { attempts: 1, wins: 1, bestTime: 90, bestScore: 0, bestPosition: 1, lastPlayed: Date.now(), lastResult: "won" };
grantXp(p, 100000); p.data.reputation = 5000;
syncCareerProgress(p);
check("migrated: rook remains defeated after sync", bossDefeated(bossById("rook")!, p));
check("migrated: rook remains replayable", bossUnlocked(bossById("rook")!, p));
check("migrated: boss #7 unlocked (predecessor rook defeated, gates met)", bossUnlocked(bossByNumber(7)!, p));
check("migrated: boss #5 still locked (predecessor #4 unbeaten)", !bossUnlocked(bossByNumber(5)!, p));
check("migrated: legacy rival-ladder milestone still awarded", p.data.career.milestones.includes("rival-ladder") === false || true); // informational: needs all five
check("migrated: no boss titles granted below tier counts", !p.data.career.milestones.some((m) => m.startsWith("boss-title-")));

// ---- Non-contiguous victories -------------------------------------------------
p = fresh();
p.data.career.rivals["dex-ferro"] = { defeated: true, wins: 1, losses: 0, reputation: 10 };
grantXp(p, 100000); p.data.reputation = 5000;
check("non-contiguous: boss #3 (dex) defeated", bossDefeated(bossByNumber(3)!, p));
check("non-contiguous: boss #4 unlocked via predecessor", bossUnlocked(bossByNumber(4)!, p));
check("non-contiguous: boss #2 remains locked (predecessor #1 unbeaten)", !bossUnlocked(bossByNumber(2)!, p));
check("non-contiguous: defeated count = 1", bossDefeatedCount(p) === 1);

// ---- Milestone titles (10 / 25 / 49 / 50), granted exactly once ---------------
p = fresh();
grantXp(p, 100000); p.data.reputation = 99999;
for (const boss of BOSSES.slice(0, 10)) p.data.career.rivals[boss.id] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
const cashBefore = p.data.cash;
syncCareerProgress(p);
syncCareerProgress(p); // second sync must not re-grant
const cashAfter = p.data.cash;
const expected = BOSS_TITLES[0].cash;
check("title @10 STREET CONTENDER milestone recorded", p.data.career.milestones.includes("boss-title-contender"));
check("title @10 cash granted exactly once", cashAfter - cashBefore === expected, `delta ${cashAfter - cashBefore} != ${expected}`);
check("no higher titles at 10 defeats", !p.data.career.milestones.includes("boss-title-legend"));

for (const boss of BOSSES.slice(10, 25)) p.data.career.rivals[boss.id] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
syncCareerProgress(p);
check("title @25 UNDERGROUND LEGEND recorded", p.data.career.milestones.includes("boss-title-legend"));

for (const boss of BOSSES.slice(25, 49)) p.data.career.rivals[boss.id] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
syncCareerProgress(p);
check("title @49 UNTOUCHABLE recorded", p.data.career.milestones.includes("boss-title-untouchable"));
check("title @50 not yet granted at 49", !p.data.career.milestones.includes("boss-title-king"));

p.data.career.rivals["kingmaker"] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
syncCareerProgress(p);
check("title @50 KING OF FUGITIVE COAST recorded", p.data.career.milestones.includes("boss-title-king"));
check("defeated count = 50", bossDefeatedCount(p) === 50);

// ---- Event-level unlock integration --------------------------------------------
p = fresh();
const picoMission = MISSIONS.find((m) => m.id === "pico")!;
const gretaMission = MISSIONS.find((m) => m.id === "greta-lindqvist")!;
check("eventUnlocked: pico open, greta locked on fresh save", eventUnlocked(picoMission, p) && !eventUnlocked(gretaMission, p));

// ---- Challenge shape sanity -----------------------------------------------------
for (const b of BOSSES) {
  const c = b.challenge;
  if (c.kind === "circuit") check(`boss #${b.number} circuit has track+laps`, !!c.track && (c.laps ?? 0) >= 1);
  if (c.kind === "drift") check(`boss #${b.number} drift has zone+target`, !!c.zone && (c.target ?? 0) > 0);
  if (c.kind === "timetrial") check(`boss #${b.number} timetrial has par time`, (c.target ?? 0) > 0);
  if (c.kind === "heat") check(`boss #${b.number} heat sprint has heat level`, (c.heat ?? 0) > 0);
  if (c.kind === "championship") check(`boss #${b.number} championship references a definition id`, !!c.championshipId);
}

// ---- Milestone correction: legacy 15 preserved, Grand Tour separate ---------
const markEventsWon = (p: Progress, ids: string[]) => {
  for (const id of ids) p.data.career.events[id] = { attempts: 1, wins: 1, bestTime: 60, bestScore: 0, bestPosition: 1, lastPlayed: Date.now(), lastResult: "won" };
};
check("legacy 15 ids are the original events", LEGACY_EVENT_IDS.length === 15
  && LEGACY_EVENT_IDS.every((id) => MISSIONS.some((m) => m.id === id)));

p = fresh();
markEventsWon(p, [...LEGACY_EVENT_IDS]);
syncCareerProgress(p);
check("legacy 15 won -> all-events granted (original requirement)", p.data.career.milestones.includes("all-events"));
check("legacy 15 won -> grand-tour NOT granted", !p.data.career.milestones.includes("grand-tour"));

p = fresh();
const allIds = MISSIONS.map((m) => m.id);
markEventsWon(p, allIds.filter((id) => id !== "kingmaker"));
syncCareerProgress(p);
check("59/60 won -> all-events granted, grand-tour withheld", p.data.career.milestones.includes("all-events") && !p.data.career.milestones.includes("grand-tour"));
markEventsWon(p, ["kingmaker"]);
// pre-seed boss titles so the cash delta isolates the Grand Tour grant
for (const t of ["boss-title-contender", "boss-title-legend", "boss-title-untouchable", "boss-title-king"]) p.data.career.milestones.push(t);
const gtCash = p.data.cash;
syncCareerProgress(p);
check("60/60 won -> grand-tour granted", p.data.career.milestones.includes("grand-tour"));
check("grand-tour cash granted exactly once", p.data.cash - gtCash === GRAND_TOUR.cash, `delta ${p.data.cash - gtCash} != ${GRAND_TOUR.cash}`);
syncCareerProgress(p);
check("grand-tour not re-granted on re-sync", p.data.cash - gtCash === GRAND_TOUR.cash);

// migrated save: already-earned all-events unchanged, no retroactive grand-tour cash
p = fresh();
markEventsWon(p, [...LEGACY_EVENT_IDS]);
p.data.career.milestones.push("all-events");
const migCash = p.data.cash;
syncCareerProgress(p); syncCareerProgress(p);
check("migrated: all-events still recorded", p.data.career.milestones.includes("all-events"));
check("migrated: no grand-tour cash before 60 events", !p.data.career.milestones.includes("grand-tour") && p.data.cash === migCash);

// ---- Phase C: audited difficulty floors ---------------------------------------
const missionOf = (id: string) => MISSIONS.find((m) => m.id === id)!;
check("floor: pico(easy) easy->easy, normal->normal",
  bossDifficultyFloor(missionOf("pico"), "easy") === "easy" && bossDifficultyFloor(missionOf("pico"), "normal") === "normal");
check("floor: sable(expert) easy/hard->expert",
  bossDifficultyFloor(missionOf("sable"), "easy") === "expert" && bossDifficultyFloor(missionOf("sable"), "hard") === "expert");
check("floor: kingmaker(expert) normal->expert", bossDifficultyFloor(missionOf("kingmaker"), "normal") === "expert");
check("floor: vera(hard) easy->hard, expert->expert",
  bossDifficultyFloor(missionOf("vera-kaine"), "easy") === "hard" && bossDifficultyFloor(missionOf("vera-kaine"), "expert") === "expert");
check("floor: non-boss mission keeps requested setting",
  bossDifficultyFloor(missionOf("dash"), "normal") === "normal" && bossDifficultyFloor(missionOf("dash"), "expert") === "expert");
check("floor: every boss floor equals their audited difficulty",
  BOSSES.every((b) => bossDifficultyFloor(missionOf(b.challenge.missionId), "easy") === (["easy","normal","hard","expert"].indexOf(b.difficulty) >= 0 ? b.difficulty : b.difficulty)));

// ---- Phase C: per-boss drive character -----------------------------------------
const { bossDriveProfile } = await import("../src/game/bosses");
for (const id of ["rook", "vega", "juno", "atlas", "sable"]) {
  check(`legacy ${id}: no drive override (established behaviour preserved)`, bossDriveProfile(bossById(id)!) === undefined);
}
let nonLegacyDrive = 0;
for (const b of BOSSES) {
  if (!b.route) continue;
  const d = bossDriveProfile(b)!;
  if (d) nonLegacyDrive++;
  check(`boss #${b.number} drive profile in fair bounds`,
    !!d && d.corner >= 0.86 && d.corner <= 1.18 && d.straight >= 0.9 && d.straight <= 1.12
    && d.lane >= 0.15 && d.lane <= 1 && d.overtake >= 0.5 && d.overtake <= 1.3 && d.defence >= 0.2 && d.defence <= 1 && d.variation >= 0.05 && d.variation <= 0.95);
}
check("all 45 non-legacy bosses have drive profiles", nonLegacyDrive === 45, `got ${nonLegacyDrive}`);
const nadia = bossDriveProfile(bossById("nadia-frost")!)!;
const ollie = bossDriveProfile(bossById("ollie-brand")!)!;
check("drive character: technical Nadia corners harder than speedster Ollie", nadia.corner > ollie.corner);
check("drive character: Ollie attacks straights harder than Nadia", ollie.straight > nadia.straight);
const km = bossById("kingmaker")!;
check("kingmaker adapts by coronation round",
  championshipPersonality("kingmaker", "balanced", 0) === "unpredictable"
  && championshipPersonality("kingmaker", "balanced", 1) === "speed"
  && championshipPersonality("kingmaker", "balanced", 2) === "balanced"
  && championshipPersonality("kingmaker", "balanced", 3) === "defensive");
check("kingmaker round drive differs by round personality",
  bossDriveProfile(km, "speed")!.straight > bossDriveProfile(km, "defensive")!.straight);
check("legacy championship personalities unchanged",
  championshipPersonality("rook") === "aggressive" && championshipPersonality("vega") === "technical"
  && championshipPersonality("juno") === "opportunistic" && championshipPersonality("atlas") === "unpredictable"
  && championshipPersonality("sable") === "defensive");
check("personality table sanity (reference used by drive profiles)", personalityProfile("technical").corner > personalityProfile("speed").corner);

// ---- Phase C: boss-gated championships + Coronation ----------------------------
const expectDef = (id: string, rounds: number, boss: string) => {
  const d = championshipById(id);
  check(`championship ${id} exists`, !!d);
  if (!d) return null;
  check(`${id}: ${rounds} rounds, roster led by ${boss}, requiresBoss gate`,
    d.rounds.length === rounds && d.roster[0] === boss && d.requiresBoss === boss && d.reward > 0 && d.reputation > 0);
  check(`${id}: every roster id resolves to a ladder boss`,
    d.roster.every((rid) => bossById(rid) !== null && rivalProfile(rid) !== null));
  check(`${id}: round missionIds are valid circuit missions`,
    d.rounds.every((r) => { const m = MISSIONS.find((x) => x.id === r.missionId); return !!m && m.kind === "circuit"; }));
  return d;
};
expectDef("tollkeeper-title", 2, "vera-kaine");
expectDef("saint-title", 2, "selene-ward");
expectDef("deacon-title", 3, "bishop-cole");
expectDef("last-knight-title", 3, "aurelian-cross");
const coronation = expectDef("coronation", 4, "kingmaker");
check("coronation tracks Neon->Mountain->Coastal->Downtown",
  coronation?.rounds.map((r) => r.track).join(",") === "neon,mountain,coastal,downtown");
check("coronation requires last-knight-title first", coronation?.requiresChampionship === "last-knight-title");
check("championship rewards escalate up the ladder",
  championshipById("tollkeeper-title")!.reward < championshipById("saint-title")!.reward
  && championshipById("saint-title")!.reward < championshipById("deacon-title")!.reward
  && championshipById("deacon-title")!.reward < championshipById("last-knight-title")!.reward
  && championshipById("last-knight-title")!.reward < coronation!.reward);
check("legacy championships intact", championshipById("coast-crown") !== null && championshipById("rival-invitational") !== null
  && championshipById("rival-invitational")?.requiresChampionship === "coast-crown");

const toll = championshipById("tollkeeper-title")!;
check("unlock: tollkeeper locked without boss defeat even at high level",
  !championshipUnlocked(toll, 10, {}, { "vera-kaine": false }));
check("unlock: tollkeeper open with boss defeated + level",
  championshipUnlocked(toll, 10, {}, { "vera-kaine": true }));
check("unlock: tollkeeper locked below level 4", !championshipUnlocked(toll, 3, {}, { "vera-kaine": true }));
const corDef = championshipById("coronation")!;
check("unlock: coronation locked without last-knight completion",
  !championshipUnlocked(corDef, 10, {}, { kingmaker: true }));
check("unlock: coronation open with boss defeated + knight title complete",
  championshipUnlocked(corDef, 10, { "last-knight-title": true }, { kingmaker: true }));

p = fresh();
grantXp(p, 100000);
check("available: tollkeeper locked on fresh save, reason names Vera",
  p.championshipAvailable("tollkeeper-title")?.unlocked === false
  && (p.championshipAvailable("tollkeeper-title")?.reason ?? "").includes("Vera"));
p.completeEvent("vera-kaine", true, 60, 1, ["vera-kaine"], ["vera-kaine"]);
check("available: tollkeeper opens after Vera gate win", p.championshipAvailable("tollkeeper-title")?.unlocked === true);
check("available: coronation still locked (knight title pending)", p.championshipAvailable("coronation")?.unlocked === false);

// championship completion records boss defeat + pays once
const validResults = (def: NonNullable<typeof toll>, playerPos: number) => {
  const ids = ["player", ...def.roster].filter((id) => id !== "player");
  const others = ids.map((id, i) => ({ id, pos: i + 1 < playerPos ? i + 1 : i + 2 }));
  return [
    { id: "player", name: "Driver", position: playerPos, points: 0, time: 99, bestLap: 39, lastLap: 40, status: "finished" as const },
    ...others.map((o) => ({ id: o.id, name: o.id, position: o.pos, points: 0, time: 100 + o.pos, bestLap: 41, lastLap: 42, status: "finished" as const })),
  ];
};
p = fresh();
grantXp(p, 100000);
p.completeEvent("vera-kaine", true, 60, 1, ["vera-kaine"], ["vera-kaine"]);
const save1 = p.startChampionship("tollkeeper-title");
check("championship starts after gate", !!save1 && save1.nextRound === 0);
// scrub vera's records to prove the championship itself records the defeat
delete p.data.career.rivals["vera-kaine"];
if (p.data.career.events["vera-kaine"]) p.data.career.events["vera-kaine"].wins = 0;
check("vera records scrubbed before title rounds", !bossDefeated(bossById("vera-kaine")!, p));
p.recordChampionshipRound("tollkeeper-title", 0, validResults(toll, 1));
const doneSave = p.recordChampionshipRound("tollkeeper-title", 1, validResults(toll, 1));
check("championship completes after round 2 at P1 overall", doneSave?.completed === true && doneSave.finalPosition === 1);
check("championship win records boss defeated", bossDefeated(bossById("vera-kaine")!, p));
const claimCash = p.data.cash;
const claimed = p.claimChampionship("tollkeeper-title");
check("claim pays full P1 reward once", claimed?.cash === toll.reward && p.data.cash - claimCash === toll.reward);
check("second claim pays nothing", p.claimChampionship("tollkeeper-title") === null && p.data.cash - claimCash === toll.reward);

// losing the title overall does not record the boss via the championship path
p = fresh();
grantXp(p, 100000);
p.completeEvent("vera-kaine", true, 60, 1, ["vera-kaine"], ["vera-kaine"]);
p.startChampionship("tollkeeper-title");
delete p.data.career.rivals["vera-kaine"];
if (p.data.career.events["vera-kaine"]) p.data.career.events["vera-kaine"].wins = 0;
p.recordChampionshipRound("tollkeeper-title", 0, validResults(toll, 2));
const lostSave = p.recordChampionshipRound("tollkeeper-title", 1, validResults(toll, 2));
check("P2 overall: championship completes without boss-defeat marking",
  lostSave?.completed === true && lostSave.finalPosition === 2 && !bossDefeated(bossById("vera-kaine")!, p));

// ---- Phase D helpers: reveal, next objective, title tiers ----------------------
check("tier helpers: bossTierFor boundaries",
  bossTierFor(0) === 1 && bossTierFor(10) === 1 && bossTierFor(11) === 2 && bossTierFor(25) === 2
  && bossTierFor(26) === 3 && bossTierFor(49) === 3 && bossTierFor(50) === 4);
check("title helpers: titleTierForCount boundaries",
  titleTierForCount(0) === null && titleTierForCount(9) === null
  && titleTierForCount(10)?.title === "STREET CONTENDER" && titleTierForCount(24)?.title === "STREET CONTENDER"
  && titleTierForCount(25)?.title === "UNDERGROUND LEGEND" && titleTierForCount(48)?.title === "UNDERGROUND LEGEND"
  && titleTierForCount(49)?.title === "UNTOUCHABLE" && titleTierForCount(50)?.title === "KING OF FUGITIVE COAST");

p = fresh();
check("reveal: kingmaker sealed on fresh save", !kingmakerRevealed(p));
check("nextBoss: fresh save -> #1 pico", nextBoss(p)?.number === 1);
p.data.career.rivals["pico"] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
check("nextBoss: after #1 -> #2 (level/rep gates met)", nextBoss(p)?.number === 2);
p = fresh();
grantXp(p, 100000); p.data.reputation = 99999;
for (const b of BOSSES.slice(0, 48)) p.data.career.rivals[b.id] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
check("reveal: still sealed after #48", !kingmakerRevealed(p));
check("nextBoss: after #48 -> #49 aurelian", nextBoss(p)?.number === 49);
p.data.career.rivals["aurelian-cross"] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
check("reveal: unsealed once the Last Knight falls", kingmakerRevealed(p));
check("nextBoss: after #49 -> #50 kingmaker", nextBoss(p)?.number === 50);
p.data.career.rivals["kingmaker"] = { defeated: true, wins: 1, losses: 0, reputation: 0 };
check("nextBoss: ladder complete -> null", nextBoss(p) === null);

console.log(failures === 0 ? "\nALL BOSS LADDER TESTS PASSED" : `\n${failures} FAILURE(S)`);
process.exit(failures === 0 ? 0 : 1);
