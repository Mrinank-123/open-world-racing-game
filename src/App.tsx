import { useCallback, useEffect, useMemo, useRef, useState, useSyncExternalStore } from "react";
import { loadImages } from "./game/assets";
import { Game } from "./game/engine";
import { Progress } from "./game/progress";
import { CARS } from "./game/vehicles";
import { appearanceFromSettings, defaultAppearance } from "./game/garage";
import { NO_UPGRADES } from "./game/player";
import type { CarId, HudState, RunStats, Settings, Toast } from "./game/types";
import { Net, type StartInfo } from "./net/net";
import { RaceSession, type RaceInfo } from "./net/race";
import { Menu, type Page, type StartOpts } from "./ui/Menu";
import { Hud } from "./ui/Hud";
import { WorldMap } from "./ui/WorldMap";
import { RaceResults } from "./ui/Race";
import { Loading, Pause, Results, Splash, Toasts } from "./ui/Screens";
import { Announcements } from "./ui/Announcements";

const inviteCode = () => /join=([A-Za-z0-9]{5})/.exec(window.location.hash)?.[1]?.toUpperCase() ?? null;
const driverProfile = (name: string, settings: Settings) => ({
  name: name.trim() || "Driver", carId: settings.carId, color: settings.color, appearance: appearanceFromSettings(settings),
});
type Screen = "splash" | "menu" | "game" | "results";

