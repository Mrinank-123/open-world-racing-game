import { useState, useSyncExternalStore } from "react";
import type { Game } from "../game/engine";
import { CARS, RIM_STYLES } from "../game/vehicles";
import { ACHIEVEMENTS, RIM_COLORS, UPGRADE_KEYS, UPGRADE_LABEL, type Progress } from "../game/progress";
import { MEDAL_ICON, MEDAL_NAME, PART_SPOTS, medalFor } from "../game/activities";
import type { CarId, Difficulty, Mode, Quality, Settings, TimeOfDay, Weather } from "../game/types";
import { MAX_CREW, SLOT_COLORS, type Net } from "../net/net";
import { Logo, money } from "./shared";
import { RacePanel } from "./Race";
import type { RaceSession } from "../net/race";
import { KIND_ICON, KIND_LABEL, MISSIONS } from "../game/missions";
import { isUnlocked } from "../game/director";
import { DISTRICT_NAMES, type District } from "../game/roads";
import { CareerPanel } from "./Career";
import { eventCompleted, eventRequirementText } from "../game/career";

export type Page = "home" | "career" | "missions" | "race" | "modes" | "garage" | "challenges" | "achievements" | "crew" | "settings";
export interface StartOpts { spawn?: { x: number; z: number; yaw: number }; mode?: Mode; mission?: string; navigate?: string }

const PAINTS = ["#c3102f", "#ff5a1f", "#f0a400", "#1e9e5a", "#0b6fe0", "#7a3fd1", "#e9edf3", "#15171c", "#ff4fa3", "#12b8b0"];
const MODES: { id: Mode; name: string; text: string; icon: string }[] = [
  { id: "freeroam", name: "Open World", text: "Explore Calder Bay freely. Patrols start a chase if you cause trouble.", icon: "🌴" },
  { id: "pursuit", name: "Manhunt", text: "Police on your tail from the start. Survive, escape, bank the bounty.", icon: "🚔" },
  { id: "checkpoint", name: "Beacon Run", text: "Race the clock through 8 beacons while the heat builds.", icon: "📍" },
];

interface Props {
  game: Game;
  progress: Progress;
  net: Net;
  session: RaceSession;
  settings: Settings;
  page: Page;
  muted: boolean;
  onPage: (p: Page) => void;
  onChange: (s: Settings) => void;
  onPreview: (id: CarId | null) => void;
  onStart: (o?: StartOpts) => void;
  onNewGame: () => void;
  onMute: () => void;
}

const Label = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-2 mt-5 font-display text-[11px] font-semibold uppercase tracking-[0.28em] text-teal-300/90">{children}</p>
);
const Bar = ({ v, color = "from-teal-300 via-amber-300 to-rose-500" }: { v: number; color?: string }) => (
  <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
    <div className={`h-full rounded-full bg-gradient-to-r ${color} transition-all duration-500`} style={{ width: `${Math.min(100, Math.max(0, v * 100))}%` }} />
  </div>
);

function Choice<T extends string>({ value, options, onPick, disabled }: { value: T; options: [T, string][]; onPick: (v: T) => void; disabled?: boolean }) {
  return (
    <div className={`flex gap-1.5 rounded-xl bg-white/5 p-1 ${disabled ? "pointer-events-none opacity-50" : ""}`}>
      {options.map(([id, label]) => (
        <button
          key={id}
          onClick={() => onPick(id)}
          className={`flex-1 rounded-lg px-2 py-2 font-display text-sm font-semibold transition ${value === id ? "bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950 shadow-lg shadow-orange-500/30" : "text-white/70 hover:bg-white/10"}`}
        >
          {label}
        </button>
      ))}
    </div>
  );
}

function Slider({ label, value, onChange, max = 1 }: { label: string; value: number; onChange: (v: number) => void; max?: number }) {
  return (
    <label className="mt-3 block">
      <span className="flex justify-between text-sm text-white/75"><span>{label}</span><b className="tabular-nums">{Math.round((value / max) * 100)}%</b></span>
      <input type="range" min={0} max={max} step={0.05} value={value} onChange={(e) => onChange(Number(e.target.value))} className="mt-1 w-full accent-amber-400" />
    </label>
  );
}

