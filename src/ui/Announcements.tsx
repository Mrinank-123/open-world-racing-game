import { useEffect, useRef, useState, useSyncExternalStore } from "react";
import { BOSS_TITLES } from "../game/bosses";
import { bossDefeatedCount } from "../game/career";
import { championshipById } from "../game/championships";
import type { Progress } from "../game/progress";
import { money } from "./shared";

type Announcement =
  | { kind: "title"; milestoneId: string; title: string; count: number; cash: number; reputation: number }
  | { kind: "champion" };

const TIER_COLOR: Record<string, string> = {
  "boss-title-contender": "#38bdf8",
  "boss-title-legend": "#a78bfa",
  "boss-title-untouchable": "#fb7185",
  "boss-title-king": "#fbbf24",
};

/**
 * Cinematic milestone moments, detected from the save itself: when a ladder
 * title (or the Coronation crown) is first recorded, announce it once.
 * Milestones already held at mount are never re-announced.
 */
export function Announcements({ progress, onViewLadder }: { progress: Progress; onViewLadder: () => void }) {
  const version = useSyncExternalStore(progress.subscribe, progress.getVersion);
  const seenRef = useRef<Set<string> | null>(null);
  const [queue, setQueue] = useState<Announcement[]>([]);
  const milestones = progress.data.career.milestones;

  useEffect(() => {
    if (seenRef.current === null) {
      seenRef.current = new Set(milestones);
      return;
    }
    const fresh = milestones.filter((id) => !seenRef.current!.has(id));
    if (!fresh.length) return;
    for (const id of fresh) seenRef.current!.add(id);
    const found: Announcement[] = [];
    for (const id of fresh) {
      const tier = BOSS_TITLES.find((t) => t.milestoneId === id);
      if (tier) found.push({ kind: "title", milestoneId: id, title: tier.title, count: tier.count, cash: tier.cash, reputation: tier.reputation });
      else if (id === "champion:coronation") found.push({ kind: "champion" });
    }
    if (found.length) setQueue((q) => [...q, ...found]);
    // milestones mutates in place; the save version is the change signal.
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [version]);

  const current = queue[0] ?? null;
  useEffect(() => {
    if (!current || current.kind !== "title") return;
    const timer = window.setTimeout(() => setQueue((q) => q.slice(1)), 5600);
    return () => window.clearTimeout(timer);
  }, [current]);

  if (!current) return null;
  const dismiss = () => setQueue((q) => q.slice(1));

  if (current.kind === "champion") {
    const def = championshipById("coronation");
    const standings = progress.championshipStandings("coronation");
    const history = [...progress.data.championshipHistory].reverse().find((h) => h.championshipId === "coronation");
    const defeated = bossDefeatedCount(progress);
    return (
      <div className="pointer-events-auto absolute inset-0 z-[70] flex items-center justify-center bg-black/70 p-4 backdrop-blur-sm" role="dialog" aria-label="King of Fugitive Coast">
        <div className="w-full max-w-lg overflow-hidden rounded-3xl border border-amber-300/50 bg-[#0b0a08]/95 text-center shadow-[0_0_60px_rgba(251,191,36,0.25)]">
          <div className="bg-gradient-to-b from-amber-400/25 to-transparent px-6 pb-2 pt-7">
            <p className="text-[11px] font-bold tracking-[0.45em] text-amber-300">THE CORONATION IS COMPLETE</p>
            <p className="mt-2 text-4xl" aria-hidden>👑</p>
            <h2 className="mt-1 font-display text-3xl font-bold italic leading-tight text-amber-100 sm:text-4xl">KING OF<br />FUGITIVE COAST</h2>
            <p className="mt-2 text-sm text-white/60">Solene Voss bows. The ladder is yours — all {defeated} bosses defeated.</p>
          </div>
          <div className="px-6 pb-2">
            {standings.length > 0 && (
              <div className="mx-auto max-w-sm space-y-1 text-left">
                {standings.map((row) => (
                  <div key={row.id} className={`flex items-center gap-2 rounded-lg px-2.5 py-1.5 text-sm ${row.id === "player" ? "bg-amber-400/15 text-amber-100" : "bg-black/30 text-white/60"}`}>
                    <span className="w-7 font-display font-bold">P{row.position}</span>
                    <span className="flex-1 truncate font-semibold">{row.name}{row.id === "player" ? " (YOU)" : ""}</span>
                    <span>{row.points} pts</span>
                  </div>
                ))}
              </div>
            )}
            {history && (
              <p className="mt-3 text-sm text-white/70">
                Coronation reward banked: <b className="text-amber-200">{money(history.cash)}</b> · {history.reputation} rep
                {def && <> · finished P{history.position} overall</>}
              </p>
            )}
            <p className="mt-1 text-[11px] text-white/40">Every boss remains on the ladder for replay. The coast remembers its king.</p>
          </div>
          <div className="flex gap-2 px-6 pb-6 pt-3">
            <button type="button" onClick={() => { dismiss(); onViewLadder(); }}
              className="flex-1 rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 px-4 py-3 font-display text-sm font-bold text-slate-950 hover:brightness-110">
              VIEW BOSS LADDER
            </button>
            <button type="button" onClick={dismiss}
              className="flex-1 rounded-xl border border-white/20 px-4 py-3 font-display text-sm font-bold text-white/80 hover:bg-white/10">
              CONTINUE
            </button>
          </div>
        </div>
      </div>
    );
  }

  const color = TIER_COLOR[current.milestoneId] ?? "#fbbf24";
  return (
    <button type="button" onClick={dismiss} aria-label={`Milestone earned: ${current.title}`}
      className="pointer-events-auto absolute left-1/2 top-16 z-[70] w-[min(92vw,480px)] -translate-x-1/2 overflow-hidden rounded-2xl border bg-black/85 text-center shadow-2xl backdrop-blur-sm"
      style={{ borderColor: `${color}88`, boxShadow: `0 0 40px ${color}33` }}>
      <span className="block px-5 pb-4 pt-4">
        <span className="block text-[10px] font-bold tracking-[0.4em]" style={{ color }}>LADDER MILESTONE · BOSS {current.count}</span>
        <span className="mt-1 block font-display text-2xl font-bold italic leading-tight text-white sm:text-3xl">{current.title}</span>
        <span className="mt-1 block text-xs text-white/60">
          {current.count} bosses defeated · title reward +{money(current.cash)} · +{current.reputation} rep banked
        </span>
      </span>
      <span className="block h-1" style={{ background: `linear-gradient(90deg, transparent, ${color}, transparent)` }} />
    </button>
  );
}
