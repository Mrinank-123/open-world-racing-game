import { useEffect, useRef, useState } from "react";
import type { Game } from "../game/engine";
import type { WorldMapEvent } from "../game/types";
import { BOSS_TIER_LABEL, bossByMissionId } from "../game/bosses";
import { money } from "./shared";

const CHALLENGE_LABEL: Record<string, string> = {
  sprint: "Sprint duel", circuit: "Circuit race", drift: "Drift challenge",
  timetrial: "Time trial", heat: "Heat sprint", championship: "Championship",
};

/** Full-map view for local free-roam opportunities. Circuit races use their own HUD. */
export function WorldMap({ game, onClose }: { game: Game; onClose: () => void }) {
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const [events, setEvents] = useState<WorldMapEvent[]>(() => game.worldMapEvents());
  const [selected, setSelected] = useState<string | null>(() => game.worldMapEvents()[0]?.id ?? null);
  const [message, setMessage] = useState("");

  useEffect(() => {
    const draw = () => {
      const canvas = canvasRef.current;
      if (!canvas) return;
      const next = game.worldMapEvents();
      setEvents((old) => old.length === next.length && old.every((event, i) =>
        event.id === next[i].id && event.active === next[i].active && event.expires === next[i].expires && event.reward === next[i].reward &&
        event.reputation === next[i].reputation && event.difficulty === next[i].difficulty && event.rewardFactor === next[i].rewardFactor && Math.round(event.distance) === Math.round(next[i].distance),
      ) ? old : next);
      setSelected((old) => {
        if (old?.startsWith("boss:")) return game.bossMapMarkers().some((b) => b.id === old) ? old : next[0]?.id ?? null;
        return old && next.some((e) => e.id === old) ? old : next[0]?.id ?? null;
      });
      game.drawWorldMap(canvas);
    };
    draw();
    const timer = window.setInterval(draw, 160);
    return () => window.clearInterval(timer);
  }, [game]);

  const selectedEvent = events.find((e) => e.id === selected) ?? null;
  const selectedBoss = selected?.startsWith("boss:") ? bossByMissionId(selected.slice(5)) : null;
  const bossMarker = selectedBoss ? game.bossMapMarkers().find((b) => b.bossId === selectedBoss.id) : undefined;
  const bossDefeatedNow = bossMarker?.defeated ?? false;
  const payout = (event: WorldMapEvent) => Math.round(event.reward * event.rewardFactor);
  const replayText = (factor: number) => factor === 0 ? "Practice replay" : `${Math.round(factor * 100)}% replay reward`;
  const choose = (event: WorldMapEvent) => {
    setSelected(event.id);
    setMessage("");
  };
  const navigate = () => {
    if (!selectedEvent) return;
    game.navigateWorldEvent(selectedEvent.id);
    setMessage(`GPS set to ${selectedEvent.name}`);
  };
  const start = () => {
    if (!selectedEvent || selectedEvent.active) return;
    const started = game.startWorldEvent(selectedEvent.id);
    if (started) {
      onClose();
      return;
    }
    setMessage(selectedEvent.distance > 14
      ? "GPS set — drive to the start marker, then stop to enter."
      : "Stop within 14 m of the start marker to enter this opportunity.");
  };

  return (
    <div className="pointer-events-auto absolute inset-0 z-50 flex items-center justify-center bg-black/85 p-3" onPointerDown={(e) => e.stopPropagation()}>
      <section className="flex max-h-[96vh] w-full max-w-6xl flex-col overflow-hidden rounded-3xl border border-white/20 bg-[#080b14]/95 shadow-2xl" aria-label="World map">
        <header className="flex items-center justify-between gap-3 border-b border-white/10 px-4 py-3 sm:px-5">
          <div>
            <p className="text-[10px] font-bold tracking-[0.35em] text-cyan-200">CALDER BAY</p>
            <h2 className="font-display text-2xl font-bold italic sm:text-3xl">WORLD MAP</h2>
          </div>
          <button type="button" onClick={onClose} className="rounded-full bg-white/10 px-4 py-2 font-display text-sm font-bold hover:bg-white/20" aria-label="Close world map">CLOSE ✕</button>
        </header>

        <div className="grid min-h-0 flex-1 gap-4 overflow-auto p-4 lg:grid-cols-[minmax(0,1fr)_310px]">
          <div className="min-w-0">
            <canvas
              ref={canvasRef}
              width={900}
              height={900}
              className="aspect-square w-full cursor-crosshair rounded-2xl border border-white/15 bg-[#101a18]"
              aria-label="Interactive world map. Select an opportunity marker."
              onClick={(e) => {
                const id = game.worldMapPick(e.currentTarget, e.clientX, e.clientY);
                if (id) {
                  setSelected(id);
                  setMessage("");
                }
              }}
            />
            <p className="mt-2 text-center text-[11px] font-semibold tracking-wide text-white/50">Click a marker or opportunity • Tier-coloured rings are Boss Ladder challenges • GPS and start controls are on the right</p>
          </div>

          <aside className="flex min-h-0 flex-col gap-3">
            <div className="min-h-0 lg:overflow-auto">
              <p className="mb-2 text-[10px] font-bold tracking-[0.3em] text-white/45">LIVE OPPORTUNITIES</p>
              <div className="flex max-h-56 flex-col gap-2 lg:max-h-none">
                {events.length === 0 && <p className="rounded-xl bg-white/5 p-3 text-xs leading-relaxed text-white/55">Drive around Calder Bay. New street opportunities will appear here.</p>}
                {events.map((event) => (
                  <button
                    type="button"
                    key={event.id}
                    onClick={() => choose(event)}
                    className={`rounded-xl border px-3 py-2 text-left transition ${selected === event.id ? "border-cyan-300/70 bg-cyan-300/10" : "border-white/10 bg-white/5 hover:bg-white/10"}`}
                  >
                    <span className="flex items-center justify-between gap-2">
                      <span className="truncate font-display text-sm font-bold">{event.icon} {event.name}</span>
                      <span className={`shrink-0 text-[10px] font-bold ${event.active ? "text-rose-300" : "text-amber-300"}`}>{event.active ? "ACTIVE" : `${event.difficulty}★`}</span>
                    </span>
                    <span className="mt-1 flex justify-between gap-2 text-[11px] text-white/55">
                      <span className="truncate">{event.district}</span>
                      <span className="shrink-0">{event.active ? "in progress" : `${money(payout(event))} • ${Math.round(event.distance)} m`}</span>
                    </span>
                  </button>
                ))}
              </div>
            </div>

            {selectedBoss && (
              <div className="rounded-2xl border border-amber-300/30 bg-black/25 p-3" data-boss-map-card>
                <p className="text-[10px] font-bold tracking-[0.25em] text-amber-200">
                  BOSS #{selectedBoss.number} • {BOSS_TIER_LABEL[selectedBoss.tier].toUpperCase()} • {bossDefeatedNow ? "DEFEATED — REPLAY OPEN" : "CHALLENGE OPEN"}
                </p>
                <h3 className="mt-1 font-display text-lg font-bold italic leading-tight">{selectedBoss.name} <span className="text-sm not-italic text-white/50">“{selectedBoss.title}”</span></h3>
                <p className="mt-1 text-xs leading-relaxed text-white/65">{selectedBoss.behavior}</p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-white/75">
                  <span>{CHALLENGE_LABEL[selectedBoss.challenge.kind]}</span>
                  <span className="text-amber-300">{money(bossDefeatedNow ? Math.round(selectedBoss.firstWinCash * 0.3) : selectedBoss.firstWinCash)}</span>
                  {!bossDefeatedNow && <span>+{selectedBoss.firstWinReputation} rep</span>}
                  {bossDefeatedNow && <span className="text-white/50">replay pays 30%, no rep</span>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={() => { game.navigateBossMission(selectedBoss.challenge.missionId); setMessage(`GPS set to ${selectedBoss.name}'s start marker`); }} className="rounded-xl border border-cyan-300/50 px-3 py-2 font-display text-xs font-bold text-cyan-200 hover:bg-cyan-300/10">GPS</button>
                  <button type="button" onClick={() => { game.startRun({ mission: selectedBoss.challenge.missionId }); onClose(); }} className="rounded-xl bg-rose-500 px-3 py-2 font-display text-xs font-bold text-white hover:bg-rose-400">{bossDefeatedNow ? "REPLAY" : "CHALLENGE"}</button>
                </div>
                {message && <p className="mt-2 text-[11px] leading-relaxed text-amber-200">{message}</p>}
              </div>
            )}

            {selectedEvent && (
              <div className="rounded-2xl border border-white/10 bg-black/25 p-3">
                <p className="text-[10px] font-bold tracking-[0.25em] text-cyan-200">{selectedEvent.icon} {selectedEvent.active ? "ACTIVE EVENT" : "OPPORTUNITY"}</p>
                <h3 className="mt-1 font-display text-lg font-bold italic leading-tight">{selectedEvent.name}</h3>
                <p className="mt-1 text-xs leading-relaxed text-white/65">{selectedEvent.brief}</p>
                <div className="mt-2 flex flex-wrap gap-x-3 gap-y-1 text-[11px] font-semibold text-white/75">
                  <span>{selectedEvent.difficulty}★ difficulty</span>
                  <span className="text-amber-300">{money(payout(selectedEvent))}</span>
                  <span>+{selectedEvent.reputation} rep</span>
                  {selectedEvent.rewardFactor < 1 && <span className="text-white/50">{replayText(selectedEvent.rewardFactor)}</span>}
                </div>
                <div className="mt-3 grid grid-cols-2 gap-2">
                  <button type="button" onClick={navigate} className="rounded-xl border border-cyan-300/50 px-3 py-2 font-display text-xs font-bold text-cyan-200 hover:bg-cyan-300/10">GPS</button>
                  <button type="button" onClick={start} disabled={selectedEvent.active} className="rounded-xl bg-amber-300 px-3 py-2 font-display text-xs font-bold text-slate-950 hover:bg-amber-200 disabled:cursor-not-allowed disabled:opacity-40">START</button>
                </div>
                {message && <p className="mt-2 text-[11px] leading-relaxed text-amber-200">{message}</p>}
              </div>
            )}
          </aside>
        </div>
      </section>
    </div>
  );
}
