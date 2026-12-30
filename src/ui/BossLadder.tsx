import { useState, useSyncExternalStore } from "react";
import type { Game } from "../game/engine";
import {
  BOSSES, BOSS_TITLES, bossByNumber, titleTierForCount,
  type BossProfile,
} from "../game/bosses";
import {
  bossDefeated, bossDefeatedCount, bossRequirementText, bossUnlocked, careerMeta,
  kingmakerRevealed, nextBoss,
} from "../game/career";
import { championshipById, championshipReward } from "../game/championships";
import { MISSIONS, type Mission } from "../game/missions";
import type { Progress } from "../game/progress";
import { CARS } from "../game/vehicles";
import { DISTRICT_NAMES } from "../game/roads";
import { DRIFT_ZONES } from "../game/activities";
import { money } from "./shared";
import type { StartOpts } from "./Menu";

/**
 * The Underground Ladder: all 50 bosses in four tiers, one source of truth
 * (bosses.ts + career.ts rules). Only light rows render up front; a boss's
 * detail view mounts only when selected.
 */
interface Props {
  game: Game;
  progress: Progress;
  inCrew: boolean;
  onStart: (o?: StartOpts) => void;
  onBack: () => void;
}

const TIER_META = [
  { tier: 1, label: "Street Contender", range: "01 – 10", color: "#38bdf8", from: 1, to: 10 },
  { tier: 2, label: "Underground Legend", range: "11 – 25", color: "#a78bfa", from: 11, to: 25 },
  { tier: 3, label: "Untouchable", range: "26 – 49", color: "#fb7185", from: 26, to: 49 },
  { tier: 4, label: "King of Fugitive Coast", range: "50", color: "#fbbf24", from: 50, to: 50 },
] as const;

const missionOf = (boss: BossProfile): Mission => MISSIONS.find((m) => m.id === boss.challenge.missionId)!;
const carName = (boss: BossProfile) => CARS.find((c) => c.id === boss.carId)?.name ?? boss.carId;
const pad = (n: number) => String(n).padStart(2, "0");
const cap = (s: string) => s[0].toUpperCase() + s.slice(1);

function challengeLabel(boss: BossProfile): string {
  const c = boss.challenge;
  switch (c.kind) {
    case "sprint": return "Sprint duel";
    case "circuit": return `Circuit · ${c.laps ?? 2} laps`;
    case "drift": return `Drift · ${c.target?.toLocaleString()} pts`;
    case "timetrial": return `Time trial · ${c.target}s par`;
    case "heat": return `Heat sprint · ${c.heat} heat`;
    case "championship": {
      const def = c.championshipId ? championshipById(c.championshipId) : null;
      return def ? `Championship · ${def.rounds.length} rounds` : "Championship";
    }
  }
}

function Stars({ n }: { n: number }) {
  return <span className="tracking-wider text-amber-300">{"★".repeat(n)}<span className="text-white/15">{"★".repeat(5 - n)}</span></span>;
}

type BossState = "defeated" | "next" | "open" | "locked" | "sealed";

