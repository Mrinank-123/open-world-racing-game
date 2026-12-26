import Peer, { type DataConnection } from "peerjs";
import type { CarAppearance, CarId, Difficulty, Mode, PursuitState, TimeOfDay, Weather } from "../game/types";
import { defaultAppearance, normalizeAppearance } from "../game/garage";

/**
 * Shared multiplayer layer for crews (up to 7) and race lobbies (up to 5).
 *
 * Devices connect peer-to-peer (WebRTC); a free public broker is only used for the handshake. The
 * host is the hub: members send their car state to the host, which forwards it straight away.
 * On top of that this layer provides rooms with a code, a roster with ready flags and pings, a shared
 * clock (so countdowns can be synchronised), time-stamped state history for smooth interpolation,
 * message validation, and clean handling of people (or the host) dropping out.
 */
const PREFIX = "fugcoast-v2-";
const ALPHABET = "ABCDEFGHJKMNPQRSTUVWXYZ23456789";
export const MAX_CREW = 7;
export const MAX_RACERS = 5;
export const SLOT_COLORS = ["#ffb020", "#3ee7ff", "#ff5fa2", "#8dff7a", "#b28cff", "#ff7a45", "#f4f4f4"];
export const CALLS = ["Cops on my tail!", "Heads up — roadblock ahead!", "Nice driving!", "Follow me!"];
const CAR_IDS = ["vesper", "kestrel", "brutus", "meridian", "bastion", "halcyon"];
/** how far in the past remote cars are drawn, so there are always two samples to blend between */
export const INTERP_MS = 140;
const SEND_MS = 62;

export type RoomKind = "crew" | "race";
export interface Room { kind: RoomKind; max: number; track: string; laps: number; stage: "lobby" | "racing" | "results" }
export interface Profile { name: string; carId: CarId; color: string; appearance?: CarAppearance }
export interface CrewPlayer extends Profile { id: string; slot: number; host: boolean; ready: boolean; ping: number }
export interface NetState {
  /** sender's clock (ms) when this state was captured */
  t: number;
  x: number; y: number; z: number; yaw: number; vx: number; vz: number; st: number;
  nitro: boolean; score: number; stars: number; hp: number; ph: string; cp: number;
  heat: number; pursuit: PursuitState; pursuitProgress: number;
  /** flat [x, z, yaw, ...] of police units chasing this player, so teammates can see them */
  cops: number[];
}
export interface StartInfo { mode: Mode; difficulty: Difficulty; timeOfDay: TimeOfDay; weather: Weather; seed: number }
export interface CrewResult { name: string; score: number; cash: number; result: string; time: number }
export type NetStatus = "offline" | "connecting" | "online" | "error";
export interface View { x: number; y: number; z: number; yaw: number; vx: number; vz: number; st: number; age: number; s: NetState }

type Msg =
  | { t: "hello"; p: Profile }
  | { t: "profile"; p: Profile }
  | { t: "roster"; players: CrewPlayer[]; room: Room }
  | { t: "state"; s: NetState }
  | { t: "snap"; st: Record<string, NetState> }
  | { t: "start"; info: StartInfo }
  | { t: "call"; from: string; i: number }
  | { t: "result"; id: string; r: CrewResult }
  | { t: "ready"; v: boolean }
  | { t: "ping"; c: number; rtt: number }
  | { t: "pong"; c: number; h: number }
  | { t: "app"; k: string; d: unknown }
  | { t: "bye" }
  | { t: "full"; max: number };

const makeCode = () => Array.from({ length: 5 }, () => ALPHABET[Math.floor(Math.random() * ALPHABET.length)]).join("");
const now = () => performance.now();
const num = (v: unknown, min: number, max: number, d = 0) => (typeof v === "number" && Number.isFinite(v) ? Math.max(min, Math.min(max, v)) : d);
const wrap = (a: number) => Math.atan2(Math.sin(a), Math.cos(a));

