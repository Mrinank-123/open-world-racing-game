import { useCallback, useEffect, useMemo, useState } from "react";
import type { Game } from "../game/engine";
import type { CrewMember, HudState, Input, Tone } from "../game/types";
import type { Guidance } from "../game/nav";
import { raceTime } from "../net/race";
import { Shield, fmtTime, money } from "./shared";

const TONES: Record<Tone, string> = { gold: "#ffcc33", red: "#ff4257", cyan: "#3ee7ff", green: "#4ef08a", white: "#ffffff" };
const MAX_KMH = 320;

// ------------------------------------------------------------------ speedometer
const CX = 170, CY = 140, TICKS = 64;
const STOPS: [number, number, number][] = [[62, 231, 255], [255, 176, 32], [255, 66, 87]];
function tickColor(f: number) {
  const t = Math.min(1, Math.max(0, f)) * 2;
  const i = Math.min(1, Math.floor(t));
  const k = t - i;
  const [a, b] = [STOPS[i], STOPS[i + 1]];
  return `rgb(${Math.round(a[0] + (b[0] - a[0]) * k)},${Math.round(a[1] + (b[1] - a[1]) * k)},${Math.round(a[2] + (b[2] - a[2]) * k)})`;
}
const GAUGE = Array.from({ length: TICKS + 1 }, (_, i) => {
  const f = i / TICKS;
  const a = ((150 + f * 240) * Math.PI) / 180;
  const major = i % 8 === 0;
  const r1 = major ? 100 : 106, r2 = 118;
  return {
    i, f, major, color: tickColor(f),
    x1: CX + Math.cos(a) * r1, y1: CY + Math.sin(a) * r1, x2: CX + Math.cos(a) * r2, y2: CY + Math.sin(a) * r2,
    label: i % 16 === 0 ? (i / 8) * 40 : null, lx: CX + Math.cos(a) * 86, ly: CY + Math.sin(a) * 86 + 4,
  };
});
const NITRO_PATH = (() => {
  const pt = (deg: number) => [CX + 80 * Math.cos((deg * Math.PI) / 180), CY + 80 * Math.sin((deg * Math.PI) / 180)];
  const [x1, y1] = pt(127), [x2, y2] = pt(53);
  return `M${x1.toFixed(1)} ${y1.toFixed(1)} A80 80 0 0 0 ${x2.toFixed(1)} ${y2.toFixed(1)}`;
})();

function Speedo({ hud }: { hud: HudState }) {
  const f = Math.min(1, hud.speed / MAX_KMH);
  const nitro = hud.nitroActive;
  const gear = hud.gear < 0 ? "R" : hud.speed < 2 ? "N" : String(hud.gear);
  return (
    <div className="relative h-[168px] w-[244px] sm:h-[232px] sm:w-[336px]">
      <svg viewBox="0 0 340 235" className="h-full w-full overflow-visible" aria-hidden>
        <defs>
          <radialGradient id="gbg" cx="50%" cy="60%" r="58%">
            <stop offset="0" stopColor="rgba(16,22,40,0.86)" />
            <stop offset="0.8" stopColor="rgba(7,10,20,0.62)" />
            <stop offset="1" stopColor="rgba(7,10,20,0)" />
          </radialGradient>
          <filter id="gglow" x="-30%" y="-30%" width="160%" height="160%">
            <feGaussianBlur stdDeviation="3.2" />
          </filter>
        </defs>
        <circle cx={CX} cy={CY} r="132" fill="url(#gbg)" />
        <circle cx={CX} cy={CY} r="94" fill="none" stroke="rgba(255,255,255,0.08)" strokeWidth="1.5" />
        {nitro && GAUGE.filter((t) => t.f <= f && t.major).map((t) => (
          <line key={`g${t.i}`} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} stroke={t.color} strokeWidth="7" strokeLinecap="round" filter="url(#gglow)" />
        ))}
        {GAUGE.map((t) => {
          const on = t.f <= f + 0.0001 && hud.speed > 0.5;
          return (
            <line
              key={t.i} x1={t.x1} y1={t.y1} x2={t.x2} y2={t.y2} strokeLinecap="round"
              strokeWidth={t.major ? 4 : 2.6} stroke={on ? t.color : t.f > 0.84 ? "rgba(255,66,87,0.26)" : "rgba(255,255,255,0.15)"}
            />
          );
        })}
        {GAUGE.filter((t) => t.label !== null).map((t) => (
          <text key={`l${t.i}`} x={t.lx} y={t.ly} textAnchor="middle" fontSize="11" fontWeight="700" fill="rgba(255,255,255,0.5)" fontFamily="Chakra Petch, sans-serif">{t.label}</text>
        ))}
        <path d={NITRO_PATH} pathLength={100} fill="none" stroke="rgba(255,255,255,0.12)" strokeWidth="8" strokeLinecap="round" />
        <path
          d={NITRO_PATH} pathLength={100} fill="none" strokeWidth="8" strokeLinecap="round"
          stroke={nitro ? "#ffffff" : "#3ee7ff"} strokeDasharray={`${Math.max(0.01, hud.nitro)} 100`}
          style={{ filter: nitro ? "drop-shadow(0 0 7px #3ee7ff)" : "none", transition: "stroke-dasharray 90ms linear" }}
        />
      </svg>
      <div className="pointer-events-none absolute inset-x-0 top-[31%] flex flex-col items-center">
        <span
          className={`font-display text-[58px] font-bold italic leading-none tabular-nums sm:text-[84px] ${nitro ? "text-cyan-200" : "text-white"}`}
          style={{ textShadow: nitro ? "0 0 26px rgba(62,231,255,.85)" : "0 4px 22px rgba(0,0,0,.55)" }}
        >
          {hud.speed}
        </span>
        <span className="-mt-0.5 text-[10px] font-semibold tracking-[0.5em] text-white/50 sm:text-xs">KM/H</span>
        <div className="mt-1.5 flex items-center gap-2">
          <span className="grid h-6 w-7 place-items-center rounded-md bg-white/12 font-display text-sm font-bold text-amber-300 sm:h-7 sm:w-8 sm:text-base">{gear}</span>
          <span className="h-1.5 w-14 overflow-hidden rounded-full bg-white/12 sm:w-20">
            <span className="block h-full rounded-full transition-[width] duration-75" style={{ width: `${hud.rpm * 100}%`, background: hud.rpm > 0.9 ? "#ff4257" : "#ffb020" }} />
          </span>
        </div>
      </div>
      <div className="pointer-events-none absolute inset-x-0 bottom-0 flex justify-center text-[9px] font-bold tracking-[0.35em] text-cyan-200/80 sm:text-[10px]">
        {nitro ? "NITRO ▸ BOOST" : `NITRO ${Math.round(hud.nitro)}%`}
      </div>
    </div>
  );
}

