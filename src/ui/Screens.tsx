import { useEffect, useSyncExternalStore } from "react";
import type { RunStats, Settings, Toast } from "../game/types";
import { SLOT_COLORS, type Net } from "../net/net";
import { Logo, fmtTime, money } from "./shared";
import { championshipById, championshipReward } from "../game/championships";

const TITLES = {
  arrested: ["ARRESTED", "Calder Bay PD got their hands on you.", "from-rose-400 to-blue-500"],
  totaled: ["TOTALED", "The car gave out before you did.", "from-amber-300 to-rose-600"],
  finished: ["ROUTE COMPLETE", "Every beacon hit. The coast is yours.", "from-teal-200 to-cyan-500"],
  timeout: ["TIME'S UP", "So close. The clock won this one.", "from-amber-200 to-orange-500"],
  mission: ["MISSION", "", "from-teal-200 to-cyan-500"],
  race: ["RACE OVER", "", "from-amber-200 to-orange-500"],
} as const;

const RESULT_LABEL: Record<string, string> = { arrested: "Arrested", totaled: "Totaled", finished: "Finished", timeout: "Out of time" };

function CrewStandings({ net }: { net: Net }) {
  useSyncExternalStore(net.subscribe, net.getVersion);
  if (!net.online || net.players.length < 2) return null;
  const rows = net.players
    .map((p) => ({ p, r: net.results.get(p.id) }))
    .sort((a, b) => (b.r?.score ?? -1) - (a.r?.score ?? -1));
  const total = rows.reduce((s, x) => s + (x.r?.score ?? 0), 0);
  const waiting = rows.filter((x) => !x.r).length;
  return (
    <div className="mt-3 rounded-2xl bg-white/5 p-3 text-left">
      <div className="mb-2 flex items-baseline justify-between">
        <p className="font-display text-xs font-bold tracking-[0.3em] text-teal-300">CREW STANDINGS</p>
        <p className="font-display text-sm font-bold">TEAM {total.toLocaleString()}</p>
      </div>
      <div className="space-y-1">
        {rows.map(({ p, r }, i) => (
          <div key={p.id} className="flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-sm" style={{ borderLeft: `3px solid ${SLOT_COLORS[p.slot % SLOT_COLORS.length]}` }}>
            <span className="w-4 font-display font-bold text-white/50">{r ? i + 1 : "–"}</span>
            <span className="min-w-0 flex-1 truncate font-display font-bold">{p.name}{p.id === net.myId && <span className="ml-1 text-[10px] text-white/45">YOU</span>}</span>
            {r ? (
              <>
                <span className="text-xs text-white/55">{RESULT_LABEL[r.result] ?? r.result}</span>
                <span className="w-20 text-right font-display font-bold tabular-nums">{r.score.toLocaleString()}</span>
              </>
            ) : (
              <span className="text-xs italic text-white/45">still driving…</span>
            )}
          </div>
        ))}
      </div>
      {waiting > 0 && <p className="mt-2 text-xs text-white/45">Waiting for {waiting} more driver{waiting > 1 ? "s" : ""} to finish.</p>}
    </div>
  );
}