export function BossLadderPanel({ game, progress, inCrew, onStart, onBack }: Props) {
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  const [selected, setSelected] = useState<number | null>(null);
  const defeatedCount = bossDefeatedCount(progress);
  const currentTitle = titleTierForCount(defeatedCount)?.title ?? "UNRANKED";
  const upcoming = nextBoss(progress);
  const nextMilestone = BOSS_TITLES.find((t) => t.count > defeatedCount) ?? null;
  const milestoneBase = nextMilestone ? (BOSS_TITLES[BOSS_TITLES.indexOf(nextMilestone) - 1]?.count ?? 0) : 50;
  const milestonePct = nextMilestone
    ? Math.min(100, Math.max(0, ((defeatedCount - milestoneBase) / (nextMilestone.count - milestoneBase)) * 100))
    : 100;

  const stateOf = (boss: BossProfile): BossState => {
    if (boss.number === 50 && !kingmakerRevealed(progress)) return "sealed";
    if (bossDefeated(boss, progress)) return "defeated";
    if (upcoming && boss.number === upcoming.number && bossUnlocked(boss, progress)) return "next";
    if (bossUnlocked(boss, progress)) return "open";
    return "locked";
  };

  if (selected !== null) {
    const boss = bossByNumber(selected);
    if (boss) {
      return (
        <BossDetail
          boss={boss} progress={progress} game={game} inCrew={inCrew}
          state={stateOf(boss)} onStart={onStart} onBack={() => setSelected(null)}
        />
      );
    }
  }

  return (
    <div className="flex min-h-0 flex-1 flex-col">
      <header className="flex items-center gap-3 px-5 pb-3 pt-4 md:pt-6">
        <button type="button" onClick={onBack} className="chip grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-white/20" aria-label="Back">←</button>
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.35em] text-amber-300">UNDERGROUND LADDER</p>
          <h2 className="font-display text-2xl font-bold italic leading-tight sm:text-3xl">FIFTY BOSSES. ONE CROWN.</h2>
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
        {/* Player progression */}
        <section className="relative overflow-hidden rounded-2xl border border-amber-300/25 bg-gradient-to-br from-amber-400/15 via-black/40 to-rose-500/10 p-4" aria-label="Your ladder progress">
          <div className="flex flex-wrap items-end justify-between gap-3">
            <div>
              <p className="text-[10px] font-bold tracking-[0.3em] text-white/50">CURRENT TITLE</p>
              <p className="font-display text-xl font-bold italic text-amber-200 sm:text-2xl">{currentTitle}</p>
              <p className="mt-0.5 text-xs text-white/60">
                {defeatedCount}/50 bosses defeated
                {defeatedCount < 50 && upcoming ? <> · racing for <b className="text-white">#{pad(upcoming.number)} {upcoming.number === 50 && !kingmakerRevealed(progress) ? "???" : upcoming.name}</b></> : null}
                {defeatedCount >= 50 && <> · <b className="text-amber-200">ladder complete</b></>}
              </p>
            </div>
            <div className="text-right">
              <p className="text-[10px] font-bold tracking-[0.3em] text-white/50">NEXT MILESTONE</p>
              {nextMilestone ? (
                <>
                  <p className="font-display text-base font-bold text-white">{nextMilestone.title}</p>
                  <p className="text-[11px] text-white/55">{nextMilestone.count - defeatedCount} more {nextMilestone.count - defeatedCount === 1 ? "boss" : "bosses"} to go · +{money(nextMilestone.cash)}</p>
                </>
              ) : <p className="font-display text-base font-bold text-amber-200">ALL TITLES EARNED</p>}
            </div>
          </div>
          <div className="mt-3 h-2 overflow-hidden rounded-full bg-white/10" role="progressbar" aria-valuenow={defeatedCount} aria-valuemin={0} aria-valuemax={50}>
            <div className="h-full rounded-full bg-gradient-to-r from-sky-400 via-violet-400 to-rose-400 transition-all duration-700" style={{ width: `${(defeatedCount / 50) * 100}%` }} />
          </div>
          {nextMilestone && (
            <div className="mt-2 flex items-center gap-2 text-[10px] font-semibold text-white/45">
              <span>{defeatedCount}/{nextMilestone.count}</span>
              <div className="h-1 flex-1 overflow-hidden rounded-full bg-white/10">
                <div className="h-full bg-amber-300/80 transition-all duration-700" style={{ width: `${milestonePct}%` }} />
              </div>
              <span>{nextMilestone.title} at {nextMilestone.count}</span>
            </div>
          )}
          {inCrew && <p className="mt-2 rounded-lg bg-amber-400/10 px-2 py-1 text-[11px] text-amber-200">Boss challenges are solo. Leave your crew to race them.</p>}
        </section>

        {/* Tier sections */}
        {TIER_META.map((meta) => {
          const tierBosses = BOSSES.filter((b) => b.tier === meta.tier);
          const tierDown = tierBosses.filter((b) => bossDefeated(b, progress)).length;
          return (
            <section key={meta.tier} className="mt-6" aria-label={`Tier ${meta.tier}: ${meta.label}`}>
              <div className="mb-2 flex items-end justify-between gap-2 px-1">
                <div>
                  <p className="text-[9px] font-bold tracking-[0.35em]" style={{ color: meta.color }}>TIER {meta.tier} · {meta.range}</p>
                  <h3 className="font-display text-lg font-bold italic leading-tight" style={{ color: meta.color }}>{meta.label}</h3>
                </div>
                <p className="shrink-0 text-[11px] font-semibold text-white/45">{tierDown}/{tierBosses.length} defeated</p>
              </div>
              <div className="space-y-1.5">
                {tierBosses.map((boss) => {
                  const st = stateOf(boss);
                  const sealed = st === "sealed";
                  return (
                    <button
                      key={boss.id} type="button" data-boss-row={boss.number}
                      onClick={() => setSelected(boss.number)}
                      className={`group flex w-full items-center gap-3 rounded-xl border px-3 py-2.5 text-left transition hover:bg-white/10 ${
                        st === "next" ? "border-rose-400/60 bg-rose-500/10 shadow-[0_0_18px_rgba(244,63,94,0.15)]"
                          : st === "defeated" ? "border-emerald-400/20 bg-emerald-400/5"
                            : sealed ? "border-amber-300/30 bg-gradient-to-r from-amber-400/10 to-black/40"
                              : "border-white/10 bg-white/5"
                      } ${st === "locked" ? "opacity-60" : ""}`}
                      style={{ borderLeft: `3px solid ${meta.color}` }}
                      aria-label={`Boss ${boss.number}${sealed ? ", identity sealed" : `, ${boss.name}`}`}
                    >
                      <span className="w-10 shrink-0 text-center">
                        <span className="block font-display text-xl font-bold italic leading-none" style={{ color: meta.color }}>{sealed ? "50" : pad(boss.number)}</span>
                        <span className="mt-0.5 block text-[8px] font-bold tracking-[0.2em] text-white/35">BOSS</span>
                      </span>
                      <span className="min-w-0 flex-1">
                        <span className="flex items-baseline gap-2">
                          <span className="truncate font-display text-[15px] font-bold italic text-white">
                            {sealed ? "IDENTITY SEALED" : boss.name}
                          </span>
                          <span className="hidden shrink-0 truncate text-[11px] italic text-white/40 sm:inline">
                            {sealed ? "the Kingmaker waits" : `“${boss.title}”`}
                          </span>
                        </span>
                        <span className="mt-0.5 block truncate text-[11px] text-white/50">
                          {sealed
                            ? "Beat the Last Knight (#49) to unseal the final boss"
                            : `${carName(boss)} · ${DISTRICT_NAMES[boss.district]} · ${challengeLabel(boss)}`}
                        </span>
                      </span>
                      <span className="shrink-0 text-right">
                        {!sealed && (
                          <span className="block text-xs font-bold text-amber-200">{money(bossDefeated(boss, progress) ? Math.round(boss.firstWinCash * 0.3) : boss.firstWinCash)}</span>
                        )}
                        <BossChip state={st} boss={boss} progress={progress} />
                      </span>
                    </button>
                  );
                })}
              </div>
            </section>
          );
        })}

        <p className="mt-6 px-1 text-center text-[11px] leading-relaxed text-white/40">
          Defeated bosses stay open for replay at 30% cash and no reputation. Title cash and reputation are paid once, the moment each milestone falls.
        </p>
      </div>
    </div>
  );
}