function SideCard({ label, children, align }: { label: string; children: React.ReactNode; align: "l" | "r" }) {
  return (
    <div className={`chip hidden w-[132px] rounded-2xl px-3 py-2.5 sm:block ${align === "r" ? "text-right" : ""}`}>
      <p className="text-[10px] font-bold tracking-[0.3em] text-white/45">{label}</p>
      {children}
    </div>
  );
}

function Hull({ hp }: { hp: number }) {
  const segs = 10;
  const color = hp > 55 ? "#4ef08a" : hp > 28 ? "#ffb020" : "#ff4257";
  return (
    <>
      <p className="font-display text-2xl font-bold tabular-nums leading-tight" style={{ color }}>{Math.ceil(hp)}<span className="text-sm text-white/50">%</span></p>
      <div className="mt-1.5 flex gap-[3px]">
        {Array.from({ length: segs }, (_, i) => (
          <span key={i} className="h-2.5 flex-1 -skew-x-[18deg] rounded-[2px]" style={{ background: hp > (i * 100) / segs + 2 ? color : "rgba(255,255,255,0.12)" }} />
        ))}
      </div>
    </>
  );
}

function Radar({ angle, dist }: { angle: number; dist: number }) {
  const near = dist < 30;
  const r = 7 + Math.min(1, dist / 140) * 20;
  return (
    <div className="relative h-[60px] w-[60px] shrink-0">
      <svg viewBox="0 0 60 60" className="h-full w-full" aria-hidden>
        <circle cx="30" cy="30" r="27" fill="rgba(7,10,20,0.6)" stroke={near ? "#ff4257" : "rgba(255,255,255,0.25)"} strokeWidth="2" className={near ? "throb" : ""} />
        <circle cx="30" cy="30" r="14" fill="none" stroke="rgba(255,255,255,0.12)" />
        <path d="M30 4 33 10 27 10Z" fill="rgba(255,255,255,0.55)" />
        <g transform={`rotate(${((-angle * 180) / Math.PI).toFixed(0)} 30 30)`}>
          <circle cx="30" cy={30 - r} r="4.4" fill={near ? "#ff4257" : "#4b8bff"} stroke="#fff" strokeWidth="1" />
        </g>
        <path d="M30 24 34 34 30 31.500 26 34Z" fill="#fff" />
      </svg>
      <span className="absolute inset-x-0 -bottom-1.5 text-center text-[9px] font-bold tabular-nums text-white/85">{dist} m</span>
    </div>
  );
}

function TurnIcon({ m }: { m: Guidance["maneuver"] }) {
  const path = {
    straight: "M24 40V9M14 19 24 9l10 10",
    left: "M33 40V24q0-7-7-7H11M19 9l-8 8 8 8",
    right: "M15 40V24q0-7 7-7h15M29 9l8 8-8 8",
    uturn: "M33 40V18a9 9 0 0 0-18 0v14M7 25l8 8 8-8",
    arrive: "M14 42V7M14 9h22l-6 7 6 7H14",
    return: "M24 40V9M14 19 24 9l10 10",
  }[m];
  return (
    <svg viewBox="0 0 48 48" className="h-10 w-10 shrink-0 sm:h-12 sm:w-12" aria-hidden>
      <path d={path} fill="none" stroke={m === "return" || m === "uturn" ? "#ffb020" : "#3ee7ff"} strokeWidth="5.5" strokeLinecap="round" strokeLinejoin="round" />
    </svg>
  );
}

const metres = (m: number) => (m >= 1000 ? `${(m / 1000).toFixed(1)} km` : `${m >= 100 ? Math.round(m / 10) * 10 : m} m`);