function CrewPanel({ net, name, settings }: { net: Net; name: string; settings: Settings }) {
  useSyncExternalStore(net.subscribe, net.getVersion);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const profile = { name: name.trim() || "Driver", carId: settings.carId, color: settings.color };
  const link = `${window.location.origin}${window.location.pathname}#join=${net.code}`;
  const copy = async (text: string) => {
    try {
      await navigator.clipboard.writeText(text);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy this invite link:", text);
    }
  };
  if (net.status === "connecting") {
    return (
      <div className="mt-10 flex flex-col items-center gap-3 text-center">
        <span className="spinner h-9 w-9 rounded-full border-[3px] border-white/15 border-t-amber-300" />
        <p className="font-display text-lg font-bold">Connecting to the crew…</p>
        <button onClick={() => net.leave()} className="text-sm text-white/55 underline">Cancel</button>
      </div>
    );
  }
  if (net.status === "online") {
    const slots = Array.from({ length: MAX_CREW }, (_, i) => net.players.find((p) => p.slot === i));
    return (
      <>
        <Label>Your crew</Label>
        <div className="rounded-2xl border border-amber-300/30 bg-gradient-to-br from-amber-300/10 to-rose-500/10 p-4 text-center">
          <p className="text-[11px] font-semibold tracking-[0.3em] text-white/55">CREW CODE</p>
          <p className="font-display text-5xl font-bold tracking-[0.18em]">{net.code}</p>
          <div className="mt-3 flex justify-center gap-2">
            <button onClick={() => copy(link)} className="rounded-lg bg-amber-400 px-4 py-2 font-display text-sm font-bold text-slate-950 hover:brightness-110">{copied ? "✓ Copied!" : "🔗 Copy invite link"}</button>
            <button onClick={() => net.leave()} className="rounded-lg border border-white/20 px-4 py-2 font-display text-sm font-semibold hover:bg-white/10">Leave</button>
          </div>
        </div>
        <Label>Drivers {net.players.length}/{MAX_CREW}</Label>
        <div className="space-y-1.5">
          {slots.map((p, i) =>
            p ? (
              <div key={p.id} className="flex items-center gap-3 rounded-xl bg-white/6 px-3 py-2" style={{ borderLeft: `4px solid ${SLOT_COLORS[i]}` }}>
                <span className="h-7 w-7 rounded-full border border-white/25" style={{ background: p.color }} />
                <div className="min-w-0 flex-1">
                  <p className="truncate font-display font-bold">{p.host && "👑 "}{p.name}{p.id === net.myId && <span className="ml-1.5 text-[10px] font-semibold text-white/45">YOU</span>}</p>
                  <p className="text-xs text-white/50">{CARS.find((c) => c.id === p.carId)?.name}</p>
                </div>
                <span className="text-xs font-semibold text-emerald-300">● {p.host ? "HOST" : `${p.id === net.myId ? net.ping : p.ping} ms`}</span>
              </div>
            ) : (
              <div key={i} className="flex items-center gap-3 rounded-xl border border-dashed border-white/15 px-3 py-3 text-sm text-white/35">
                <span className="h-7 w-7 rounded-full border border-dashed border-white/20" />Waiting for a driver…
              </div>
            ),
          )}
        </div>
        {net.unstable && <p className="mt-2 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs text-amber-200">Connection to the leader is unstable…</p>}
        {net.isHost && net.room.kind === "crew" && (
          <button onClick={() => net.setRoom({ kind: "race", stage: "lobby" })} className="mt-3 w-full rounded-xl border border-amber-300/50 bg-amber-400/10 py-2.5 font-display text-sm font-bold text-amber-200 hover:bg-amber-400/20">🏁 Take the crew to Track Racing (5 race, the rest watch)</button>
        )}
        <p className="mt-4 rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-white/60">
          {net.isHost ? "You are the crew leader. Choose the mission in Game Modes, then press Start — everyone launches together." : "The crew leader chooses the mission. You will drop into the run as soon as they press Start."} Keys 1–4 send quick calls.
        </p>
      </>
    );
  }
  return (
    <>
      <Label>Drive together</Label>
      <p className="text-sm leading-relaxed text-white/65">Team up with up to {MAX_CREW - 1} friends on any device. Share the heat and chase the highest team score.</p>
      {net.status === "error" && <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{net.error}</p>}
      <button onClick={() => net.host(profile)} className="mt-4 w-full rounded-xl bg-gradient-to-r from-teal-300 to-cyan-500 py-3 font-display text-lg font-bold text-slate-950 hover:brightness-110">＋ Create a crew</button>
      <div className="my-4 flex items-center gap-3 text-xs font-semibold tracking-[0.3em] text-white/35"><span className="h-px flex-1 bg-white/12" />OR<span className="h-px flex-1 bg-white/12" /></div>
      <div className="flex gap-2">
        <input value={code} maxLength={5} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="CODE"
          className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-center font-display text-xl font-bold tracking-[0.3em] outline-none focus:border-amber-300" />
        <button disabled={code.length < 5} onClick={() => net.join(code, profile)} className="rounded-xl bg-amber-400 px-6 font-display text-lg font-bold text-slate-950 disabled:opacity-35">Join</button>
      </div>
      <p className="mt-4 text-xs text-white/40">Connections are direct between devices (peer-to-peer).</p>
    </>
  );
}

