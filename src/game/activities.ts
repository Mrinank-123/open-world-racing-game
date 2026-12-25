import { HALF, PITCH, lineAt } from "./city";

/** Speed traps, drift zones and collectables are placed on fixed spots so records mean something. */
const downtownTraps = ([[5, 2.5], [3, 6.5], [7, 4.5], [8, 7.5], [2, 3.5], [6, 8.5]] as const).map(([i, j], n) => ({
  id: `trap${n}`, x: lineAt(i), z: -HALF + j * PITCH, axis: "z" as const,
}));
// the outer districts' cameras: expressways, the valley and the causeway island
export const TRAPS: { id: string; x: number; z: number; axis: "x" | "z" }[] = [
  ...downtownTraps,
  { id: "trapW", x: -720, z: 0, axis: "z" },
  { id: "trapS", x: -256, z: 576, axis: "x" },
  { id: "trapM", x: -648, z: 192, axis: "x" },
  { id: "trapC", x: 480, z: -96, axis: "z" },
];

export const DRIFT_ZONES = [
  { id: "dz0", name: "Westgate Slide", x: lineAt(3), z: lineAt(3), r: 26 },
  { id: "dz1", name: "Harbour Hairpin", x: lineAt(7), z: lineAt(5), r: 26 },
  { id: "dz2", name: "Union Square Skid", x: lineAt(5), z: lineAt(7), r: 26 },
  { id: "dz3", name: "Summit Sweeper", x: 40, z: -800, r: 32 },
  { id: "dz4", name: "Cargo Spin", x: -576, z: 192, r: 28 },
  { id: "dz5", name: "Pelican Roundabout", x: 480, z: 0, r: 28 },
];

const downtownParts = Array.from({ length: 16 }, (_, k) => {
  const i = 1 + ((k * 7) % 9), j = 1 + ((k * 4 + Math.floor(k / 3)) % 9);
  return { id: `part${k}`, x: lineAt(i) + (k % 2 ? 3.5 : -3.5), z: lineAt(j) + 16 + ((k * 13) % 28) };
});
// tucked away on the far roads of every outer district
const outerParts: [number, number][] = [
  [-716.5, -130], [-579.5, 250], [-384, -188.5], [-510, 100], [-716.5, 510], [-450, 451.5], [-128, 521.5], [30, 505], [125, 392],
  [394, 562], [672, 3], [577, -218], [479, 96], [-249, -462], [-10, -593], [228, -715], [-330, -637], [-679, -421],
];
export const PART_SPOTS = [...downtownParts, ...outerParts.map(([x, z], k) => ({ id: `part${16 + k}`, x, z }))];

export const TRAP_TIERS: [number, number, number] = [130, 170, 210];
export const ZONE_TIERS: [number, number, number] = [500, 1200, 2500];
export const JUMP_TIERS: [number, number, number] = [20, 35, 55];
export const BEACON_TIERS: [number, number, number] = [8000, 15000, 25000];

/** 0 = none, 1 = bronze, 2 = silver, 3 = gold */
export const medalFor = (value: number | undefined, tiers: readonly number[]) => (value === undefined ? 0 : tiers.filter((t) => value >= t).length);
export const MEDAL_NAME = ["—", "Bronze", "Silver", "Gold"];
export const MEDAL_ICON = ["○", "🥉", "🥈", "🥇"];

export interface ChallengeInfo {
  id: string; group: "trap" | "drift" | "jump" | "beacon"; name: string; sub: string; unit: string;
  record: string; tiers: [number, number, number]; spawn?: { x: number; z: number; yaw: number };
}

export function challengeList(streetName: (x: number, z: number) => string, ramps: { x: number; z: number; yaw: number; len: number }[]): ChallengeInfo[] {
  const out: ChallengeInfo[] = [];
  for (const t of TRAPS) {
    const spawn = t.axis === "z" ? { x: t.x - 1.75, z: t.z - 80, yaw: 0 } : { x: t.x - 62, z: t.z + 1.75, yaw: Math.PI / 2 };
    out.push({ id: t.id, group: "trap", name: `Speed Trap — ${streetName(t.x, t.z)}`, sub: "Hit the camera as fast as you can", unit: "km/h", record: `trap:${t.id}`, tiers: TRAP_TIERS, spawn });
  }
  for (const z of DRIFT_ZONES) {
    // approach along whichever road enters the ring from that side
    const east = z.id === "dz3" || z.id === "dz4";
    const spawn = z.id === "dz3" ? { x: 118, z: -793, yaw: -1.45 } : east ? { x: z.x - 62, z: z.z + 1.75, yaw: Math.PI / 2 } : { x: z.x - 1.75, z: z.z - 60, yaw: 0 };
    out.push({ id: z.id, group: "drift", name: `Drift Zone — ${z.name}`, sub: "Slide inside the ring to bank points", unit: "pts", record: `drift:${z.id}`, tiers: ZONE_TIERS, spawn });
  }
  const r = ramps[0];
  if (r) {
    const fx = Math.sin(r.yaw), fz = Math.cos(r.yaw);
    out.push({ id: "jump", group: "jump", name: "Long Jump", sub: "Launch off any ramp and fly the furthest", unit: "m", record: "jump", tiers: JUMP_TIERS, spawn: { x: r.x - fx * (r.len / 2 + 26), z: r.z - fz * (r.len / 2 + 26), yaw: r.yaw } });
  }
  out.push({ id: "beacon", group: "beacon", name: "Beacon Run", sub: "Eight beacons against the clock", unit: "pts", record: "beacon", tiers: BEACON_TIERS });
  return out;
}
