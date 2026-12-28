import * as THREE from "three";

type Ctx = CanvasRenderingContext2D;

export function rng(seed: number) {
  let a = seed >>> 0;
  return () => {
    a = (a + 0x6d2b79f5) | 0;
    let t = Math.imul(a ^ (a >>> 15), 1 | a);
    t = (t + Math.imul(t ^ (t >>> 7), 61 | t)) ^ t;
    return ((t ^ (t >>> 14)) >>> 0) / 4294967296;
  };
}

export function canvas2d(w: number, h: number): [HTMLCanvasElement, Ctx] {
  const c = document.createElement("canvas");
  c.width = w;
  c.height = h;
  return [c, c.getContext("2d")!];
}

export function canvasTex(c: HTMLCanvasElement, srgb = true) {
  const t = new THREE.CanvasTexture(c);
  t.wrapS = t.wrapT = THREE.RepeatWrapping;
  if (srgb) t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = 8;
  return t;
}

export function imageTex(img: HTMLImageElement) {
  const [c, ctx] = canvas2d(img.width, img.height);
  ctx.drawImage(img, 0, 0);
  return canvasTex(c);
}

function speckle(ctx: Ctx, w: number, h: number, n: number, r: () => number, colors: string[], size = 2) {
  for (let i = 0; i < n; i++) {
    ctx.fillStyle = colors[Math.floor(r() * colors.length)];
    const s = 0.5 + r() * size;
    ctx.fillRect(r() * w, r() * h, s, s);
  }
}

// ---------------------------------------------------------------- facades
export type Span = [number, number];

export function facadeTextures(img: HTMLImageElement, cols: Span[], rows: Span[], seed: number, litProb: number) {
  const w = img.width, h = img.height;
  const r = rng(seed);
  const [e, ex] = canvas2d(w, h);
  ex.fillStyle = "#000";
  ex.fillRect(0, 0, w, h);
  for (const [y0, y1] of rows) {
    for (const [x0, x1] of cols) {
      if (r() > litProb) continue;
      const x = x0 * w, y = y0 * h, ww = (x1 - x0) * w, hh = (y1 - y0) * h;
      const warm = r() < 0.72;
      const k = 0.6 + r() * 0.4;
      const rgb = (m: number) =>
        warm ? `rgb(${255 * m},${190 * m},${112 * m})` : `rgb(${180 * m},${214 * m},${255 * m})`;
      ex.save();
      ex.beginPath();
      ex.rect(x, y, ww, hh);
      ex.clip();
      const g = ex.createLinearGradient(x, y, x, y + hh);
      g.addColorStop(0, rgb(k));
      g.addColorStop(1, rgb(k * 0.62));
      ex.fillStyle = g;
      ex.fillRect(x, y, ww, hh);
      ex.globalCompositeOperation = "multiply";
      ex.globalAlpha = 0.72;
      ex.drawImage(img, 0, 0);
      ex.globalAlpha = 1;
      ex.globalCompositeOperation = "lighter";
      ex.fillStyle = rgb(k * 0.16);
      ex.fillRect(x, y, ww, hh);
      ex.globalCompositeOperation = "source-over";
      if (r() < 0.35) {
        ex.fillStyle = "rgba(0,0,0,0.6)";
        ex.fillRect(x, y, ww, hh * (0.2 + r() * 0.45));
      }
      ex.restore();
    }
  }
  return { map: imageTex(img), emissive: canvasTex(e) };
}

// ---------------------------------------------------------------- roads
function tileAsphalt(ctx: Ctx, asphalt: HTMLImageElement, w: number, h: number, tile: number) {
  for (let y = 0; y < h; y += tile) for (let x = 0; x < w; x += tile) ctx.drawImage(asphalt, x, y, tile, tile);
  // Keep the aggregate readable instead of crushing the road into a flat black plane.
  ctx.fillStyle = "rgba(10,11,15,0.32)";
  ctx.fillRect(0, 0, w, h);
  speckle(ctx, w, h, Math.round((w * h) / 600), rng(71), ["rgba(190,190,184,0.04)", "rgba(5,7,10,0.07)"], 1.5);
}