/** Never trust what arrives over the wire: rebuild every state from checked fields. */
function cleanState(s: unknown): NetState | null {
  if (!s || typeof s !== "object") return null;
  const o = s as Record<string, unknown>;
  if (typeof o.x !== "number" || typeof o.z !== "number" || !Number.isFinite(o.x) || !Number.isFinite(o.z)) return null;
  const cops = Array.isArray(o.cops) ? o.cops.slice(0, 18).map((v) => num(v, -5000, 5000)) : [];
  const pursuit: PursuitState = o.pursuit === "chase" || o.pursuit === "searching" || o.pursuit === "cooldown" || o.pursuit === "escape" ? o.pursuit : "none";
  return {
    t: num(o.t, 0, 1e12), x: num(o.x, -5000, 5000), y: num(o.y, -100, 500), z: num(o.z, -5000, 5000), yaw: num(o.yaw, -1e4, 1e4),
    vx: num(o.vx, -200, 200), vz: num(o.vz, -200, 200), st: num(o.st, -1, 1), nitro: o.nitro === true,
    score: num(o.score, 0, 1e9), stars: num(o.stars, 0, 5), hp: num(o.hp, 0, 100, 100),
    heat: num(o.heat, 0, 100), pursuit, pursuitProgress: num(o.pursuitProgress, 0, 1),
    ph: typeof o.ph === "string" ? o.ph.slice(0, 12) : "playing", cp: num(o.cp, 0, 99), cops: cops.length % 3 === 0 ? cops : [],
  };
}

