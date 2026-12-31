import { useEffect, useState, useSyncExternalStore } from "react";
import type { Progress } from "../game/progress";
import { CARS } from "../game/vehicles";
import { NO_UPGRADES } from "../game/player";
import { performanceStats } from "../game/garage";
import type { CarClass, CarId, CarSpec } from "../game/types";
import { money } from "./shared";

/**
 * Fugitive Coast Motors — the dealership shop floor.
 * Browsing, 3D preview and purchase all reuse the existing Garage systems:
 * the showroom preview override (App), progress.buyCar (atomic, duplicate-
 * safe) and carLockReason for requirement text. No second economy.
 */

const CLASS_ORDER: CarClass[] = ["street", "muscle", "sports", "highperf", "supercar", "hypercar", "prestige"];
const CLASS_LABEL: Record<CarClass, string> = {
  street: "Street & Starter", muscle: "Muscle", sports: "Modern Sports",
  highperf: "High-Performance", supercar: "Supercars", hypercar: "Hypercars", prestige: "Special Prestige",
};
const BODY_LABEL: Record<string, string> = {
  coupe: "Coupé", hatch: "Hatch", muscle: "Muscle", super: "Supercar",
  sedan: "Sedan", suv: "SUV", van: "Van", exotic: "Exotic", hyper: "Hypercar",
};
const DRIVE_LABEL: Record<string, string> = { fwd: "FWD", rwd: "RWD", awd: "AWD" };

function SpecBar({ label, value, max, display }: { label: string; value: number; max: number; display: string }) {
  const pct = Math.max(4, Math.min(100, Math.round((value / max) * 100)));
  return (
    <div className="flex items-center gap-2">
      <span className="w-20 shrink-0 text-[10px] uppercase tracking-wider text-white/45">{label}</span>
      <span className="h-1.5 flex-1 overflow-hidden rounded-full bg-white/10">
        <span className="block h-full rounded-full bg-gradient-to-r from-amber-400 to-rose-400" style={{ width: `${pct}%` }} />
      </span>
      <span className="w-16 shrink-0 text-right font-display text-[11px] font-bold tabular-nums text-amber-100">{display}</span>
    </div>
  );
}

