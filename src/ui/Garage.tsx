import { useState, useSyncExternalStore } from "react";
import type { Progress } from "../game/progress";
import { CARS } from "../game/vehicles";
import { NO_UPGRADES } from "../game/player";
import {
  BODY_MODS, DECALS, PAINTS, PAINT_FINISHES, RIM_COLORS, RIM_STYLES, UPGRADE_KEYS, UPGRADE_LABEL,
  WHEEL_FINISHES, appearanceFromSettings, defaultAppearance, normalizeUpgrades, performanceStats, upgradeLevel, withAppearance,
  type UpgradeKey,
} from "../game/garage";
import type { BodyStyle, CarClass, CarId, Settings } from "../game/types";
import { COLLECTION_TIERS } from "../game/career";
import { money } from "./shared";

type Tab = "collection" | "style" | "performance" | "history";
interface ConfirmState { kind: "car" | "upgrade" | "sell"; id: CarId; key?: UpgradeKey; cost: number; label: string }

const BODY_LABEL: Record<BodyStyle, string> = { coupe: "Coupé", hatch: "Hatch", muscle: "Muscle", super: "Supercar", sedan: "Sedan", suv: "SUV", van: "Van", exotic: "Exotic", hyper: "Hypercar" };
const CAR_CLASS_LABEL: Record<CarClass, string> = { street: "Street", muscle: "Muscle", sports: "Sports", highperf: "High-Performance", supercar: "Supercar", hypercar: "Hypercar", prestige: "Prestige" };
const tabLabels: [Tab, string][] = [["collection", "Collection"], ["style", "Paint & body"], ["performance", "Performance"], ["history", "History"]];

function SectionLabel({ children }: { children: React.ReactNode }) {
  return <p className="mb-2 mt-5 font-display text-[10px] font-bold uppercase tracking-[0.28em] text-cyan-300/80">{children}</p>;
}

function StatLine({ label, stock, current, unit, digits = 1 }: { label: string; stock: number; current: number; unit: string; digits?: number }) {
  const format = (n: number) => `${n.toFixed(digits)}${unit}`;
  return (
    <div className="grid grid-cols-[1fr_auto_auto] items-center gap-3 border-b border-white/5 py-2 text-xs last:border-0">
      <span className="text-white/60">{label}</span>
      <span className="text-right tabular-nums text-white/40">{format(stock)}</span>
      <span className="w-24 text-right font-display font-bold tabular-nums text-amber-200">{format(current)}</span>
    </div>
  );
}