/** 14 m wide x 50 m long road segment with lane paint and crosswalks. */
export function roadSegmentTex(asphalt: HTMLImageElement) {
  const W = 512, ppm = W / 14, H = Math.round(50 * ppm);
  const [c, ctx] = canvas2d(W, H);
  tileAsphalt(ctx, asphalt, W, H, 5 * ppm);
  for (const lane of [1.75, 5.25, 8.75, 12.25]) {
    for (const off of [-0.8, 0.8]) {
      const x = (lane + off) * ppm;
      const g = ctx.createLinearGradient(x - 16, 0, x + 16, 0);
      g.addColorStop(0, "rgba(0,0,0,0)");
      g.addColorStop(0.5, "rgba(0,0,0,0.18)");
      g.addColorStop(1, "rgba(0,0,0,0)");
      ctx.fillStyle = g;
      ctx.fillRect(x - 16, 0, 32, H);
    }
  }
  const rect = (x: number, y: number, w: number, h: number, col: string) => {
    ctx.fillStyle = col;
    ctx.fillRect(x * ppm, y * ppm, w * ppm, h * ppm);
  };
  const white = "rgba(218,220,213,0.76)", yellow = "rgba(218,165,35,0.82)";
  rect(0.3, 0, 0.14, 50, white);
  rect(13.56, 0, 0.14, 50, white);
  rect(6.76, 4.4, 0.13, 41.2, yellow);
  rect(7.11, 4.4, 0.13, 41.2, yellow);
  for (let s = 7; s < 42; s += 8) {
    rect(3.43, s, 0.14, 3.2, white);
    rect(10.43, s, 0.14, 3.2, white);
  }
  for (let x = 0.75; x < 13.2; x += 1.08) {
    rect(x, 0.6, 0.56, 2.8, white);
    rect(x, 46.6, 0.56, 2.8, white);
  }
  rect(0.45, 45.3, 6.3, 0.42, white);
  rect(7.25, 4.28, 6.3, 0.42, white);
  const r = rng(7);
  speckle(ctx, W, H, 5000, r, ["rgba(45,46,52,0.28)", "rgba(20,20,24,0.25)"], 2);
  // Small repairs, drains and worn paint keep the grid from looking newly printed.
  ctx.fillStyle = "rgba(20,22,25,0.20)";
  ctx.fillRect(0.4 * ppm, 31.2 * ppm, 5.8 * ppm, 0.7 * ppm);
  ctx.fillRect(8.1 * ppm, 17.4 * ppm, 4.9 * ppm, 0.45 * ppm);
  for (const x of [0.62, 13.1]) for (const y of [12.5, 35.5]) {
    ctx.fillStyle = "rgba(12,14,16,0.72)";
    ctx.fillRect(x * ppm, y * ppm, 0.42 * ppm, 1.1 * ppm);
    ctx.strokeStyle = "rgba(130,135,136,0.35)";
    ctx.lineWidth = 1;
    for (let k = 1; k < 5; k++) {
      ctx.beginPath(); ctx.moveTo(x * ppm, (y + k * 0.2) * ppm); ctx.lineTo((x + 0.42) * ppm, (y + k * 0.2) * ppm); ctx.stroke();
    }
  }
  ctx.strokeStyle = "rgba(8,8,10,0.5)";
  ctx.lineWidth = 1.3;
  for (let i = 0; i < 16; i++) {
    let x = r() * W, y = r() * H;
    ctx.beginPath();
    ctx.moveTo(x, y);
    for (let k = 0; k < 9; k++) {
      x += (r() - 0.5) * 28;
      y += r() * 22;
      ctx.lineTo(x, y);
    }
    ctx.stroke();
  }
  return canvasTex(c);
}