export function DealershipPanel({ progress, onPreview, onBack, onGarage }: {
  progress: Progress;
  onPreview: (id: CarId | null) => void;
  onBack: () => void;
  onGarage: () => void;
}) {
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  const d = progress.data;
  const [cls, setCls] = useState<CarClass | "all">("all");
  const [viewId, setViewId] = useState<CarId>(() => CARS.find((c) => !progress.owns(c.id))?.id ?? "vesper");
  const [confirm, setConfirm] = useState(false);
  const [message, setMessage] = useState("");

  const spec: CarSpec = CARS.find((c) => c.id === viewId) ?? CARS[0];
  const owned = progress.owns(spec.id);
  const selected = d.sel === spec.id;
  const lockReason = owned ? null : progress.carLockReason(spec.id);
  const shortBy = Math.max(0, spec.price - d.cash);
  const stock = performanceStats(spec, NO_UPGRADES);

  // 3D preview: unowned cars render stock in the showroom; owned cars show
  // the player's actual car (or the selected car once chosen).
  useEffect(() => {
    onPreview(owned ? null : spec.id);
    setConfirm(false);
    setMessage("");
  }, [spec.id, owned, onPreview]);
  useEffect(() => () => onPreview(null), [onPreview]);

  const pick = (id: CarId) => setViewId(id);

  const buy = () => {
    const error = progress.buyCar(spec.id);
    setConfirm(false);
    setMessage(error ?? `${spec.name} is yours — welcome to the collection.`);
    if (!error) onPreview(null);
  };

  const selectCar = () => {
    progress.select(spec.id);
    onPreview(null);
    setMessage(`${spec.name} is now your active car.`);
  };

  const visible = cls === "all" ? CARS : CARS.filter((c) => c.cls === cls);
  const grouped = cls === "all"
    ? CLASS_ORDER.map((c) => ({ cls: c, cars: CARS.filter((car) => car.cls === c) })).filter((g) => g.cars.length)
    : [{ cls, cars: visible }];

  return (
    <div className="flex h-full flex-col">
      <div className="flex items-start justify-between gap-3 px-1 pt-1">
        <div>
          <p className="font-display text-[10px] font-bold uppercase tracking-[0.3em] text-amber-300/80">Fugitive Coast Motors</p>
          <h2 className="font-display text-2xl font-bold italic leading-tight">Dealership</h2>
          <p className="text-xs text-white/50">{d.owned.length}/{CARS.length} cars in your collection • drag the 3D view to orbit</p>
        </div>
        <div className="text-right">
          <p className="font-display text-xl font-bold text-emerald-300" data-dealer-cash>{money(d.cash)}</p>
          <p className="text-[9px] uppercase tracking-widest text-white/40">career cash</p>
        </div>
      </div>

      <div className="mt-3 flex gap-1.5 overflow-x-auto px-1 pb-1" data-dealer-filters>
        {(["all", ...CLASS_ORDER] as const).map((c) => {
          const count = c === "all" ? CARS.length : CARS.filter((car) => car.cls === c).length;
          const mine = c === "all" ? d.owned.length : CARS.filter((car) => car.cls === c && progress.owns(car.id)).length;
          const active = cls === c;
          return (
            <button key={c} onClick={() => setCls(c)} data-class-filter={c}
              className={`shrink-0 rounded-full border px-3 py-1.5 font-display text-[11px] font-bold transition ${active ? "border-amber-300 bg-amber-300 text-slate-950" : "border-white/15 bg-white/5 text-white/60 hover:border-white/40"}`}>
              {c === "all" ? "All cars" : CLASS_LABEL[c]} <span className={active ? "text-slate-700" : "text-white/35"}>{mine}/{count}</span>
            </button>
          );
        })}
      </div>

      <div className="mt-2 min-h-0 flex-1 overflow-y-auto px-1 pb-2">
        {grouped.map((group) => (
          <div key={group.cls} className="mt-3 first:mt-0">
            <p className="px-1 font-display text-[10px] font-bold uppercase tracking-[0.25em] text-cyan-300/70">{CLASS_LABEL[group.cls]}</p>
            <div className="mt-1.5 grid gap-1.5">
              {group.cars.map((car) => {
                const own = progress.owns(car.id);
                const reason = own ? null : progress.carLockReason(car.id);
                const isView = car.id === spec.id;
                return (
                  <button key={car.id} onClick={() => pick(car.id)} data-dealer-row={car.id}
                    className={`relative flex items-center gap-3 overflow-hidden rounded-2xl border px-3 py-2.5 text-left transition ${isView ? "border-amber-300 bg-amber-300/10" : "border-white/10 bg-white/5 hover:border-white/30"} ${reason ? "opacity-70" : ""}`}>
                    <span className="h-9 w-9 shrink-0 rounded-full border border-white/20" style={{ background: car.color }} />
                    <span className="min-w-0 flex-1">
                      <span className="block truncate font-display text-sm font-bold italic">{car.name}</span>
                      <span className="block truncate text-[10px] text-white/45">{car.tagline}</span>
                      <span className="block text-[10px] tabular-nums text-cyan-200/70">{Math.round(car.topSpeed * 3.6)} km/h • {car.accel.toFixed(0)} accel{car.drive ? ` • ${DRIVE_LABEL[car.drive]}` : ""}</span>
                    </span>
                    <span className="shrink-0 text-right">
                      {own
                        ? <span className="font-display text-[11px] font-bold text-emerald-300">{d.sel === car.id ? "✓ ACTIVE" : "OWNED"}</span>
                        : reason
                          ? <span className="block max-w-[110px] text-[10px] leading-tight text-rose-200/80">🔒 {reason}</span>
                          : <><span className="block font-display text-sm font-bold text-amber-200">{money(car.price)}</span>{car.price > d.cash ? <span className="block text-[9px] text-white/40">short {money(car.price - d.cash)}</span> : null}</>}
                    </span>
                  </button>
                );
              })}
            </div>
          </div>
        ))}
      </div>

      <div className="mt-1 rounded-3xl border border-amber-300/25 bg-slate-950/60 p-3" data-dealer-detail>
        <div className="flex items-start justify-between gap-3">
          <div className="min-w-0">
            <p className="truncate font-display text-xl font-bold italic">{spec.name}</p>
            <p className="text-[11px] text-white/50">{spec.tagline}</p>
            <p className="mt-0.5 text-[10px] uppercase tracking-wider text-cyan-300/70">{CLASS_LABEL[spec.cls]} • {BODY_LABEL[spec.body]}{spec.drive ? ` • ${DRIVE_LABEL[spec.drive]}${spec.drive === "awd" ? " launch traction" : spec.drive === "fwd" ? " eager eco-front" : ""}` : ""}</p>
          </div>
          <span className="h-10 w-10 shrink-0 rounded-full border border-white/25" style={{ background: spec.color }} />
        </div>

        <div className="mt-3 grid gap-1.5">
          <SpecBar label="Top speed" value={stock.topSpeed} max={100} display={`${Math.round(stock.topSpeed * 3.6)} km/h`} />
          <SpecBar label="Acceleration" value={spec.accel} max={45} display={`${spec.accel.toFixed(0)}`} />
          <SpecBar label="Handling" value={spec.handling} max={1.35} display={spec.handling.toFixed(2)} />
          <SpecBar label="Braking" value={spec.brake} max={1.3} display={`${spec.brake.toFixed(2)}×`} />
          <SpecBar label="Grip" value={spec.grip} max={1.3} display={`${spec.grip.toFixed(2)}×`} />
          <SpecBar label="Drift" value={spec.drift} max={1.5} display={`${spec.drift.toFixed(2)}×`} />
        </div>
        <p className="mt-1.5 text-[9px] text-white/35">Stock figures. Garage upgrades (engine, tyres, brakes…) improve every number in this panel.</p>

        {owned ? (
          <div className="mt-3">
            <p className="text-xs text-emerald-300">{selected ? "✓ This is your active car for free roam, races and crew." : "In your collection — make it your active car."}</p>
            <div className="mt-2 flex gap-2">
              {!selected && <button onClick={selectCar} data-select-car className="flex-1 rounded-xl bg-gradient-to-r from-cyan-400 to-amber-400 py-2.5 font-display text-sm font-bold italic text-slate-950">SELECT CAR</button>}
              <button onClick={onGarage} className="flex-1 rounded-xl border border-white/20 py-2.5 font-display text-sm font-bold hover:bg-white/10">OPEN GARAGE</button>
            </div>
          </div>
        ) : lockReason ? (
          <div className="mt-3">
            <p className="rounded-xl bg-rose-400/10 px-3 py-2.5 text-center text-xs font-bold text-rose-200" data-dealer-lock>🔒 {lockReason}</p>
            <p className="mt-2 text-center text-[10px] text-white/40">{money(spec.price)} once unlocked — keep climbing the Boss Ladder and Career HQ.</p>
          </div>
        ) : confirm ? (
          <div className="mt-3 rounded-2xl border border-amber-300/40 bg-amber-300/10 p-3">
            <p className="font-display text-sm font-bold text-amber-100">Confirm purchase of {spec.name}?</p>
            <p className="mt-1 text-xs text-white/55">{money(spec.price)} from career cash. Resale later refunds 35% — buy/sell farming cannot profit.</p>
            <div className="mt-2 flex gap-2">
              <button onClick={buy} data-confirm-buy className="flex-1 rounded-lg bg-amber-400 py-2 font-display text-xs font-bold text-slate-950">Confirm purchase</button>
              <button onClick={() => setConfirm(false)} className="flex-1 rounded-lg border border-white/20 py-2 font-display text-xs font-bold">Cancel</button>
            </div>
          </div>
        ) : (
          <div className="mt-3">
            <button onClick={() => (shortBy > 0 ? setMessage(`Not enough cash — short by ${money(shortBy)}. Win street events, drift zones, boss rematches and championships to earn.`) : setConfirm(true))}
              data-buy-car
              className="w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 py-3 font-display text-base font-bold italic text-slate-950">
              {shortBy > 0 ? `Earn ${money(shortBy)} more to afford this` : `Buy for ${money(spec.price)}`}
            </button>
            {shortBy > 0 && <p className="mt-1.5 text-center text-[10px] text-white/40">Short by {money(shortBy)} • repeatable earnings pay on the World Map and Boss Ladder rematches.</p>}
          </div>
        )}
        {message && <p role="status" className="mt-2 rounded-xl bg-cyan-300/10 px-3 py-2 text-center text-xs text-cyan-100">{message}</p>}
      </div>

      <button onClick={onBack} aria-label="Back to menu" className="mt-3 rounded-xl border border-white/15 py-2 font-display text-xs font-bold text-white/60 hover:bg-white/10">← BACK TO MENU</button>
    </div>
  );
}