export default function App() {
  const mount = useRef<HTMLDivElement>(null);
  const netRef = useRef<Net>(null as unknown as Net);
  if (!netRef.current) netRef.current = new Net();
  const crew = netRef.current;
  const sesRef = useRef<RaceSession>(null as unknown as RaceSession);
  if (!sesRef.current) sesRef.current = new RaceSession(crew);
  const session = sesRef.current;
  const progRef = useRef<Progress>(null as unknown as Progress);
  if (!progRef.current) progRef.current = new Progress();
  const progress = progRef.current;
  useSyncExternalStore(crew.subscribe, crew.getVersion);
  useSyncExternalStore(progress.subscribe, progress.getVersion);

  // settings only change identity when their content changes, so progress updates mid-run never reset the world
  const key = JSON.stringify(progress.settings());
  const settings = useMemo<Settings>(() => JSON.parse(key), [key]);
  const profileAppearanceKey = JSON.stringify(appearanceFromSettings(settings));

  const [game, setGame] = useState<Game | null>(null);
  const [progressPct, setProgressPct] = useState(0);
  const [error, setError] = useState<string | null>(null);
  const [screen, setScreen] = useState<Screen>("splash");
  const [page, setPage] = useState<Page>("home");
  const [preview, setPreview] = useState<CarId | null>(null);
  const [paused, setPaused] = useState(false);
  const [worldMapOpen, setWorldMapOpen] = useState(false);
  const [muted, setMuted] = useState(false);
  const [hud, setHud] = useState<HudState | null>(null);
  const [stats, setStats] = useState<RunStats | null>(null);
  const [isBest, setIsBest] = useState(false);
  const [toasts, setToasts] = useState<Toast[]>([]);
  const pendingJoin = useRef(inviteCode());
  const settingsRef = useRef(settings);
  settingsRef.current = settings;
  const screenRef = useRef<Screen>(screen);
  screenRef.current = screen;
  const override = useRef<Partial<Settings> | null>(null);
  const bestAtStart = useRef(0);
  const lastStart = useRef<StartOpts>({});
  const beginRef = useRef<(o?: { info?: StartInfo } & StartOpts) => void>(() => {});
  const raceRef = useRef<(info: RaceInfo, slot: number, goLocal: number) => void>(() => {});

  // boot the engine once
  useEffect(() => {
    let alive = true;
    let instance: Game | null = null;
    (async () => {
      try {
        const images = await loadImages((p) => alive && setProgressPct(p * 0.5));
        if (!alive) return;
        setProgressPct(0.75);
        await new Promise((r) => setTimeout(r, 80));
        if (!alive || !mount.current) return;
        instance = new Game(mount.current, images, settingsRef.current, progress);
        instance.setCrew(crew);
        instance.setRace(session);
        instance.onResult = (s) => {
          setStats(s);
          setIsBest(s.score > 0 && s.score > bestAtStart.current);
          if (s.result !== "race") crew.sendResult({ name: progress.data.name, score: s.score, cash: s.cash, result: s.result, time: s.time });
          setScreen("results");
          setPaused(false);
        };
        crew.onStart = (info) => beginRef.current({ info });
        session.onStart = (info, slot, goLocal) => raceRef.current(info, slot, goLocal);
        // starting a mission from its marker in the world: bank the free-roam earnings first
        instance.onMission = (id) => {
          if (crew.online) return;
          instance!.bankRun();
          beginRef.current({ mission: id });
        };
        if (window.location.hash.includes("debug")) {
          const w = window as unknown as { __fc: Game; __net: Net; __progress: Progress; __race: RaceSession };
          w.__fc = instance;
          w.__net = crew;
          w.__progress = progress;
          w.__race = session;
        }
        setGame(instance);
      } catch (e) {
        console.error(e);
        if (alive) setError("Could not start the 3D engine. Please use a browser with WebGL enabled. " + (e instanceof Error ? e.message : ""));
      }
    })();
    return () => {
      alive = false;
      progress.flush();
      crew.leave();
      instance?.dispose();
    };
  }, [crew, progress, session]);

  // car shown in the 3D preview while browsing cars you do not own yet
  const engineSettings = useMemo<Settings>(() => {
    if (!preview) return settings;
    const spec = CARS.find((c) => c.id === preview) ?? CARS[0];
    const stock = defaultAppearance(spec);
    return { ...settings, carId: preview, color: stock.color, rim: stock.rim, rimColor: stock.rimColor, appearance: stock, upgrades: { ...NO_UPGRADES } };
  }, [settings, preview]);

  useEffect(() => {
    game?.applySettings(override.current ? { ...engineSettings, ...override.current } : engineSettings);
  }, [game, engineSettings]);

  // keep everyone's view of our car / name up to date
  useEffect(() => {
    if (crew.online) crew.updateProfile(driverProfile(progress.data.name, settings));
  }, [crew, progress, crew.status, settings.carId, settings.color, profileAppearanceKey, progress.data.name]);

  useEffect(() => {
    if (!game || screen !== "game") return;
    setHud(game.getHud());
    const id = window.setInterval(() => setHud(game.getHud()), 50);
    return () => window.clearInterval(id);
  }, [game, screen]);

  // reward toasts are shown on every screen
  useEffect(() => {
    if (!game) return;
    const id = window.setInterval(() => {
      const t = game.getToasts();
      setToasts((old) => (old.length === t.length && old.every((o, i) => o.id === t[i].id) ? old : [...t]));
    }, 200);
    return () => window.clearInterval(id);
  }, [game]);

  const pause = useCallback((p: boolean) => {
    setPaused(p);
    game?.setPaused(p, crew.online);
  }, [game, crew]);

  const openWorldMap = useCallback(() => {
    if (!game || crew.online || paused || !game.canOpenWorldMap()) return;
    setWorldMapOpen(true);
    game.setPaused(true);
  }, [game, crew, paused]);
  const closeWorldMap = useCallback(() => {
    setWorldMapOpen(false);
    if (!paused) game?.setPaused(false);
  }, [game, paused]);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape" || screen !== "game" || !game) return;
      if (worldMapOpen) {
        e.preventDefault();
        closeWorldMap();
      } else if (game.photo) game.togglePhoto();
      else pause(!paused);
    };
    const onHide = () => {
      if (document.hidden && screen === "game") pause(true);
    };
    window.addEventListener("keydown", onKey);
    document.addEventListener("visibilitychange", onHide);
    return () => {
      window.removeEventListener("keydown", onKey);
      document.removeEventListener("visibilitychange", onHide);
    };
  }, [game, screen, paused, pause, worldMapOpen, closeWorldMap]);

  // unlock audio on the first tap and give every button a click sound
  useEffect(() => {
    if (!game) return;
    const onDown = (e: PointerEvent) => {
      game.unlockAudio();
      if ((e.target as HTMLElement | null)?.closest?.("button")) game.uiClick();
    };
    window.addEventListener("pointerdown", onDown);
    return () => window.removeEventListener("pointerdown", onDown);
  }, [game]);

  const setSettings = useCallback((s: Settings) => progress.update(s), [progress]);

  /** Starts an open-world run on this device. `info` comes from the crew leader and applies to everyone. */
  const begin = (o: { info?: StartInfo } & StartOpts = {}) => {
    if (!game) return;
    (document.activeElement as HTMLElement | null)?.blur();
    setPaused(false);
    setWorldMapOpen(false);
    game.setPaused(false);
    const info = o.info;
    if (o.championship) {
      if (crew.online) return;
      game.bankRun();
      override.current = { mode: "mission" };
      bestAtStart.current = progress.data.best;
      setPreview(null);
      game.applySettings({ ...settingsRef.current, mode: "mission" });
      game.unlockAudio();
      lastStart.current = o;
      // Always resume the saved next round; a stale retry button cannot replay a
      // completed round or manufacture another championship payout.
      if (game.startChampionshipRound(o.championship.id)) {
        setHud(game.getHud());
        setScreen("game");
      }
      return;
    }
    const ov: Partial<Settings> = info ? { mode: info.mode, difficulty: info.difficulty, timeOfDay: info.timeOfDay, weather: info.weather } : o.mission ? { mode: "mission" } : o.mode ? { mode: o.mode } : {};
    override.current = Object.keys(ov).length ? ov : null;
    bestAtStart.current = progress.data.best;
    setPreview(null);
    game.applySettings({ ...settingsRef.current, ...ov });
    game.unlockAudio();
    lastStart.current = o;
    game.startRun({ seed: info?.seed, spawn: o.spawn, mission: o.mission, navigate: o.navigate });
    setHud(game.getHud());
    setScreen("game");
  };
  beginRef.current = begin;

  /** The host started a track race. Racers go to the grid; anyone not racing watches from the lobby. */
  const beginRace = (info: RaceInfo, slot: number, goLocal: number) => {
    if (!game) return;
    if (slot < 0) {
      if (screenRef.current === "game" || screenRef.current === "results") game.toMenu();
      setPage("race");
      setScreen("menu");
      return;
    }
    (document.activeElement as HTMLElement | null)?.blur();
    setPaused(false);
    setWorldMapOpen(false);
    game.setPaused(false);
    override.current = { mode: "race" };
    bestAtStart.current = progress.data.best;
    setPreview(null);
    game.applySettings({ ...settingsRef.current, mode: "race" });
    game.unlockAudio();
    game.startRace({ track: info.track, laps: info.laps, slot, goAt: goLocal });
    setHud(game.getHud());
    setScreen("game");
  };
  raceRef.current = beginRace;

  const start = (o: StartOpts = {}) => {
    if (!game) return;
    if (crew.online) {
      if (!crew.isHost || crew.room.kind === "race") return;
      const s = settingsRef.current;
      crew.startRun({ mode: o.mode ?? s.mode, difficulty: s.difficulty, timeOfDay: s.timeOfDay, weather: s.weather, seed: Math.floor(Math.random() * 1e9) });
    } else begin(o);
  };

  const toMenu = (to?: Page) => {
    setWorldMapOpen(false);
    const racing = override.current?.mode === "race";
    if (racing) session.quit();
    const banked = racing ? null : game?.bankRun();
    if (banked && (banked.cash > 0 || banked.rep > 0)) game?.reward("RUN BANKED", `+$${banked.cash.toLocaleString()}  •  +${banked.rep} XP`);
    setPaused(false);
    game?.setPaused(false);
    override.current = null;
    game?.applySettings(engineSettings);
    game?.toMenu();
    setPage(to ?? (racing || (crew.online && crew.room.kind === "race") ? "race" : crew.online ? "crew" : "home"));
    setScreen("menu");
  };

  // the room decides which lobby everyone is looking at
  const kind = crew.online ? crew.room.kind : null;
  useEffect(() => {
    if (screenRef.current !== "menu") return;
    if (kind === "race") setPage("race");
    else if (kind === "crew") setPage((p) => (p === "race" ? "crew" : p));
  }, [kind]);

  // the host vanished: never leave anyone stuck in a session that no longer exists
  const status = crew.status;
  useEffect(() => {
    if (status !== "error") return;
    session.reset();
    if (override.current?.mode === "race" && (screenRef.current === "game" || screenRef.current === "results")) toMenu("race");
    else if (screenRef.current === "game") game?.reward("CREW DISBANDED", "the leader left — you are driving solo");
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [status]);

  const newGame = () => {
    progress.reset();
    game?.refreshWorld();
    setPreview(null);
    setPage("home");
  };

  const enter = useCallback(() => {
    game?.unlockAudio();
    setScreen("menu");
    const code = pendingJoin.current;
    if (code) {
      pendingJoin.current = null;
      setPage("crew");
      void crew.join(code, driverProfile(progress.data.name, settingsRef.current));
      history.replaceState(null, "", window.location.pathname + window.location.search);
    }
  }, [game, crew, progress]);

  const retry = () => {
    const championship = lastStart.current.championship;
    if (championship && progress.championship(championship.id)?.completed) toMenu("career");
    else start(lastStart.current);
  };
  const leaveResults = () => lastStart.current.championship ? toMenu("career") : toMenu();
  const claimChampionship = (id: string) => {
    game?.claimChampionship(id);
    setStats((current) => current ? { ...current } : current);
  };

  return (
    <div className="relative h-full w-full overflow-hidden bg-[#05070c] text-white">
      <div ref={mount} className="absolute inset-0" />
      {!game && <Loading progress={progressPct} error={error} />}
      {game && screen === "splash" && <Splash best={progress.data.best} joinCode={pendingJoin.current} onEnter={enter} />}
      {game && screen === "menu" && (
        <Menu
          game={game} progress={progress} net={crew} session={session} settings={settings} page={page} muted={muted}
          onPage={setPage} onChange={setSettings} onPreview={setPreview} onStart={start} onNewGame={newGame}
          onMute={() => { game.toggleMute(); setMuted((m) => !m); }}
        />
      )}
      {game && screen === "game" && hud && <Hud hud={hud} game={game} onPause={() => pause(true)} onWorldMap={openWorldMap} />}
      {game && screen === "game" && worldMapOpen && <WorldMap game={game} onClose={closeWorldMap} />}
      {game && screen === "game" && paused && (
        <Pause settings={settings} onChange={setSettings} online={crew.online} onResume={() => pause(false)} onRestart={() => start(lastStart.current)} onMenu={() => toMenu()} />
      )}
      {game && screen === "results" && stats && (stats.result === "race"
        ? <RaceResults net={crew} session={session} stats={stats} onLobby={() => toMenu("race")} />
        : <Results stats={stats} isBest={isBest} net={crew} onAgain={retry} onMenu={leaveResults} onClaimChampionship={claimChampionship} />)}
      {game && <Toasts toasts={toasts} inGame={screen === "game"} />}
      {game && <Announcements progress={progress} onViewLadder={() => toMenu("ladder")} />}
    </div>
  );
}