/** Plain 14 m wide two-way road, 16 m long, for the roads outside downtown. */
export function laneTex(asphalt: HTMLImageElement) {
  const W = 512, ppm = W / 14, H = Math.round(16 * ppm);
  const [c, ctx] = canvas2d(W, H);
  tileAsphalt(ctx, asphalt, W, H, 5 * ppm);
  const rect = (x: number, y: number, w: number, h: number, color: string) => {
    ctx.fillStyle = color;
    ctx.fillRect(x * ppm, y * ppm, w * ppm, h * ppm);
  };
  // Continuous edge lines, a double centre line and separated lane dashes remain
  // readable on the long ribbon roads as well as on the downtown grid.
  rect(0.42, 0, 0.18, 16, "rgba(225,226,218,0.82)");
  rect(13.40, 0, 0.18, 16, "rgba(225,226,218,0.82)");
  rect(6.72, 0, 0.15, 16, "rgba(226,174,40,0.88)");
  rect(7.13, 0, 0.15, 16, "rgba(226,174,40,0.88)");
  for (const x of [3.43, 10.43]) {
    for (let y = 1.2; y < 15; y += 4.2) rect(x, y, 0.15, 2.5, "rgba(225,226,218,0.72)");
  }
  // Rumble strips and a few worn patches make the bridge/highway cross-section legible.
  for (const x of [0.72, 13.02]) for (let y = 0; y < 16; y += 0.42) rect(x, y, 0.22, 0.20, "rgba(35,37,40,0.24)");
  speckle(ctx, W, H, 5200, rng(73), ["rgba(10,12,14,0.16)", "rgba(220,220,210,0.10)"], 2);
  rect(4.8, 10.8, 1.3, 0.18, "rgba(20,22,24,0.22)");
  rect(8.4, 5.1, 1.8, 0.15, "rgba(20,22,24,0.18)");
  return canvasTex(c);
}

export function intersectionTex(asphalt: HTMLImageElement) {
  const [c, ctx] = canvas2d(512, 512);
  tileAsphalt(ctx, asphalt, 512, 512, (512 / 14) * 5);
  const manhole = (x: number, y: number, rad: number) => {
    ctx.fillStyle = "#2b2b2f";
    ctx.beginPath();
    ctx.arc(x, y, rad, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "rgba(150,150,155,0.35)";
    ctx.lineWidth = 3;
    ctx.stroke();
    ctx.beginPath();
    ctx.arc(x, y, rad * 0.6, 0, Math.PI * 2);
    ctx.stroke();
  };
  manhole(170, 190, 20);
  manhole(360, 340, 14);
  speckle(ctx, 512, 512, 2500, rng(11), ["rgba(10,10,12,0.4)"], 3);
  return canvasTex(c);
}

export function sidewalkTex() {
  const S = 1024;
  const [c, ctx] = canvas2d(S, S);
  const r = rng(3);
  const tile = S / 4;
  for (let y = 0; y < 4; y++) {
    for (let x = 0; x < 4; x++) {
      const v = 138 + Math.floor(r() * 22);
      ctx.fillStyle = `rgb(${v},${v - 3},${v - 9})`;
      ctx.fillRect(x * tile, y * tile, tile, tile);
      ctx.fillStyle = "rgba(255,255,245,0.10)";
      ctx.fillRect(x * tile + 5, y * tile + 5, tile - 10, 3);
      ctx.fillStyle = "rgba(45,42,38,0.12)";
      ctx.fillRect(x * tile + 5, (y + 1) * tile - 8, tile - 10, 3);
    }
  }
  speckle(ctx, S, S, 18000, r, ["rgba(60,55,50,0.25)", "rgba(230,225,215,0.18)"], 2);
  ctx.strokeStyle = "rgba(55,52,48,0.65)";
  ctx.lineWidth = 5;
  for (let i = 0; i <= 4; i++) {
    ctx.beginPath(); ctx.moveTo(i * tile, 0); ctx.lineTo(i * tile, S); ctx.stroke();
    ctx.beginPath(); ctx.moveTo(0, i * tile); ctx.lineTo(S, i * tile); ctx.stroke();
  }
  for (let i = 0; i < 42; i++) {
    ctx.fillStyle = `rgba(50,45,40,${0.12 + r() * 0.2})`;
    ctx.beginPath(); ctx.arc(r() * S, r() * S, 3 + r() * 8, 0, Math.PI * 2); ctx.fill();
  }
  return canvasTex(c);
}

export function pavingTex() {
  const [c, ctx] = canvas2d(512, 512);
  const r = rng(5);
  for (let y = 0; y < 8; y++) {
    for (let x = 0; x < 9; x++) {
      const off = (y % 2) * 32;
      const v = 128 + Math.floor(r() * 20);
      const warm = r() < 0.2;
      ctx.fillStyle = warm ? `rgb(${v + 9},${v + 2},${v - 7})` : `rgb(${v},${v},${v + 2})`;
      ctx.fillRect(x * 64 - off, y * 64, 62, 62);
    }
  }
  speckle(ctx, 512, 512, 7000, r, ["rgba(30,30,32,0.3)", "rgba(255,255,255,0.16)"], 2);
  return canvasTex(c);
}

export function parkingTex(asphalt: HTMLImageElement) {
  const S = 1024, ppm = S / 42;
  const [c, ctx] = canvas2d(S, S);
  tileAsphalt(ctx, asphalt, S, S, 5 * ppm);
  ctx.fillStyle = "rgba(226,226,220,0.8)";
  for (const row of [-16, -5.2, 5.2, 16]) {
    for (let k = 0; k <= 12; k++) {
      const x = -18 + k * 3;
      ctx.fillRect((x + 21) * ppm - 2, (row - 2.7 + 21) * ppm, 4, 5.4 * ppm);
    }
  }
  return canvasTex(c);
}

export function sandTex() {
  const [c, ctx] = canvas2d(256, 256);
  ctx.fillStyle = "#cdb288";
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, 256, 256, 9000, rng(13), ["#bfa276", "#dcc49c", "#a98d64", "#e8d5b0"], 2);
  return canvasTex(c);
}