function BossChip({ state, boss, progress }: { state: BossState; boss: BossProfile; progress: Progress }) {
  if (state === "sealed") return <span className="mt-0.5 inline-block rounded-full border border-amber-300/40 bg-amber-400/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-amber-200">🔒 SEALED</span>;
  if (state === "defeated") return <span className="mt-0.5 inline-block rounded-full border border-emerald-300/40 bg-emerald-400/15 px-2 py-0.5 text-[9px] font-bold tracking-wider text-emerald-200">✓ DEFEATED</span>;
  if (state === "next") return <span className="mt-0.5 inline-block animate-pulse rounded-full border border-rose-300/50 bg-rose-500/20 px-2 py-0.5 text-[9px] font-bold tracking-wider text-rose-100">▶ NEXT CHALLENGE</span>;
  if (state === "open") return <span className="mt-0.5 inline-block rounded-full border border-sky-300/40 bg-sky-400/10 px-2 py-0.5 text-[9px] font-bold tracking-wider text-sky-200">OPEN</span>;
  return <span className="mt-0.5 inline-block rounded-full border border-white/15 bg-white/5 px-2 py-0.5 text-[9px] font-bold tracking-wider text-white/50">🔒 {bossRequirementText(boss, progress).toUpperCase()}</span>;
}

