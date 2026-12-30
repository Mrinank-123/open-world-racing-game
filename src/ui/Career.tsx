import { useState, useSyncExternalStore } from "react";
import type { Game } from "../game/engine";
import { CAREER_RIVALS, careerMeta, eventRequirementText, eventUnlocked } from "../game/career";
import { CHAMPIONSHIPS, championshipReward } from "../game/championships";
import { KIND_ICON, KIND_LABEL, MISSIONS, type Mission } from "../game/missions";
import type { Progress } from "../game/progress";
import { CARS } from "../game/vehicles";
import { money } from "./shared";
import type { StartOpts } from "./Menu";

const CATEGORIES = [
  ["all", "All events"], ["sprint", "Sprint"], ["circuit", "Circuit"], ["pointToPoint", "Point-to-point"],
  ["timeTrial", "Time trial"], ["speed", "Speed"], ["drift", "Drift"], ["rival", "Rivals"], ["police", "Police"],
] as const;
type Category = typeof CATEGORIES[number][0];
const CATEGORY_LABEL: Record<string, string> = { sprint: "Sprint", circuit: "Circuit", pointToPoint: "Point-to-point", timeTrial: "Time trial", speed: "Speed", drift: "Drift", rival: "Rival", delivery: "Delivery", escape: "Escape", pursuit: "Pursuit" };
const MILESTONE_LABEL: Record<string, string> = {
  "first-event": "First Career Win", "all-disciplines": "Coast-wide Driver", "first-rival": "Rival Down", "rival-ladder": "King of the Coast",
  "garage-three": "Garage Party", "level-five": "Rising Star", "level-ten": "Coast Legend", "police-ghost": "Ghost Rider", "all-events": "Fugitive Coast Champion", "grand-tour": "Grand Tour",
};

function Meter({ value, color = "bg-amber-300" }: { value: number; color?: string }) {
  return <div className="h-1.5 overflow-hidden rounded-full bg-white/10"><div className={`h-full rounded-full ${color}`} style={{ width: `${Math.max(0, Math.min(1, value)) * 100}%` }} /></div>;
}
function Stars({ n }: { n: number }) { return <span className="tracking-wider text-amber-300">{ "★".repeat(n) }<span className="text-white/15">{ "★".repeat(5 - n) }</span></span>; }
function formatTime(seconds: number) { return `${Math.floor(seconds / 60)}:${String(Math.floor(seconds % 60)).padStart(2, "0")}.${String(Math.floor((seconds % 1) * 10))}`; }

interface Props {
  game: Game; progress: Progress; inCrew: boolean;
  onStart: (o?: StartOpts) => void; onGarage: () => void; onBack: () => void;
}