export function dirtTex() {
  const [c, ctx] = canvas2d(512, 512);
  const r = rng(17);
  ctx.fillStyle = "#7a5f43";
  ctx.fillRect(0, 0, 512, 512);
  for (let i = 0; i < 90; i++) {
    const g = ctx.createRadialGradient(0, 0, 0, 0, 0, 30 + r() * 40);
    g.addColorStop(0, r() < 0.5 ? "rgba(70,52,34,0.45)" : "rgba(160,132,96,0.35)");
    g.addColorStop(1, "rgba(0,0,0,0)");
    ctx.save();
    ctx.translate(r() * 512, r() * 512);
    ctx.fillStyle = g;
    ctx.fillRect(-70, -70, 140, 140);
    ctx.restore();
  }
  speckle(ctx, 512, 512, 6000, r, ["#5d472f", "#9c8260", "#b29a78", "#4a3824"], 3);
  return canvasTex(c);
}

export function woodTex() {
  const [c, ctx] = canvas2d(512, 512);
  const r = rng(19);
  for (let i = 0; i < 12; i++) {
    const v = r();
    ctx.fillStyle = `rgb(${128 + v * 40},${92 + v * 30},${58 + v * 20})`;
    ctx.fillRect(0, i * 43, 512, 41);
    ctx.fillStyle = "rgba(40,25,12,0.5)";
    ctx.fillRect(0, i * 43 + 41, 512, 2);
    ctx.fillRect(r() * 512, i * 43, 3, 41);
  }
  ctx.strokeStyle = "rgba(60,38,20,0.25)";
  for (let i = 0; i < 260; i++) {
    const x = r() * 512, y = r() * 512;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.bezierCurveTo(x + 30, y + r() * 4 - 2, x + 50, y + r() * 4 - 2, x + 80 + r() * 40, y);
    ctx.stroke();
  }
  return canvasTex(c);
}

export function roofTex() {
  const [c, ctx] = canvas2d(256, 256);
  ctx.fillStyle = "#b9b9b9";
  ctx.fillRect(0, 0, 256, 256);
  speckle(ctx, 256, 256, 5000, rng(23), ["#8d8d8d", "#d8d8d8", "#777"], 2.5);
  return canvasTex(c);
}

export function barkTex() {
  const [c, ctx] = canvas2d(256, 512);
  const r = rng(29);
  ctx.fillStyle = "#6e5a48";
  ctx.fillRect(0, 0, 256, 512);
  ctx.lineCap = "round";
  for (let i = 0; i < 900; i++) {
    const x = r() * 256, y = r() * 512, len = 10 + r() * 46;
    ctx.strokeStyle = r() < 0.58 ? `rgba(38,28,20,${0.25 + r() * 0.35})` : `rgba(168,148,122,${0.2 + r() * 0.3})`;
    ctx.lineWidth = 1 + r() * 2.6;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.quadraticCurveTo(x + (r() - 0.5) * 9, y + len / 2, x + (r() - 0.5) * 6, y + len);
    ctx.stroke();
  }
  speckle(ctx, 256, 512, 2600, r, ["rgba(20,14,10,0.35)", "rgba(190,175,150,0.25)"], 2.4);
  return canvasTex(c);
}

