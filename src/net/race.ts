/**
 * Track-race session on top of the shared Net layer.
 *
 * The host is the referee. Racers only ever send their car state; the host follows each car round the
 * circuit itself (see Tracker), so laps, lap times, finish order and results all come from one place
 * and every device shows the same race. Start times are given on the host's clock, which every device
 * can convert to its own, so the countdown is simultaneous.
 */
import { Tracker, getTracks, type Track } from "../game/tracks";
import { MAX_RACERS, type Net, type NetState } from "./net";

export type RacerStatus = "racing" | "finished" | "dnf" | "left";
export interface RaceInfo { seq: number; track: string; laps: number; grid: string[]; names: Record<string, string>; slots: Record<string, number>; go: number }
export interface Standing { id: string; name: string; slot: number; pos: number; lap: number; prog: number; best: number; last: number; fin: number; status: RacerStatus }
type Row = [string, number, number, number, number, number, number];
const STATUS: RacerStatus[] = ["racing", "finished", "dnf", "left"];
/** time between the start message and GO: enough for every device to load the grid */
const COUNTDOWN_MS = 6500;
/** once the winner is home, everyone else has this long to finish */
const GRACE_MS = 90000;

export class RaceSession {
  stage: "idle" | "racing" | "results" = "idle";
  info: RaceInfo | null = null;
  standings: Standing[] = [];
  results: Standing[] | null = null;
  /** race time (ms) at which unfinished racers are classified, or 0 */
  deadline = 0;
  /** fires on every device when the host starts a race; slot is -1 for people not taking part */
  onStart: ((info: RaceInfo, slot: number, goLocal: number) => void) | null = null;
  onEnd: (() => void) | null = null;
  onLobby: (() => void) | null = null;

  private net: Net;
  private trackers = new Map<string, Tracker>();
  private status = new Map<string, RacerStatus>();
  private seq = 0;
  private dirty = false;
  private lastSent = 0;
  private timer = 0;
  private listeners = new Set<() => void>();
  private version = 0;
  private unsub: () => void;

  constructor(net: Net) {
    this.net = net;
    net.onApp = (from, kind, data) => this.receive(from, kind, data);
    net.onState = (id, s, hostTime) => this.hostState(id, s, hostTime);
    this.unsub = net.subscribe(() => this.rosterChanged());
  }

  subscribe = (fn: () => void) => {
    this.listeners.add(fn);
    return () => this.listeners.delete(fn);
  };
  getVersion = () => this.version;
  private emit() {
    this.version++;
    this.listeners.forEach((f) => f());
  }

  get track(): Track | null {
    return this.info ? getTracks().get(this.info.track) ?? null : null;
  }
  /** Race time in ms on the shared clock (negative during the countdown). */
  clock() {
    return this.info ? this.net.hostNow() - this.info.go : 0;
  }
  mine() {
    return this.standings.find((s) => s.id === this.net.myId) ?? null;
  }
  /** Who would race if the host pressed start now. */
  racers() {
    return this.net.players.filter((p) => p.host || p.ready).slice(0, MAX_RACERS);
  }

  // ---------------------------------------------------------------- host: running the race
  /** Returns an explanation if the race cannot start, otherwise null. */
  start(): string | null {
    const net = this.net;
    if (!net.isHost || !net.online) return "Only the host can start the race";
    const racers = this.racers();
    if (racers.length < 2) return "At least two racers are needed";
    const track = getTracks().get(net.room.track);
    if (!track) return "Unknown track";
    window.clearInterval(this.timer);
    const info: RaceInfo = {
      seq: ++this.seq, track: track.id, laps: net.room.laps === 5 ? 5 : 3, grid: racers.map((p) => p.id),
      names: Object.fromEntries(racers.map((p) => [p.id, p.name])), slots: Object.fromEntries(racers.map((p) => [p.id, p.slot])),
      go: net.hostNow() + COUNTDOWN_MS,
    };
    this.trackers.clear();
    this.status.clear();
    info.grid.forEach((id, k) => {
      this.trackers.set(id, new Tracker(track, track.grid(k).s, info.laps));
      this.status.set(id, "racing");
    });
    this.deadline = 0;
    net.setRoom({ stage: "racing" });
    net.sendApp("rstart", info);
    this.apply("rstart", info);
    this.timer = window.setInterval(() => this.hostTick(), 250);
    return null;
  }

  /** Every car state reaches the host here; this is where laps are actually counted. */
  private hostState(id: string, s: NetState, hostTime: number) {
    const info = this.info, tracker = this.trackers.get(id);
    if (!this.net.isHost || this.stage !== "racing" || !info || !tracker || this.status.get(id) !== "racing") return;
    const t = hostTime - info.go;
    if (t < 0) return; // nobody makes progress before GO
    const lapped = tracker.update(s.x, s.z, t);
    if (tracker.finish) {
      this.status.set(id, "finished");
      if (!this.deadline) this.deadline = tracker.finish + GRACE_MS;
    }
    this.dirty = true;
    if (lapped || this.net.hostNow() - this.lastSent > 220) this.broadcast();
    this.checkEnd();
  }

  private rows(): Row[] {
    const info = this.info!;
    const rank = (id: string) => {
      const tr = this.trackers.get(id)!, st = this.status.get(id)!;
      return st === "finished" ? [0, tr.finish] : st === "racing" ? [1, -tr.best] : [2, -tr.best];
    };
    return [...info.grid]
      .sort((a, b) => rank(a)[0] - rank(b)[0] || rank(a)[1] - rank(b)[1])
      .map((id) => {
        const tr = this.trackers.get(id)!;
        return [id, tr.lap, Math.round(tr.best), tr.bestLap, tr.lastLap, tr.finish, STATUS.indexOf(this.status.get(id)!)];
      });
  }