export function CareerPanel({ game, progress, inCrew, onStart, onGarage, onBack }: Props) {
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  const [tab, setTab] = useState<"events" | "rivals" | "championships" | "history">("events");
  const [category, setCategory] = useState<Category>("all");
  const [selectedRival, setSelectedRival] = useState(CAREER_RIVALS[0].id);
  const d = progress.data, lp = progress.levelProgress();
  const completed = MISSIONS.filter((m) => (d.career.events[m.id]?.wins ?? 0) > 0).length;
  const defeated = CAREER_RIVALS.filter((r) => d.career.rivals[r.id]?.defeated).length;
  const events = MISSIONS.filter((m) => {
    if (category === "all") return true;
    if (category === "police") return m.heat !== undefined;
    return careerMeta(m).category === category;
  });
  const profile = CAREER_RIVALS.find((r) => r.id === selectedRival) ?? CAREER_RIVALS[0];
  const profileMission = MISSIONS.find((m) => m.id === profile.id);

  const eventCard = (m: Mission) => {
    const meta = careerMeta(m), open = eventUnlocked(m, progress), record = d.career.events[m.id];
    const best = meta.category === "drift" ? (record?.bestScore ? `${record.bestScore.toLocaleString()} pts` : "—") : record?.bestTime ? formatTime(record.bestTime) : "—";
    const lockedReason = eventRequirementText(m, progress);
    return <article key={m.id} className={`rounded-2xl border p-3 ${open ? "border-white/10 bg-white/5" : "border-white/5 bg-black/20 opacity-65"}`}>
      <div className="flex items-start gap-2">
        <span className="text-2xl">{open ? KIND_ICON[m.kind] : "🔒"}</span>
        <div className="min-w-0 flex-1">
          <div className="flex items-center justify-between gap-2"><p className="truncate font-display text-base font-bold italic">{m.name}</p><Stars n={meta.difficulty} /></div>
          <p className="mt-0.5 text-xs text-white/50">{CATEGORY_LABEL[meta.category] ?? KIND_LABEL[m.kind]} • {meta.location}</p>
        </div>
      </div>
      <p className="mt-2 text-xs leading-relaxed text-white/60">{m.brief}</p>
      <div className="mt-2 flex flex-wrap gap-1.5 text-[10px]">
        <span className="rounded-full bg-white/8 px-2 py-1 text-white/65">Lv {careerRequirementLevel(m)}</span>
        <span className="rounded-full bg-white/8 px-2 py-1 text-teal-200">+{meta.reputation} rep</span>
        <span className="rounded-full bg-emerald-400/10 px-2 py-1 text-emerald-200">{money(m.cash)} first win</span>
        {record?.wins ? <span className="rounded-full bg-emerald-400/15 px-2 py-1 text-emerald-200">✓ {record.wins} win{record.wins === 1 ? "" : "s"}</span> : <span className="rounded-full bg-white/8 px-2 py-1 text-white/45">Not completed</span>}
        {d.found.includes(`event:${m.id}`) && <span className="rounded-full bg-cyan-400/10 px-2 py-1 text-cyan-200">⌖ Discovered</span>}
      </div>
      <div className="mt-2 flex items-center justify-between text-[11px] text-white/45"><span>Best: <b className="text-white/75">{best}</b></span><span>{record ? `${record.attempts} attempt${record.attempts === 1 ? "" : "s"}` : "Replayable after first win"}</span></div>
      {!open && <p className="mt-2 rounded-lg bg-amber-400/10 px-2 py-1.5 text-xs text-amber-200">🔒 {lockedReason}</p>}
      <div className="mt-3 grid grid-cols-2 gap-2">
        <button disabled={!open || inCrew} onClick={() => onStart({ mission: m.id })} className="rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-2 font-display text-xs font-bold text-slate-950 disabled:from-white/10 disabled:to-white/10 disabled:text-white/35">{record?.wins ? "REPLAY" : "START EVENT"}</button>
        <button disabled={!open || inCrew} onClick={() => onStart({ mode: "freeroam", navigate: m.id })} className="rounded-xl border border-cyan-300/30 bg-cyan-400/10 py-2 font-display text-xs font-bold text-cyan-200 hover:bg-cyan-400/20 disabled:border-white/10 disabled:text-white/30">⌖ DRIVE TO START</button>
      </div>
    </article>;
  };

  const eventsTab = <>
    <div className="scroll mt-3 flex gap-1.5 overflow-x-auto pb-2">{CATEGORIES.map(([id, label]) => <button key={id} onClick={() => setCategory(id)} className={`shrink-0 rounded-full px-3 py-1.5 font-display text-[11px] font-bold ${category === id ? "bg-amber-400 text-slate-950" : "bg-white/8 text-white/60 hover:bg-white/15"}`}>{label}</button>)}</div>
    <div className="mt-2 space-y-2">{events.map(eventCard)}</div>
  </>;

  const rivalsTab = <>
    <p className="mt-3 text-xs leading-relaxed text-white/55">The district ladder is earned in the road. Defeating a rival unlocks the next invitation and career vehicle gates.</p>
    <div className="mt-3 space-y-2">{[...CAREER_RIVALS].sort((a, b) => b.reputation - a.reputation).map((r, i) => {
      const save = d.career.rivals[r.id];
      return <button key={r.id} onClick={() => setSelectedRival(r.id)} className={`w-full rounded-2xl border p-3 text-left ${selectedRival === r.id ? "border-amber-300/60 bg-amber-300/10" : "border-white/10 bg-white/5"}`}>
        <div className="flex items-center gap-3"><span className="w-6 font-display text-xl font-bold text-white/35">#{i + 1}</span><span className="grid h-9 w-9 place-items-center rounded-full text-lg" style={{ background: `#${r.color.toString(16).padStart(6, "0")}33`, border: `1px solid #${r.color.toString(16).padStart(6, "0")}` }}>{save?.defeated ? "✓" : "⚔"}</span><div className="min-w-0 flex-1"><p className="font-display font-bold italic">{r.name} <span className="text-xs font-normal not-italic text-white/45">{r.title}</span></p><p className="text-xs text-white/50">{CARS.find((c) => c.id === r.carId)?.name} • {r.personality}</p></div><div className="text-right"><p className="font-display text-sm font-bold text-amber-300">{r.reputation} rep</p><p className="text-[10px] text-white/45">{save?.defeated ? "DEFEATED" : "UNBEATEN"}</p></div></div>
      </button>;
    })}</div>
    <div className="mt-3 rounded-2xl border border-white/10 bg-gradient-to-br from-white/8 to-white/3 p-4">
      <div className="flex items-center justify-between"><p className="font-display text-xl font-bold italic">{profile.name} — {profile.title}</p><span className="rounded-full bg-white/10 px-2 py-1 text-[10px] uppercase tracking-wider text-white/60">{profile.personality}</span></div>
      <p className="mt-2 text-xs leading-relaxed text-white/60">{profile.bio}</p>
      <p className="mt-2 text-xs leading-relaxed text-cyan-200">{profile.behavior}</p>
      <div className="mt-3 grid grid-cols-2 gap-2 text-xs"><span className="rounded-lg bg-white/5 p-2">Vehicle<br /><b className="text-white">{CARS.find((c) => c.id === profile.carId)?.name}</b></span><span className="rounded-lg bg-white/5 p-2">Record<br /><b className="text-white">{d.career.rivals[profile.id]?.wins ?? 0}W / {d.career.rivals[profile.id]?.losses ?? 0}L</b></span></div>
      <p className="mt-2 text-[11px] text-white/45">Invitation: level {profile.unlock.level}{profile.unlock.rivals?.length ? ` • beat ${profile.unlock.rivals.map((id) => id[0].toUpperCase() + id.slice(1)).join(", ")}` : ""}</p>
      {profileMission && <button disabled={!eventUnlocked(profileMission, progress) || inCrew} onClick={() => onStart({ mission: profileMission.id })} className="mt-3 w-full rounded-xl bg-rose-500 py-2 font-display text-sm font-bold text-white disabled:bg-white/10 disabled:text-white/35">{d.career.rivals[profile.id]?.defeated ? "REPLAY RIVAL EVENT" : eventUnlocked(profileMission, progress) ? `RACE ${profile.name.toUpperCase()}` : eventRequirementText(profileMission, progress)}</button>}
    </div>
  </>;

  const championshipsTab = <>
    <p className="mt-3 text-xs leading-relaxed text-white/55">Multi-race titles use the same circuits and career economy. Rounds are saved in order; a completed title can be claimed once.</p>
    <div className="mt-3 space-y-3">{CHAMPIONSHIPS.map((def) => {
      const available = progress.championshipAvailable(def.id), save = d.championships[def.id];
      const standings = progress.championshipStandings(def.id), current = save && !save.completed ? def.rounds[Math.min(save.nextRound, def.rounds.length - 1)] : null;
      const finalPosition = save?.completed ? standings.find((row) => row.id === "player")?.position ?? save.finalPosition : 0;
      const titleReward = save?.completed ? championshipReward(def, finalPosition) : null;
      return <article key={def.id} className="rounded-2xl border border-white/10 bg-white/5 p-3">
        <div className="flex items-start justify-between gap-2"><div><p className="font-display text-lg font-bold italic">{def.name}</p><p className="text-xs text-white/50">{def.subtitle}</p></div><span className="rounded-full bg-amber-300/10 px-2 py-1 text-[10px] font-bold text-amber-200">LV {def.level}</span></div>
        <div className="mt-2 flex flex-wrap gap-1.5 text-[10px] text-white/55">{def.rounds.map((round, i) => <span key={`${round.name}-${i}`} className={`rounded-full px-2 py-1 ${save && i < save.nextRound ? "bg-emerald-400/10 text-emerald-200" : "bg-white/5"}`}>{i + 1}. {round.name} • {round.laps} laps</span>)}</div>
        {current && <p className="mt-2 rounded-lg bg-cyan-400/10 px-2 py-1.5 text-xs text-cyan-200">Next: {current.name} — {current.brief}</p>}
        {!available?.unlocked && <p className="mt-2 rounded-lg bg-amber-400/10 px-2 py-1.5 text-xs text-amber-200">🔒 {available?.reason}</p>}
        {standings.length > 0 && <div className="mt-3 space-y-1">{standings.map((row) => <div key={row.id} className="flex items-center gap-2 rounded-lg bg-black/25 px-2.5 py-1.5 text-xs"><span className="w-5 font-display font-bold text-white/45">P{row.position}</span><span className="min-w-0 flex-1 truncate font-display font-bold">{row.name}{row.id === "player" ? " (YOU)" : ""}</span><span className="text-amber-300">{row.points} pts</span><span className="text-[10px] text-white/40">{row.wins}W • {row.podiums} podiums</span></div>)}</div>}
        <div className="mt-3 flex gap-2">
          {save?.completed ? <button disabled={save.rewardClaimed} onClick={() => game.claimChampionship(def.id)} className="flex-1 rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 py-2 font-display text-xs font-bold text-slate-950 disabled:from-white/10 disabled:to-white/10 disabled:text-white/35">{save.rewardClaimed ? "TITLE REWARD CLAIMED" : `CLAIM TITLE • ${money(titleReward?.cash ?? 0)} + ${titleReward?.reputation ?? 0} REP`}</button>
            : <button disabled={!available?.unlocked || inCrew} onClick={() => onStart({ championship: { id: def.id } })} className="flex-1 rounded-xl bg-gradient-to-r from-amber-400 to-orange-500 py-2 font-display text-xs font-bold text-slate-950 disabled:from-white/10 disabled:to-white/10 disabled:text-white/35">{save ? `RESUME ROUND ${Math.min(save.nextRound + 1, def.rounds.length)}` : "START CHAMPIONSHIP"}</button>}
          {save?.completed && <span className="grid place-items-center rounded-xl bg-white/5 px-3 text-xs text-white/50">P{save.finalPosition} • {save.standings.player?.points ?? 0} pts</span>}
        </div>
      </article>;
    })}</div>
    {d.championshipHistory.length > 0 && <div className="mt-4"><p className="font-display text-xs font-bold uppercase tracking-[0.25em] text-teal-300">Title history</p><div className="mt-2 space-y-1.5">{[...d.championshipHistory].reverse().slice(0, 12).map((entry) => <div key={entry.id} className="rounded-xl bg-white/5 px-3 py-2 text-xs"><div className="flex justify-between gap-2"><span className="font-display font-bold">{entry.name} • P{entry.position}</span><span className="text-emerald-300">+${entry.cash.toLocaleString()}</span></div><p className="mt-1 text-white/45">{new Date(entry.completedAt).toLocaleDateString()} • {entry.points} points • +{entry.reputation} rep</p></div>)}</div></div>}
  </>;

  const historyTab = <>
    <div className="mt-3 grid grid-cols-3 gap-2">{[
      ["Events", `${completed}/${MISSIONS.length}`], ["Rivals", `${defeated}/${CAREER_RIVALS.length}`], ["Cars", `${d.owned.length}/${CARS.length}`],
      ["Escapes", d.stats.escapes ?? 0], ["Distance", `${(d.stats.distanceKm ?? 0).toFixed(1)} km`], ["Top speed", `${d.stats.topSpeed ?? 0} km/h`],
    ].map(([label, value]) => <div key={label} className="rounded-xl bg-white/5 p-3 text-center"><p className="text-[10px] uppercase tracking-wider text-white/45">{label}</p><p className="mt-1 font-display text-lg font-bold">{value}</p></div>)}</div>
    <div className="mt-4"><p className="font-display text-xs font-bold uppercase tracking-[0.25em] text-teal-300">Career milestones</p><div className="mt-2 flex flex-wrap gap-1.5">{Object.entries(MILESTONE_LABEL).map(([id, label]) => <span key={id} className={`rounded-full px-2.5 py-1 text-[11px] ${d.career.milestones.includes(id) ? "bg-amber-300/15 text-amber-200" : "bg-white/5 text-white/35"}`}>{d.career.milestones.includes(id) ? "✓ " : "○ "}{label}</span>)}</div></div>
    <div className="mt-4 flex items-center justify-between"><p className="font-display text-xs font-bold uppercase tracking-[0.25em] text-teal-300">Race history</p><button onClick={onGarage} className="text-xs font-bold text-amber-300">OPEN GARAGE →</button></div>
    <div className="mt-2 space-y-1.5">{[...d.races].reverse().slice(0, 30).map((race) => <div key={race.id} className="rounded-xl bg-white/5 px-3 py-2"><div className="flex items-center gap-2"><span className={race.won ? "text-emerald-300" : "text-rose-300"}>{race.won ? "✓" : "×"}</span><div className="min-w-0 flex-1"><p className="truncate font-display text-sm font-bold">{race.name}</p><p className="text-[10px] text-white/40">{new Date(race.at).toLocaleDateString()} • {CARS.find((c) => c.id === race.carId)?.name} • P{race.position}</p></div><div className="text-right text-[11px]"><p className="text-emerald-300">+${race.cash.toLocaleString()}</p><p className="text-amber-300">+{race.reputation} rep</p></div></div></div>)}{!d.races.length && <p className="rounded-xl bg-white/5 p-4 text-center text-sm text-white/45">Finish your first run to build a race history.</p>}</div>
  </>;

  return <div>
    <div className="flex items-center gap-3"><button onClick={onBack} className="chip grid h-9 w-9 place-items-center rounded-full text-lg hover:bg-white/20" aria-label="Back">←</button><div><h2 className="font-display text-2xl font-bold italic leading-none">CAREER HQ</h2><p className="mt-1 text-xs text-white/50">{d.name} • level {lp.level} • {d.reputation.toLocaleString()} reputation</p></div></div>
    <div className="mt-3 rounded-2xl border border-amber-300/25 bg-gradient-to-br from-amber-300/10 via-rose-500/10 to-transparent p-4">
      <div className="flex items-center justify-between"><div><p className="text-[10px] font-bold uppercase tracking-[0.3em] text-amber-200">Driver progression</p><p className="mt-1 font-display text-2xl font-bold italic">Level {lp.level}</p></div><div className="text-right"><p className="font-display text-xl font-bold text-emerald-300">{money(d.cash)}</p><p className="text-[10px] text-white/45">available cash</p></div></div>
      <div className="mt-3 flex items-center gap-2"><Meter value={lp.frac} /><span className="w-20 text-right text-[10px] tabular-nums text-white/50">{lp.into}/{lp.need} XP</span></div>
      <div className="mt-3 grid grid-cols-3 gap-2 text-center"><div><p className="font-display text-lg font-bold">{completed}</p><p className="text-[10px] text-white/45">events won</p></div><div><p className="font-display text-lg font-bold">{defeated}</p><p className="text-[10px] text-white/45">rivals beaten</p></div><div><p className="font-display text-lg font-bold">{d.career.milestones.length}</p><p className="text-[10px] text-white/45">milestones</p></div></div>
    </div>
    <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-white/5 p-1">{(["events", "rivals", "championships", "history"] as const).map((id) => <button key={id} onClick={() => setTab(id)} className={`rounded-lg py-2 font-display text-[11px] font-bold capitalize ${tab === id ? "bg-amber-400 text-slate-950" : "text-white/55 hover:bg-white/10"}`}>{id === "events" ? "⚑ Events" : id === "rivals" ? "⚔ Rivals" : id === "championships" ? "🏆 Titles" : "▤ History"}</button>)}</div>
    {tab === "events" ? eventsTab : tab === "rivals" ? rivalsTab : tab === "championships" ? championshipsTab : historyTab}
    <p className="mt-4 text-center text-[10px] leading-relaxed text-white/35">Progress is saved in this browser after real gameplay. Replays pay a reduced reward; police bounties are limited to one paid escape per UTC day.</p>
  </div>;
}

function careerRequirementLevel(m: Mission) {
  // Keep the existing level gate visible even when a later career requirement is the blocker.
  return m.level ?? 1;
}