function BossDetail({ boss, progress, game, inCrew, state, onStart, onBack }: {
  boss: BossProfile; progress: Progress; game: Game; inCrew: boolean;
  state: BossState; onStart: (o?: StartOpts) => void; onBack: () => void;
}) {
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  const meta = TIER_META[boss.tier - 1];
  const sealed = state === "sealed";
  const defeated = bossDefeated(boss, progress);
  const mission = missionOf(boss);
  const prev = boss.number > 1 ? bossByNumber(boss.number - 1) : null;
  const champDef = boss.challenge.championshipId ? championshipById(boss.challenge.championshipId) : null;
  const champAvailable = champDef ? progress.championshipAvailable(champDef.id) : null;
  const champSave = champDef ? progress.championship(champDef.id) : null;
  const champReward = champDef && champSave?.completed
    ? championshipReward(champDef, progress.championshipStandings(champDef.id).find((r) => r.id === "player")?.position ?? champSave.finalPosition)
    : null;
  const zone = boss.challenge.zone ? DRIFT_ZONES.find((z) => z.id === boss.challenge.zone) : undefined;

  const reqLine = (ok: boolean, text: string) => (
    <li className={`flex items-center gap-2 text-xs ${ok ? "text-emerald-200" : "text-white/60"}`}>
      <span aria-hidden>{ok ? "✓" : "○"}</span>{text}
    </li>
  );

  return (
    <div className="flex min-h-0 flex-1 flex-col" data-boss-detail={boss.number}>
      <header className="flex items-center gap-3 px-5 pb-3 pt-4 md:pt-6">
        <button type="button" onClick={onBack} className="chip grid h-9 w-9 shrink-0 place-items-center rounded-full hover:bg-white/20" aria-label="Back to Boss Ladder">←</button>
        <div className="min-w-0">
          <p className="text-[10px] font-bold tracking-[0.35em]" style={{ color: meta.color }}>BOSS {pad(boss.number)} · {meta.label.toUpperCase()}</p>
          <h2 className="truncate font-display text-2xl font-bold italic leading-tight sm:text-3xl">
            {sealed ? "IDENTITY SEALED" : boss.name.toUpperCase()}
          </h2>
          {!sealed && <p className="text-xs italic text-white/50">“{boss.title}”</p>}
        </div>
      </header>

      <div className="min-h-0 flex-1 overflow-y-auto px-4 pb-5 sm:px-5">
        <div className="overflow-hidden rounded-2xl border p-4"
          style={{ borderColor: `${meta.color}55`, background: `linear-gradient(135deg, ${meta.color}22, rgba(0,0,0,0.45) 55%, rgba(0,0,0,0.2))` }}>
          {sealed ? (
            <>
              <p className="font-display text-lg font-bold italic text-amber-100">“You have climbed my ladder beautifully. Now finish it.”</p>
              <p className="mt-2 text-sm leading-relaxed text-white/65">
                The fiftieth name is sealed behind the Last Knight. Defeat Aurelian Cross (#49) and the
                Coronation opens: four rounds — Neon, Mountain, Coastal, Downtown — for the crown of Fugitive Coast.
              </p>
              <p className="mt-2 text-xs text-white/45">Win the Coronation overall to become King of Fugitive Coast.</p>
            </>
          ) : (
            <>
              <p className="font-display text-lg font-bold italic text-white/90">“{boss.quote}”</p>
              <p className="mt-2 text-sm leading-relaxed text-white/70">{boss.bio}</p>
              <div className="mt-3 flex flex-wrap gap-1.5">
                <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-1 text-[10px] font-bold tracking-wider text-white/80">{cap(boss.personality)} DRIVER</span>
                <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-1 text-[10px] font-bold tracking-wider text-white/80">{cap(boss.difficulty.toUpperCase())} MINIMUM</span>
                <span className="rounded-full border border-white/15 bg-black/30 px-2.5 py-1 text-[10px] font-bold tracking-wider text-white/80">SKILL {Math.round(boss.skill * 100)}</span>
                <span className="rounded-full border px-2.5 py-1 text-[10px] font-bold tracking-wider" style={{ borderColor: `${meta.color}66`, color: meta.color }}>{DISTRICT_NAMES[boss.district].toUpperCase()}</span>
              </div>
            </>
          )}
        </div>

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <section className="rounded-2xl border border-white/10 bg-white/5 p-3.5" aria-label="Driving style">
            <p className="text-[10px] font-bold tracking-[0.3em] text-teal-200/80">HOW THEY DRIVE</p>
            <p className="mt-1.5 text-sm leading-relaxed text-white/70">{sealed ? "Adaptive champion: unpredictable at Neon, pure speed on the Mountain, defensive downtown. Beat her overall." : boss.behavior}</p>
            {!sealed && <p className="mt-2 text-xs text-white/50">Vehicle: <b className="text-white">{carName(boss)}</b> · difficulty <Stars n={mission ? careerMeta(mission).difficulty : 3} /></p>}
          </section>

          <section className="rounded-2xl border border-white/10 bg-white/5 p-3.5" aria-label="Signature challenge">
            <p className="text-[10px] font-bold tracking-[0.3em] text-rose-200/80">SIGNATURE CHALLENGE</p>
            {sealed ? (
              <p className="mt-1.5 text-sm leading-relaxed text-white/70">The Coronation — a four-round championship across Neon, Mountain, Coastal and Downtown circuits.</p>
            ) : (
              <>
                <p className="mt-1.5 font-display text-base font-bold italic text-white">{challengeLabel(boss)}</p>
                <p className="mt-1 text-xs leading-relaxed text-white/55">{mission.brief}</p>
                {boss.challenge.kind === "drift" && zone && <p className="mt-1 text-xs text-white/60">Zone: <b className="text-white">{zone.name}</b> — bank {boss.challenge.target?.toLocaleString()} points inside the ring.</p>}
                {boss.challenge.kind === "timetrial" && <p className="mt-1 text-xs text-white/60">Par time: <b className="text-white">{boss.challenge.target}s</b> — beat the boss's clock, not just their car.</p>}
                {boss.challenge.kind === "heat" && <p className="mt-1 text-xs text-white/60">Police heat builds to <b className="text-white">{boss.challenge.heat}</b> — expect company.</p>}
                {boss.challenge.kind === "circuit" && <p className="mt-1 text-xs text-white/60">{cap(boss.challenge.track ?? "downtown")} circuit · {boss.challenge.laps ?? 2} laps against {boss.name}.</p>}
              </>
            )}
          </section>
        </div>

        {champDef && !sealed && (
          <section className="mt-3 rounded-2xl border border-amber-300/25 bg-gradient-to-br from-amber-400/10 to-black/30 p-3.5" aria-label="Championship">
            <div className="flex flex-wrap items-baseline justify-between gap-2">
              <p className="font-display text-base font-bold italic text-amber-100">{champDef.name}</p>
              <p className="text-[11px] font-semibold text-amber-200/80">Winner takes {money(champDef.reward)} · {champDef.reputation} rep</p>
            </div>
            <p className="mt-1 text-xs leading-relaxed text-white/55">{champDef.subtitle}</p>
            <ol className="mt-2 space-y-1">
              {champDef.rounds.map((r, i) => (
                <li key={i} className="flex items-center gap-2 text-xs text-white/65">
                  <span className={`grid h-5 w-5 shrink-0 place-items-center rounded-full text-[10px] font-bold ${champSave && i < champSave.nextRound ? "bg-emerald-400/20 text-emerald-200" : "bg-white/10 text-white/60"}`}>{i + 1}</span>
                  <span className="font-semibold text-white/85">{r.name}</span>
                  <span className="text-white/40">{cap(r.track)} · {r.laps} laps</span>
                </li>
              ))}
            </ol>
            <p className="mt-2 text-[11px] text-white/45">Grid: {champDef.roster.map((id) => BOSSES.find((b) => b.id === id)?.name ?? id).join(" · ")}</p>
            {champSave?.completed ? (
              <div className="mt-3 flex flex-wrap items-center gap-2">
                <span className="text-xs font-bold text-emerald-200">Finished P{champSave.finalPosition} overall</span>
                {!champSave.rewardClaimed && champReward && (
                  <button type="button" disabled={inCrew} onClick={() => game.claimChampionship(champDef.id)}
                    className="rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-3 py-2 font-display text-xs font-bold text-slate-950 disabled:opacity-40">
                    CLAIM {money(champReward.cash)} + {champReward.reputation} REP
                  </button>
                )}
                {champSave.rewardClaimed && <span className="text-[11px] text-white/45">Title reward claimed</span>}
              </div>
            ) : champAvailable?.unlocked ? (
              <button type="button" disabled={inCrew} onClick={() => onStart({ championship: { id: champDef.id } })}
                className="mt-3 w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-3 py-2.5 font-display text-sm font-bold text-slate-950 hover:brightness-110 disabled:opacity-40">
                {champSave ? `RESUME ${champDef.name.toUpperCase()} — ROUND ${champSave.nextRound + 1}` : `ENTER ${champDef.name.toUpperCase()}`}
              </button>
            ) : (
              <p className="mt-2 text-xs text-amber-200/80">🔒 {champAvailable?.reason ?? "Locked"}</p>
            )}
          </section>
        )}

        <div className="mt-3 grid gap-3 sm:grid-cols-2">
          <section className="rounded-2xl border border-white/10 bg-white/5 p-3.5" aria-label="Unlock requirements">
            <p className="text-[10px] font-bold tracking-[0.3em] text-sky-200/80">TO UNSEAL THE FIGHT</p>
            <ul className="mt-2 space-y-1.5">
              {prev && reqLine(bossDefeated(prev, progress), `Beat ${prev.name} (#${pad(prev.number)})`)}
              {reqLine(progress.level >= boss.unlockLevel, `Career level ${boss.unlockLevel}`)}
              {reqLine(progress.data.reputation >= boss.unlockReputation, `${boss.unlockReputation.toLocaleString()} reputation`)}
            </ul>
            <p className="mt-2 text-[11px] text-white/45">{defeated ? "Defeated — this challenge stays open for replay." : bossUnlocked(boss, progress) ? "Available now." : `Locked: ${bossRequirementText(boss, progress)}.`}</p>
          </section>

          <section className="rounded-2xl border border-white/10 bg-white/5 p-3.5" aria-label="Rewards">
            <p className="text-[10px] font-bold tracking-[0.3em] text-amber-200/80">REWARDS</p>
            {sealed ? (
              <p className="mt-1.5 text-sm leading-relaxed text-white/65">First victory: <b className="text-amber-200">{money(boss.firstWinCash)}</b> · {boss.firstWinReputation} rep — plus the Coronation title and the crown itself.</p>
            ) : defeated ? (
              <p className="mt-1.5 text-sm leading-relaxed text-white/65">Replay pays <b className="text-amber-200">{money(Math.round(boss.firstWinCash * 0.3))}</b> (30%) and no reputation. First-victory {money(boss.firstWinCash)} already banked.</p>
            ) : (
              <p className="mt-1.5 text-sm leading-relaxed text-white/65">First victory: <b className="text-amber-200">{money(boss.firstWinCash)}</b> · {boss.firstWinReputation} rep. Replays pay 30% cash, no rep.</p>
            )}
            {boss.number === 10 && <p className="mt-1 text-[11px] text-white/45">10th defeat unlocks the STREET CONTENDER title (+{money(10000)}).</p>}
            {boss.number === 25 && <p className="mt-1 text-[11px] text-white/45">25th defeat unlocks UNDERGROUND LEGEND (+{money(25000)}).</p>}
            {boss.number === 49 && <p className="mt-1 text-[11px] text-white/45">49th defeat unlocks UNTOUCHABLE (+{money(15000)}) — and unseals the Kingmaker.</p>}
            {boss.number === 50 && <p className="mt-1 text-[11px] text-white/45">50th defeat crowns you KING OF FUGITIVE COAST (+{money(25000)}).</p>}
          </section>
        </div>

        <div className="mt-4 grid grid-cols-2 gap-2">
          <button type="button" disabled={sealed || !bossUnlocked(boss, progress) || inCrew}
            onClick={() => onStart({ navigate: boss.challenge.missionId })}
            className="rounded-xl border border-cyan-300/50 px-3 py-2.5 font-display text-sm font-bold text-cyan-100 hover:bg-cyan-300/10 disabled:cursor-not-allowed disabled:opacity-35">
            GPS TO MARKER
          </button>
          <button type="button" disabled={sealed || !bossUnlocked(boss, progress) || inCrew}
            onClick={() => onStart({ mission: boss.challenge.missionId })}
            className="rounded-xl bg-gradient-to-r from-rose-500 to-amber-400 px-3 py-2.5 font-display text-sm font-bold text-slate-950 hover:brightness-110 disabled:cursor-not-allowed disabled:opacity-35">
            {defeated ? "REPLAY CHALLENGE" : "RACE THE BOSS"}
          </button>
        </div>
        {inCrew && <p className="mt-2 text-center text-[11px] text-amber-200/80">Solo event — leave your crew to race.</p>}
      </div>
    </div>
  );
}