  private broadcast() {
    if (!this.info) return;
    this.dirty = false;
    this.lastSent = this.net.hostNow();
    const msg = { seq: this.info.seq, end: this.deadline, rows: this.rows() };
    this.net.sendApp("rstand", msg);
    this.apply("rstand", msg);
  }

  private hostTick() {
    if (this.stage !== "racing") return;
    if (this.dirty || this.net.hostNow() - this.lastSent > 900) this.broadcast();
    this.checkEnd();
  }

  private checkEnd() {
    const info = this.info;
    if (!info || this.stage !== "racing") return;
    const racing = info.grid.filter((id) => this.status.get(id) === "racing");
    const t = this.clock();
    const timeUp = (this.deadline && t > this.deadline) || t > 20 * 60000;
    if (racing.length && !timeUp) return;
    for (const id of racing) this.status.set(id, "dnf");
    window.clearInterval(this.timer);
    const msg = { seq: info.seq, end: 0, rows: this.rows() };
    this.net.setRoom({ stage: "results" });
    this.net.sendApp("rend", msg);
    this.apply("rend", msg);
  }

  private rosterChanged() {
    const info = this.info;
    if (!this.net.isHost || this.stage !== "racing" || !info) return;
    let changed = false;
    for (const id of info.grid) {
      if (this.status.get(id) === "racing" && !this.net.players.some((p) => p.id === id)) {
        this.status.set(id, "left");
        changed = true;
      }
    }
    if (changed) {
      this.broadcast();
      this.checkEnd();
    }
  }

  /** Host: send everybody back to the lobby. */
  toLobby() {
    if (!this.net.isHost) return;
    window.clearInterval(this.timer);
    this.net.setRoom({ stage: "lobby" });
    this.net.sendApp("rlobby", {});
    this.apply("rlobby", {});
  }

  /** Give up the current race (the driver stays connected). */
  quit() {
    if (this.stage !== "racing" || !this.info?.grid.includes(this.net.myId)) return;
    if (this.net.isHost) this.retire(this.net.myId);
    else this.net.sendApp("rquit", {});
  }

  private retire(id: string) {
    if (this.status.get(id) !== "racing") return;
    this.status.set(id, "dnf");
    this.broadcast();
    this.checkEnd();
  }

  // ---------------------------------------------------------------- messages
  private receive(from: string, kind: string, data: unknown) {
    if (this.net.isHost) {
      // the only thing a racer may ask of the host
      if (kind === "rquit") this.retire(from);
      return;
    }
    this.apply(kind, data);
  }

  private decode(rows: unknown): Standing[] | null {
    const info = this.info;
    if (!info || !Array.isArray(rows)) return null;
    const out: Standing[] = [];
    for (const r of rows as Row[]) {
      if (!Array.isArray(r) || typeof r[0] !== "string" || !info.grid.includes(r[0])) return null;
      const n = (v: unknown) => (typeof v === "number" && Number.isFinite(v) ? v : 0);
      out.push({ id: r[0], name: info.names[r[0]] ?? "Driver", slot: info.slots[r[0]] ?? 0, pos: out.length + 1, lap: n(r[1]), prog: n(r[2]), best: n(r[3]), last: n(r[4]), fin: n(r[5]), status: STATUS[n(r[6])] ?? "racing" });
    }
    return out;
  }

  /** Runs on every device, host included, so there is one code path for race state. */
  private apply(kind: string, data: unknown) {
    const d = (data ?? {}) as Record<string, unknown>;
    if (kind === "rstart") {
      const i = d as unknown as RaceInfo;
      if (!Array.isArray(i.grid) || i.grid.length < 1 || i.grid.length > MAX_RACERS || typeof i.go !== "number" || !getTracks().has(i.track) || !i.names || !i.slots) return;
      this.info = { ...i, laps: i.laps === 5 ? 5 : 3 };
      this.stage = "racing";
      this.results = null;
      this.deadline = 0;
      this.standings = i.grid.map((id, k) => ({ id, name: i.names[id] ?? "Driver", slot: i.slots[id] ?? 0, pos: k + 1, lap: 0, prog: 0, best: 0, last: 0, fin: 0, status: "racing" as RacerStatus }));
      this.emit();
      this.onStart?.(this.info, i.grid.indexOf(this.net.myId), this.net.toLocal(i.go));
    } else if (kind === "rstand" || kind === "rend") {
      if (!this.info || d.seq !== this.info.seq) return;
      const rows = this.decode(d.rows);
      if (!rows) return;
      this.standings = rows;
      this.deadline = typeof d.end === "number" ? d.end : 0;
      if (kind === "rend") {
        this.results = rows;
        this.stage = "results";
        this.emit();
        this.onEnd?.();
      } else this.emit();
    } else if (kind === "rlobby") {
      this.stage = "idle";
      this.emit();
      this.onLobby?.();
    }
  }

  /** Forget the race (after leaving the room). */
  reset() {
    window.clearInterval(this.timer);
    this.stage = "idle";
    this.info = null;
    this.standings = [];
    this.results = null;
    this.emit();
  }

  dispose() {
    window.clearInterval(this.timer);
    this.unsub();
  }
}

export const raceTime = (ms: number) => {
  const t = Math.max(0, Math.round(ms));
  const m = Math.floor(t / 60000), s = Math.floor((t % 60000) / 1000), c = Math.floor((t % 1000) / 10);
  return `${m}:${String(s).padStart(2, "0")}.${String(c).padStart(2, "0")}`;
};