function cleanProfile(p: unknown): Profile {
  const o = (p && typeof p === "object" ? p : {}) as Record<string, unknown>;
  const name = String(o.name ?? "Driver").replace(/[^\p{L}\p{N} _.\-']/gu, "").trim().slice(0, 14) || "Driver";
  const carId = (CAR_IDS.includes(o.carId as string) ? o.carId : "vesper") as CarId;
  const legacyColor = typeof o.color === "string" && /^#[0-9a-f]{6}$/i.test(o.color) ? o.color : "#c3102f";
  const fallback = { ...defaultAppearance(), color: legacyColor };
  const appearance = normalizeAppearance({ color: legacyColor, ...(o.appearance && typeof o.appearance === "object" ? o.appearance : {}) }, fallback);
  return { name, carId, color: appearance.color, appearance };
}

interface Sample { s: NetState; lt: number }

export class Net {
  status: NetStatus = "offline";
  error = "";
  code = "";
  isHost = false;
  myId = "";
  players: CrewPlayer[] = [];
  room: Room = { kind: "crew", max: MAX_CREW, track: "downtown", laps: 3, stage: "lobby" };
  /** latest state of every other player */
  states = new Map<string, { s: NetState; at: number }>();
  results = new Map<string, CrewResult>();
  /** round-trip time to the host in ms (0 for the host) */
  ping = 0;
  /** true when nothing has been heard from the host for a few seconds */
  unstable = false;
  onStart: ((i: StartInfo) => void) | null = null;
  onCall: ((from: CrewPlayer | undefined, text: string) => void) | null = null;
  /** host only: fires for every car state, own car included, with the capture time on the host clock */
  onState: ((id: string, s: NetState, hostTime: number) => void) | null = null;
  /** game-mode messages (the race session uses these); `from` is the sender's id */
  onApp: ((from: string, kind: string, data: unknown) => void) | null = null;
  /** host: a member silent for this long is removed. A frozen tab or lost signal, not a slow frame. */
  memberTimeout = 12000;
  /** member: the host silent for this long means the session is over (a warning shows after 4 s) */
  hostTimeout = 20000;
  /** short event trail, handy when diagnosing connection problems */
  log: string[] = [];

  private peer: Peer | null = null;
  private conns = new Map<string, DataConnection>();
  private hostConn: DataConnection | null = null;
  private listeners = new Set<() => void>();
  private version = 0;
  private timer = 0;
  private joinTimer = 0;
  private lastSent = 0;
  private lastHeard = 0;
  private heard = new Map<string, number>();
  private history = new Map<string, Sample[]>();
  private skew = new Map<string, number>();
  private clockOffset = 0;
  private bestRtt = Infinity;
  private rosterDirty = 0;

  constructor() {
    // closing the tab says goodbye, so the others see it straight away
    window.addEventListener("pagehide", () => {
      if (this.status === "online" || this.status === "connecting") this.leave();
    });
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
  private note(msg: string) {
    this.log.push(`${Math.round(now())} ${msg}`);
    if (this.log.length > 60) this.log.shift();
  }

  get online() {
    return this.status === "online";
  }
  get me() {
    return this.players.find((p) => p.id === this.myId);
  }
  get slot() {
    return this.me?.slot ?? 0;
  }
  /** Current time on the host's clock: the shared timeline every device agrees on. */
  hostNow() {
    return now() + this.clockOffset;
  }
  /** Converts a host-clock time to this device's clock. */
  toLocal(hostTime: number) {
    return hostTime - this.clockOffset;
  }

  private fail(msg: string) {
    this.note(`fail: ${msg}`);
    this.teardown();
    this.status = "error";
    this.error = msg;
    this.emit();
  }

  private openPeer(id?: string): Promise<Peer> {
    return new Promise((resolve, reject) => {
      const peer = id ? new Peer(id, { debug: 0 }) : new Peer({ debug: 0 });
      const timer = window.setTimeout(() => {
        peer.destroy();
        reject(new Error("Could not reach the matchmaking service. Check your connection."));
      }, 12000);
      peer.on("open", () => {
        window.clearTimeout(timer);
        resolve(peer);
      });
      peer.on("error", (e: { type?: string }) => {
        window.clearTimeout(timer);
        peer.destroy();
        reject(Object.assign(new Error(e.type ?? "peer-error"), { type: e.type }));
      });
    });
  }

  // ---------------------------------------------------------------- creating and joining rooms
  async host(profile: Profile, kind: RoomKind = "crew") {
    this.teardown();
    this.status = "connecting";
    this.error = "";
    this.emit();
    try {
      let code = "";
      for (let attempt = 0; attempt < 6; attempt++) {
        code = makeCode();
        try {
          this.peer = await this.openPeer(PREFIX + code);
          break;
        } catch (e) {
          if ((e as { type?: string }).type !== "unavailable-id" || attempt === 5) throw e;
        }
      }
      const peer = this.peer!;
      this.code = code;
      this.isHost = true;
      this.myId = peer.id;
      this.room = { kind, max: kind === "race" ? MAX_RACERS : MAX_CREW, track: "downtown", laps: 3, stage: "lobby" };
      this.players = [{ id: peer.id, slot: 0, host: true, ready: true, ping: 0, ...cleanProfile(profile) }];
      peer.on("connection", (c) => this.accept(c));
      peer.on("disconnected", () => {
        if (!peer.destroyed) peer.reconnect();
      });
      this.timer = window.setInterval(() => this.hostTick(), 1000);
      this.status = "online";
      this.emit();
    } catch (e) {
      this.fail(e instanceof Error ? e.message : "Could not create a room.");
    }
  }

  async join(rawCode: string, profile: Profile) {
    this.teardown();
    const code = rawCode.trim().toUpperCase();
    this.status = "connecting";
    this.error = "";
    this.code = code;
    this.emit();
    try {
      const peer = await this.openPeer();
      this.peer = peer;
      this.myId = peer.id;
      const conn = peer.connect(PREFIX + code, { reliable: true, serialization: "json" });
      this.hostConn = conn;
      this.joinTimer = window.setTimeout(() => this.fail("Room not found. Check the code and try again."), 12000);
      peer.on("error", (e: { type?: string }) => {
        if (e.type === "peer-unavailable") this.fail("Room not found. Check the code and try again.");
      });
      conn.on("open", () => {
        conn.send({ t: "hello", p: profile } satisfies Msg);
        this.sendPing();
      });
      conn.on("data", (d) => this.clientData(d as Msg));
      conn.on("close", () => {
        this.note("client conn close");
        if (this.status === "online" || this.status === "connecting") this.fail("The host left, so the session has ended.");
      });
      conn.on("error", (e) => this.note(`client conn error ${String((e as Error)?.message ?? e)}`));
      this.timer = window.setInterval(() => this.clientTick(), 1000);
    } catch (e) {
      this.fail(e instanceof Error ? e.message : "Could not join the room.");
    }
  }

  // ---------------------------------------------------------------- host side
  private accept(conn: DataConnection) {
    conn.on("data", (d) => this.hostData(conn, d as Msg));
    conn.on("close", () => this.drop(conn.peer, conn));
    conn.on("error", () => this.drop(conn.peer, conn));
  }

  private uniqueName(name: string, id: string) {
    let out = name, n = 2;
    while (this.players.some((p) => p.id !== id && p.name.toLowerCase() === out.toLowerCase())) out = `${name.slice(0, 11)} ${n++}`;
    return out;
  }

  private hostData(conn: DataConnection, m: Msg) {
    if (!m || typeof m !== "object" || typeof m.t !== "string") return;
    const id = conn.peer;
    const member = this.conns.get(id) === conn;
    if (m.t !== "hello" && !member) return; // nothing is accepted before a valid hello
    this.heard.set(id, now());
    switch (m.t) {
      case "hello": {
        const known = this.players.some((p) => p.id === id);
        if (!known && this.players.length >= this.room.max) {
          conn.send({ t: "full", max: this.room.max } satisfies Msg);
          window.setTimeout(() => conn.close(), 300);
          return;
        }
        // the same device connecting twice replaces its old connection
        const old = this.conns.get(id);
        if (old && old !== conn) old.close();
        const slot = this.players.find((p) => p.id === id)?.slot ?? Array.from({ length: MAX_CREW }, (_, i) => i).find((s) => !this.players.some((p) => p.slot === s)) ?? 0;
        const prof = cleanProfile(m.p);
        this.conns.set(id, conn);
        this.players = this.players.filter((p) => p.id !== id).concat({ id, slot, host: false, ready: false, ping: 0, ...prof, name: this.uniqueName(prof.name, id) });
        this.players.sort((a, b) => a.slot - b.slot);
        this.sendRoster();
        break;
      }
      case "profile": {
        const p = this.players.find((q) => q.id === id);
        if (!p) return;
        const prof = cleanProfile(m.p);
        Object.assign(p, prof, { name: this.uniqueName(prof.name, id) });
        this.sendRoster();
        break;
      }
      case "state": {
        const s = cleanState(m.s);
        if (!s) return;
        this.record(id, s);
        this.relay({ t: "snap", st: { [id]: s } }, id);
        this.onState?.(id, s, s.t + (this.skew.get(id) ?? 0));
        break;
      }
      case "ready": {
        const p = this.players.find((q) => q.id === id);
        if (!p) return;
        const want = m.v === true;
        const seats = this.players.filter((q) => q.ready).length;
        p.ready = want && (p.ready || seats < MAX_RACERS);
        this.sendRoster();
        break;
      }
      case "ping": {
        const p = this.players.find((q) => q.id === id);
        const rtt = Math.round(num(m.rtt, 0, 5000));
        if (p && Math.abs(p.ping - rtt) > 15) {
          p.ping = rtt;
          this.rosterDirty = 1;
        }
        conn.send({ t: "pong", c: num(m.c, 0, 1e12), h: now() } satisfies Msg);
        break;
      }
      case "call": {
        const i = Math.floor(num(m.i, 0, CALLS.length - 1));
        this.relay({ t: "call", from: id, i }, id);
        this.deliverCall(id, i);
        break;
      }
      case "result": {
        const r = m.r ?? ({} as CrewResult);
        const clean: CrewResult = { name: String(r.name ?? "").slice(0, 14), score: num(r.score, 0, 1e9), cash: num(r.cash, 0, 1e9), result: String(r.result ?? "").slice(0, 12), time: num(r.time, 0, 1e6) };
        this.results.set(id, clean);
        this.relay({ t: "result", id, r: clean }, id);
        this.emit();
        break;
      }
      case "app":
        if (typeof m.k === "string" && m.k.length < 16 && JSON.stringify(m.d ?? null).length < 4000) this.onApp?.(id, m.k, m.d);
        break;
      case "bye":
        this.drop(id, conn);
        break;
    }
  }

  private drop(id: string, conn?: DataConnection) {
    if (conn && this.conns.get(id) !== conn) return; // an old, replaced connection closing
    const open = this.conns.get(id);
    if (!this.conns.delete(id)) return;
    this.note(`member left ${id.slice(0, 5)}`);
    // make sure the other side knows too, so nobody is left half-connected
    window.setTimeout(() => open?.close(), 50);
    this.players = this.players.filter((p) => p.id !== id);
    this.states.delete(id);
    this.history.delete(id);
    this.skew.delete(id);
    this.heard.delete(id);
    this.results.delete(id);
    this.sendRoster();
  }

  private sendRoster() {
    this.rosterDirty = 0;
    this.relay({ t: "roster", players: this.players, room: this.room });
    this.emit();
  }

  private relay(msg: Msg, except?: string) {
    for (const [id, c] of this.conns) if (id !== except && c.open) c.send(msg);
  }

  private hostTick() {
    const t = now();
    for (const [id, at] of this.heard) if (t - at > this.memberTimeout) this.drop(id);
    if (this.rosterDirty) this.sendRoster();
  }

  // ---------------------------------------------------------------- member side
  private sendPing() {
    if (this.hostConn?.open) this.hostConn.send({ t: "ping", c: now(), rtt: this.ping } satisfies Msg);
  }

  private clientTick() {
    this.sendPing();
    if (this.status !== "online") return;
    const quiet = now() - this.lastHeard;
    const unstable = quiet > 4000;
    if (unstable !== this.unstable) {
      this.unstable = unstable;
      this.emit();
    }
    if (quiet > this.hostTimeout) this.fail("Connection to the host was lost.");
  }

  private clientData(m: Msg) {
    if (!m || typeof m !== "object" || typeof m.t !== "string") return;
    this.lastHeard = now();
    switch (m.t) {
      case "roster": {
        if (!Array.isArray(m.players) || !m.room) return;
        window.clearTimeout(this.joinTimer);
        this.players = m.players.slice(0, MAX_CREW);
        this.room = m.room;
        this.status = "online";
        for (const id of [...this.states.keys()]) {
          if (!this.players.some((p) => p.id === id)) {
            this.states.delete(id);
            this.history.delete(id);
            this.skew.delete(id);
          }
        }
        this.emit();
        break;
      }
      case "snap":
        if (!m.st || typeof m.st !== "object") return;
        for (const [id, raw] of Object.entries(m.st)) {
          const s = cleanState(raw);
          if (s && id !== this.myId) this.record(id, s);
        }
        break;
      case "pong": {
        const rtt = now() - num(m.c, 0, 1e12);
        this.ping = Math.round(rtt);
        // the quickest round trips give the most accurate clock estimate
        if (rtt <= this.bestRtt * 1.15 + 2) {
          this.bestRtt = Math.min(this.bestRtt, rtt);
          this.clockOffset = num(m.h, 0, 1e12) + rtt / 2 - now();
        }
        break;
      }
      case "start":
        this.results.clear();
        this.onStart?.(m.info);
        this.emit();
        break;
      case "call":
        this.deliverCall(m.from, m.i);
        break;
      case "result":
        this.results.set(m.id, m.r);
        this.emit();
        break;
      case "app":
        if (typeof m.k === "string") this.onApp?.(this.players.find((p) => p.host)?.id ?? "", m.k, m.d);
        break;
      case "full":
        this.fail(`That room is full (${m.max} drivers max).`);
        break;
    }
  }

  private deliverCall(from: string, i: number) {
    const text = CALLS[i];
    if (text) this.onCall?.(this.players.find((p) => p.id === from), text);
  }

  // ---------------------------------------------------------------- car state: history and smooth playback
  private record(id: string, s: NetState) {
    const t = now();
    // Map the sender's clock onto ours. The smallest (arrival - sent) seen is the cleanest estimate;
    // it creeps up slowly so a clock that drifts is followed.
    const raw = t - s.t;
    const prev = this.skew.get(id);
    const skew = prev === undefined || raw < prev || Math.abs(raw - prev) > 3000 ? raw : prev + 0.02;
    this.skew.set(id, skew);
    this.states.set(id, { s, at: t });
    let h = this.history.get(id);
    if (!h) this.history.set(id, (h = []));
    const lt = s.t + skew;
    if (h.length && lt <= h[h.length - 1].lt) return; // out of date
    h.push({ s, lt });
    if (h.length > 24) h.shift();
  }

  /** Smoothed state of another player: blended between received samples, briefly predicted when late. */
  view(id: string): View | null {
    const h = this.history.get(id), latest = this.states.get(id);
    if (!h || !h.length || !latest) return null;
    const t = now(), rt = t - INTERP_MS;
    const last = h[h.length - 1];
    const age = t - latest.at;
    if (rt >= last.lt) {
      const dt = Math.min(0.3, (rt - last.lt) / 1000);
      const s = last.s;
      return { x: s.x + s.vx * dt, y: s.y, z: s.z + s.vz * dt, yaw: s.yaw, vx: s.vx, vz: s.vz, st: s.st, age, s };
    }
    let i = h.length - 1;
    while (i > 0 && h[i - 1].lt > rt) i--;
    const b = h[i], a = h[i - 1] ?? b;
    const k = b.lt > a.lt ? Math.max(0, Math.min(1, (rt - a.lt) / (b.lt - a.lt))) : 1;
    const L = (p: number, q: number) => p + (q - p) * k;
    return {
      x: L(a.s.x, b.s.x), y: L(a.s.y, b.s.y), z: L(a.s.z, b.s.z), yaw: a.s.yaw + wrap(b.s.yaw - a.s.yaw) * k,
      vx: L(a.s.vx, b.s.vx), vz: L(a.s.vz, b.s.vz), st: L(a.s.st, b.s.st), age, s: b.s,
    };
  }

  // ---------------------------------------------------------------- shared API
  updateProfile(profile: Profile) {
    if (!this.online) return;
    const me = this.me;
    if (this.isHost) {
      const prof = cleanProfile(profile);
      if (me && (me.name !== prof.name || me.carId !== prof.carId || me.color !== prof.color || JSON.stringify(me.appearance ?? null) !== JSON.stringify(prof.appearance ?? null))) {
        Object.assign(me, prof, { name: this.uniqueName(prof.name, this.myId) });
        this.sendRoster();
      }
    } else this.hostConn?.send({ t: "profile", p: profile } satisfies Msg);
  }

  /** Sends this device's car state (rate limited; `force` bypasses the limit, e.g. for a finish line). */
  sendState(state: Omit<NetState, "t">, force = false) {
    if (!this.online) return;
    const t = now();
    if (!force && t - this.lastSent < SEND_MS) return;
    this.lastSent = t;
    const r = (v: number, k = 100) => Math.round(v * k) / k;
    const s: NetState = { ...state, t: Math.round(t), x: r(state.x), y: r(state.y), z: r(state.z), yaw: r(state.yaw, 1000), vx: r(state.vx), vz: r(state.vz), st: r(state.st) };
    if (this.isHost) {
      this.relay({ t: "snap", st: { [this.myId]: s } });
      this.onState?.(this.myId, s, s.t);
    } else if (this.hostConn?.open) this.hostConn.send({ t: "state", s } satisfies Msg);
  }

  /** Game-mode message. From the host it goes to everyone (or one player); from a member, to the host. */
  sendApp(kind: string, data: unknown, to?: string) {
    if (!this.online) return;
    const msg: Msg = { t: "app", k: kind, d: data };
    if (!this.isHost) this.hostConn?.send(msg);
    else if (to) this.conns.get(to)?.send(msg);
    else this.relay(msg);
  }

  /** Host only: change room settings (activity, track, laps, stage). */
  setRoom(patch: Partial<Room>) {
    if (!this.isHost || !this.online) return;
    this.room = { ...this.room, ...patch };
    if (patch.kind) for (const p of this.players) p.ready = p.host; // seats are handed out afresh
    this.sendRoster();
  }

  setReady(v: boolean) {
    if (!this.online || this.isHost) return;
    this.hostConn?.send({ t: "ready", v } satisfies Msg);
  }

  sendCall(i: number) {
    if (!this.online) return;
    if (this.isHost) this.relay({ t: "call", from: this.myId, i });
    else this.hostConn?.send({ t: "call", from: this.myId, i } satisfies Msg);
  }

  sendResult(r: CrewResult) {
    if (!this.online) return;
    this.results.set(this.myId, r);
    if (this.isHost) this.relay({ t: "result", id: this.myId, r });
    else this.hostConn?.send({ t: "result", id: this.myId, r } satisfies Msg);
    this.emit();
  }

  /** Crew leader only: starts an open-world run on every device at once. */
  startRun(info: StartInfo) {
    if (!this.isHost) return;
    this.results.clear();
    this.relay({ t: "start", info });
    this.onStart?.(info);
    this.emit();
  }

  leave() {
    if (this.hostConn?.open) this.hostConn.send({ t: "bye" } satisfies Msg);
    this.teardown();
    this.status = "offline";
    this.error = "";
    this.emit();
  }

  private teardown() {
    window.clearInterval(this.timer);
    window.clearTimeout(this.joinTimer);
    const conns = [...this.conns.values()], hostConn = this.hostConn, peer = this.peer;
    // give a final "bye" a moment to leave before the sockets close
    window.setTimeout(() => {
      for (const c of conns) c.close();
      hostConn?.close();
      peer?.destroy();
    }, 60);
    this.conns.clear();
    this.hostConn = null;
    this.peer = null;
    this.players = [];
    this.states.clear();
    this.history.clear();
    this.skew.clear();
    this.heard.clear();
    this.results.clear();
    this.isHost = false;
    this.myId = "";
    this.code = "";
    this.ping = 0;
    this.unstable = false;
    this.clockOffset = 0;
    this.bestRtt = Infinity;
    this.lastHeard = now();
    this.room = { kind: "crew", max: MAX_CREW, track: "downtown", laps: 3, stage: "lobby" };
  }
}