export function Menu({ game, progress, net, session, settings, page, muted, onPage, onChange, onPreview, onStart, onNewGame, onMute }: Props) {
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  useSyncExternalStore(net.subscribe, net.getVersion);
  const [msg, setMsg] = useState("");
  const [confirm, setConfirm] = useState(false);
  const [view, setView] = useState<CarId>(settings.carId);
  const d = progress.data;
  const lp = progress.levelProgress();
  const set = (p: Partial<Settings>) => onChange({ ...settings, ...p });
  const inCrew = net.status === "online";
  const waiting = inCrew && !net.isHost;
  const raceRoom = inCrew && net.room.kind === "race";
  const mode = MODES.find((m) => m.id === settings.mode) ?? MODES[0];
  const fullscreen = () => {
    if (document.fullscreenElement) void document.exitFullscreen();
    else void document.documentElement.requestFullscreen?.().catch(() => {});
  };
  const chip = "chip rounded-full px-3.5 py-1.5 text-xs font-semibold";
  const go = (p: Page) => {
    setMsg("");
    setConfirm(false);
    if (p !== "garage") onPreview(null);
    onPage(p);
  };

  const Head = ({ title, sub }: { title: string; sub?: string }) => (
    <div className="mb-1 mt-1 flex items-center gap-3">
      <button onClick={() => go("home")} className="chip grid h-9 w-9 place-items-center rounded-full text-lg hover:bg-white/20" aria-label="Back">←</button>
      <div>
        <h2 className="font-display text-2xl font-bold italic leading-none">{title}</h2>
        {sub && <p className="mt-1 text-xs text-white/50">{sub}</p>}
      </div>
    </div>
  );

  // ------------------------------------------------------------------ pages
  const home = (
    <>
      <div className="rounded-2xl border border-white/10 bg-white/5 p-3.5">
        <div className="flex items-center gap-3">
          <div className="grid h-12 w-12 place-items-center rounded-xl bg-gradient-to-br from-amber-300 to-rose-500 font-display text-2xl font-bold text-slate-950">{lp.level}</div>
          <div className="min-w-0 flex-1">
            <p className="truncate font-display text-lg font-bold">{d.name}</p>
            <div className="mt-1 flex items-center gap-2"><Bar v={lp.frac} color="from-teal-300 to-cyan-400" /><span className="text-[11px] tabular-nums text-white/55">{lp.into}/{lp.need} XP</span></div>
          </div>
        </div>
        <div className="mt-3 flex justify-between text-sm">
          <span className="text-emerald-300 font-display font-bold">{money(d.cash)}</span>
          <span className="text-white/55">Best score <b className="text-white">{d.best.toLocaleString()}</b></span>
        </div>
      </div>
      <button
        onClick={() => (raceRoom ? go("race") : onStart())}
        disabled={waiting && !raceRoom}
        className="mt-3 w-full -skew-x-6 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-600 py-4 text-left font-display text-2xl font-bold italic tracking-wider text-slate-950 shadow-[0_10px_40px_-8px_rgba(255,90,60,0.7)] transition hover:brightness-110 active:scale-[0.98] disabled:from-slate-600 disabled:via-slate-600 disabled:to-slate-700 disabled:text-white/70 disabled:shadow-none"
      >
        <span className="inline-block skew-x-6 pl-5">
          {raceRoom ? "RACE LOBBY ▸" : waiting ? "WAITING FOR LEADER…" : "CONTINUE ▸"}
          <span className="block text-[11px] font-semibold not-italic tracking-[0.25em] opacity-70">{inCrew ? `CREW ${net.code} • ` : ""}{mode.name.toUpperCase()} • {settings.timeOfDay === "golden" ? "SUNSET" : settings.timeOfDay.toUpperCase()}</span>
        </span>
      </button>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {([
          ["career", "🏆", "Career HQ", `${MISSIONS.filter((m) => eventCompleted(m, progress)).length}/${MISSIONS.length} events • ${d.reputation} rep`], ["missions", "🗺️", "Missions", `${MISSIONS.filter((m) => eventCompleted(m, progress)).length}/${MISSIONS.length} complete`], ["race", "🏁", "Track Racing", raceRoom ? `Lobby ${net.code} • ${net.players.length}/${net.room.max} connected` : "2–5 racers • 4 circuits • private lobbies"], ["modes", "🎮", "Game Modes", mode.name], ["garage", "🏎️", "Garage", `${d.owned.length}/${CARS.length} cars`],
          ["challenges", "🏁", "Challenges", `${PART_SPOTS.length - d.parts.length} parts left`], ["achievements", "🏆", "Achievements", `${Object.keys(d.ach).length}/${ACHIEVEMENTS.length}`],
          ["crew", "👥", "Crew", inCrew ? `${net.players.length}/${MAX_CREW} online` : "Play together"], ["settings", "⚙️", "Settings", settings.quality],
        ] as [Page, string, string, string][]).map(([id, icon, name, sub]) => (
          <button key={id} onClick={() => go(id)} className={`group rounded-2xl border p-3 text-left transition hover:border-amber-300/60 hover:bg-white/10 ${id === "missions" ? "col-span-2 border-violet-400/40 bg-violet-500/10" : id === "career" ? "col-span-2 border-teal-300/40 bg-teal-500/10" : id === "race" ? "col-span-2 border-amber-400/40 bg-amber-500/10" : "border-white/10 bg-white/5"}`}>
            <span className="text-2xl">{icon}</span>
            <span className="mt-1 block font-display text-base font-bold italic">{name}</span>
            <span className="block text-xs text-white/50">{sub}</span>
          </button>
        ))}
      </div>
      <div className="mt-4 text-center">
        {confirm ? (
          <div className="rounded-xl border border-rose-400/40 bg-rose-500/10 p-3 text-sm">
            <p className="text-rose-100">Start a brand-new game? Your cars, cash, level and records will be erased.</p>
            <div className="mt-2 flex justify-center gap-2">
              <button onClick={() => { setConfirm(false); onNewGame(); }} className="rounded-lg bg-rose-500 px-4 py-1.5 font-display font-bold">Erase &amp; restart</button>
              <button onClick={() => setConfirm(false)} className="rounded-lg border border-white/20 px-4 py-1.5 font-display">Cancel</button>
            </div>
          </div>
        ) : (
          <button onClick={() => setConfirm(true)} className="text-xs font-semibold tracking-[0.25em] text-white/35 hover:text-rose-300">NEW GAME</button>
        )}
      </div>
    </>
  );

  const modes = (
    <>
      <Head title="Game Modes" sub={waiting ? "Set by the crew leader" : "Choose how you want to play"} />
      <div className={`mt-3 space-y-2 ${waiting ? "pointer-events-none opacity-50" : ""}`}>
        {MODES.map((m) => (
          <button key={m.id} onClick={() => set({ mode: m.id })}
            className={`flex w-full items-center gap-3 rounded-2xl border p-3 text-left transition ${settings.mode === m.id ? "border-amber-400 bg-amber-400/10" : "border-white/10 bg-white/5 hover:border-white/30"}`}>
            <span className="text-3xl">{m.icon}</span>
            <span><span className="block font-display text-lg font-bold italic">{m.name}</span><span className="block text-sm leading-snug text-white/60">{m.text}</span></span>
          </button>
        ))}
      </div>
      <Label>Police difficulty</Label>
      <Choice<Difficulty> disabled={waiting} value={settings.difficulty} options={[["rookie", "Rookie"], ["pro", "Pro"], ["legend", "Legend"]]} onPick={(difficulty) => set({ difficulty })} />
      <p className="mt-1 text-xs text-white/40">Police also get tougher as your level rises.</p>
      <button onClick={() => set({ policeRaces: !settings.policeRaces })} className={`mt-3 flex w-full items-center justify-between rounded-xl border px-3 py-2.5 text-left ${settings.policeRaces ? "border-rose-400/50 bg-rose-500/10" : "border-white/10 bg-white/5"}`}>
        <span><span className="block font-display text-sm font-bold">Police in street races</span><span className="text-xs text-white/50">Optional ambient pressure; scripted escapes always run.</span></span>
        <span className={`font-display text-sm font-bold ${settings.policeRaces ? "text-rose-300" : "text-white/45"}`}>{settings.policeRaces ? "ON" : "OFF"}</span>
      </button>
      <Label>Time of day</Label>
      <Choice<TimeOfDay> disabled={waiting} value={settings.timeOfDay} options={[["day", "☀️ Day"], ["golden", "🌇 Sunset"], ["night", "🌙 Night"], ["cycle", "🔄 Cycle"]]} onPick={(timeOfDay) => set({ timeOfDay })} />
      <Label>Weather</Label>
      <Choice<Weather> disabled={waiting} value={settings.weather} options={[["clear", "Clear"], ["rain", "🌧️ Storm"], ["fog", "🌫️ Fog"], ["dynamic", "🔄 Live"]]} onPick={(weather) => set({ weather })} />
      <Label>Traffic — {Math.round(settings.traffic * 100)}%</Label>
      <input type="range" min={0} max={1} step={0.1} value={settings.traffic} onChange={(e) => set({ traffic: Number(e.target.value) })} className="w-full accent-amber-400" />
    </>
  );

  const view_ = CARS.find((c) => c.id === view) ?? CARS[0];
  const owned = progress.owns(view_.id);
  const selected = settings.carId === view_.id;
  const viewLock = owned ? null : progress.carLockReason(view_.id);
  const look = owned ? settings : { ...settings, upgrades: { engine: 0, speed: 0, handling: 0, brakes: 0, nitro: 0 } };
  const stats: [string, number][] = [
    ["Top speed", (view_.topSpeed * (1 + look.upgrades.speed * 0.035)) / 90],
    ["Acceleration", (view_.accel * (1 + look.upgrades.engine * 0.06)) / 40],
    ["Handling", (view_.handling * (1 + look.upgrades.handling * 0.05)) / 1.6],
    ["Braking", (view_.brake * (1 + look.upgrades.brakes * 0.08)) / 1.5],
    ["Nitro", (view_.nitro + look.upgrades.nitro * 0.1) / 1.6],
  ];
  const pickCar = (id: CarId) => {
    setMsg("");
    setView(id);
    if (progress.owns(id)) {
      progress.select(id);
      onPreview(null);
    } else onPreview(id);
  };
  const garage = (
    <>
      <Head title="Garage" sub={`${money(d.cash)} available • level ${lp.level}`} />
      <Label>Vehicles</Label>
      <div className="grid grid-cols-2 gap-2">
        {CARS.map((c) => {
          const own = progress.owns(c.id), lockReason = own ? null : progress.carLockReason(c.id), lock = !!lockReason;
          return (
            <button key={c.id} onClick={() => pickCar(c.id)}
              className={`relative overflow-hidden rounded-2xl border p-3 text-left transition ${view === c.id ? "border-amber-400 bg-amber-400/10" : "border-white/10 bg-white/5 hover:border-white/30"} ${lock ? "opacity-60" : ""}`}>
              <span className="absolute -right-4 -top-4 h-14 w-14 rounded-full opacity-60 blur-xl" style={{ background: c.color }} />
              <p className="font-display text-base font-bold italic">{c.name}</p>
              <p className="text-xs text-white/55">{own ? (settings.carId === c.id ? "✓ Selected" : "Owned") : lock ? `🔒 ${lockReason}` : money(c.price)}</p>
            </button>
          );
        })}
      </div>
      <div className="mt-3 rounded-2xl bg-white/5 p-3">
        <p className="font-display text-lg font-bold italic">{view_.name}</p>
        <p className="mb-2 text-xs text-white/50">{view_.tagline}</p>
        <div className="space-y-2">{stats.map(([l, v]) => <div key={l} className="flex items-center gap-3"><span className="w-24 text-xs text-white/60">{l}</span><Bar v={v} /></div>)}</div>
        {!owned && (
          <button
            disabled={!!viewLock}
            onClick={() => { const err = progress.buyCar(view_.id); setMsg(err ?? `${view_.name} is yours!`); if (!err) onPreview(null); }}
            className="mt-3 w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 py-2.5 font-display text-lg font-bold italic text-slate-950 disabled:from-slate-600 disabled:to-slate-600 disabled:text-white/60"
          >
            {viewLock ? viewLock : `Buy for ${money(view_.price)}`}
          </button>
        )}
        {msg && <p className="mt-2 text-center text-sm text-amber-200">{msg}</p>}
      </div>
      {owned && selected && (
        <>
          <Label>Paint</Label>
          <div className="flex flex-wrap gap-2">
            {PAINTS.map((c) => (
              <button key={c} aria-label={`Paint ${c}`} onClick={() => set({ color: c })}
                className={`h-8 w-8 rounded-full border border-white/20 transition ${settings.color === c ? "scale-110 ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-900" : "hover:scale-110"}`} style={{ background: c }} />
            ))}
          </div>
          <Label>Wheels</Label>
          <div className="grid grid-cols-4 gap-1.5">
            {RIM_STYLES.map((n, i) => (
              <button key={n} onClick={() => set({ rim: i })} className={`rounded-lg py-2 font-display text-xs font-semibold ${settings.rim === i ? "bg-amber-400 text-slate-950" : "bg-white/8 hover:bg-white/15"}`}>{n}</button>
            ))}
          </div>
          <div className="mt-2 flex gap-2">
            {RIM_COLORS.map((c) => (
              <button key={c} aria-label={`Rim ${c}`} onClick={() => set({ rimColor: c })}
                className={`h-7 w-7 rounded-full border border-white/25 ${settings.rimColor === c ? "ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-900" : ""}`} style={{ background: c }} />
            ))}
          </div>
          <Label>Performance upgrades</Label>
          <div className="space-y-1.5">
            {UPGRADE_KEYS.map((k) => {
              const lvl = settings.upgrades[k], cost = progress.upgradeCost(settings.carId, k);
              return (
                <div key={k} className="flex items-center gap-3">
                  <span className="w-20 font-display text-sm font-semibold">{UPGRADE_LABEL[k]}</span>
                  <div className="flex flex-1 gap-1">{[0, 1, 2, 3].map((i) => <span key={i} className={`h-2 flex-1 -skew-x-12 rounded-sm ${i < lvl ? "bg-teal-300" : "bg-white/12"}`} />)}</div>
                  <button disabled={cost === null || d.cash < cost} onClick={() => setMsg(progress.buyUpgrade(settings.carId, k) ?? `${UPGRADE_LABEL[k]} upgraded`)}
                    className="w-24 rounded-lg bg-white/10 py-1.5 font-display text-xs font-bold text-amber-300 transition hover:bg-white/20 disabled:text-white/30 disabled:hover:bg-white/10">
                    {cost === null ? "MAXED" : money(cost)}
                  </button>
                </div>
              );
            })}
          </div>
        </>
      )}
    </>
  );

  const list = game.challenges();
  const medals = (tiers: readonly number[], v?: number) => (
    <span className="flex gap-1 text-sm">{[1, 2, 3].map((m) => <span key={m} className={medalFor(v, tiers) >= m ? "" : "opacity-25 grayscale"}>{MEDAL_ICON[m]}</span>)}</span>
  );
  const challenges = (
    <>
      <Head title="Challenges" sub="Beat your personal bests and earn medals" />
      {(["trap", "drift", "jump", "beacon"] as const).map((g) => (
        <div key={g}>
          <Label>{{ trap: "Speed traps", drift: "Drift zones", jump: "Long jump", beacon: "Timed beacons" }[g]}</Label>
          <div className="space-y-1.5">
            {list.filter((c) => c.group === g).map((c) => {
              const best = progress.best(c.record);
              return (
                <div key={c.id} className="flex items-center gap-2 rounded-xl bg-white/6 px-3 py-2">
                  <div className="min-w-0 flex-1">
                    <p className="truncate font-display text-sm font-bold">{c.name}</p>
                    <p className="text-xs text-white/50">{best !== undefined ? <>Best <b className="text-white">{best.toLocaleString()} {c.unit}</b> • {MEDAL_NAME[medalFor(best, c.tiers)]}</> : `${c.sub} • gold ${c.tiers[2].toLocaleString()} ${c.unit}`}</p>
                  </div>
                  {medals(c.tiers, best)}
                  <button disabled={waiting} onClick={() => onStart(c.spawn ? { spawn: c.spawn, mode: "freeroam" } : { mode: "checkpoint" })} className="rounded-lg bg-amber-400 px-3 py-1.5 font-display text-xs font-bold text-slate-950 disabled:opacity-40">PLAY</button>
                </div>
              );
            })}
          </div>
        </div>
      ))}
      <Label>Collectables &amp; exploration</Label>
      <div className="rounded-xl bg-white/6 p-3 text-sm">
        <div className="flex items-center gap-3"><span className="w-28 text-white/70">⚙️ Car parts</span><Bar v={d.parts.length / PART_SPOTS.length} /><b className="tabular-nums">{d.parts.length}/{PART_SPOTS.length}</b></div>
        <p className="mt-2 text-white/60">🪧 Billboards smashed <b className="text-white">{d.stats.billboards ?? 0}</b> • 🚧 Gates smashed <b className="text-white">{d.stats.gates ?? 0}</b></p>
        <p className="mt-2 text-xs font-semibold tracking-[0.2em] text-white/45">LANDMARKS</p>
        <div className="mt-1 flex flex-wrap gap-1.5">
          {game.discoveryList().map((x) => <span key={x.id} className={`rounded-full px-2.5 py-1 text-xs ${x.found ? "bg-emerald-400/20 text-emerald-200" : "bg-white/8 text-white/40"}`}>{x.found ? "✓ " : "? "}{x.found ? x.name : "Undiscovered"}</span>)}
        </div>
      </div>
    </>
  );

  const achievements = (
    <>
      <Head title="Achievements" sub={`${Object.keys(d.ach).length} of ${ACHIEVEMENTS.length} unlocked`} />
      <div className="mt-3 space-y-1.5">
        {ACHIEVEMENTS.map((a) => {
          const done = !!d.ach[a.id], cur = Math.min(a.target, d.stats[a.key] ?? 0);
          return (
            <div key={a.id} className={`flex items-center gap-3 rounded-xl border px-3 py-2.5 ${done ? "border-amber-300/50 bg-amber-300/10" : "border-white/8 bg-white/5"}`}>
              <span className={`text-2xl ${done ? "" : "grayscale opacity-50"}`}>{a.icon}</span>
              <div className="min-w-0 flex-1">
                <p className="font-display text-sm font-bold">{a.name}</p>
                <p className="text-xs text-white/55">{a.desc}</p>
                {!done && <div className="mt-1.5 flex items-center gap-2"><Bar v={cur / a.target} color="from-teal-300 to-cyan-400" /><span className="text-[10px] tabular-nums text-white/45">{Math.floor(cur)}/{a.target}</span></div>}
              </div>
              <span className={`text-xs font-bold ${done ? "text-amber-300" : "text-white/35"}`}>{done ? "✓" : `$${a.cash.toLocaleString()}`}</span>
            </div>
          );
        })}
      </div>
    </>
  );

  const settingsPage = (
    <>
      <Head title="Settings" />
      <Label>Driver name</Label>
      <input value={d.name} maxLength={14} onChange={(e) => progress.setName(e.target.value)} className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 font-display text-lg font-semibold outline-none focus:border-amber-300" />
      <Label>Graphics quality</Label>
      <Choice<Quality> value={settings.quality} options={[["low", "Performance"], ["medium", "Balanced"], ["high", "Ultra"]]} onPick={(quality) => set({ quality })} />
      <p className="mt-1 text-xs text-white/40">Resolution also adapts on its own to keep the game smooth.</p>
      <Label>Audio</Label>
      <Slider label="Master volume" value={settings.master} onChange={(master) => set({ master })} />
      <Slider label="Music" value={settings.music} onChange={(music) => set({ music })} />
      <Slider label="Effects" value={settings.sfx} onChange={(sfx) => set({ sfx })} />
      <Label>Camera</Label>
      <Slider label="Camera shake" value={settings.shake} onChange={(shake) => set({ shake })} max={1.5} />
      <Label>Controls</Label>
      <div className="grid grid-cols-[auto_1fr] gap-x-4 gap-y-1.5 text-sm">
        {[["W / ↑", "Accelerate"], ["S / ↓", "Brake / reverse"], ["A D / ← →", "Steer"], ["Space", "Handbrake / drift"], ["Shift", "Nitrous"], ["F", "Slow-mo (uses nitro)"], ["C", "Camera"], ["V", "Look back"], ["H", "Horn"], ["P", "Photo mode"], ["R", "Reset onto road"], ["1–4", "Crew quick calls"], ["Esc", "Pause"], ["M / B", "Mute / music"]].map(([k, v]) => (
          <div key={k} className="contents"><kbd className="justify-self-start rounded-md border border-white/15 bg-white/10 px-2 py-0.5 font-display text-xs">{k}</kbd><span className="text-white/75">{v}</span></div>
        ))}
      </div>
      <Label>Tips</Label>
      <ul className="list-disc space-y-1 pl-5 text-sm text-white/65">
        <li>Break line of sight and stay hidden — the Cedar Tunnel and the Marlow Car Park hide you from helicopters and distant patrols.</li>
        <li>Brake before junctions and use the handbrake for sharp turns at speed.</li>
        <li>Drive through the green Volt Auto canopy to repair, respray and cool off.</li>
        <li>Stop in a safehouse (green house on the map) during a search to shake the police three times faster.</li>
      </ul>
    </>
  );

  const missions = (
    <>
      <Head title="Missions" sub="Drive into a purple beacon in free roam, or start from here" />
      {inCrew && <p className="mt-2 rounded-lg bg-amber-400/10 px-3 py-2 text-xs text-amber-200">Missions are solo. Leave your crew to play them.</p>}
      {(Object.keys(DISTRICT_NAMES) as District[]).filter((k) => MISSIONS.some((m) => m.district === k)).map((k) => (
        <div key={k}>
          <Label>{DISTRICT_NAMES[k]}</Label>
          <div className="space-y-1.5">
            {MISSIONS.filter((m) => m.district === k).map((m) => {
              const open = isUnlocked(m, progress), complete = eventCompleted(m, progress), record = d.career.events[m.id];
              const best = m.kind === "drift" ? record?.bestScore || progress.best(`mission:${m.id}:score`) : record?.bestTime ?? progress.best(`mission:${m.id}`);
              const need = eventRequirementText(m, progress);
              return (
                <div key={m.id} className={`rounded-xl border px-3 py-2.5 ${m.kind === "rival" ? "border-rose-400/30 bg-rose-500/8" : "border-white/8 bg-white/5"} ${open ? "" : "opacity-55"}`}>
                  <div className="flex items-center gap-2">
                    <span className="text-xl">{open ? KIND_ICON[m.kind] : "🔒"}</span>
                    <div className="min-w-0 flex-1">
                      <p className="truncate font-display text-sm font-bold">{m.name}</p>
                      <p className="text-[11px] text-white/50">{KIND_LABEL[m.kind]} • {money(complete ? m.cash * 0.3 : m.cash)}{best != null && <span className="text-emerald-300"> • ✓ {m.kind === "drift" ? `${Math.round(best).toLocaleString()} pts` : `${best.toFixed(1)}s`}</span>}</p>
                    </div>
                    <button disabled={!open || inCrew} onClick={() => onStart({ mission: m.id })} className="rounded-lg bg-amber-400 px-3 py-1.5 font-display text-xs font-bold text-slate-950 disabled:bg-white/10 disabled:text-white/40">{open ? complete ? "REPLAY" : "START" : need}</button>
                  </div>
                  {open && <p className="mt-1 text-xs leading-snug text-white/60">{m.brief}</p>}
                </div>
              );
            })}
          </div>
        </div>
      ))}
    </>
  );

  const body = { home, career: <CareerPanel game={game} progress={progress} inCrew={inCrew} onStart={onStart} onGarage={() => go("garage")} onBack={() => go("home")} />, missions, modes, garage, challenges, achievements, crew: <><Head title="Crew" sub="Up to seven drivers, any device" /><CrewPanel net={net} name={d.name} settings={settings} /></>,
    race: <><Head title="Track Racing" sub="2–5 racers on closed circuits" /><RacePanel net={net} session={session} progress={progress} settings={settings} onChange={onChange} /></>, settings: settingsPage }[page];

  return (
    <div className="absolute inset-0 flex flex-col justify-end md:flex-row md:justify-start">
      <div className="pointer-events-none absolute inset-0 hidden bg-gradient-to-r from-black/55 via-transparent to-transparent md:block" />
      <div className="absolute right-3 top-3 z-20 flex items-center gap-2 sm:right-5 sm:top-4">
        {inCrew && <span className={`${chip} border-emerald-300/40 text-emerald-200`}>{net.room.kind === "race" ? "🏁 RACE" : "👥 CREW"} {net.code} • {net.players.length}/{net.room.max}</span>}
        <span className={`${chip} hidden sm:block`}>LV <b className="text-amber-300">{lp.level}</b></span>
        <span className={`${chip} hidden sm:block`}><b className="text-amber-300">{d.reputation.toLocaleString()} REP</b></span>
        <span className={`${chip} hidden sm:block`}><b className="text-emerald-300">{money(d.cash)}</b></span>
        <button onClick={onMute} aria-label="Sound" className="chip grid h-9 w-9 place-items-center rounded-full hover:bg-white/20">{muted ? "🔇" : "🔊"}</button>
        <button onClick={fullscreen} aria-label="Fullscreen" className="chip grid h-9 w-9 place-items-center rounded-full hover:bg-white/20">⛶</button>
      </div>
      <aside className="panel rise relative z-10 flex max-h-[72%] w-full flex-col rounded-t-3xl md:max-h-none md:w-[450px] md:rounded-none md:rounded-r-3xl">
        <header className="flex items-center gap-3 px-5 pb-3 pt-4 md:pt-6">
          <Logo size={50} />
          <div>
            <h1 className="font-display text-[27px] font-bold italic leading-none tracking-tight">FUGITIVE <span className="bg-gradient-to-r from-amber-300 to-rose-500 bg-clip-text text-transparent">COAST</span></h1>
            <p className="mt-1 text-[11px] font-medium tracking-[0.28em] text-white/55">OPEN-CITY CHASE • SOLO OR CREW</p>
          </div>
        </header>
        <div className="scroll min-h-0 flex-1 overflow-y-auto px-5 pb-5">{body}</div>
      </aside>
    </div>
  );
}
