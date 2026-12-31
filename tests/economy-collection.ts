/**
 * Economy 2.0 regression tests: catalogue integrity, purchase/ownership
 * flows, upgrade pricing, drivetrain traction, collection milestones,
 * save migration and economy-balance invariants.
 * Run with: npx tsx tests/economy-collection.ts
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

const { CARS } = await import("../src/game/vehicles");
const { BOSSES, BOSS_TITLES } = await import("../src/game/bosses");
const { MISSIONS } = await import("../src/game/missions");
const { CHAMPIONSHIPS } = await import("../src/game/championships");
const { COLLECTION_TIERS, GRAND_TOUR, syncCareerProgress } = await import("../src/game/career");
const { ACHIEVEMENTS, Progress } = await import("../src/game/progress");
const { performanceStats, upgradePriceFor, normalizeUpgrades } = await import("../src/game/garage");
const { NO_UPGRADES } = await import("../src/game/player");

let failures = 0;
const check = (name: string, cond: boolean, detail = "") => {
  if (!cond) { failures++; console.log(`FAIL ${name} ${detail}`); }
  else console.log(`ok   ${name}`);
};
const byId = (id: string) => CARS.find((c) => c.id === id)!;
const fresh = () => { store.clear(); return new Progress(); };

// ---- Catalogue integrity ---------------------------------------------------
check("28 cars in catalogue", CARS.length === 28, `got ${CARS.length}`);
check("unique car ids", new Set(CARS.map((c) => c.id)).size === CARS.length);
check("unique car names", new Set(CARS.map((c) => c.name)).size === CARS.length);
const classCounts = Object.fromEntries(["street", "muscle", "sports", "highperf", "supercar", "hypercar", "prestige"].map((k) => [k, CARS.filter((c) => c.cls === k).length]));
check("class coverage 4/4/6/4/3/2/5", JSON.stringify(classCounts) === JSON.stringify({ street: 4, muscle: 4, sports: 6, highperf: 4, supercar: 3, hypercar: 2, prestige: 5 }), JSON.stringify(classCounts));
check("all body styles used incl exotic+hyper", ["coupe", "hatch", "muscle", "super", "sedan", "suv", "exotic", "hyper"].every((b) => CARS.some((c) => c.body === b)));

// Legacy six pinned exactly (saves, tests and balance depend on these).
const legacy: [string, number, number, number, number][] = [
  ["vesper", 0, 1, 62, 24], ["kestrel", 5500, 2, 57, 26], ["brutus", 9000, 4, 68, 29],
  ["meridian", 12000, 6, 64, 25], ["bastion", 15000, 8, 58, 23], ["halcyon", 42000, 10, 78, 33],
];
for (const [id, price, level, top, accel] of legacy) {
  const c = byId(id);
  check(`legacy ${id} unchanged`, c.price === price && c.level === level && c.topSpeed === top && c.accel === accel, JSON.stringify(c));
}
check("only vesper is free", CARS.filter((c) => c.price === 0).length === 1 && byId("vesper").price === 0);
check("price bands: street ≤11.5k, supercar ≥150k, hypercar ≥400k",
  CARS.filter((c) => c.cls === "street").every((c) => c.price <= 11500)
  && CARS.filter((c) => c.cls === "supercar").every((c) => c.price >= 150000)
  && CARS.filter((c) => c.cls === "hypercar").every((c) => c.price >= 400000));
check("balance-trimmed prices pinned", byId("apex").price === 549000 && byId("regalis").price === 449000
  && byId("taurino").price === 235000 && byId("aerion").price === 209000 && byId("velozza").price === 185000
  && byId("heritage").price === 189000 && byId("banks").price === 47000,
  ["apex","regalis","taurino","aerion","velozza","heritage","banks"].map((id) => `${id}=${byId(id).price}`).join(" "));
check("full catalogue value $2,796,000 after balance trims", CARS.reduce((s, c) => s + c.price, 0) === 2796000, `${CARS.reduce((s, c) => s + c.price, 0)}`);
check("stat ranges sane for every car", CARS.every((c) =>
  c.topSpeed >= 50 && c.topSpeed <= 100 && c.accel >= 20 && c.accel <= 45
  && c.handling >= 0.9 && c.handling <= 1.35 && c.brake >= 0.85 && c.brake <= 1.3
  && c.mass >= 0.8 && c.mass <= 1.6 && c.grip >= 0.85 && c.grip <= 1.3 && c.drift >= 0.7 && c.drift <= 1.5
  && c.level >= 1 && c.level <= 10));
check("distinct stat signatures", new Set(CARS.map((c) => `${c.topSpeed}/${c.accel}/${c.handling}/${c.drift}`)).size === CARS.length);
check("no third-party marque names in catalogue",
  !/mustang|bmw|nissan|porsche|lambo|ferrari|mclaren|bugatti|gt-r|911|chiron|veyron/i.test(CARS.map((c) => c.name).join(" ")));
check("every car has tagline + class + colour", CARS.every((c) => c.tagline.length > 5 && !!c.cls && c.color.startsWith("#")));

// ---- Purchase flows ---------------------------------------------------------
{
  const p = fresh();
  check("fresh save owns vesper with $2,500", p.owns("vesper") && p.data.cash === 2500 && p.data.sel === "vesper");
  check("level gate blocks kestrel at L1", p.carLockReason("kestrel") !== null && p.buyCar("kestrel") !== null && !p.owns("kestrel") && p.data.cash === 2500);
  p.addXp(200000);
  check("seeded level ≥10", p.level >= 10, `level ${p.level}`);
  p.data.cash = 2500; // level-up grants may have added cash; pin deterministically
  const cashBefore = p.data.cash;
  check("insufficient funds is atomic", p.buyCar("cobalt") === "Not enough cash" && !p.owns("cobalt") && p.data.cash === cashBefore);
  p.addCash(10000);
  check("buy cobalt succeeds", p.buyCar("cobalt") === null && p.owns("cobalt"));
  check("cash deducted exactly", p.data.cash === cashBefore + 10000 - 7500, `${p.data.cash}`);
  check("purchase auto-selects the car", p.data.sel === "cobalt");
  check("duplicate purchase prevented", p.buyCar("cobalt") === "Already owned" && p.data.cash === cashBefore + 10000 - 7500);
  check("unknown car rejected", p.buyCar("not-a-car" as never) !== null);
  check("purchase recorded in ledger", p.data.purchases.some((r) => r.kind === "car" && r.carId === "cobalt" && r.cost === 7500));

  // Rival-gated hypercars: Regalis opens at Aurelian (#49), Apex at the Kingmaker (#50).
  check("apex locked before Aurelian falls", /Defeat/.test(p.carLockReason("apex") ?? "") && p.buyCar("apex") !== null);
  check("regalis locked before Aurelian falls", p.carUnlocked("regalis") === false && /Defeat/.test(p.carLockReason("regalis") ?? ""));
  p.data.career.rivals["aurelian-cross"] = { defeated: true, wins: 1, losses: 0, reputation: 50 };
  check("regalis unlocks after Aurelian falls", p.carUnlocked("regalis") === true && p.carLockReason("regalis") === null);
  check("apex STILL locked after Aurelian (needs Kingmaker)", p.carUnlocked("apex") === false && /Defeat/.test(p.carLockReason("apex") ?? ""));
  p.data.career.rivals["kingmaker"] = { defeated: true, wins: 1, losses: 0, reputation: 50 };
  check("apex unlocks after Kingmaker falls", p.carUnlocked("apex") === true);
  check("heritage event gate (kingmaker win)", p.carUnlocked("heritage") === false);
  p.data.career.events["kingmaker"] = { attempts: 1, wins: 1, bestTime: 60, bestScore: 0, bestPosition: 1, lastPlayed: 1, lastResult: "won" };
  check("heritage unlocks after kingmaker event win", p.carUnlocked("heritage") === true);

  // Sell rules.
  const beforeSell = p.data.cash;
  check("vesper cannot be sold", p.sellCar("vesper") !== null && p.owns("vesper"));
  check("sell cobalt refunds 35%", p.sellCar("cobalt") === null && !p.owns("cobalt") && p.data.cash === beforeSell + Math.floor(7500 * 0.35), `${p.data.cash} vs ${beforeSell}`);
  check("selling active car falls back to vesper", p.data.sel === "vesper");
  check("double sell rejected", p.sellCar("cobalt") !== null);

  // Persistence + migration.
  p.buyCar("kestrel");
  p.select("kestrel");
  p.flush();
  const reloaded = new Progress();
  check("ownership + selection persist across reload", reloaded.owns("kestrel") && reloaded.data.sel === "kestrel" && reloaded.data.cash === p.data.cash);
  const raw = JSON.parse(store.get("fugitive-coast-save-v2") ?? "{}");
  raw.owned = ["vesper", "apex", "not-a-car", "kestrel"];
  raw.sel = "apex";
  store.set("fugitive-coast-save-v2", JSON.stringify(raw));
  const migrated = new Progress();
  check("migration keeps new ids, drops bogus, keeps sel", migrated.owns("apex") && migrated.owns("kestrel") && migrated.data.owned.length === 3 && migrated.data.sel === "apex" && !migrated.data.owned.includes("not-a-car" as never));
}

// ---- Upgrades & performance ---------------------------------------------------
{
  const p = fresh();
  p.addXp(200000); p.addCash(500000);
  check("legacy upgrade prices pinned (kestrel 1500→10500 ladder)", p.upgradeCost("kestrel", "engine") === 1500);
  check("upgradePriceFor: ≤42k flat, halcyon flat", upgradePriceFor({ price: 42000 }, 3) === 10500 && upgradePriceFor(byId("halcyon"), 0) === 1500);
  check("upgradePriceFor scales to 5x cap", upgradePriceFor({ price: 495000 }, 3) === 52500 && upgradePriceFor({ price: 92000 }, 0) === 3000, `${upgradePriceFor({ price: 495000 }, 3)}/${upgradePriceFor({ price: 92000 }, 0)}`);
  check("buyUpgrade without owning fails", p.buyUpgrade("aerion", "engine") !== null);
  p.buyCar("vantara");
  for (let i = 0; i < 4; i++) check(`vantara engine L${i + 1} buyable`, p.buyUpgrade("vantara", "engine") === null);
  check("maxed upgrade returns null cost", p.upgradeCost("vantara", "engine") === null && p.buyUpgrade("vantara", "engine") !== null);
  check("upgrade persisted on car record", (p.data.cars["vantara"]?.upgrades.engine ?? 0) === 4);

  const spec = byId("kaiju"); // AWD sports
  const awd = performanceStats(spec, NO_UPGRADES);
  const rwd = performanceStats({ ...spec, drive: "rwd" }, NO_UPGRADES);
  const fwd = performanceStats({ ...spec, drive: "fwd" }, NO_UPGRADES);
  check("drivetrain traction ordering awd>rwd>fwd", awd.accel > rwd.accel && fwd.accel < rwd.accel, `${awd.accel}/${rwd.accel}/${fwd.accel}`);
  const legacyNeutral = performanceStats(byId("vesper"), NO_UPGRADES);
  const vesperExplicit = performanceStats({ ...byId("vesper"), drive: "rwd" }, NO_UPGRADES);
  check("legacy cars play neutral (no drive field ≡ rwd)", legacyNeutral.accel === vesperExplicit.accel && legacyNeutral.topSpeed === vesperExplicit.topSpeed);
  const built = performanceStats(spec, normalizeUpgrades({ engine: 4, transmission: 4, suspension: 4, brakes: 4, tyres: 4, nitro: 4 }));
  check("upgrades genuinely raise every performance axis",
    built.topSpeed > awd.topSpeed && built.accel > awd.accel && built.handling > awd.handling && built.brake > awd.brake && built.grip > awd.grip && built.nitro > awd.nitro);
}

// ---- Collection milestones & achievements --------------------------------------
{
  const p = fresh();
  p.data.owned = CARS.slice(0, 9).map((c) => c.id);
  syncCareerProgress(p);
  const cashAt9 = p.data.cash;
  check("no collection grant below 10 cars", !p.data.career.milestones.includes("collection-10"));
  p.data.owned = CARS.slice(0, 10).map((c) => c.id);
  syncCareerProgress(p);
  check("collection-10 granted once at 10 cars (+$10,000)", p.data.career.milestones.includes("collection-10") && p.data.cash === cashAt9 + 10000, `${p.data.cash} vs ${cashAt9}`);
  syncCareerProgress(p);
  check("collection-10 does not re-pay", p.data.cash === cashAt9 + 10000);
  p.data.owned = CARS.slice(0, 5).map((c) => c.id);
  syncCareerProgress(p);
  p.data.owned = CARS.slice(0, 12).map((c) => c.id);
  syncCareerProgress(p);
  check("sell/rebuy cannot farm collection grants", p.data.cash === cashAt9 + 10000 && p.data.career.milestones.filter((m) => m === "collection-10").length === 1);
  p.data.owned = CARS.map((c) => c.id);
  syncCareerProgress(p);
  check("full-collection tiers granted at 20 + 28", p.data.career.milestones.includes("collection-20") && p.data.career.milestones.includes("collection-28"));
  check("COLLECTION_TIERS sum $160,000", COLLECTION_TIERS.reduce((s, t) => s + t.cash, 0) === 160000);
  check("cars8/15/24 achievements exist", ["cars8", "cars15", "cars24"].every((id) => ACHIEVEMENTS.some((a) => a.id === id)));
}

// ---- Economy balance invariants --------------------------------------------------
{
  const bossWins = BOSSES.reduce((s, b) => { const m = MISSIONS.find((x) => x.id === b.challenge.missionId); return s + (m ? m.cash + 750 : 0); }, 0);
  const titles = BOSS_TITLES.reduce((s, t) => s + t.cash, 0);
  const champs = CHAMPIONSHIPS.reduce((s, c) => s + c.reward, 0);
  const coreOneTime = bossWins + titles + champs + GRAND_TOUR.cash;
  check("core ladder+champs earnings cover Regalis ($449k) at ladder completion", coreOneTime >= byId("regalis").price, `${coreOneTime}`);
  const everything = coreOneTime + ACHIEVEMENTS.reduce((s, a) => s + a.cash, 0) + COLLECTION_TIERS.reduce((s, t) => s + t.cash, 0);
  check("Apex One ($645k) needs completion + repeatables, not grind alone", byId("apex").price < everything && byId("apex").price > coreOneTime, `${everything}`);
  check("first supercar ≤ 40% of core earnings", byId("velozza").price <= coreOneTime * 0.4, `${byId("velozza").price}/${coreOneTime}`);
  check("starter progression: Kestrel affordable from early wins", byId("kestrel").price === 5500 && byId("kestrel").level === 2);
  check("no car costs more than total one-time earnings", CARS.every((c) => c.price <= everything));
  check("legacy unlock gates intact", byId("brutus").unlockEvents?.includes("downtown-drift") === true
    && byId("meridian").unlockRivals?.includes("vega") === true
    && byId("bastion").unlockRivals?.includes("atlas") === true
    && byId("halcyon").unlockRivals?.includes("sable") === true);
}

// ---- World-event slot identities (anti-farm) ----------------------------------
{
  const { worldSlotId, WORLD_DISTRICT_SLOTS, districtAt } = await import("../src/game/roads");
  check("every predefined anchor sits inside its own district",
    Object.entries(WORLD_DISTRICT_SLOTS).every(([district, anchors]) => anchors.every(([x, z]) => districtAt(x, z) === district)));
  const near = worldSlotId("race", -80, -90);
  check("spawn moves within a slot keep the same identity", near === worldSlotId("race", -120, -40) && near === worldSlotId("race", -30, -140), near);
  check("regeneration in the same logical event cannot reset tier", worldSlotId("race", -80, -90) === worldSlotId("race", -84, -86));
  check("different slot / kind / district get different identities",
    worldSlotId("race", 80, -90) !== near
    && worldSlotId("courier", -80, -90) !== near
    && worldSlotId("race", 480, -150) === "world:race:coast:0"
    && worldSlotId("race", -80, -90).startsWith("world:race:downtown:"));
  check("slot ids carry no raw coordinates", !/world:(race|courier|drop|highway|police|rival):\d{3,}/.test(near));

  const p = fresh();
  const id = worldSlotId("race", -80, -90);
  const factors: number[] = [];
  for (let i = 0; i < 5; i++) factors.push(p.completeWorldEvent(id, "race", true, 60, 1000).rewardFactor);
  check("slot reward curve 100% → 25% → 25% → 0% → 0%", JSON.stringify(factors) === "[1,0.25,0.25,0,0]", JSON.stringify(factors));
  check("cooldown applies per slot identity", p.worldEventReady(id) === false && p.worldEventReady(id, Date.now() + 121000) === true);
  const other = worldSlotId("race", 480, -150);
  check("a different logical slot still pays first-win", p.completeWorldEvent(other, "race", true, 60, 1000).rewardFactor === 1);
  check("losses do not advance the reward curve", (() => {
    const q = fresh(); const lid = worldSlotId("courier", 100, 100);
    q.completeWorldEvent(lid, "courier", false, 0, 0);
    return q.completeWorldEvent(lid, "courier", true, 60, 500).rewardFactor === 1;
  })());
}

console.log(failures ? `\n${failures} FAILURE(S)` : "\nALL ECONOMY COLLECTION TESTS PASSED");
process.exitCode = failures ? 1 : 0;