export function needleTex() {
  const [c, ctx] = canvas2d(256, 256);
  const r = rng(31);
  ctx.lineCap = "round";
  for (let i = 0; i < 2600; i++) {
    const x = r() * 256, y = r() * 256;
    const g = 70 + r() * 70;
    ctx.strokeStyle = `rgb(${g * 0.38},${g},${g * 0.48})`;
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(x, y);
    ctx.lineTo(x + (r() - 0.5) * 16, y + 6 + r() * 10);
    ctx.stroke();
  }
  return canvasTex(c);
}

export function frondTex() {
  const [c, ctx] = canvas2d(512, 192);
  const r = rng(37);
  ctx.lineCap = "round";
  for (let i = 0; i < 70; i++) {
    const t = i / 70;
    const x = 10 + t * 480;
    const len = Math.sin(Math.min(1, t * 1.1 + 0.08) * Math.PI) * 92 + 8;
    for (const side of [-1, 1]) {
      const g = 95 + r() * 70;
      ctx.strokeStyle = `rgb(${g * 0.5},${g},${g * 0.32})`;
      ctx.lineWidth = 6 - t * 3;
      ctx.beginPath();
      ctx.moveTo(x, 96);
      ctx.quadraticCurveTo(x + 24, 96 + side * len * 0.6, x + 48 + r() * 12, 96 + side * len);
      ctx.stroke();
    }
  }
  ctx.strokeStyle = "#8a8a3c";
  ctx.lineWidth = 7;
  ctx.beginPath();
  ctx.moveTo(0, 96);
  ctx.lineTo(500, 96);
  ctx.stroke();
  return canvasTex(c);
}

