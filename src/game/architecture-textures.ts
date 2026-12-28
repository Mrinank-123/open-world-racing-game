import * as THREE from "three";
import { canvas2d, canvasTex, rng } from "./textures";

type Ctx = CanvasRenderingContext2D;
export type ArchitectureStyle = "glass" | "stone" | "brick" | "modern";

function noise(ctx: Ctx, w: number, h: number, seed: number, count: number, light: string, dark: string) {
  const r = rng(seed);
  for (let i = 0; i < count; i++) {
    ctx.fillStyle = r() < 0.5 ? light : dark;
    const s = 0.5 + r() * 2.5;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

/** Neutral, tileable cladding. Window openings are real geometry, not painted on this map. */
function cladding(style: ArchitectureStyle) {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const r = rng(8100 + style.length * 97);
  if (style === "brick") {
    ctx.fillStyle = "#b9a99a"; ctx.fillRect(0, 0, S, S);
    const bh = 32, bw = 72;
    for (let y = 0; y < S; y += bh) for (let x = -bw; x < S + bw; x += bw) {
      const xx = x + (y / bh % 2) * bw / 2, v = 112 + Math.floor(r() * 42);
      ctx.fillStyle = `rgb(${v + 28},${v - 4},${v - 20})`;
      ctx.fillRect(xx + 2, y + 2, bw - 4, bh - 4);
      ctx.fillStyle = "rgba(255,235,215,.10)"; ctx.fillRect(xx + 3, y + 3, bw - 6, 2);
    }
  } else if (style === "stone") {
    ctx.fillStyle = "#c8c2b8"; ctx.fillRect(0, 0, S, S);
    const bh = 64, bw = 128;
    for (let y = 0; y < S; y += bh) for (let x = -bw; x < S + bw; x += bw) {
      const xx = x + (y / bh % 2) * bw / 2, v = 174 + Math.floor(r() * 28);
      ctx.fillStyle = `rgb(${v + 5},${v + 1},${v - 7})`;
      ctx.fillRect(xx + 2, y + 2, bw - 4, bh - 4);
      ctx.fillStyle = "rgba(255,255,245,.13)"; ctx.fillRect(xx + 3, y + 3, bw - 6, 2);
      ctx.fillStyle = "rgba(70,65,60,.10)"; ctx.fillRect(xx + 3, y + bh - 5, bw - 6, 2);
    }
  } else if (style === "glass") {
    ctx.fillStyle = "#607785"; ctx.fillRect(0, 0, S, S);
    for (let x = 0; x < S; x += 64) {
      const g = ctx.createLinearGradient(x, 0, x + 64, 0);
      g.addColorStop(0, "#405866"); g.addColorStop(.18, "#8da3ae"); g.addColorStop(.8, "#607987"); g.addColorStop(1, "#344c5c");
      ctx.fillStyle = g; ctx.fillRect(x + 2, 0, 60, S);
      ctx.fillStyle = "rgba(238,248,255,.32)"; ctx.fillRect(x + 3, 0, 2, S);
    }
    for (let y = 0; y < S; y += 128) { ctx.fillStyle = "rgba(35,52,65,.32)"; ctx.fillRect(0, y, S, 3); }
  } else {
    ctx.fillStyle = "#c5c5c0"; ctx.fillRect(0, 0, S, S);
    for (let y = 0; y < S; y += 128) for (let x = 0; x < S; x += 128) {
      const v = 174 + Math.floor(r() * 24);
      ctx.fillStyle = `rgb(${v},${v + 1},${v})`; ctx.fillRect(x + 2, y + 2, 124, 124);
      ctx.fillStyle = "rgba(255,255,255,.16)"; ctx.fillRect(x + 3, y + 3, 122, 2);
    }
    ctx.strokeStyle = "rgba(70,75,78,.25)"; ctx.lineWidth = 2;
    for (let i = 0; i <= S; i += 128) { ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, S); ctx.stroke(); ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(S, i); ctx.stroke(); }
  }
  noise(ctx, S, S, 8200 + style.length, 6500, "rgba(255,255,255,.10)", "rgba(30,35,40,.10)");
  return canvasTex(c);
}

/** Four window treatments: clear, reflective, warm-lit and cool-lit. */
function windows(kind: "glass" | "masonry") {
  const S = 1024, half = S / 2;
  const [c, ctx] = canvas2d(S, S);
  const [e, ex] = canvas2d(S, S);
  ex.fillStyle = "#000"; ex.fillRect(0, 0, S, S);
  for (let variant = 0; variant < 4; variant++) {
    const ox = (variant % 2) * half, oy = Math.floor(variant / 2) * half;
    ctx.save(); ctx.translate(ox, oy);
    ctx.fillStyle = kind === "glass" || variant === 0 ? "#26333d" : "#c4c0b6"; ctx.fillRect(0, 0, half, half);
    ctx.fillStyle = "#101a23"; ctx.fillRect(kind === "glass" ? 10 : 18, kind === "glass" ? 10 : 18, half - (kind === "glass" ? 20 : 36), half - (kind === "glass" ? 20 : 36));
    const g = ctx.createLinearGradient(25, 25, half - 25, half - 25);
    if (variant === 2) { g.addColorStop(0, "#ffd58e"); g.addColorStop(.55, "#c88c4e"); g.addColorStop(1, "#5b4638"); }
    else if (variant === 3) { g.addColorStop(0, "#c4e5ff"); g.addColorStop(.55, "#7899b5"); g.addColorStop(1, "#354b61"); }
    else { g.addColorStop(0, variant === 1 ? "#b9d9e9" : "#718b9d"); g.addColorStop(.42, variant === 1 ? "#6f9fb8" : "#344e62"); g.addColorStop(1, "#172b3a"); }
    ctx.fillStyle = g; ctx.fillRect(28, 28, half - 56, half - 56);
    // Reflected sky streaks and interior depth make the glass readable at street level.
    ctx.save(); ctx.beginPath(); ctx.rect(28, 28, half - 56, half - 56); ctx.clip();
    ctx.fillStyle = kind === "glass" ? "rgba(225,244,255,.045)" : "rgba(225,244,255,.07)";
    ctx.beginPath(); ctx.moveTo(40, 300); ctx.lineTo(300, 30); ctx.lineTo(390, 30); ctx.lineTo(80, 470); ctx.closePath(); ctx.fill();
    const depth = ctx.createLinearGradient(0, 28, 0, half - 28);
    depth.addColorStop(0, "rgba(8,18,27,0)"); depth.addColorStop(1, "rgba(8,18,27,.20)");
    ctx.fillStyle = depth; ctx.fillRect(28, 28, half - 56, half - 56);
    if (variant >= 2 && kind === "masonry") {
      ctx.fillStyle = "rgba(40,28,22,.38)";
      for (let x = 55; x < half - 40; x += 72) ctx.fillRect(x, 210 + (x % 3) * 20, 34, 150);
    }
    ctx.restore();
    ctx.fillStyle = kind === "glass" ? "#52636d" : variant === 0 ? "#1b2732" : "#d8d2c5";
    if (kind === "glass") {
      ctx.fillRect(half / 2 - 4, 10, 8, half - 20);
      ctx.fillRect(10, half * 0.62, half - 20, 5);
    } else {
      ctx.fillRect(half / 2 - 7, 20, 14, half - 40);
      ctx.fillRect(20, half / 2 - 6, half - 40, 12);
    }
    ctx.fillStyle = "rgba(255,255,255,.28)"; ctx.fillRect(22, 22, half - 44, 3);
    ctx.fillStyle = "rgba(0,0,0,.28)"; ctx.fillRect(20, half - 25, half - 40, 7);
    ctx.restore();
    if (variant >= 2) {
      ex.save(); ex.translate(ox, oy);
      const eg = ex.createLinearGradient(28, 28, half - 28, half - 28);
      eg.addColorStop(0, variant === 2 ? "#ffd28a" : "#b9dcff"); eg.addColorStop(1, variant === 2 ? "#8b4c24" : "#4b6f96");
      ex.fillStyle = eg; ex.fillRect(28, 28, half - 56, half - 56);
      ex.fillStyle = "#000";
      if (kind === "glass") {
        ex.fillRect(half / 2 - 4, 10, 8, half - 20); ex.fillRect(10, half * 0.62, half - 20, 5);
      } else {
        ex.fillRect(half / 2 - 7, 20, 14, half - 40); ex.fillRect(20, half / 2 - 6, half - 40, 12);
        for (let x = 55; x < half - 40; x += 72) ex.fillRect(x, 210 + (x % 3) * 20, 34, 150);
      }
      ex.restore();
    }
  }
  const map = canvasTex(c), emissive = canvasTex(e);
  map.wrapS = map.wrapT = THREE.ClampToEdgeWrapping;
  emissive.wrapS = emissive.wrapT = THREE.ClampToEdgeWrapping;
  return { map, emissive };
}

/** Four complete shopfronts, including doors, interiors, frames and illuminated signs. */
function storefronts() {
  const W = 2048, H = 512, cell = 512;
  const [c, ctx] = canvas2d(W, H);
  const [e, ex] = canvas2d(W, H);
  ex.fillStyle = "#000"; ex.fillRect(0, 0, W, H);
  const names = ["BAY BOOKS", "NOVA MARKET", "HARBOR CAFÉ", "TIDE RECORDS"];
  const colors = ["#173e52", "#6b2832", "#285c4c", "#493260"];
  for (let i = 0; i < 4; i++) {
    const x = i * cell;
    ctx.fillStyle = "#202a31"; ctx.fillRect(x, 0, cell, H);
    ctx.fillStyle = colors[i]; ctx.fillRect(x + 12, 12, cell - 24, 82);
    ctx.fillStyle = "#f4e7c8";
    ctx.font = "700 30px Arial"; ctx.textAlign = "center"; ctx.textBaseline = "middle"; ctx.fillText(names[i], x + cell / 2, 54);
    const g = ctx.createLinearGradient(x, 100, x + cell, H);
    g.addColorStop(0, "#8fb5c4"); g.addColorStop(.45, "#375565"); g.addColorStop(1, "#142b38");
    ctx.fillStyle = g; ctx.fillRect(x + 24, 108, cell - 48, H - 132);
    // Interior shelves and warm pools of light behind the glass.
    ctx.fillStyle = "rgba(255,196,112,.32)"; ctx.fillRect(x + 36, 130, cell - 72, 74);
    for (let row = 0; row < 3; row++) {
      ctx.fillStyle = "rgba(25,31,34,.65)"; ctx.fillRect(x + 48, 220 + row * 70, cell - 96, 9);
      for (let k = 0; k < 7; k++) {
        ctx.fillStyle = ["#d9a441", "#b84b3e", "#4c9b83", "#d8d0b8"][(k + row + i) % 4];
        ctx.fillRect(x + 58 + k * 55, 174 + row * 70, 28, 42);
      }
    }
    ctx.fillStyle = "#17232c"; ctx.fillRect(x + cell - 142, 128, 104, H - 152);
    ctx.fillStyle = "#76939e"; ctx.fillRect(x + cell - 132, 144, 84, 190);
    ctx.fillStyle = "#d7b46a"; ctx.fillRect(x + cell - 62, 350, 6, 22);
    ctx.fillStyle = "#c8d1d2"; ctx.fillRect(x + 20, 108, 8, H - 132); ctx.fillRect(x + cell - 28, 108, 8, H - 132);
    ctx.fillRect(x + 20, 108, cell - 40, 8); ctx.fillRect(x + 20, H - 24, cell - 40, 8);
    ctx.fillStyle = "rgba(230,248,255,.14)";
    ctx.beginPath(); ctx.moveTo(x + 45, 420); ctx.lineTo(x + 230, 115); ctx.lineTo(x + 290, 115); ctx.lineTo(x + 100, 470); ctx.closePath(); ctx.fill();
    ex.save(); ex.translate(x, 0);
    const eg = ex.createLinearGradient(0, 100, cell, H);
    eg.addColorStop(0, "#ffd49a"); eg.addColorStop(1, "#8b572f");
    ex.fillStyle = eg; ex.fillRect(24, 108, cell - 48, H - 132);
    ex.fillStyle = "#000"; ex.fillRect(cell - 142, 128, 104, H - 152); ex.fillRect(20, 108, 8, H - 132); ex.fillRect(cell - 28, 108, 8, H - 132);
    ex.fillStyle = "#ffd58a"; ex.fillRect(12, 12, cell - 24, 82);
    ex.restore();
  }
  const map = canvasTex(c), emissive = canvasTex(e);
  map.wrapS = map.wrapT = THREE.RepeatWrapping; emissive.wrapS = emissive.wrapT = THREE.RepeatWrapping;
  return { map, emissive };
}

export function architectureTextures() {
  const walls = {} as Record<ArchitectureStyle, THREE.Texture>;
  for (const style of ["glass", "stone", "brick", "modern"] as const) walls[style] = cladding(style);
  return { walls, windows: { glass: windows("glass"), masonry: windows("masonry") }, storefronts: storefronts() };
}