function GpsPanel({ nav }: { nav: Guidance }) {
  return (
    <div className="chip mt-2 w-[min(340px,92vw)] rounded-2xl px-3 py-2 text-left" style={{ borderColor: "rgba(62,231,255,0.45)" }}>
      <div className="flex items-center gap-3">
        <TurnIcon m={nav.maneuver} />
        <div className="min-w-0 flex-1">
          {nav.maneuver !== "uturn" && <p className="font-display text-xl font-bold tabular-nums leading-none text-cyan-200">{metres(nav.turnDist)}</p>}
          <p className="font-display text-sm font-bold leading-tight sm:text-base">{nav.text}</p>
          {nav.hint && <p className="text-xs font-semibold text-amber-300">{nav.hint}</p>}
        </div>
      </div>
      <div className="mt-1.5 flex justify-between gap-3 border-t border-white/10 pt-1 text-[11px] font-semibold text-white/65">
        <span className="truncate">📍 {nav.destination}</span>
        <span className="shrink-0 tabular-nums text-white">{metres(nav.remaining)} • ~{fmtTime(nav.eta)}</span>
      </div>
    </div>
  );
}

// ------------------------------------------------------------------ crew
function statusOf(m: CrewMember) {
  if (m.status === "arrest") return { text: "BUSTED", cls: "text-blue-300" };
  if (m.status === "wreck") return { text: "TOTALED", cls: "text-orange-300" };
  if (m.status === "over") return { text: "FINISHED", cls: "text-emerald-300" };
  if (m.status === "lobby") return { text: "IN GARAGE", cls: "text-white/45" };
  if (m.stars > 0) return { text: "★".repeat(m.stars), cls: "text-rose-400" };
  return { text: "CLEAN", cls: "text-emerald-300" };
}

function CrewStrip({ hud }: { hud: HudState }) {
  if (hud.crew.length < 2) return null;
  return (
    <>
      <div className="hidden max-w-[56vw] flex-wrap justify-center gap-1.5 lg:flex">
        {hud.crew.map((m) => {
          const s = statusOf(m);
          return (
            <div key={m.id} className={`chip rounded-xl border-l-[3px] px-2.5 py-1.5 ${hud.crew.length > 4 ? "min-w-[96px]" : "min-w-[116px]"}`} style={{ borderLeftColor: m.color }}>
              <p className="flex items-center gap-1 truncate font-display text-xs font-bold">
                {m.host && <span title="Crew leader">👑</span>}
                <span className="truncate">{m.name}</span>
                {m.me && <span className="text-[9px] font-semibold text-white/45">YOU</span>}
              </p>
              <p className="flex items-baseline justify-between gap-2 text-[11px] tabular-nums">
                <b>{m.score.toLocaleString()}</b>
                <span className={`font-bold ${s.cls}`}>{s.text}</span>
              </p>
              {!m.me && m.dist > 0 && <p className="text-[10px] text-white/40">{m.dist} m away</p>}
            </div>
          );
        })}
      </div>
      <p className="chip rounded-full px-3 py-1 font-display text-xs font-bold lg:hidden">
        👥 TEAM {hud.teamScore.toLocaleString()} • {hud.crew.length} drivers
      </p>
    </>
  );
}

// ------------------------------------------------------------------ touch
function TouchPad({ game }: { game: Game }) {
  const bind = (k: keyof Input) => ({
    onPointerDown: (e: React.PointerEvent) => {
      (e.target as HTMLElement).setPointerCapture(e.pointerId);
      game.touch = { ...game.touch, [k]: true };
    },
    onPointerUp: () => (game.touch = { ...game.touch, [k]: false }),
    onPointerCancel: () => (game.touch = { ...game.touch, [k]: false }),
    onContextMenu: (e: React.MouseEvent) => e.preventDefault(),
  });
  const btn = "chip pointer-events-auto flex h-[60px] w-[60px] touch-none items-center justify-center rounded-full font-display text-[11px] font-bold active:bg-white/30";
  return (
    <>
      <div className="absolute bottom-6 left-3 flex gap-3">
        <button className={`${btn} text-2xl`} {...bind("left")}>◀</button>
        <button className={`${btn} text-2xl`} {...bind("right")}>▶</button>
      </div>
      <div className="absolute bottom-5 right-3 grid grid-cols-2 gap-2.5">
        <button className={`${btn} border-cyan-300/60 text-cyan-200`} {...bind("nitro")}>NITRO</button>
        <button className={`${btn} border-amber-300/60 text-amber-200`} {...bind("handbrake")}>DRIFT</button>
        <button className={`${btn} border-rose-400/60 text-rose-200`} {...bind("brake")}>BRAKE</button>
        <button className={`${btn} border-emerald-300/60 text-emerald-200`} {...bind("throttle")}>GAS</button>
      </div>
    </>
  );
}