export function Results({ stats, isBest, net, onAgain, onMenu, onClaimChampionship }: { stats: RunStats; isBest: boolean; net: Net; onAgain: () => void; onMenu: () => void; onClaimChampionship: (id: string) => void }) {
  const job = stats.mission;
  const circuit = stats.race ?? (job?.kind === "Circuit race" ? job.race : undefined);
  const circuitPlayer = circuit?.rows.find((row) => row.id === "player");
  const circuitWon = circuit?.position === 1 && circuitPlayer?.status === "finished";
  const championshipDef = circuit?.championship ? championshipById(circuit.championship.id) : null;
  const titleReward = championshipDef && circuit?.championship ? championshipReward(championshipDef, circuit.championship.position) : null;
  const [title, sub, grad] = circuit
    ? ([circuit.championship?.completed
      ? circuit.championship.position === 1 ? "CHAMPION!" : "SEASON COMPLETE"
      : circuitWon ? "WINNER!" : circuitPlayer?.status === "finished" ? `FINISHED P${circuit.position}` : "DID NOT FINISH",
    `${job?.name ?? "Circuit race"} — ${job?.detail ?? "Solo circuit result"}`,
    circuitWon || circuit.championship?.position === 1 ? "from-amber-200 to-orange-500" : "from-teal-200 to-cyan-500"] as const)
    : job
      ? ([job.won ? "MISSION COMPLETE" : "MISSION FAILED", `${job.name} — ${job.detail}`, job.won ? "from-amber-200 to-orange-500" : "from-rose-400 to-rose-600"] as const)
      : TITLES[stats.result];
  const crewOn = net.online && net.players.length > 1;
  const rows: [string, string][] = circuit ? [
    ["Race time", fmtTime(job?.time ?? 0)],
    ["Best lap", circuit.bestLap ? fmtTime(circuit.bestLap) : "—"],
    ["Last lap", circuit.lastLap ? fmtTime(circuit.lastLap) : "—"],
    ["Overtakes", String(circuit.overtakes)],
    ["Field", String(circuit.field)],
    ["Championship", circuit.championship ? `${circuit.championship.points} pts` : "Solo circuit"],
  ] : [
    ["Time", fmtTime(stats.time)],
    ["Distance", `${(stats.distance / 1000).toFixed(2)} km`],
    ["Top speed", `${stats.maxSpeed} km/h`],
    ["Peak heat", `${stats.topStars} / 5`],
    ["Takedowns", String(stats.takedowns)],
    ["Escapes", String(stats.escapes)],
    ["Near misses", String(stats.nearMisses)],
    ["Drift", `${stats.drift} m`],
    ["Smashed", String(stats.smashed)],
  ];
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-gradient-to-b from-black/70 via-black/35 to-black/80 p-4">
      <div className="rise w-full max-w-xl text-center">
        <h2 className={`bg-gradient-to-r bg-clip-text font-display text-5xl font-bold italic text-transparent sm:text-7xl ${grad}`}>{title}</h2>
        <p className="mt-1 text-white/70">{sub}</p>
        {job && job.won && (
          <div className="mt-2 space-y-1">
            <p className="font-display text-sm font-bold text-emerald-300">
              {job.first ? "First win reward" : "Replay reward"} +{money(job.cash)} • time {job.time.toFixed(1)}s{job.newBest && !job.first ? " • NEW RECORD" : ""}
            </p>
            {!!job.reputation && <p className="font-display text-xs font-bold text-amber-300">+{job.reputation} career reputation{job.position ? ` • finished P${job.position}` : ""}</p>}
            {!!job.rivalDefeated?.length && <p className="text-xs text-rose-200">Rivals beaten: {job.rivalDefeated.map((id) => id[0].toUpperCase() + id.slice(1)).join(", ")}</p>}
            {job.unlockedCar && <p className="text-xs font-bold text-cyan-200">🔓 {job.unlockedCar[0].toUpperCase() + job.unlockedCar.slice(1)} is available in the garage</p>}
            {!!job.milestones?.length && <p className="text-xs font-bold text-amber-200">🏆 {job.milestones.length} new career milestone{job.milestones.length === 1 ? "" : "s"}</p>}
          </div>
        )}
        {stats.levelUp && <p className="mx-auto mt-3 w-fit rounded-full bg-gradient-to-r from-amber-300 to-rose-500 px-5 py-1.5 font-display text-lg font-bold italic text-slate-950">⭐ LEVEL UP — LEVEL {stats.levelUp}</p>}
        {circuit && <div className="panel mt-4 rounded-3xl p-4 text-left">
          <div className="flex items-center justify-between"><div><p className="font-display text-xs font-bold tracking-[0.25em] text-teal-300">SOLO CIRCUIT RESULTS</p><p className="mt-1 text-xs text-white/50">{job?.name} • {fmtTime(job?.time ?? 0)}</p></div><span className="font-display text-2xl font-bold text-amber-300">{circuitPlayer?.status === "dnf" ? "DNF" : `P${circuit.position}/${circuit.field}`}</span></div>
          <div className="mt-3 space-y-1">{circuit.rows.map((row) => <div key={row.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-xs ${row.id === "player" ? "bg-white/12" : "bg-black/25"}`}><span className="w-10 font-display text-sm font-bold">{row.status === "dnf" ? "DNF" : `P${row.position}`}</span><span className="min-w-0 flex-1 truncate font-display font-bold">{row.name}{row.id === "player" ? " (YOU)" : ""}</span><span className={`w-14 text-right ${row.bestLap > 0 ? "text-fuchsia-300" : "text-white/40"}`}>{fmtTime(row.bestLap)}</span><span className={`w-20 text-right font-display font-bold ${row.status === "dnf" ? "text-rose-300" : ""}`}>{row.status === "finished" ? fmtTime(row.time) : "DNF"}</span></div>)}</div>
          {circuit.championship && <div className="mt-3 rounded-xl bg-amber-300/10 p-3"><div className="flex justify-between gap-2"><p className="font-display text-sm font-bold text-amber-200">{circuit.championship.name} • Round {circuit.championship.round}/{circuit.championship.rounds}</p><p className="text-xs font-bold text-amber-200">{circuit.championship.points} pts</p></div><div className="mt-2 flex flex-wrap gap-1.5">{circuit.championship.standings.map((row) => <span key={row.id} className="rounded-full bg-black/25 px-2 py-1 text-[10px]">P{row.position} {row.name}: {row.points}</span>)}</div>{circuit.championship.completed && <p className="mt-2 text-xs font-bold text-emerald-300">🏆 {circuit.championship.rewardClaimed ? "Title reward claimed" : "Title complete — claim your reward in Career HQ"}</p>}</div>}
        </div>}
        <div className="panel mt-4 rounded-3xl p-5">
          <div className="flex items-end justify-around">
            <div>
              <p className="text-[11px] font-semibold tracking-[0.3em] text-white/50">SCORE</p>
              <p className="font-display text-4xl font-bold tabular-nums">{stats.score.toLocaleString()}</p>
              {isBest && <p className="font-display text-xs font-bold text-amber-300">★ NEW BEST</p>}
            </div>
            <div>
              <p className="text-[11px] font-semibold tracking-[0.3em] text-white/50">CASH</p>
              <p className="font-display text-2xl font-bold text-emerald-300">{money(stats.cash)}</p>
            </div>
            <div>
              <p className="text-[11px] font-semibold tracking-[0.3em] text-white/50">XP EARNED</p>
              <p className="font-display text-2xl font-bold text-amber-300">+{stats.rep}</p>
            </div>
          </div>
          <div className="mt-4 grid grid-cols-3 gap-2">
            {rows.map(([l, v]) => (
              <div key={l} className="rounded-xl bg-white/5 py-2">
                <p className="text-[10px] font-semibold uppercase tracking-widest text-white/45">{l}</p>
                <p className="font-display font-bold">{v}</p>
              </div>
            ))}
          </div>
          {crewOn && <CrewStandings net={net} />}
        </div>
        <div className="mt-4 flex justify-center gap-3">
          {(!crewOn || net.isHost) && (!circuit?.championship?.completed) && (
            <button onClick={onAgain} className="rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-8 py-3 font-display text-lg font-bold italic text-slate-950 transition hover:brightness-110">
              ↻ {circuit?.championship ? "Next championship round" : crewOn ? "Run it again (crew)" : job ? (job.won ? "Replay mission" : "Retry mission") : "Run it again"}
            </button>
          )}
          <button onClick={onMenu} className="chip rounded-xl px-8 py-3 font-display text-lg font-bold italic hover:bg-white/15">{circuit?.championship ? "Career HQ" : crewOn ? "Back to lobby" : "Garage"}</button>
          {circuit?.championship?.completed && !circuit.championship.rewardClaimed && <button onClick={() => onClaimChampionship(circuit!.championship!.id)} className="rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-8 py-3 font-display text-lg font-bold italic text-slate-950">🏆 Claim title • {money(titleReward?.cash ?? 0)} + {titleReward?.reputation ?? 0} rep</button>}
        </div>
        {crewOn && !net.isHost && <p className="mt-2 text-xs text-white/50">The crew leader can start the next run.</p>}
      </div>
    </div>
  );
}

export function Pause({ settings, onChange, online, onResume, onRestart, onMenu }: {
  settings: Settings; onChange: (s: Settings) => void; online: boolean; onResume: () => void; onRestart: () => void; onMenu: () => void;
}) {
  const cycle = <T,>(list: readonly T[], v: T) => list[(list.indexOf(v) + 1) % list.length];
  const toggles: [string, string, () => void][] = [
    ["Graphics", settings.quality, () => onChange({ ...settings, quality: cycle(["low", "medium", "high", "ultra"] as const, settings.quality) })],
  ];
  if (!online) {
    toggles.unshift(
      ["Time", settings.timeOfDay === "golden" ? "Sunset" : settings.timeOfDay, () => onChange({ ...settings, timeOfDay: cycle(["day", "golden", "night", "cycle"] as const, settings.timeOfDay) })],
      ["Weather", settings.weather === "rain" ? "Storm" : settings.weather, () => onChange({ ...settings, weather: cycle(["clear", "rain", "fog", "dynamic"] as const, settings.weather) })],
    );
  }
  const slider = (label: string, k: "master" | "music" | "sfx") => (
    <label className="flex items-center gap-3 text-sm">
      <span className="w-16 text-left text-white/60">{label}</span>
      <input type="range" min={0} max={1} step={0.05} value={settings[k]} onChange={(e) => onChange({ ...settings, [k]: Number(e.target.value) })} className="flex-1 accent-amber-400" />
    </label>
  );
  return (
    <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/55 backdrop-blur-sm">
      <div className="panel rise w-[330px] rounded-3xl p-6 text-center">
        <p className="font-display text-4xl font-bold italic">PAUSED</p>
        {online && <p className="mt-1 text-xs text-amber-200">Crew run is live — the world keeps moving while you're in this menu.</p>}
        <button onClick={onResume} className="mt-5 w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 py-3 font-display text-lg font-bold italic text-slate-950">▸ Resume</button>
        <div className="mt-3 space-y-1.5">
          {toggles.map(([label, value, fn]) => (
            <button key={label} onClick={fn} className="flex w-full justify-between rounded-lg bg-white/5 px-3 py-2 text-sm hover:bg-white/10">
              <span className="text-white/60">{label}</span>
              <span className="font-display font-bold capitalize text-amber-300">{value} ⟳</span>
            </button>
          ))}
        </div>
        <div className="mt-3 space-y-1 rounded-lg bg-white/5 px-3 py-2">{slider("Master", "master")}{slider("Music", "music")}{slider("Effects", "sfx")}</div>
        <div className={`mt-3 grid gap-2 ${online ? "grid-cols-1" : "grid-cols-2"}`}>
          {!online && <button onClick={onRestart} className="rounded-xl border border-white/20 py-2 font-display font-semibold hover:bg-white/10">Restart</button>}
          <button onClick={onMenu} className="rounded-xl border border-white/20 py-2 font-display font-semibold hover:bg-white/10">{online ? "Leave run" : "Save & exit"}</button>
        </div>
      </div>
    </div>
  );
}

/** Reward cards: achievements, level-ups, medals and landmark discoveries. */
export function Toasts({ toasts, inGame }: { toasts: Toast[]; inGame: boolean }) {
  return (
    <div className={`pointer-events-none absolute z-40 flex flex-col gap-2 px-3 ${inGame ? "left-0 top-[178px] items-start sm:left-2 sm:top-[236px]" : "left-1/2 top-[88px] -translate-x-1/2 items-center sm:top-[96px]"}`}>
      {toasts.map((t) => (
        <div key={t.id} className="pop-toast chip flex w-[min(360px,92vw)] items-center gap-3 rounded-2xl px-4 py-2.5"
          style={{ borderColor: t.kind === "achievement" ? "#ffcc33" : t.kind === "level" ? "#3ee7ff" : "#4ef08a" }}>
          <span className="text-2xl">{t.kind === "achievement" ? "🏆" : t.kind === "level" ? "⭐" : "🎖️"}</span>
          <div className="min-w-0">
            <p className="font-display text-[10px] font-bold tracking-[0.3em] text-white/50">{t.kind === "achievement" ? "ACHIEVEMENT UNLOCKED" : t.kind === "level" ? "LEVEL UP" : "REWARD"}</p>
            <p className="truncate font-display text-lg font-bold italic leading-tight">{t.title}</p>
            <p className="truncate text-xs text-white/70">{t.sub}</p>
          </div>
        </div>
      ))}
    </div>
  );
}

export function Splash({ best, joinCode, onEnter }: { best: number; joinCode: string | null; onEnter: () => void }) {
  useEffect(() => {
    const go = (e: Event) => {
      if (e instanceof KeyboardEvent && ["Shift", "Control", "Alt", "Meta", "Tab"].includes(e.key)) return;
      onEnter();
    };
    window.addEventListener("keydown", go);
    return () => window.removeEventListener("keydown", go);
  }, [onEnter]);
  return (
    <div onClick={onEnter} className="absolute inset-0 z-20 flex cursor-pointer flex-col items-center justify-between bg-gradient-to-b from-black/70 via-black/10 to-black/80 px-6 py-10 text-center">
      <div className="rise flex items-center gap-2 text-[11px] font-semibold tracking-[0.5em] text-white/60">
        <span className="h-px w-10 bg-white/30" />CALDER BAY<span className="h-px w-10 bg-white/30" />
      </div>
      <div className="rise flex flex-col items-center">
        <Logo size={96} />
        <h1 className="mt-3 font-display text-6xl font-bold italic leading-none tracking-tight sm:text-8xl" style={{ textShadow: "0 8px 50px rgba(0,0,0,.6)" }}>
          FUGITIVE
          <br />
          <span className="bg-gradient-to-r from-amber-300 via-orange-400 to-rose-500 bg-clip-text text-transparent">COAST</span>
        </h1>
        <p className="mt-4 max-w-md text-base text-white/75 sm:text-lg">Outrun Calder Bay's finest through a living city — alone, or with a crew on any device.</p>
        {joinCode && <p className="mt-4 rounded-full border border-emerald-300/40 bg-emerald-400/10 px-4 py-1.5 font-display text-sm font-bold text-emerald-200">You've been invited to crew {joinCode}</p>}
        <p className="splash-pulse mt-8 font-display text-lg font-bold tracking-[0.4em]">{joinCode ? "PRESS ANY KEY TO JOIN" : "PRESS ANY KEY"}</p>
      </div>
      <p className="text-xs tracking-[0.3em] text-white/45">{best > 0 ? `BEST SCORE ${best.toLocaleString()}  •  ` : ""}CREWS UP TO 7 • RACES UP TO 5</p>
    </div>
  );
}

export function Loading({ progress, error }: { progress: number; error: string | null }) {
  return (
    <div className="absolute inset-0 z-30 flex flex-col items-center justify-center bg-[radial-gradient(ellipse_at_50%_120%,#7a2a3a_0%,#171033_45%,#05070c_80%)]">
      <Logo size={92} />
      <p className="mt-4 font-display text-4xl font-bold italic">FUGITIVE COAST</p>
      {error ? (
        <p className="mt-6 max-w-md px-6 text-center text-rose-300">{error}</p>
      ) : (
        <>
          <div className="mt-6 h-1.5 w-64 overflow-hidden rounded-full bg-white/10">
            <div className="h-full bg-gradient-to-r from-amber-300 to-rose-500 transition-all duration-300" style={{ width: `${Math.max(6, progress * 100)}%` }} />
          </div>
          <p className="mt-3 text-xs font-semibold tracking-[0.35em] text-white/50">BUILDING CALDER BAY…</p>
        </>
      )}
    </div>
  );
}