/** Face features painted on white so they can be tinted by any skin tone. */
export function faceTex() {
  const [c, ctx] = canvas2d(256, 256);
  ctx.fillStyle = "#fff";
  ctx.fillRect(0, 0, 256, 256);
  const cx = 64;
  for (const s of [-1, 1]) {
    ctx.fillStyle = "#e9ecef";
    ctx.beginPath();
    ctx.ellipse(cx + s * 13, 122, 7, 4, 0, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = "#2a1c14";
    ctx.beginPath();
    ctx.arc(cx + s * 13, 122, 3.4, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = "#4a3526";
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.moveTo(cx + s * 5, 112);
    ctx.lineTo(cx + s * 21, 111);
    ctx.stroke();
  }
  ctx.strokeStyle = "rgba(150,95,70,0.55)";
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.moveTo(cx, 126);
  ctx.lineTo(cx - 3, 146);
  ctx.lineTo(cx + 3, 147);
  ctx.stroke();
  ctx.strokeStyle = "#a85a55";
  ctx.lineWidth = 4;
  ctx.beginPath();
  ctx.moveTo(cx - 10, 164);
  ctx.quadraticCurveTo(cx, 169, cx + 10, 164);
  ctx.stroke();
  return canvasTex(c);
}

// ---------------------------------------------------------------- signs
export const SHOP_NAMES = [
  "ROSA'S DINER", "KETTLE & OAK", "PIXEL ARCADE", "NOVA PHARMACY",
  "BAY BOOKS", "MARLOW RECORDS", "HARBOR SUSHI", "LOTUS SPA",
  "THE BIKE SHED", "SUNNY MARKET", "COPPER BARBER", "LUNA GELATO",
  "DOCK 9 BAR", "FERN FLORIST", "BEACON BAKERY", "TIDE SURF CO",
];
const SIGN_BG = ["#1d1f24", "#7a1f2b", "#123b52", "#1f4d3a", "#3a2554", "#8a4b12", "#efe6d2", "#0d2438"];
const SIGN_FG = ["#ffd45a", "#ffffff", "#8fe9ff", "#f4efe2", "#ff9ad5", "#fff2c8", "#2b2b2b", "#7dffb2"];

export function signAtlas() {
  const [c, ctx] = canvas2d(1024, 1024);
  SHOP_NAMES.forEach((name, i) => {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 128;
    const k = (i * 3) % 8;
    ctx.fillStyle = SIGN_BG[k];
    ctx.fillRect(x, y, 512, 128);
    ctx.strokeStyle = SIGN_FG[k];
    ctx.lineWidth = 5;
    ctx.strokeRect(x + 10, y + 10, 492, 108);
    ctx.fillStyle = SIGN_FG[k];
    ctx.textAlign = "center";
    ctx.textBaseline = "middle";
    let size = 58;
    do {
      ctx.font = `800 ${size}px Arial, sans-serif`;
      size -= 3;
    } while (ctx.measureText(name).width > 450);
    ctx.fillText(name, x + 256, y + 66);
  });
  return canvasTex(c);
}

export function industrialSignAtlas() {
  const [c, ctx] = canvas2d(1024, 512);
  const names = ["IRONSIDE FREIGHT", "DEPOT 04", "CARGO / 07", "FOUNDRY"];
  const backgrounds = ["#1c2430", "#263b46", "#493126", "#29343b"];
  const foregrounds = ["#ffb020", "#e8f0f2", "#ffd28a", "#d8e2e8"];
  for (let i = 0; i < 4; i++) {
    const x = (i % 2) * 512, y = Math.floor(i / 2) * 256;
    ctx.fillStyle = backgrounds[i]; ctx.fillRect(x, y, 512, 256);
    ctx.strokeStyle = foregrounds[i]; ctx.lineWidth = 8; ctx.strokeRect(x + 14, y + 14, 484, 228);
    ctx.fillStyle = foregrounds[i]; ctx.textAlign = "center"; ctx.textBaseline = "middle";
    ctx.font = "900 60px Arial, sans-serif";
    ctx.fillText(names[i], x + 256, y + 132, 450);
  }
  return canvasTex(c);
}

export function billboardAtlas() {
  const [c, ctx] = canvas2d(1024, 1024);
  const ad = (i: number, a: string, b: string, title: string, sub: string, fg: string) => {
    const y = i * 256;
    const g = ctx.createLinearGradient(0, y, 1024, y + 256);
    g.addColorStop(0, a);
    g.addColorStop(1, b);
    ctx.fillStyle = g;
    ctx.fillRect(0, y, 1024, 256);
    ctx.fillStyle = "rgba(255,255,255,0.12)";
    for (let k = 0; k < 6; k++) {
      ctx.beginPath();
      ctx.arc(820 + k * 30, y + 128, 40 + k * 34, 0, Math.PI * 2);
      ctx.strokeStyle = "rgba(255,255,255,0.14)";
      ctx.lineWidth = 8;
      ctx.stroke();
    }
    ctx.fillStyle = fg;
    ctx.textAlign = "left";
    ctx.textBaseline = "alphabetic";
    ctx.font = "italic 900 118px Arial, sans-serif";
    ctx.fillText(title, 50, y + 148, 920);
    ctx.font = "700 46px Arial, sans-serif";
    ctx.fillText(sub, 56, y + 214, 900);
  };
  ad(0, "#ff2d55", "#3b0764", "ZYPHER", "ENERGY THAT OUTRUNS THE NIGHT", "#ffffff");
  ad(1, "#043a2a", "#0fbf6d", "VOLT AUTO", "REPAIR  •  RESPRAY  •  GO", "#ffffff");
  ad(2, "#f9c66a", "#ff7a59", "SUNHAVEN", "COASTLINE HOMES FROM THE HARBOR", "#1f1024");
  ad(3, "#0b1d4a", "#0ea5e9", "98.6 TIDE FM", "CALDER BAY'S NIGHT DRIVE RADIO", "#eaf8ff");
  return canvasTex(c);
}

export function textSign(text: string, bg: string, fg: string, w = 1024, h = 192) {
  const [c, ctx] = canvas2d(w, h);
  ctx.fillStyle = bg;
  ctx.fillRect(0, 0, w, h);
  ctx.strokeStyle = fg;
  ctx.lineWidth = 8;
  ctx.strokeRect(12, 12, w - 24, h - 24);
  ctx.fillStyle = fg;
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  let size = Math.floor(h * 0.52);
  do {
    ctx.font = `900 ${size}px Arial, sans-serif`;
    size -= 4;
  } while (ctx.measureText(text).width > w - 80);
  ctx.fillText(text, w / 2, h / 2 + 4);
  return canvasTex(c);
}

export function policeDecal() {
  const [c, ctx] = canvas2d(512, 128);
  ctx.fillStyle = "#1b4fd8";
  ctx.fillRect(0, 96, 512, 14);
  ctx.fillStyle = "#e0a100";
  ctx.fillRect(0, 114, 512, 6);
  ctx.fillStyle = "#0b1b3f";
  ctx.font = "italic 900 84px Arial, sans-serif";
  ctx.textAlign = "center";
  ctx.textBaseline = "middle";
  ctx.fillText("POLICE", 232, 52);
  ctx.font = "800 30px Arial, sans-serif";
  ctx.fillText("CBPD", 452, 56);
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export function plateTex(text: string) {
  const [c, ctx] = canvas2d(256, 80);
  ctx.fillStyle = "#f4f4ee";
  ctx.fillRect(0, 0, 256, 80);
  ctx.fillStyle = "#1c4587";
  ctx.fillRect(0, 0, 256, 20);
  ctx.fillStyle = "#fff";
  ctx.font = "700 15px Arial";
  ctx.textAlign = "center";
  ctx.fillText("CALDER BAY", 128, 15);
  ctx.fillStyle = "#15161a";
  ctx.font = "800 46px Arial";
  ctx.fillText(text, 128, 67);
  return canvasTex(c);
}

export function radialTex(stops: [number, string][], size = 128) {
  const [c, ctx] = canvas2d(size, size);
  const g = ctx.createRadialGradient(size / 2, size / 2, 0, size / 2, size / 2, size / 2);
  for (const [o, col] of stops) g.addColorStop(o, col);
  ctx.fillStyle = g;
  ctx.fillRect(0, 0, size, size);
  const t = canvasTex(c);
  t.wrapS = t.wrapT = THREE.ClampToEdgeWrapping;
  return t;
}

export const glowTex = () =>
  radialTex([[0, "rgba(255,255,255,1)"], [0.3, "rgba(255,255,255,0.5)"], [1, "rgba(255,255,255,0)"]]);

/** Fine tread and sidewall variation for the shared wheel material. */
export function tireTex() {
  const [c, ctx] = canvas2d(256, 256);
  ctx.fillStyle = "#808080";
  ctx.fillRect(0, 0, 256, 256);
  const r = rng(61);
  for (let y = 0; y < 256; y += 16) {
    ctx.fillStyle = "rgba(20,20,20,0.55)";
    ctx.fillRect(0, y, 256, 4);
    ctx.fillStyle = "rgba(220,220,220,0.18)";
    ctx.fillRect(0, y + 5, 256, 2);
    for (let x = (y / 16) % 2 ? 0 : 16; x < 256; x += 32) {
      ctx.fillStyle = "rgba(25,25,25,0.42)";
      ctx.fillRect(x, y + 7, 3, 7);
    }
  }
  speckle(ctx, 256, 256, 1800, r, ["rgba(30,30,30,0.16)", "rgba(210,210,210,0.10)"], 1.5);
  return canvasTex(c, false);
}

export function smokeTex() {
  const [c, ctx] = canvas2d(128, 128);
  const r = rng(41);
  for (let i = 0; i < 40; i++) {
    const x = 64 + (r() - 0.5) * 60, y = 64 + (r() - 0.5) * 60, rad = 14 + r() * 24;
    const g = ctx.createRadialGradient(x, y, 0, x, y, rad);
    g.addColorStop(0, "rgba(255,255,255,0.22)");
    g.addColorStop(1, "rgba(255,255,255,0)");
    ctx.fillStyle = g;
    ctx.fillRect(x - rad, y - rad, rad * 2, rad * 2);
  }
  return canvasTex(c);
}

export function blobShadowTex() {
  const [c, ctx] = canvas2d(64, 128);
  ctx.filter = "blur(9px)";
  ctx.fillStyle = "rgba(0,0,0,0.9)";
  ctx.beginPath();
  ctx.roundRect(14, 16, 36, 96, 14);
  ctx.fill();
  return canvasTex(c);
}

// ---------------------------------------------------------------- houses
export function houseTextures() {
  const [c, ctx] = canvas2d(1024, 512);
  const [e, ex] = canvas2d(1024, 512);
  const r = rng(43);
  ctx.fillStyle = "#f2f0ea";
  ctx.fillRect(0, 0, 1024, 512);
  for (let y = 0; y < 512; y += 14) {
    ctx.fillStyle = "rgba(0,0,0,0.11)";
    ctx.fillRect(0, y, 1024, 2);
    ctx.fillStyle = "rgba(255,255,255,0.5)";
    ctx.fillRect(0, y + 2, 1024, 2);
  }
  ex.fillStyle = "#000";
  ex.fillRect(0, 0, 1024, 512);
  const win = (x: number, y: number, w: number, h: number) => {
    ctx.fillStyle = "#fbfaf6";
    ctx.fillRect(x - 8, y - 8, w + 16, h + 16);
    const g = ctx.createLinearGradient(x, y, x + w, y + h);
    g.addColorStop(0, "#5d7d99");
    g.addColorStop(0.5, "#2c3f52");
    g.addColorStop(1, "#1b2632");
    ctx.fillStyle = g;
    ctx.fillRect(x, y, w, h);
    ctx.fillStyle = "#fbfaf6";
    ctx.fillRect(x + w / 2 - 3, y, 6, h);
    ctx.fillRect(x, y + h / 2 - 3, w, 6);
    ctx.fillStyle = "rgba(0,0,0,0.25)";
    ctx.fillRect(x - 12, y + h + 8, w + 24, 7);
    if (r() < 0.55) {
      ex.fillStyle = r() < 0.8 ? "#ffbe6b" : "#bcd8ff";
      ex.fillRect(x, y, w, h);
      ex.fillStyle = "#000";
      ex.fillRect(x + w / 2 - 3, y, 6, h);
      ex.fillRect(x, y + h / 2 - 3, w, 6);
    }
  };
  // front (left half): ground floor (lower) with door, upper floor windows
  win(60, 310, 110, 110);
  win(342, 310, 110, 110);
  win(80, 70, 90, 110);
  win(342, 70, 90, 110);
  ctx.fillStyle = "#fbfaf6";
  ctx.fillRect(212, 292, 88, 220);
  ctx.fillStyle = "#5a3a28";
  ctx.fillRect(220, 300, 72, 212);
  ctx.fillStyle = "#d8b25a";
  ctx.beginPath();
  ctx.arc(278, 408, 5, 0, Math.PI * 2);
  ctx.fill();
  // side (right half)
  win(590, 310, 100, 100);
  win(830, 310, 100, 100);
  win(590, 80, 100, 100);
  win(830, 80, 100, 100);
  return { map: canvasTex(c), emissive: canvasTex(e) };
}

/** Corrugated metal used by the existing warehouses, with real seams and ribs. */
export function corrugatedTex() {
  const S = 512;
  const [c, ctx] = canvas2d(S, S);
  const r = rng(53);
  ctx.fillStyle = "#b8b8b8"; ctx.fillRect(0, 0, S, S);
  for (let x = 0; x < S; x += 32) {
    const g = ctx.createLinearGradient(x, 0, x + 32, 0);
    g.addColorStop(0, "#777777"); g.addColorStop(0.28, "#d8d8d8");
    g.addColorStop(0.62, "#bcbcbc"); g.addColorStop(1, "#696969");
    ctx.fillStyle = g; ctx.fillRect(x, 0, 32, S);
  }
  ctx.fillStyle = "rgba(30,30,30,0.28)";
  for (let y = 0; y < S; y += 128) ctx.fillRect(0, y, S, 3);
  // Rust runs below fixings and panel joints, rather than a uniform metal tint.
  for (let i = 0; i < 34; i++) {
    const x = r() * S, y = r() * S, len = 12 + r() * 70;
    const g = ctx.createLinearGradient(x, y, x, y + len);
    g.addColorStop(0, "rgba(91,52,30,0.30)"); g.addColorStop(1, "rgba(91,52,30,0)");
    ctx.fillStyle = g; ctx.fillRect(x, y, 2 + r() * 5, len);
  }
  speckle(ctx, S, S, 5200, r, ["rgba(50,35,25,0.18)", "rgba(240,240,230,0.12)"], 2);
  const t = canvasTex(c);
  t.repeat.set(3, 2);
  return t;
}

export function shingleTex() {
  const [c, ctx] = canvas2d(256, 256);
  const r = rng(47);
  for (let y = 0; y < 16; y++) {
    for (let x = -1; x < 9; x++) {
      const v = 170 + r() * 70;
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(x * 32 + (y % 2) * 16, y * 16, 30, 15);
    }
    ctx.fillStyle = "rgba(0,0,0,0.3)";
    ctx.fillRect(0, y * 16 + 14, 256, 2);
  }
  return canvasTex(c);
}