// ------------------------------------------------------------------ main HUD
export function Hud({ hud, game, onPause, onWorldMap }: { hud: HudState; game: Game; onPause: () => void; onWorldMap: () => void }) {
  const [touch] = useState(() => window.matchMedia("(pointer: coarse)").matches);
  const mapRef = useCallback((c: HTMLCanvasElement | null) => game.setMinimap(c), [game]);
  useEffect(() => () => game.setMinimap(null), [game]);
  const lines = useMemo(() => Math.min(1, Math.max(0, (hud.speed - 150) / 150)) * 0.55 + (hud.nitroActive ? 0.3 : 0), [hud.speed, hud.nitroActive]);

  const save = () => {
    const a = document.createElement("a");
    a.href = game.capture();
    a.download = "fugitive-coast.png";
    a.click();
  };

  if (hud.photo) {
    return (
      <div className="pointer-events-none absolute inset-x-0 bottom-5 flex flex-col items-center gap-2">
        <p className="chip rounded-full px-4 py-1.5 text-xs font-medium text-white/80">PHOTO MODE — A/D orbit • W/S zoom • Q/E height</p>
        <div className="pointer-events-auto flex gap-2">
          <button onClick={save} className="rounded-full bg-amber-400 px-5 py-2 font-display text-sm font-bold text-slate-950">📷 Save photo</button>
          <button onClick={() => game.togglePhoto()} className="chip rounded-full px-5 py-2 font-display text-sm font-bold">Exit (P)</button>
        </div>
      </div>
    );
  }

  if (hud.race) return <RaceView hud={hud} game={game} onPause={onPause} touch={touch} lines={lines} />;

  const chasing = hud.pursuit === "chase";
  const status = hud.pursuit === "chase" ? "IN PURSUIT"
    : hud.pursuit === "searching" ? "SEARCHING"
    : hud.pursuit === "cooldown" ? "HEAT COOLING"
    : hud.pursuit === "escape" ? "ESCAPED"
    : hud.stars ? "WANTED" : "CLEAN";
  const ending = hud.phase === "arrest" || hud.phase === "wreck";
  const icon = "chip pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full text-sm transition hover:bg-white/20";

  return (
    <div className="pointer-events-none absolute inset-0 font-sans">
      {lines > 0.02 && <div className="speedlines absolute inset-0" style={{ opacity: lines }} />}
      {hud.pursuit === "chase" && hud.stars >= 2 && (
        <div className="pursuit-vignette absolute inset-0" style={{ boxShadow: "inset 0 0 150px rgba(255,30,45,0.24)" }} />
      )}
      {hud.slowmo && <div className="absolute inset-0" style={{ boxShadow: "inset 0 0 130px rgba(60,220,255,0.3)" }} />}
      {(hud.slowmo || ending || hud.phase === "countdown") && (
        <>
          <div className="absolute inset-x-0 top-0 h-[6vh] bg-black/90" />
          <div className="absolute inset-x-0 bottom-0 h-[6vh] bg-black/90" />
        </>
      )}

      {!ending && !(hud.phase === "countdown" && hud.mission) && (
        <>
          {/* heat, police radar, level */}
          <div className="chip absolute left-3 top-3 w-[214px] rounded-2xl p-2.5 sm:left-5 sm:top-5 sm:w-[288px] sm:p-3">
            <div className="flex items-center justify-between">
              <div className="flex gap-0.5">
                {[0, 1, 2, 3, 4].map((i) => <Shield key={i} index={i} on={hud.stars > i} flash={chasing} />)}
              </div>
              {hud.stars > 0 && <span className="text-xs font-semibold text-white/65">{hud.cops} {hud.cops === 1 ? "unit" : "units"}{hud.heli ? " + 🚁" : ""}</span>}
            </div>
            <div className="mt-1.5 flex items-center gap-3">
              <div className="min-w-0 flex-1">
                <p className={`font-display text-sm font-bold italic tracking-wider sm:text-lg ${hud.pursuit === "escape" ? "text-emerald-300" : hud.hidden ? "text-cyan-300" : chasing ? "text-rose-400" : hud.pursuit === "searching" || hud.pursuit === "cooldown" ? "text-cyan-300" : hud.grace > 0 && !hud.stars ? "text-emerald-300" : "text-white/75"}`}>
                  {hud.hidden ? "HIDDEN" : hud.grace > 0 && !hud.stars ? `COOLDOWN ${Math.floor(hud.grace / 60)}:${String(hud.grace % 60).padStart(2, "0")}` : status}
                </p>
                <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/50" title={`Heat ${Math.round(hud.heat)}%`}>
                  <div className="h-full bg-gradient-to-r from-amber-300 to-rose-600" style={{ width: `${hud.heat}%` }} />
                </div>
                {(hud.pursuit === "searching" || hud.pursuit === "cooldown" || hud.pursuit === "escape") && (
                  <div className="mt-1 h-1 overflow-hidden rounded-full bg-black/50">
                    <div className={`h-full ${hud.pursuit === "escape" ? "bg-emerald-300" : "bg-cyan-300"}`} style={{ width: `${(hud.pursuit === "escape" ? 1 : hud.pursuitProgress) * 100}%` }} />
                  </div>
                )}
                {hud.pursuit === "searching" && <p className="mt-1 text-[10px] font-bold tracking-[0.16em] text-cyan-200">SEARCHING LAST KNOWN POSITION</p>}
                {hud.pursuit === "cooldown" && <p className="mt-1 text-[10px] font-bold tracking-[0.16em] text-cyan-200">ESCAPE PROGRESS — STAY OUT OF SIGHT</p>}
                {hud.pursuit === "escape" && <p className="mt-1 text-[10px] font-bold tracking-[0.16em] text-emerald-300">ESCAPE CONFIRMED — BOUNTY BANKED</p>}
                {hud.bounty > 0 && <p className="mt-1.5 font-display text-sm font-bold tabular-nums text-amber-300">BOUNTY {money(hud.bounty)}</p>}
              </div>
              {hud.copDist >= 0 && <Radar angle={hud.copAngle} dist={hud.copDist} />}
            </div>
            <div className="mt-2 flex items-center gap-2">
              <span className="grid h-6 w-6 place-items-center rounded-md bg-gradient-to-br from-amber-300 to-rose-500 font-display text-xs font-bold text-slate-950">{hud.level}</span>
              <div className="h-1.5 flex-1 overflow-hidden rounded-full bg-black/50"><div className="h-full bg-gradient-to-r from-teal-300 to-cyan-400" style={{ width: `${hud.xpFrac * 100}%` }} /></div>
              <span className="font-display text-xs font-bold tabular-nums text-emerald-300">{money(hud.wallet)}</span>
            </div>
            <div className="mt-2 hidden gap-1.5 text-xs font-semibold text-white/80 sm:flex">
              <span className="rounded-md bg-white/8 px-2 py-0.5">💥 {hud.takedowns}</span>
              <span className="rounded-md bg-white/8 px-2 py-0.5">⚡ {hud.nearMisses}</span>
              <span className="rounded-md bg-white/8 px-2 py-0.5">🚧 {hud.smashed}</span>
              <span className="rounded-md bg-white/8 px-2 py-0.5">⚙️ {hud.partsFound}</span>
              <span className="rounded-md bg-white/8 px-2 py-0.5">⏱ {fmtTime(hud.time)}</span>
            </div>
          </div>

          {/* crew + checkpoint timer */}
          <div className={`absolute left-1/2 flex -translate-x-1/2 flex-col items-center gap-2 lg:top-5 ${hud.nav || hud.mission ? "top-[196px] sm:top-[250px]" : "top-3 sm:top-5"}`}>
            <CrewStrip hud={hud} />
            {hud.mission && (
              <div className="chip w-[min(300px,80vw)] rounded-2xl px-4 py-1.5 text-center" style={{ borderColor: hud.mission.danger ? "#ff4257" : "rgba(255,190,60,0.55)" }}>
                <p className="truncate text-[10px] font-bold tracking-[0.3em] text-amber-300">{hud.mission.icon} {hud.mission.title}</p>
                <p className={`font-display text-3xl font-bold italic tabular-nums leading-tight ${hud.mission.danger ? "text-rose-400" : ""}`}>{hud.mission.value}</p>
                <p className="text-xs font-semibold text-white/75">{hud.mission.line}</p>
                {hud.mission.bar !== null && <div className="mt-1 h-1.5 overflow-hidden rounded-full bg-black/50"><div className={`h-full ${hud.mission.danger ? "bg-rose-500" : "bg-amber-300"}`} style={{ width: `${Math.max(0, Math.min(1, hud.mission.bar)) * 100}%` }} /></div>}
              </div>
            )}
            {hud.nav && !hud.checkpoint && <GpsPanel nav={hud.nav} />}
            {hud.activity && !hud.nav && !hud.mission && (
              <div className="chip rounded-xl px-5 py-1.5 text-center">
                <p className="text-[10px] font-bold tracking-[0.3em] text-amber-300">{hud.activity.title}</p>
                <p className="font-display text-2xl font-bold tabular-nums leading-tight">{hud.activity.value}</p>
                <p className="text-[10px] font-semibold tracking-wider text-white/55">{hud.activity.sub}</p>
              </div>
            )}
            {hud.checkpoint && (
              <div className="text-center">
                <p className={`font-display text-3xl font-bold italic tabular-nums sm:text-5xl ${hud.checkpoint.timeLeft < 10 ? "throb text-rose-400" : "text-white"}`} style={{ textShadow: "0 3px 18px rgba(0,0,0,.6)" }}>
                  {Math.max(0, hud.checkpoint.timeLeft).toFixed(1)}
                </p>
                <p className="chip mt-1 rounded-full px-3 py-0.5 text-xs font-semibold text-cyan-200">
                  BEACON {hud.checkpoint.index + 1}/{hud.checkpoint.total}
                </p>
                {hud.nav && <GpsPanel nav={hud.nav} />}
              </div>
            )}
          </div>

          {/* map */}
          <div className="absolute right-3 top-3 flex flex-col items-end sm:right-5 sm:top-5">
            <canvas ref={mapRef} width={300} height={300} className="h-[116px] w-[116px] rounded-full border-[3px] border-white/25 shadow-2xl ring-4 ring-black/25 sm:h-[190px] sm:w-[190px]" />
            <p className="chip mt-2 rounded-full px-3 py-1 font-display text-xs font-semibold tracking-wide">{hud.highway && <span className="mr-1.5 rounded bg-amber-400 px-1.5 text-[10px] font-bold text-slate-950">HIGHWAY</span>}{hud.street}</p>
            <p className="mt-1 hidden text-[10px] font-bold uppercase tracking-[0.3em] text-white/70 sm:block" style={{ textShadow: "0 1px 6px #000" }}>{hud.district}</p>
            {hud.worldMapAvailable && <div className="chip mt-1 hidden w-[190px] rounded-full px-3 py-1 sm:block" title={`City life ${Math.round(hud.districtActivity * 100)}%`}>
              <div className="flex items-center gap-2 text-[9px] font-bold tracking-[0.18em] text-white/55"><span>CITY LIFE</span><span className="ml-auto">{Math.round(hud.districtActivity * 100)}%</span></div>
              <div className="mt-1 h-1 overflow-hidden rounded-full bg-black/50"><div className="h-full bg-gradient-to-r from-cyan-300 to-emerald-300" style={{ width: `${hud.districtActivity * 100}%` }} /></div>
            </div>}
            <div className="pointer-events-auto mt-2 flex gap-1.5">
              {hud.worldMapAvailable && <button aria-label="World map" title="World map" className={icon} onClick={onWorldMap}>🗺</button>}
              <button aria-label="Pause" className={icon} onClick={onPause}>⏸</button>
              <button aria-label="Camera" className={icon} onClick={() => game.cycleCamera()}>🎥</button>
              <button aria-label="Photo mode" className={`${icon} hidden sm:flex`} onClick={() => game.togglePhoto()}>📷</button>
              <button aria-label="Sound" className={icon} onClick={() => game.toggleMute()}>{hud.muted ? "🔇" : "🔊"}</button>
            </div>
          </div>

          {/* callouts */}
          <div className="absolute bottom-3 left-3 w-[250px] sm:bottom-6 sm:left-5 sm:w-[340px]">
            {hud.crew.length > 1 && <p className="chip mb-2 hidden rounded-lg px-2.5 py-1 text-[11px] text-white/60 sm:inline-block">Quick calls: <b className="text-white/85">1</b> cops on me • <b className="text-white/85">2</b> roadblock • <b className="text-white/85">3</b> nice • <b className="text-white/85">4</b> follow</p>}
            {hud.radio && (
              <div key={hud.radio.id} className="rise chip flex items-center gap-3 rounded-2xl px-3.5 py-2">
                <span className="flex gap-1"><i className="flash-a h-2 w-2 rounded-full bg-rose-500" /><i className="flash-b h-2 w-2 rounded-full bg-blue-500" /></span>
                <p className="text-[13px] leading-snug"><b className="mr-1.5 font-display text-blue-300">{hud.radio.who}</b>{hud.radio.text}</p>
              </div>
            )}
          </div>

          {/* bottom-centre cockpit */}
          <div className="absolute inset-x-0 bottom-1 flex items-end justify-center gap-3 sm:bottom-3">
            <div className="mb-8 flex flex-col gap-2">
              <SideCard label="HULL" align="l"><Hull hp={hud.health} /></SideCard>
              {hud.tiresBlown && <p className="throb hidden text-center font-display text-xs font-bold text-orange-300 sm:block">⚠ TYRES SHREDDED</p>}
            </div>
            <div className="relative">
              {hud.drifting && (
                <p className="absolute -top-8 left-1/2 -translate-x-1/2 whitespace-nowrap font-display text-xl font-bold italic text-cyan-300" style={{ textShadow: "0 0 18px rgba(62,231,255,.7)" }}>
                  DRIFT +{hud.drift}
                </p>
              )}
              <Speedo hud={hud} />
              <div className="mx-auto -mt-1 w-40 sm:hidden"><Hull hp={hud.health} /></div>
            </div>
            <div className="mb-8 flex flex-col gap-2">
              <SideCard label="SCORE" align="r">
                <p className="font-display text-xl font-bold tabular-nums leading-tight">{hud.score.toLocaleString()}</p>
                <p className="font-display text-sm font-semibold tabular-nums text-emerald-300">{money(hud.cash)}</p>
              </SideCard>
              {hud.combo >= 2 && (
                <p className="text-center font-display text-lg font-bold italic text-amber-300" style={{ textShadow: "0 0 16px rgba(255,180,40,.7)" }}>
                  COMBO ×{hud.comboMult.toFixed(2).replace(/\.?0+$/, "")}
                </p>
              )}
            </div>
          </div>
        </>
      )}

      {hud.prompt && !ending && (
        <div className="absolute inset-x-0 top-[54%] flex justify-center px-4">
          <button onClick={() => game.onMission?.(hud.prompt!.id)} className="rise chip pointer-events-auto max-w-sm rounded-2xl px-5 py-3 text-center" style={{ borderColor: "#b06bff" }}>
            <p className="text-[10px] font-bold tracking-[0.3em] text-violet-300">{hud.prompt.icon} {hud.prompt.kind.toUpperCase()}</p>
            <p className="font-display text-xl font-bold italic">{hud.prompt.name}</p>
            <p className="text-xs text-white/70">{hud.prompt.brief}</p>
            <p className="mt-1.5 font-display text-sm font-bold text-amber-300">PRESS ENTER OR TAP TO START</p>
          </button>
        </div>
      )}

      {hud.worldMapAvailable && hud.worldPrompt && !hud.prompt && !ending && (
        <div className="absolute inset-x-0 top-[54%] flex justify-center px-4">
          <button onClick={() => game.startWorldEvent(hud.worldPrompt!.id)} className="rise chip pointer-events-auto max-w-md rounded-2xl px-5 py-3 text-center" style={{ borderColor: "#35d4ff" }}>
            <p className="text-[10px] font-bold tracking-[0.3em] text-cyan-200">{hud.worldPrompt.icon} {hud.worldPrompt.kind.toUpperCase()} • {hud.worldPrompt.difficulty}★</p>
            <p className="font-display text-xl font-bold italic">{hud.worldPrompt.name}</p>
            <p className="text-xs text-white/70">{hud.worldPrompt.brief}</p>
            <p className="mt-1.5 font-display text-sm font-bold text-amber-300">{money(Math.round(hud.worldPrompt.reward * hud.worldPrompt.rewardFactor))} • {hud.worldPrompt.rewardFactor < 1 ? `${hud.worldPrompt.rewardFactor === 0 ? "PRACTICE REPLAY" : `${Math.round(hud.worldPrompt.rewardFactor * 100)}% REPLAY REWARD`} • ` : ""}PRESS ENTER OR TAP TO START</p>
          </button>
        </div>
      )}

      {/* popups */}
      <div className={`absolute inset-x-0 flex flex-col items-center gap-2 px-4 text-center ${hud.nav || hud.mission ? "top-[37%]" : "top-[21%]"}`}>
        {hud.popups.map((p) => (
          <div key={p.id} className="pop">
            <p className={`font-display font-bold italic leading-none ${p.big ? "text-3xl sm:text-5xl" : "text-xl sm:text-2xl"}`} style={{ color: TONES[p.tone], textShadow: `0 3px 0 rgba(0,0,0,.45), 0 0 26px ${TONES[p.tone]}88` }}>
              {p.title}
            </p>
            {p.sub && <p className="mt-1 text-xs font-semibold uppercase tracking-[0.25em] text-white" style={{ textShadow: "0 1px 6px #000" }}>{p.sub}</p>}
          </div>
        ))}
      </div>

      {hud.phase === "countdown" && hud.mission && (
        <div className="rise absolute inset-x-0 bottom-[9vh] flex justify-center px-4">
          <div className="chip max-w-md rounded-2xl px-6 py-3 text-center" style={{ borderColor: "rgba(255,190,60,0.6)" }}>
            <p className="text-[10px] font-bold uppercase tracking-[0.4em] text-amber-300">{hud.mission.icon} {hud.mission.kind} • {hud.district}</p>
            <p className="font-display text-2xl font-bold italic sm:text-3xl">{hud.mission.title}</p>
            <p className="text-sm text-white/75">{hud.mission.brief}</p>
          </div>
        </div>
      )}

      {hud.countdown !== 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span key={hud.countdown} className={`count font-display text-[110px] font-bold italic sm:text-[180px] ${hud.countdown < 0 ? "text-amber-300" : "text-white"}`} style={{ textShadow: "0 6px 40px rgba(0,0,0,.55)" }}>
            {hud.countdown < 0 ? "GO!" : hud.countdown}
          </span>
        </div>
      )}

      {hud.busted > 0.04 && !ending && (
        <div className="absolute inset-x-0 top-[52%] flex flex-col items-center">
          <p className="throb font-display text-2xl font-bold italic text-rose-400" style={{ textShadow: "0 0 24px rgba(255,66,87,.8)" }}>KEEP MOVING!</p>
          <div className="mt-2 h-3 w-64 overflow-hidden rounded-full border border-white/20 bg-black/60">
            <div className="h-full bg-gradient-to-r from-rose-500 to-blue-500" style={{ width: `${hud.busted * 100}%` }} />
          </div>
        </div>
      )}

      {touch && !ending && <TouchPad game={game} />}
    </div>
  );
}