export function GaragePanel({ progress, settings, onChange, onPreview, onDrive, onDealership }: {
  progress: Progress; settings: Settings; onChange: (s: Settings) => void; onPreview: (id: CarId | null) => void; onDrive: () => void; onDealership?: () => void;
}) {
  useSyncExternalStore(progress.subscribe, progress.getVersion);
  const [view, setView] = useState<CarId>(settings.carId);
  const [tab, setTab] = useState<Tab>("collection");
  const [message, setMessage] = useState("");
  const [confirm, setConfirm] = useState<ConfirmState | null>(null);
  const [resetLook, setResetLook] = useState(false);
  const [resetAll, setResetAll] = useState(false);
  const d = progress.data;
  const spec = CARS.find((c) => c.id === view) ?? CARS[0];
  const owned = progress.owns(spec.id);
  const selected = settings.carId === spec.id;
  const active = owned && selected;
  const look = active ? appearanceFromSettings(settings) : defaultAppearance(spec);
  const upgrades = active ? settings.upgrades : NO_UPGRADES;
  const lockReason = owned ? null : progress.carLockReason(spec.id);
  const stockStats = performanceStats(spec, NO_UPGRADES);
  const currentStats = performanceStats(spec, upgrades);

  const pickCar = (id: CarId) => {
    setView(id); setMessage(""); setConfirm(null); setResetLook(false);
    if (progress.owns(id)) { progress.select(id); onPreview(null); }
    else onPreview(id);
  };
  const changeLook = (patch: Parameters<typeof withAppearance>[1]) => {
    if (!active) return;
    onChange(withAppearance(settings, patch, spec.body));
    setMessage("");
  };
  const requestCar = () => {
    if (lockReason) { setMessage(lockReason); return; }
    if (d.cash < spec.price) { setMessage("Not enough cash"); return; }
    setConfirm({ kind: "car", id: spec.id, cost: spec.price, label: `Buy ${spec.name}` });
  };
  const requestSell = () => {
    if (spec.id === "vesper" || !owned) return;
    setConfirm({ kind: "sell", id: spec.id, cost: Math.floor(spec.price * 0.35), label: `Sell ${spec.name}` });
  };
  const requestUpgrade = (key: UpgradeKey) => {
    const cost = progress.upgradeCost(spec.id, key);
    if (cost === null) { setMessage("Already maxed"); return; }
    if (d.cash < cost) { setMessage("Not enough cash"); return; }
    setConfirm({ kind: "upgrade", id: spec.id, key, cost, label: `${UPGRADE_LABEL[key]} level ${upgradeLevel(upgrades, key) + 1}` });
  };
  const acceptConfirm = () => {
    if (!confirm) return;
    const error = confirm.kind === "car" ? progress.buyCar(confirm.id)
      : confirm.kind === "sell" ? progress.sellCar(confirm.id) : progress.buyUpgrade(confirm.id, confirm.key!);
    setMessage(error ?? `${confirm.label} — complete`);
    if (!error && (confirm.kind === "car" || confirm.kind === "sell")) onPreview(null);
    setConfirm(null);
  };

  const carSelector = (
    <div className="mt-3 flex gap-1.5 overflow-x-auto pb-1">
      {CARS.map((car) => {
        const own = progress.owns(car.id), isView = car.id === spec.id;
        return <button key={car.id} onClick={() => pickCar(car.id)} title={own ? car.name : progress.carLockReason(car.id) ?? `Buy ${car.name}`}
          className={`min-w-[76px] rounded-lg border px-2 py-2 font-display text-[10px] font-bold transition ${isView ? "border-amber-300 bg-amber-300/15 text-amber-200" : "border-white/10 bg-white/5 text-white/55 hover:border-white/30"}`}>
          {own ? "" : "🔒 "}{car.name.replace(/ .*/, "")}
        </button>;
      })}
    </div>
  );

  const ownedCars = CARS.filter((c) => progress.owns(c.id));
  const collectionValue = ownedCars.reduce((s, c) => s + c.price, 0);
  const priciest = ownedCars.reduce<typeof spec | null>((best, c) => (!best || c.price > best.price ? c : best), null);
  const nextTier = COLLECTION_TIERS.find((tier) => d.owned.length < tier.count);
  const viewUpgrades = normalizeUpgrades(progress.data.cars[spec.id]?.upgrades);
  const viewUpgradeTotal = UPGRADE_KEYS.reduce((s, k) => s + upgradeLevel(viewUpgrades, k), 0);
  const modTotal = (id: CarId) => {
    const u = normalizeUpgrades(progress.data.cars[id]?.upgrades);
    return UPGRADE_KEYS.reduce((s, k) => s + upgradeLevel(u, k), 0);
  };

  const collection = (
    <>
      <div className="mt-3 rounded-2xl border border-white/10 bg-gradient-to-r from-amber-300/10 via-white/5 to-cyan-300/10 p-3" data-collection-header>
        <div className="flex items-start justify-between gap-2">
          <div>
            <p className="font-display text-base font-bold italic">Collection {ownedCars.length}/{CARS.length}</p>
            <p className="mt-0.5 text-[11px] text-white/55">Value <span className="font-bold text-amber-200">{money(collectionValue)}</span>{priciest && priciest.price > 0 ? ` • Priciest: ${priciest.name}` : ""}</p>
          </div>
          {onDealership && <button onClick={onDealership} className="shrink-0 rounded-lg bg-gradient-to-r from-amber-400 to-rose-500 px-3 py-2 font-display text-[11px] font-bold italic text-slate-950">🏎️ DEALERSHIP</button>}
        </div>
        <div className="mt-2 h-1.5 overflow-hidden rounded-full bg-white/10"><div className="h-full rounded-full bg-gradient-to-r from-amber-400 to-cyan-300 transition-all" style={{ width: `${Math.round((ownedCars.length / CARS.length) * 100)}%` }} /></div>
        <p className="mt-1.5 text-[10px] text-white/45">{nextTier ? `Own ${nextTier.count - d.owned.length} more car${nextTier.count - d.owned.length === 1 ? "" : "s"} for ${nextTier.title} (+${money(nextTier.cash)})` : "Every car in Fugitive Coast is yours 👑"}</p>
      </div>
      <div className="mt-3 grid grid-cols-2 gap-2">
        {CARS.map((car) => {
          const own = progress.owns(car.id), reason = own ? null : progress.carLockReason(car.id), isView = car.id === spec.id;
          const mods = own ? modTotal(car.id) : 0;
          return (
            <button key={car.id} onClick={() => pickCar(car.id)} data-car-card={car.id}
              className={`relative overflow-hidden rounded-2xl border p-3 text-left transition ${isView ? "border-amber-300 bg-amber-300/10" : "border-white/10 bg-white/5 hover:border-white/30"} ${reason ? "opacity-65" : ""}`}>
              <span className="absolute -right-5 -top-5 h-16 w-16 rounded-full opacity-50 blur-xl" style={{ background: car.color }} />
              <span className="block font-display text-sm font-bold italic">{car.name}</span>
              <span className="mt-0.5 block text-[10px] uppercase tracking-wider text-white/40">{CAR_CLASS_LABEL[car.cls]} • {BODY_LABEL[car.body]}</span>
              <span className="mt-2 block text-[11px] leading-snug text-white/55">{own ? settings.carId === car.id ? "✓ Selected" : "Owned" : reason ? `🔒 ${reason}` : money(car.price)}</span>
              <span className="mt-1 block text-[10px] tabular-nums text-cyan-200/70">{Math.round(car.topSpeed * 3.6)} km/h • {car.accel.toFixed(0)} accel{own && mods ? ` • ${mods}/24 mods` : ""}{priciest?.id === car.id && car.price > 0 ? " • ★ top value" : ""}</span>
            </button>
          );
        })}
      </div>
    </>
  );

  const stylePanel = active ? (
    <>
      <SectionLabel>Paint colour</SectionLabel>
      <div className="flex flex-wrap gap-2">
        {PAINTS.map((color) => <button key={color} aria-label={`Paint ${color}`} onClick={() => changeLook({ color })} className={`h-8 w-8 rounded-full border border-white/25 transition ${look.color === color ? "scale-110 ring-2 ring-amber-300 ring-offset-2 ring-offset-slate-900" : "hover:scale-110"}`} style={{ background: color }} />)}
      </div>
      <SectionLabel>Paint finish</SectionLabel>
      <div className="grid grid-cols-2 gap-1.5">
        {PAINT_FINISHES.map((finish) => <button key={finish.id} title={finish.description} onClick={() => changeLook({ finish: finish.id })} className={`rounded-lg border px-2 py-2 text-left font-display text-xs font-bold ${look.finish === finish.id ? "border-amber-300 bg-amber-300/15 text-amber-200" : "border-white/10 bg-white/5 text-white/60"}`}>{finish.label}</button>)}
      </div>
      <SectionLabel>Wheel design</SectionLabel>
      <div className="grid grid-cols-4 gap-1.5">
        {RIM_STYLES.map((name, index) => <button key={name} onClick={() => changeLook({ rim: index })} className={`rounded-lg py-2 font-display text-[11px] font-bold ${look.rim === index ? "bg-amber-400 text-slate-950" : "bg-white/8 text-white/60"}`}>{name}</button>)}
      </div>
      <SectionLabel>Wheel colour & finish</SectionLabel>
      <div className="flex flex-wrap gap-2">
        {RIM_COLORS.map((color) => <button key={color} aria-label={`Wheel ${color}`} onClick={() => changeLook({ rimColor: color })} className={`h-7 w-7 rounded-full border border-white/25 ${look.rimColor === color ? "ring-2 ring-cyan-300 ring-offset-2 ring-offset-slate-900" : ""}`} style={{ background: color }} />)}
      </div>
      <div className="mt-2 grid grid-cols-4 gap-1.5">
        {WHEEL_FINISHES.map((finish) => <button key={finish.id} title={finish.description} onClick={() => changeLook({ rimFinish: finish.id })} className={`rounded-lg py-2 font-display text-[10px] font-bold ${look.rimFinish === finish.id ? "bg-cyan-400 text-slate-950" : "bg-white/8 text-white/60"}`}>{finish.label}</button>)}
      </div>
      <SectionLabel>Body modifications</SectionLabel>
      <p className="mb-2 text-[11px] text-white/40">Only parts fitted to the {BODY_LABEL[spec.body]} geometry are shown.</p>
      <div className="grid grid-cols-2 gap-1.5">
        {BODY_MODS.filter((mod) => mod.styles.includes(spec.body)).map((mod) => <button key={mod.id} title={mod.description} onClick={() => changeLook({ bodyMod: mod.id })} className={`rounded-lg border px-2 py-2 text-left font-display text-xs font-bold ${look.bodyMod === mod.id ? "border-amber-300 bg-amber-300/15 text-amber-200" : "border-white/10 bg-white/5 text-white/60"}`}>{mod.label}</button>)}
      </div>
      <SectionLabel>Decals</SectionLabel>
      <div className="grid grid-cols-2 gap-1.5">
        {DECALS.filter((decal) => decal.styles.includes(spec.body)).map((decal) => <button key={decal.id} title={decal.description} onClick={() => changeLook({ decal: decal.id })} className={`rounded-lg border px-2 py-2 text-left font-display text-xs font-bold ${look.decal === decal.id ? "border-cyan-300 bg-cyan-300/15 text-cyan-200" : "border-white/10 bg-white/5 text-white/60"}`}>{decal.label}</button>)}
      </div>
      <button onClick={() => setResetLook(true)} className="mt-4 w-full rounded-xl border border-white/15 py-2 font-display text-xs font-bold text-white/50 hover:bg-white/10">Reset this car to factory finish</button>
      {resetLook && <div className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-xs text-amber-100"><p>Restore paint, wheels and body parts? Career progress is not changed.</p><div className="mt-2 flex gap-2"><button onClick={() => { changeLook(defaultAppearance(spec)); setResetLook(false); setMessage("Factory finish restored"); }} className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-slate-950">Reset look</button><button onClick={() => setResetLook(false)} className="rounded-lg border border-white/20 px-3 py-1.5">Cancel</button></div></div>}
    </>
  ) : (
    <div className="mt-5 rounded-2xl border border-white/10 bg-white/5 p-4 text-sm text-white/60">
      <p className="font-display text-lg font-bold text-white">{owned ? "Select this vehicle" : lockReason ? `Locked — ${lockReason}` : "Purchase this vehicle"}</p>
      <p className="mt-1">Customisation becomes available after the car is owned and selected.</p>
      {owned && <button onClick={() => pickCar(spec.id)} className="mt-3 rounded-xl bg-amber-400 px-4 py-2 font-display text-sm font-bold text-slate-950">Select car</button>}
    </div>
  );

  const performancePanel = (
    <>
      <div className="mt-3 grid grid-cols-[1fr_auto_auto] gap-3 border-b border-white/10 pb-2 text-[9px] font-bold uppercase tracking-widest text-white/35"><span>Specification</span><span className="text-right">Stock</span><span className="w-24 text-right">Current</span></div>
      <StatLine label="Top speed" stock={stockStats.topSpeed * 3.6} current={currentStats.topSpeed * 3.6} unit=" km/h" digits={0} />
      <StatLine label="Acceleration" stock={stockStats.accel} current={currentStats.accel} unit=" m/s²" />
      <StatLine label="Handling" stock={stockStats.handling} current={currentStats.handling} unit="" digits={2} />
      <StatLine label="Braking" stock={stockStats.brake} current={currentStats.brake} unit=" m/s²" digits={0} />
      <StatLine label="Tyre grip" stock={stockStats.grip} current={currentStats.grip} unit="×" digits={2} />
      <StatLine label="Nitro" stock={stockStats.nitro} current={currentStats.nitro} unit="" digits={2} />
      <SectionLabel>Performance upgrades</SectionLabel>
      <p className="mb-3 text-[11px] leading-snug text-white/40">Four bounded levels per system. Old speed and handling saves count toward transmission and suspension.</p>
      <div className="space-y-2">
        {UPGRADE_KEYS.map((key) => {
          const level = upgradeLevel(upgrades, key), cost = active ? progress.upgradeCost(spec.id, key) : null;
          return <div key={key} className="rounded-xl border border-white/8 bg-white/5 p-2.5">
            <div className="flex items-center gap-2"><span className="flex-1 font-display text-sm font-bold">{UPGRADE_LABEL[key]}</span><span className="font-display text-xs text-cyan-200">LV {level}/4</span></div>
            <div className="mt-2 flex gap-1">{[1, 2, 3, 4].map((n) => <span key={n} className={`h-1.5 flex-1 -skew-x-12 rounded-sm ${n <= level ? "bg-gradient-to-r from-cyan-300 to-amber-300" : "bg-white/10"}`} />)}</div>
            <button disabled={!active || cost === null || d.cash < cost} onClick={() => requestUpgrade(key)} className="mt-2 w-full rounded-lg bg-white/10 py-1.5 font-display text-xs font-bold text-amber-200 hover:bg-white/15 disabled:text-white/25 disabled:hover:bg-white/10">
              {!active ? "SELECT CAR" : cost === null ? "MAXED" : `UPGRADE • ${money(cost)}`}
            </button>
          </div>;
        })}
      </div>
    </>
  );

  const historyPanel = (
    <div className="mt-3">
      <p className="text-xs leading-relaxed text-white/45">Career cash only. Every successful purchase is recorded here; failed or duplicate purchases never deduct funds.</p>
      <div className="mt-3 space-y-2">
        {d.purchases.length === 0 && <p className="rounded-xl bg-white/5 p-4 text-center text-sm text-white/40">No garage purchases yet.</p>}
        {[...d.purchases].reverse().slice(0, 16).map((purchase) => <div key={purchase.id} className="flex items-center gap-3 rounded-xl bg-white/5 px-3 py-2.5">
          <span className="grid h-8 w-8 place-items-center rounded-lg bg-amber-300/15 text-amber-200">{purchase.kind === "car" ? "🏎️" : "⚙️"}</span>
          <div className="min-w-0 flex-1"><p className="truncate font-display text-sm font-bold">{purchase.name}</p><p className="text-[10px] text-white/40">{new Date(purchase.at).toLocaleDateString()} • {purchase.kind === "upgrade" ? UPGRADE_LABEL[purchase.key!] ?? "Upgrade" : "Vehicle"}</p></div>
          <span className="font-display text-sm font-bold text-emerald-300">−{money(purchase.cost)}</span>
        </div>)}
      </div>
      <button onClick={() => setResetAll(true)} className="mt-4 w-full rounded-xl border border-white/15 py-2 font-display text-xs font-bold text-white/50 hover:bg-white/10">Reset all garage customisations</button>
      {resetAll && <div className="mt-2 rounded-xl border border-amber-300/30 bg-amber-300/10 p-3 text-xs text-amber-100"><p>Reset every owned car’s paint, parts and upgrades? Ownership, cash and career progress stay intact.</p><div className="mt-2 flex gap-2"><button onClick={() => { progress.resetCustomizations(); setResetAll(false); setMessage("Garage customisations reset; career preserved"); }} className="rounded-lg bg-amber-400 px-3 py-1.5 font-bold text-slate-950">Reset garage</button><button onClick={() => setResetAll(false)} className="rounded-lg border border-white/20 px-3 py-1.5">Cancel</button></div></div>}
    </div>
  );

  return (
    <div className="rounded-3xl border border-white/10 bg-gradient-to-b from-slate-950/70 to-black/30 p-3 shadow-2xl shadow-black/30">
      <div className="flex items-start justify-between gap-3 rounded-2xl bg-gradient-to-r from-amber-300/10 via-white/5 to-cyan-300/10 p-3">
        <div><p className="font-display text-xl font-bold italic">{spec.name}</p><p className="mt-1 text-xs text-white/50">{spec.tagline} • {BODY_LABEL[spec.body]}</p></div>
        <div className="text-right"><p className="font-display text-lg font-bold text-emerald-300">{money(d.cash)}</p><p className="text-[9px] uppercase tracking-widest text-white/40">career cash</p></div>
      </div>
      {carSelector}
      <div className="mt-3 grid grid-cols-4 gap-1 rounded-xl bg-black/30 p-1">
        {tabLabels.map(([id, label]) => <button key={id} onClick={() => { setTab(id); setConfirm(null); }} className={`rounded-lg px-1 py-2 font-display text-[10px] font-bold ${tab === id ? "bg-amber-400 text-slate-950" : "text-white/50 hover:bg-white/10"}`}>{label}</button>)}
      </div>
      {tab === "collection" && <>{collection}<div className="mt-3 rounded-2xl bg-white/5 p-3"><p className="font-display text-lg font-bold italic">{spec.name}</p><p className="mb-2 text-xs text-white/50">{spec.tagline} • {CAR_CLASS_LABEL[spec.cls]}{spec.drive ? ` • ${spec.drive.toUpperCase()}` : ""}</p>{owned && <p className="mb-2 text-[11px] text-cyan-200/80">Installed upgrades: {viewUpgradeTotal}/24 levels</p>}{!owned && <button onClick={requestCar} disabled={!!lockReason} className="mt-2 w-full rounded-xl bg-gradient-to-r from-amber-400 to-rose-500 py-2.5 font-display text-base font-bold italic text-slate-950 disabled:from-slate-600 disabled:to-slate-600 disabled:text-white/50">{lockReason ?? `Buy for ${money(spec.price)}`}</button>}{owned && <><p className="text-xs text-emerald-300">{selected ? "✓ Selected for free roam, races and crew" : "Select this car to use it"}</p>{spec.id !== "vesper" && <button onClick={requestSell} className="mt-2 w-full rounded-xl border border-rose-300/25 py-2 font-display text-xs font-bold text-rose-200 hover:bg-rose-300/10">Sell car • refund {money(Math.floor(spec.price * 0.35))}</button>}</>}</div></>}
      {tab === "style" && stylePanel}
      {tab === "performance" && performancePanel}
      {tab === "history" && historyPanel}
      {message && <p role="status" className="mt-3 rounded-xl bg-amber-300/10 px-3 py-2 text-center text-xs text-amber-100">{message}</p>}
      {confirm && <div className="mt-3 rounded-2xl border border-amber-300/40 bg-amber-300/10 p-3"><p className="font-display text-sm font-bold text-amber-100">Confirm {confirm.label}?</p><p className="mt-1 text-xs text-white/55">{confirm.kind === "sell" ? `${money(confirm.cost)} will be refunded to career cash. Career events, XP and reputation stay intact.` : `${money(confirm.cost)} will be deducted from career cash. This cannot be undone.`}</p><div className="mt-2 flex gap-2"><button onClick={acceptConfirm} className="flex-1 rounded-lg bg-amber-400 py-2 font-display text-xs font-bold text-slate-950">{confirm.kind === "sell" ? "Confirm sale" : "Confirm purchase"}</button><button onClick={() => setConfirm(null)} className="flex-1 rounded-lg border border-white/20 py-2 font-display text-xs font-bold">Cancel</button></div></div>}
      <button disabled={!active} onClick={onDrive} className="mt-4 w-full rounded-xl bg-gradient-to-r from-cyan-400 to-amber-400 py-3 font-display text-base font-bold italic text-slate-950 disabled:from-slate-600 disabled:to-slate-600 disabled:text-white/40">DRIVE THIS CAR ▸</button>
      <p className="mt-2 text-center text-[10px] tracking-wider text-white/30">DRAG THE 3D VIEW TO ORBIT • SCROLL TO ZOOM</p>
    </div>
  );
}
