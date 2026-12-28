import { useState, useSyncExternalStore } from "react";
import { CARS } from "../game/vehicles";
import type { Progress } from "../game/progress";
import { TRACK_DEFS, getTracks } from "../game/tracks";
import type { RunStats, Settings } from "../game/types";
import { MAX_RACERS, SLOT_COLORS, type Net } from "../net/net";
import { raceTime, type RaceSession, type Standing } from "../net/race";
import { money } from "./shared";
import { PAINTS, appearanceFromSettings, withAppearance } from "../game/garage";

const Label = ({ children }: { children: React.ReactNode }) => (
  <p className="mb-2 mt-5 font-display text-[11px] font-semibold uppercase tracking-[0.28em] text-teal-300/90">{children}</p>
);

function Board({ rows, myId, compact }: { rows: Standing[]; myId: string; compact?: boolean }) {
  const fastest = Math.min(...rows.filter((r) => r.best > 0).map((r) => r.best));
  return (
    <div className="space-y-1">
      {rows.map((r, i) => (
        <div key={r.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm ${i === 0 && r.status === "finished" ? "bg-amber-300/15 ring-1 ring-amber-300/50" : r.id === myId ? "bg-white/12" : "bg-black/25"}`} style={{ borderLeft: `3px solid ${SLOT_COLORS[r.slot % SLOT_COLORS.length]}` }}>
          <span className="w-5 font-display text-base font-bold">{r.status === "finished" ? i + 1 : "–"}</span>
          <span className="min-w-0 flex-1 truncate font-display font-bold">
            {i === 0 && r.status === "finished" && "🏆 "}{r.name}{r.id === myId && <span className="ml-1 text-[10px] text-white/45">YOU</span>}
          </span>
          {!compact && r.best > 0 && <span className={`text-xs tabular-nums ${r.best === fastest ? "font-bold text-fuchsia-300" : "text-white/50"}`}>{r.best === fastest ? "⚡ " : ""}{raceTime(r.best)}</span>}
          <span className="w-20 text-right font-display font-bold tabular-nums">
            {r.status === "finished" ? raceTime(r.fin) : r.status === "racing" ? <span className="text-xs font-semibold text-white/60">lap {r.lap + 1}</span> : <span className="text-xs text-rose-300">{r.status === "left" ? "LEFT" : "DNF"}</span>}
          </span>
        </div>
      ))}
    </div>
  );
}

interface PanelProps { net: Net; session: RaceSession; progress: Progress; settings: Settings; onChange: (s: Settings) => void }

export function RacePanel({ net, session, progress, settings, onChange }: PanelProps) {
  useSyncExternalStore(net.subscribe, net.getVersion);
  useSyncExternalStore(session.subscribe, session.getVersion);
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  const [code, setCode] = useState("");
  const [copied, setCopied] = useState(false);
  const [msg, setMsg] = useState("");
  const name = progress.data.name;
  const profile = { name: name.trim() || "Driver", carId: settings.carId, color: settings.color, appearance: appearanceFromSettings(settings) };
  const copy = async () => {
    const link = `${window.location.origin}${window.location.pathname}#join=${net.code}`;
    try {
      await navigator.clipboard.writeText(link);
      setCopied(true);
      window.setTimeout(() => setCopied(false), 1600);
    } catch {
      window.prompt("Copy this invite link:", link);
    }
  };

  if (net.status === "connecting") {
    return (
      <div className="mt-10 flex flex-col items-center gap-3 text-center">
        <span className="spinner h-9 w-9 rounded-full border-[3px] border-white/15 border-t-amber-300" />
        <p className="font-display text-lg font-bold">Connecting to the lobby…</p>
        <button onClick={() => net.leave()} className="text-sm text-white/55 underline">Cancel</button>
      </div>
    );
  }

  // ---------------------------------------------------------------- not in a room yet
  if (net.status !== "online") {
    return (
      <>
        <p className="mt-3 text-sm leading-relaxed text-white/65">Race 2–{MAX_RACERS} drivers wheel-to-wheel on four closed circuits. Create a private lobby and share the code, or join a friend's.</p>
        <div className="mt-3 grid grid-cols-2 gap-2">
          {TRACK_DEFS.map((t) => (
            <div key={t.id} className="rounded-xl bg-white/5 px-3 py-2">
              <p className="font-display text-sm font-bold">{t.icon} {t.name}</p>
              <p className="text-[11px] text-white/45">{(getTracks().get(t.id)!.len / 1000).toFixed(2)} km</p>
            </div>
          ))}
        </div>
        <Label>Driver name</Label>
        <input value={name} maxLength={14} onChange={(e) => progress.setName(e.target.value)} className="w-full rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 font-display text-lg font-semibold outline-none focus:border-amber-300" />
        {net.status === "error" && <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{net.error}</p>}
        <button onClick={() => { session.reset(); void net.host(profile, "race"); }} className="mt-4 w-full rounded-xl bg-gradient-to-r from-amber-300 to-orange-500 py-3 font-display text-lg font-bold text-slate-950 hover:brightness-110">＋ Create private lobby</button>
        <div className="my-4 flex items-center gap-3 text-xs font-semibold tracking-[0.3em] text-white/35"><span className="h-px flex-1 bg-white/12" />OR<span className="h-px flex-1 bg-white/12" /></div>
        <div className="flex gap-2">
          <input value={code} maxLength={5} onChange={(e) => setCode(e.target.value.toUpperCase().replace(/[^A-Z0-9]/g, ""))} placeholder="CODE"
            className="min-w-0 flex-1 rounded-xl border border-white/15 bg-white/5 px-3 py-2.5 text-center font-display text-xl font-bold tracking-[0.3em] outline-none focus:border-amber-300" />
          <button disabled={code.length < 5} onClick={() => { session.reset(); void net.join(code, profile); }} className="rounded-xl bg-amber-400 px-6 font-display text-lg font-bold text-slate-950 disabled:opacity-35">Join lobby</button>
        </div>
        <p className="mt-4 text-xs text-white/40">Connections are direct between devices. The lobby closes if its host leaves.</p>
      </>
    );
  }

  // ---------------------------------------------------------------- in a crew that is not racing
  if (net.room.kind === "crew") {
    return (
      <div className="mt-4 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm">
        <p className="font-display text-lg font-bold">You're in crew {net.code}</p>
        <p className="mt-1 text-white/65">{net.players.length} driver{net.players.length > 1 ? "s" : ""} connected. A crew can race together — up to {MAX_RACERS} take a grid slot, everyone else watches the live standings.</p>
        {net.isHost ? (
          <button onClick={() => net.setRoom({ kind: "race", stage: "lobby" })} className="mt-3 w-full rounded-xl bg-gradient-to-r from-amber-300 to-orange-500 py-3 font-display text-lg font-bold text-slate-950">🏁 Take the crew racing</button>
        ) : (
          <p className="mt-3 rounded-lg bg-black/30 px-3 py-2 text-white/70">Only the crew leader can open the race lobby.</p>
        )}
        <button onClick={() => net.leave()} className="mt-2 w-full rounded-xl border border-white/20 py-2 font-display font-semibold hover:bg-white/10">Leave the crew</button>
      </div>
    );
  }

  // ---------------------------------------------------------------- race lobby
  const me = net.me;
  const racers = session.racers();
  const racing = net.room.stage === "racing";
  const seatsFull = racers.length >= MAX_RACERS;
  const track = TRACK_DEFS.find((t) => t.id === net.room.track) ?? TRACK_DEFS[0];
  return (
    <>
      <div className="mt-3 flex items-center gap-3 rounded-2xl border border-amber-300/30 bg-gradient-to-br from-amber-300/10 to-rose-500/10 px-4 py-3">
        <div className="flex-1">
          <p className="text-[10px] font-semibold tracking-[0.3em] text-white/55">LOBBY CODE</p>
          <p className="font-display text-3xl font-bold tracking-[0.18em]">{net.code}</p>
        </div>
        <div className="flex flex-col gap-1.5">
          <button onClick={copy} className="rounded-lg bg-amber-400 px-3 py-1.5 font-display text-xs font-bold text-slate-950">{copied ? "✓ Copied" : "🔗 Invite link"}</button>
          <button onClick={() => { net.leave(); session.reset(); }} className="rounded-lg border border-white/20 px-3 py-1.5 font-display text-xs font-semibold hover:bg-white/10">Leave</button>
        </div>
      </div>
      {net.unstable && <p className="mt-2 rounded-lg bg-amber-500/15 px-3 py-1.5 text-xs text-amber-200">Connection to the host is unstable…</p>}

      {racing && (
        <>
          <Label>Race in progress — live standings</Label>
          <Board rows={session.standings} myId={net.myId} compact />
        </>
      )}

      <Label>Circuit {net.isHost ? "" : "— chosen by the host"}</Label>
      <div className={`grid grid-cols-2 gap-2 ${net.isHost && !racing ? "" : "pointer-events-none"}`}>
        {TRACK_DEFS.map((t) => (
          <button key={t.id} onClick={() => net.setRoom({ track: t.id })}
            className={`rounded-xl border p-2.5 text-left transition ${t.id === track.id ? "border-amber-400 bg-amber-400/12" : `border-white/10 bg-white/5 ${net.isHost ? "hover:border-white/30" : "opacity-55"}`}`}>
            <p className="font-display text-sm font-bold">{t.icon} {t.name}</p>
            <p className="text-[11px] text-white/50">{(getTracks().get(t.id)!.len / 1000).toFixed(2)} km • {["day", "sunset", "night"][t.phase]}</p>
          </button>
        ))}
      </div>
      <p className="mt-1.5 text-xs leading-snug text-white/55">{track.blurb}</p>
      <div className={`mt-2 flex gap-1.5 rounded-xl bg-white/5 p-1 ${net.isHost && !racing ? "" : "pointer-events-none"}`}>
        {[3, 5].map((n) => (
          <button key={n} onClick={() => net.setRoom({ laps: n })} className={`flex-1 rounded-lg py-1.5 font-display text-sm font-semibold ${net.room.laps === n ? "bg-gradient-to-b from-amber-300 to-orange-500 text-slate-950" : "text-white/60"}`}>{n} laps</button>
        ))}
      </div>

      <Label>Grid — {racers.length}/{MAX_RACERS} racers{net.players.length > racers.length ? ` • ${net.players.length - racers.length} not racing` : ""}</Label>
      <div className="space-y-1.5">
        {net.players.map((p) => {
          const seat = racers.findIndex((r) => r.id === p.id);
          return (
            <div key={p.id} className="flex items-center gap-2.5 rounded-xl bg-white/6 px-3 py-2" style={{ borderLeft: `4px solid ${SLOT_COLORS[p.slot % SLOT_COLORS.length]}` }}>
              <span className="grid h-6 w-6 place-items-center rounded-md bg-black/40 font-display text-xs font-bold">{seat >= 0 ? seat + 1 : "–"}</span>
              <span className="h-6 w-6 rounded-full border border-white/25" style={{ background: p.color }} />
              <div className="min-w-0 flex-1">
                <p className="truncate font-display text-sm font-bold">{p.host && "👑 "}{p.name}{p.id === net.myId && <span className="ml-1.5 text-[10px] font-semibold text-white/45">YOU</span>}</p>
                <p className="text-[11px] text-white/50">{CARS.find((c) => c.id === p.carId)?.name} • {p.host ? "host" : `${p.id === net.myId ? net.ping : p.ping} ms`}</p>
              </div>
              <span className={`font-display text-xs font-bold ${seat >= 0 ? "text-emerald-300" : "text-white/40"}`}>{p.host ? "READY" : p.ready ? "READY" : seatsFull ? "GRID FULL" : "NOT READY"}</span>
            </div>
          );
        })}
      </div>
      {net.room.max > MAX_RACERS && <p className="mt-1.5 text-xs text-white/45">A race holds {MAX_RACERS} cars. The first {MAX_RACERS} drivers to ready up take the grid; the rest follow the live standings from here.</p>}

      <Label>Your car</Label>
      <div className="flex flex-wrap gap-1.5">
        {CARS.filter((c) => progress.owns(c.id)).map((c) => (
          <button key={c.id} onClick={() => progress.select(c.id)} className={`rounded-lg px-3 py-1.5 font-display text-xs font-semibold ${settings.carId === c.id ? "bg-amber-400 text-slate-950" : "bg-white/8 hover:bg-white/15"}`}>{c.name}</button>
        ))}
      </div>
      <div className="mt-2 flex flex-wrap gap-2">
        {PAINTS.map((c) => (
          <button key={c} aria-label={`Paint ${c}`} onClick={() => onChange(withAppearance(settings, { color: c }))}
            className={`h-7 w-7 rounded-full border border-white/20 ${settings.color === c ? "ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-900" : ""}`} style={{ background: c }} />
        ))}
      </div>

      {msg && <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{msg}</p>}
      {net.isHost ? (
        <>
          <button disabled={racing || racers.length < 2} onClick={() => setMsg(session.start() ?? "")}
            className="mt-4 w-full -skew-x-6 rounded-xl bg-gradient-to-r from-amber-400 via-orange-500 to-rose-600 py-3.5 font-display text-xl font-bold italic text-slate-950 shadow-[0_10px_40px_-8px_rgba(255,90,60,0.7)] disabled:from-slate-600 disabled:via-slate-600 disabled:to-slate-700 disabled:text-white/60 disabled:shadow-none">
            <span className="inline-block skew-x-6">{racing ? "RACE IN PROGRESS" : racers.length < 2 ? "WAITING FOR RACERS TO READY UP" : `START RACE — ${racers.length} CARS ▸`}</span>
          </button>
          {net.room.max > MAX_RACERS && !racing && <button onClick={() => net.setRoom({ kind: "crew", stage: "lobby" })} className="mt-2 w-full rounded-xl border border-white/20 py-2 font-display text-sm font-semibold hover:bg-white/10">Back to the open-world crew</button>}
        </>
      ) : (
        <button disabled={racing || (!me?.ready && seatsFull)} onClick={() => net.setReady(!me?.ready)}
          className={`mt-4 w-full rounded-xl py-3.5 font-display text-xl font-bold italic disabled:opacity-40 ${me?.ready ? "border-2 border-emerald-400 bg-emerald-400/15 text-emerald-200" : "bg-gradient-to-r from-amber-400 to-rose-500 text-slate-950"}`}>
          {racing ? "RACE IN PROGRESS" : me?.ready ? "✓ READY — tap to cancel" : seatsFull ? "GRID FULL" : "READY UP"}
        </button>
      )}
      {session.results && !racing && (
        <>
          <Label>Last race</Label>
          <Board rows={session.results} myId={net.myId} compact />
        </>
      )}
    </>
  );
}

export function RaceResults({ net, session, stats, onLobby }: { net: Net; session: RaceSession; stats: RunStats; onLobby: () => void }) {
  useSyncExternalStore(net.subscribe, net.getVersion);
  useSyncExternalStore(session.subscribe, session.getVersion);
  const [msg, setMsg] = useState("");
  const rows = session.results ?? session.standings;
  const final = session.stage !== "racing";
  const me = rows.find((r) => r.id === net.myId);
  const won = me?.status === "finished" && rows[0]?.id === me.id;
  const title = !me || me.status !== "finished" ? "DID NOT FINISH" : won ? "WINNER!" : `FINISHED P${rows.indexOf(me) + 1}`;
  const track = session.track;
  const waiting = rows.filter((r) => r.status === "racing").length;
  const left = session.deadline ? Math.max(0, Math.ceil((session.deadline - session.clock()) / 1000)) : 0;
  return (
    <div className="absolute inset-0 flex items-center justify-center overflow-y-auto bg-gradient-to-b from-black/75 via-black/40 to-black/85 p-4">
      <div className="rise w-full max-w-xl text-center">
        <p className="text-xs font-bold tracking-[0.4em] text-white/60">{track?.def.name.toUpperCase()} • {session.info?.laps} LAPS</p>
        <h2 className={`bg-gradient-to-r bg-clip-text font-display text-5xl font-bold italic text-transparent sm:text-7xl ${won ? "from-amber-200 to-orange-500" : "from-teal-200 to-cyan-500"}`}>{title}</h2>
        <div className="panel mt-4 rounded-3xl p-4 text-left">
          <div className="mb-2 flex items-baseline justify-between">
            <p className="font-display text-xs font-bold tracking-[0.3em] text-teal-300">{final ? "FINAL RESULTS" : "LIVE STANDINGS"}</p>
            <p className="text-[11px] text-white/45">⚡ fastest lap</p>
          </div>
          <Board rows={rows} myId={net.myId} />
          {!final && <p className="mt-2 text-center text-xs text-white/55">Waiting for {waiting} racer{waiting === 1 ? "" : "s"} to finish{left ? ` — race ends in ${left}s` : ""}…</p>}
          <div className="mt-3 flex justify-around border-t border-white/10 pt-3 text-center">
            <div><p className="text-[10px] font-semibold tracking-[0.3em] text-white/50">YOUR TIME</p><p className="font-display text-xl font-bold tabular-nums">{me?.fin ? raceTime(me.fin) : "—"}</p></div>
            <div><p className="text-[10px] font-semibold tracking-[0.3em] text-white/50">BEST LAP</p><p className="font-display text-xl font-bold tabular-nums">{me?.best ? raceTime(me.best) : "—"}</p></div>
            <div><p className="text-[10px] font-semibold tracking-[0.3em] text-white/50">PRIZE</p><p className="font-display text-xl font-bold text-emerald-300">{money(stats.cash)}</p></div>
            <div><p className="text-[10px] font-semibold tracking-[0.3em] text-white/50">XP</p><p className="font-display text-xl font-bold text-amber-300">+{stats.rep}</p></div>
          </div>
        </div>
        {net.status === "error" && <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{net.error}</p>}
        {msg && <p className="mt-3 rounded-lg bg-rose-500/15 px-3 py-2 text-sm text-rose-200">{msg}</p>}
        <div className="mt-4 flex justify-center gap-3">
          {net.isHost && (
            <button disabled={!final} onClick={() => setMsg(session.start() ?? "")} className="rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-7 py-3 font-display text-lg font-bold italic text-slate-950 disabled:opacity-40">↻ Race again</button>
          )}
          <button onClick={() => { if (net.isHost && final) session.toLobby(); onLobby(); }} className="chip rounded-xl px-7 py-3 font-display text-lg font-bold italic hover:bg-white/15">Back to lobby</button>
        </div>
        {!net.isHost && net.online && <p className="mt-2 text-xs text-white/50">The host can start a rematch — you'll be dropped straight onto the grid.</p>}
      </div>
    </div>
  );
}