// ------------------------------------------------------------------ track racing HUD
function RaceView({ hud, game, onPause, touch, lines }: { hud: HudState; game: Game; onPause: () => void; touch: boolean; lines: number }) {
  const r = hud.race!;
  const icon = "chip pointer-events-auto flex h-9 w-9 items-center justify-center rounded-full text-sm transition hover:bg-white/20";
  const ordinal = ["st", "nd", "rd"][r.pos - 1] ?? "th";
  return (
    <div className="pointer-events-none absolute inset-0 font-sans">
      {lines > 0.02 && <div className="speedlines absolute inset-0" style={{ opacity: lines }} />}
      {hud.phase === "countdown" && (
        <>
          <div className="absolute inset-x-0 top-0 h-[6vh] bg-black/90" />
          <div className="absolute inset-x-0 bottom-0 h-[6vh] bg-black/90" />
        </>
      )}

      {/* live leaderboard */}
      <div className="chip absolute left-3 top-3 w-[178px] rounded-2xl p-2 sm:left-5 sm:top-5 sm:w-[236px] sm:p-2.5">
        <p className="mb-1 truncate text-[10px] font-bold tracking-[0.3em] text-amber-300">{r.track.toUpperCase()}</p>
        {r.board.map((b, i) => (
          <div key={b.id} className={`flex items-center gap-2 rounded-lg px-1.5 py-1 text-xs ${b.me ? "bg-white/15" : ""}`}>
            <span className="w-3.5 font-display text-sm font-bold">{i + 1}</span>
            <span className="h-2.5 w-2.5 shrink-0 rounded-full" style={{ background: b.color }} />
            <span className="min-w-0 flex-1 truncate font-display font-bold">{b.name}</span>
            <span className={`shrink-0 tabular-nums ${b.status === "finished" ? "text-emerald-300" : b.status === "racing" ? "text-white/65" : "text-rose-300"}`}>{b.gap}</span>
          </div>
        ))}
        <div className="mt-1 flex flex-wrap gap-x-2 gap-y-1 border-t border-white/10 pt-1 text-[9px] font-bold uppercase tracking-wider text-white/50">
          <span>{r.difficulty ?? "normal"} AI</span>
          <span className={r.assist ? "text-teal-300" : ""}>assist {r.assist ? `${r.assist > 0 ? "+" : ""}${Math.round(r.assist * 100)}%` : "off"}</span>
          {r.battle && <span className="text-rose-300">battle</span>}
          {!!r.overtakes && <span className="text-amber-300">+{r.overtakes} passes</span>}
        </div>
      </div>

      {/* position, lap, clock */}
      <div className="absolute left-1/2 top-3 flex -translate-x-1/2 flex-col items-center gap-2 sm:top-5">
        <div className="chip flex items-center gap-4 rounded-2xl px-4 py-1.5 sm:gap-6 sm:px-6">
          <div className="text-center">
            <p className="font-display text-4xl font-bold italic leading-none sm:text-5xl">{r.pos}<span className="text-base text-amber-300 sm:text-xl">{ordinal}</span></p>
            <p className="text-[10px] font-bold tracking-[0.25em] text-white/50">OF {r.of}</p>
          </div>
          <div className="text-center">
            <p className="font-display text-2xl font-bold leading-none sm:text-3xl">{r.lap}<span className="text-base text-white/50">/{r.laps}</span></p>
            <p className="text-[10px] font-bold tracking-[0.25em] text-white/50">LAP</p>
          </div>
          <div className="text-center">
            <p className="font-display text-2xl font-bold tabular-nums leading-none sm:text-3xl">{raceTime(r.time)}</p>
            <p className="text-[10px] font-bold tracking-[0.25em] text-white/50">BEST {r.best ? raceTime(r.best) : "—"}</p>
          </div>
        </div>
        {r.ends > 0 && <p className="throb chip rounded-full px-4 py-1 font-display text-sm font-bold text-amber-300">WINNER IS HOME — {r.ends}s TO FINISH</p>}
        {r.startNote && <p className="chip rounded-full px-4 py-1 font-display text-xs font-bold text-amber-200">{r.startNote}</p>}
      </div>

      {/* circuit map */}
      <div className="absolute right-3 top-3 flex flex-col items-end sm:right-5 sm:top-5">
        <svg viewBox={`-8 -8 ${r.mapW + 16} ${r.mapH + 16}`} className="chip h-[112px] w-[112px] rounded-2xl p-1 sm:h-[176px] sm:w-[176px]" aria-hidden>
          <path d={r.map} fill="none" stroke="rgba(255,255,255,0.22)" strokeWidth="8" strokeLinejoin="round" />
          <path d={r.map} fill="none" stroke="#fff" strokeWidth="2" strokeLinejoin="round" />
          <circle cx={r.gate[0]} cy={r.gate[1]} r="4" fill="none" stroke="#41ff7a" strokeWidth="1.8" />
          {r.dots.map((d, i) => <circle key={i} cx={d.x} cy={d.y} r={d.me ? 4.6 : 3.6} fill={d.color} stroke={d.me ? "#fff" : "#0b0f18"} strokeWidth={d.me ? 1.8 : 1} />)}
        </svg>
        <div className="pointer-events-auto mt-2 flex gap-1.5">
          <button aria-label="Pause" className={icon} onClick={onPause}>⏸</button>
          <button aria-label="Camera" className={icon} onClick={() => game.cycleCamera()}>🎥</button>
          <button aria-label="Sound" className={icon} onClick={() => game.toggleMute()}>{hud.muted ? "🔇" : "🔊"}</button>
        </div>
      </div>

      {(r.wrongWay || r.offTrack) && hud.phase === "playing" && (
        <div className="absolute inset-x-0 top-[30%] flex flex-col items-center">
          <p className="throb rounded-xl bg-rose-600/90 px-6 py-2 font-display text-2xl font-bold italic sm:text-4xl">{r.wrongWay ? "⟲ WRONG WAY" : "OFF TRACK"}</p>
          <p className="chip mt-2 rounded-full px-3 py-1 text-xs font-semibold">Press R to return to the circuit</p>
        </div>
      )}

      {/* cockpit */}
      <div className="absolute inset-x-0 bottom-1 flex items-end justify-center gap-3 sm:bottom-3">
        <div className="mb-8"><SideCard label="HULL" align="l"><Hull hp={hud.health} /></SideCard></div>
        <div className="relative">
          <Speedo hud={hud} />
          <div className="mx-auto -mt-1 w-40 sm:hidden"><Hull hp={hud.health} /></div>
        </div>
        <div className="mb-8">
          <SideCard label="LAST LAP" align="r">
            <p className="font-display text-xl font-bold tabular-nums leading-tight">{r.last ? raceTime(r.last) : "—"}</p>
            <p className="font-display text-xs font-semibold tabular-nums text-fuchsia-300">BEST {r.best ? raceTime(r.best) : "—"}</p>
          </SideCard>
        </div>
      </div>

      <div className="absolute inset-x-0 top-[40%] flex flex-col items-center gap-2 px-4 text-center">
        {hud.popups.map((p) => (
          <div key={p.id} className="pop">
            <p className={`font-display font-bold italic leading-none ${p.big ? "text-3xl sm:text-5xl" : "text-xl sm:text-2xl"}`} style={{ color: TONES[p.tone], textShadow: `0 3px 0 rgba(0,0,0,.45), 0 0 26px ${TONES[p.tone]}88` }}>{p.title}</p>
            {p.sub && <p className="mt-1 text-xs font-semibold uppercase tracking-[0.25em] text-white" style={{ textShadow: "0 1px 6px #000" }}>{p.sub}</p>}
          </div>
        ))}
      </div>

      {hud.countdown !== 0 && (
        <div className="absolute inset-0 flex items-center justify-center">
          <span key={hud.countdown} className={`count font-display text-[110px] font-bold italic sm:text-[180px] ${hud.countdown < 0 ? "text-emerald-300" : "text-white"}`} style={{ textShadow: "0 6px 40px rgba(0,0,0,.55)" }}>
            {hud.countdown < 0 ? "GO!" : hud.countdown}
          </span>
        </div>
      )}
      {touch && <TouchPad game={game} />}
    </div>
  );
}
