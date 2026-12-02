import * as THREE from 'three';
import { Rng } from '../sim/rng';

export const CITY_ARCHETYPE_COUNT = 8;

const COLS = 8;
const ROWS = CITY_ARCHETYPE_COUNT;
const CELL = 256;
const FULL = COLS * CELL; // 2048 logical px

export interface CityFacadeAtlases {
  albedo: THREE.CanvasTexture;
  mask: THREE.CanvasTexture;
}

const atlasCache = new Map<'high' | 'low', CityFacadeAtlases>();

function makeCanvas(size: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = size;
  c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function archPath(ctx: CanvasRenderingContext2D, cx: number, baseY: number, hw: number, h: number, pointed = false): void {
  const springY = baseY - h + (pointed ? hw * 1.15 : hw);
  ctx.beginPath();
  ctx.moveTo(cx - hw, baseY);
  ctx.lineTo(cx - hw, springY);
  if (pointed) {
    ctx.quadraticCurveTo(cx - hw, baseY - h + 8, cx, baseY - h);
    ctx.quadraticCurveTo(cx + hw, baseY - h + 8, cx + hw, springY);
  } else {
    ctx.arc(cx, springY, hw, Math.PI, 0);
  }
  ctx.lineTo(cx + hw, baseY);
  ctx.closePath();
}

function drawRect(ctx: CanvasRenderingContext2D, x: number, y: number, w: number, h: number, fill: string): void {
  ctx.fillStyle = fill;
  ctx.fillRect(x, y, w, h);
}

/** Paint both albedo and mask rects at once to guarantee aligned R/G/B masks. */
function dualRect(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  albedoCol: string,
  maskCol: string,
): void {
  aCtx.fillStyle = albedoCol;
  aCtx.fillRect(x, y, w, h);
  mCtx.fillStyle = maskCol;
  mCtx.fillRect(x, y, w, h);
}

/** Draw clean glass pane with mullions/frames (`mask = #0000ff` on glass, `#000000` on mullions). */
function drawGlassPane(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  frameCol: string,
  glassTop: string,
  glassBot: string,
  cols = 2,
  rows = 2,
  maskGlass = '#0000ef',
  grille = false,
): void {
  dualRect(aCtx, mCtx, x, y, w, h, frameCol, '#000000');
  const pad = 4;
  const gx = x + pad, gy = y + pad, gw = w - pad * 2, gh = h - pad * 2;
  if (gw <= 2 || gh <= 2) return;
  const grad = aCtx.createLinearGradient(0, gy, 0, gy + gh);
  grad.addColorStop(0, glassTop);
  grad.addColorStop(1, glassBot);
  aCtx.fillStyle = grad;
  aCtx.fillRect(gx, gy, gw, gh);
  mCtx.fillStyle = maskGlass;
  mCtx.fillRect(gx, gy, gw, gh);

  // Subtle diagonal reflection glint (albedo only)
  aCtx.fillStyle = 'rgba(255,255,255,0.12)';
  aCtx.beginPath();
  aCtx.moveTo(gx, gy + gh * 0.45);
  aCtx.lineTo(gx + gw * 0.45, gy);
  aCtx.lineTo(gx + gw * 0.7, gy);
  aCtx.lineTo(gx, gy + gh * 0.7);
  aCtx.closePath();
  aCtx.fill();

  // Mullions / glazing bars
  for (let c = 1; c < cols; c++) {
    const mx = Math.round(gx + (gw * c) / cols) - 2;
    dualRect(aCtx, mCtx, mx, gy, 4, gh, frameCol, '#000000');
  }
  for (let r = 1; r < rows; r++) {
    const my = Math.round(gy + (gh * r) / rows) - 2;
    dualRect(aCtx, mCtx, gx, my, gw, 4, frameCol, '#000000');
  }

  if (grille) {
    aCtx.fillStyle = '#565c62';
    mCtx.fillStyle = '#000000';
    for (let rx = gx + 12; rx < gx + gw - 6; rx += 14) {
      aCtx.fillRect(rx, gy, 3, gh);
      mCtx.fillRect(rx, gy, 3, gh);
    }
    for (let ry = gy + 24; ry < gy + gh - 10; ry += 28) {
      aCtx.fillRect(gx, ry, gw, 3);
      mCtx.fillRect(gx, ry, gw, 3);
    }
  }
}

function drawShutters(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  col: string,
): void {
  dualRect(aCtx, mCtx, x, y, w, h, col, '#000000');
  aCtx.fillStyle = 'rgba(0,0,0,0.28)';
  for (let sy = y + 6; sy < y + h - 4; sy += 9) {
    aCtx.fillRect(x + 2, sy, w - 4, 3);
  }
  aCtx.fillStyle = 'rgba(255,255,255,0.12)';
  aCtx.fillRect(x, y, 2, h);
}

function drawAcUnit(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, x: number, y: number, w = 52, h = 34): void {
  dualRect(aCtx, mCtx, x, y, w, h, '#dcd9cf', '#000000');
  drawRect(aCtx, x + 2, y + 2, w - 4, 4, '#eeeae2');
  drawRect(aCtx, x + 4, y + 6, w * 0.52, h - 12, '#42474b');
  drawRect(aCtx, x + 8, y + 9, w * 0.52 - 8, h - 18, '#26292c');
  aCtx.fillStyle = '#9b988e';
  for (let ly = y + 9; ly < y + h - 7; ly += 5) {
    aCtx.fillRect(x + w * 0.62, ly, w * 0.3, 2);
  }
  // Brackets
  dualRect(aCtx, mCtx, x + 4, y + h, 5, 10, '#5a5c5e', '#000000');
  dualRect(aCtx, mCtx, x + w - 9, y + h, 5, 10, '#5a5c5e', '#000000');
}

function drawCorrugatedShutter(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  col: string,
): void {
  dualRect(aCtx, mCtx, x, y, w, h, col, '#000000');
  for (let sy = y + 4; sy < y + h; sy += 8) {
    aCtx.fillStyle = 'rgba(0,0,0,0.24)';
    aCtx.fillRect(x, sy, w, 2);
    aCtx.fillStyle = 'rgba(255,255,255,0.14)';
    aCtx.fillRect(x, sy + 2, w, 1.5);
  }
  drawRect(aCtx, x, y + h - 7, w, 7, 'rgba(0,0,0,0.35)');
}

/** Structured shopfront interior (no random confetti blobs). */
function drawShopInterior(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x: number,
  y: number,
  w: number,
  h: number,
  rng: Rng,
  warmTint = '#6b5a46',
  shelfStyle: 'goods' | 'showroom' | 'tea' = 'goods',
): void {
  dualRect(aCtx, mCtx, x, y, w, h, '#28231e', '#0000ea');
  const wallGrad = aCtx.createLinearGradient(0, y, 0, y + h);
  wallGrad.addColorStop(0, '#5c4e3e');
  wallGrad.addColorStop(0.55, warmTint);
  wallGrad.addColorStop(1, '#261f18');
  aCtx.fillStyle = wallGrad;
  aCtx.fillRect(x + 6, y + 6, w - 12, h - 6);

  // Ceiling fluorescent / tube light bar
  dualRect(aCtx, mCtx, x + w * 0.2, y + 8, w * 0.6, 7, '#fffbe8', '#0000ff');

  // Shelving racks along back wall
  const shelfRows = shelfStyle === 'showroom' ? 2 : 3;
  const shelfCols = ['#d9b88c', '#c65d47', '#3f6f8f', '#6b8e58', '#d4a353', '#cbd5dd'];
  for (let r = 0; r < shelfRows; r++) {
    const sy = y + 26 + r * 28;
    if (sy + 18 > y + h - 42) break;
    dualRect(aCtx, mCtx, x + 12, sy + 16, w - 24, 4, '#3a2b1f', '#000014');
    const items = shelfStyle === 'showroom' ? 4 : 6;
    const iw = (w - 30) / items;
    for (let k = 0; k < items; k++) {
      const col = shelfCols[(r * 3 + k + rng.int(0, 5)) % shelfCols.length];
      const ih = shelfStyle === 'showroom' ? 14 : rng.int(10, 15);
      const ix = x + 15 + k * iw + 2;
      const iy = sy + 16 - ih;
      const bw = iw - 6;
      dualRect(aCtx, mCtx, ix, iy, bw, ih, col, '#00002c');
      drawRect(aCtx, ix, iy + ih - 2, bw, 2, 'rgba(0,0,0,0.38)');
    }
  }

  // Lower counter / glass display case
  const cy = y + h - 42;
  dualRect(
    aCtx,
    mCtx,
    x + 10,
    cy,
    w - 20,
    42,
    shelfStyle === 'showroom' ? '#7b95a3' : '#583d25',
    shelfStyle === 'showroom' ? '#000034' : '#000018',
  );
  dualRect(aCtx, mCtx, x + 8, cy, w - 16, 6, '#e2d9ca', '#000024');
  if (shelfStyle === 'tea') {
    // Tea samovar / kettle silhouette
    dualRect(aCtx, mCtx, x + 22, cy - 22, 18, 22, '#9e7532', '#000014');
    dualRect(aCtx, mCtx, x + w - 44, cy - 18, 22, 18, '#8d3624', '#000014');
  }
}

function drawAshlarWall(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  rng: Rng,
  courseH: number,
  blockW: number,
  rusticated = false,
): void {
  dualRect(aCtx, mCtx, x0, y0, CELL, CELL, '#ece8de', '#ff0000');
  for (let y = y0, r = 0; y < y0 + CELL; y += courseH, r++) {
    const off = r % 2 ? 0 : blockW * 0.5;
    for (let x = -off; x < CELL; x += blockW) {
      const shade = rng.range(-10, 10);
      const v = Math.round(236 + shade);
      aCtx.fillStyle = `rgb(${v},${v - 2},${v - 6})`;
      aCtx.fillRect(x0 + Math.max(0, x) + 1, y + 1, Math.min(CELL - Math.max(0, x), blockW - 2), courseH - 2);
    }
    aCtx.fillStyle = rusticated ? 'rgba(85,62,38,0.34)' : 'rgba(95,78,52,0.18)';
    aCtx.fillRect(x0, y, CELL, rusticated ? 3 : 1.5);
    for (let x = off; x < CELL; x += blockW) {
      aCtx.fillRect(x0 + x, y, 1.5, courseH);
    }
  }
}

function drawPlasterWall(
  aCtx: CanvasRenderingContext2D,
  mCtx: CanvasRenderingContext2D,
  x0: number,
  y0: number,
  rng: Rng,
  weathered = false,
): void {
  dualRect(aCtx, mCtx, x0, y0, CELL, CELL, '#f0ede6', '#ff0000');
  const specks = weathered ? 160 : 90;
  for (let i = 0; i < specks; i++) {
    const a = weathered ? rng.range(0.03, 0.1) : rng.range(0.02, 0.05);
    aCtx.fillStyle = `rgba(75,62,46,${a})`;
    aCtx.fillRect(x0 + rng.int(0, CELL - 12), y0 + rng.int(0, CELL - 12), rng.int(4, 16), rng.int(4, 14));
  }
  if (weathered) {
    for (let i = 0; i < 6; i++) {
      const sx = x0 + rng.int(16, CELL - 24);
      const sy = y0 + rng.int(20, 140);
      const g = aCtx.createLinearGradient(0, sy, 0, sy + 70);
      g.addColorStop(0, 'rgba(65,55,42,0.16)');
      g.addColorStop(1, 'rgba(65,55,42,0)');
      aCtx.fillStyle = g;
      aCtx.fillRect(sx, sy, rng.int(10, 26), 70);
    }
  }
}

function drawFloorBand(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, x0: number, y0: number, h = 12): void {
  // Bottom slab ledge + subtle drop shadow below top edge
  dualRect(aCtx, mCtx, x0, y0 + CELL - h, CELL, h, '#e8e5dd', '#00ff00');
  drawRect(aCtx, x0, y0 + CELL - h, CELL, 3, 'rgba(255,255,255,0.45)');
  drawRect(aCtx, x0, y0, CELL, 8, 'rgba(0,0,0,0.14)');
}

function paintHeritageCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  drawAshlarWall(aCtx, mCtx, x0, y0, rng, 18, 48, ground);

  if (!ground) {
    drawFloorBand(aCtx, mCtx, x0, y0, 14);
    const v = col;
    const cx = x0 + 128;
    if (v === 0) {
      // Arched stone window with open green timber shutters
      aCtx.fillStyle = '#ece8de';
      mCtx.fillStyle = '#00ff00';
      archPath(aCtx, cx, y0 + 206, 54, 152, true);
      aCtx.fill();
      archPath(mCtx, cx, y0 + 206, 54, 152, true);
      mCtx.fill();
      drawGlassPane(aCtx, mCtx, cx - 42, y0 + 82, 84, 122, '#cfc8b8', '#42525c', '#232c33', 2, 2);
      drawShutters(aCtx, mCtx, cx - 76, y0 + 86, 32, 118, '#2d5c48');
      drawShutters(aCtx, mCtx, cx + 44, y0 + 86, 32, 118, '#2d5c48');
      dualRect(aCtx, mCtx, cx - 56, y0 + 204, 112, 12, '#e8e3d8', '#00ff00');
    } else if (v === 1) {
      // Paired stone-framed rectangular windows with transoms
      for (const s of [-1, 1]) {
        const wx = cx + s * 54 - 36;
        dualRect(aCtx, mCtx, wx - 8, y0 + 52, 88, 156, '#ebe6da', '#00ff00');
        drawGlassPane(aCtx, mCtx, wx, y0 + 60, 72, 140, '#5a4430', '#445560', '#242d34', 2, 3);
      }
      dualRect(aCtx, mCtx, cx - 102, y0 + 206, 204, 12, '#e8e3d8', '#00ff00');
    } else if (v === 2) {
      // Recessed arched verandah opening + stone balustrade
      aCtx.fillStyle = '#e8e2d5';
      mCtx.fillStyle = '#00ff00';
      archPath(aCtx, cx, y0 + 240, 68, 194, false);
      aCtx.fill();
      archPath(mCtx, cx, y0 + 240, 68, 194, false);
      mCtx.fill();
      drawGlassPane(aCtx, mCtx, cx - 54, y0 + 70, 108, 168, '#4a3624', '#394852', '#1d242a', 2, 3, '#0000d8');
      dualRect(aCtx, mCtx, cx - 76, y0 + 186, 152, 10, '#f0ece2', '#00ff00');
      for (let bx = cx - 68; bx <= cx + 64; bx += 16) {
        dualRect(aCtx, mCtx, bx, y0 + 196, 8, 44, '#e6e0d2', '#00ff00');
      }
    } else {
      // Shuttered tall window + roundel vent
      dualRect(aCtx, mCtx, cx - 56, y0 + 70, 112, 140, '#e8e3d8', '#00ff00');
      drawGlassPane(aCtx, mCtx, cx - 44, y0 + 78, 88, 122, '#5a4430', '#465864', '#222b32', 2, 2);
      drawShutters(aCtx, mCtx, cx - 44, y0 + 78, 36, 122, '#5b3f28');
      drawShutters(aCtx, mCtx, cx + 8, y0 + 78, 36, 122, '#5b3f28');
      aCtx.fillStyle = '#333638';
      mCtx.fillStyle = '#000000';
      aCtx.beginPath();
      aCtx.arc(cx, y0 + 38, 14, 0, Math.PI * 2);
      aCtx.fill();
      mCtx.beginPath();
      mCtx.arc(cx, y0 + 38, 14, 0, Math.PI * 2);
      mCtx.fill();
    }
    return;
  }

  // Ground floor: fascia band + stone piers + pointed arch shopfront
  dualRect(aCtx, mCtx, x0, y0, CELL, 34, '#e6dfd0', '#00ff00');
  drawRect(aCtx, x0, y0 + 34, CELL, 6, 'rgba(0,0,0,0.22)');
  dualRect(aCtx, mCtx, x0, y0 + 40, 22, 216, '#ebe5d8', '#00ff00');
  dualRect(aCtx, mCtx, x0 + CELL - 22, y0 + 40, 22, 216, '#ebe5d8', '#00ff00');

  const gVar = col - 4;
  const cx = x0 + 128;
  if (gVar === 0 || gVar === 3) {
    aCtx.fillStyle = '#efe9dc';
    mCtx.fillStyle = '#00ff00';
    archPath(aCtx, cx, y0 + 256, 94, 206, true);
    aCtx.fill();
    archPath(mCtx, cx, y0 + 256, 94, 206, true);
    mCtx.fill();
    aCtx.save();
    archPath(aCtx, cx, y0 + 256, 82, 192, true);
    aCtx.clip();
    mCtx.save();
    archPath(mCtx, cx, y0 + 256, 82, 192, true);
    mCtx.clip();
    drawShopInterior(aCtx, mCtx, cx - 82, y0 + 64, 164, 192, rng, '#6f5c47', gVar === 3 ? 'showroom' : 'goods');
    aCtx.restore();
    mCtx.restore();
  } else if (gVar === 1) {
    // Half-rolled corrugated shutter over lit counter
    dualRect(aCtx, mCtx, x0 + 28, y0 + 56, 200, 200, '#2a241f', '#0000e0');
    drawShopInterior(aCtx, mCtx, x0 + 32, y0 + 60, 192, 196, rng, '#685745', 'goods');
    drawCorrugatedShutter(aCtx, mCtx, x0 + 28, y0 + 56, 200, 92, '#7b878e');
  } else {
    // Carved teak heritage doors (stays dark at night except small upper fanlight)
    aCtx.fillStyle = '#efe9dc';
    mCtx.fillStyle = '#00ff00';
    archPath(aCtx, cx, y0 + 256, 76, 198, false);
    aCtx.fill();
    archPath(mCtx, cx, y0 + 256, 76, 198, false);
    mCtx.fill();
    drawGlassPane(aCtx, mCtx, cx - 64, y0 + 70, 128, 52, '#4f3521', '#485966', '#252e36', 4, 1, '#0000c8');
    dualRect(aCtx, mCtx, cx - 64, y0 + 122, 128, 134, '#4e331f', '#000000');
    drawRect(aCtx, cx - 2, y0 + 122, 4, 134, '#2a1a0e');
    for (const dx of [cx - 52, cx + 10]) {
      drawRect(aCtx, dx, y0 + 136, 42, 48, 'rgba(0,0,0,0.25)');
      drawRect(aCtx, dx, y0 + 196, 42, 48, 'rgba(0,0,0,0.25)');
    }
  }
}

function paintSaddarPlasterCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  drawPlasterWall(aCtx, mCtx, x0, y0, rng, true);

  if (!ground) {
    drawFloorBand(aCtx, mCtx, x0, y0, 12);
    const v = col;
    const cx = x0 + 128;
    if (v === 0) {
      // Tall double verandah doors + iron railing
      dualRect(aCtx, mCtx, cx - 54, y0 + 42, 108, 202, '#f2eee6', '#00ff00');
      drawGlassPane(aCtx, mCtx, cx - 44, y0 + 50, 88, 194, '#365e72', '#475966', '#212930', 2, 3);
      drawShutters(aCtx, mCtx, cx - 72, y0 + 50, 24, 194, '#346378');
      drawShutters(aCtx, mCtx, cx + 48, y0 + 50, 24, 194, '#346378');
      dualRect(aCtx, mCtx, x0 + 18, y0 + 184, 220, 6, '#393e40', '#000000');
      for (let rx = x0 + 24; rx <= x0 + 232; rx += 16) dualRect(aCtx, mCtx, rx, y0 + 190, 4, 54, '#393e40', '#000000');
    } else if (v === 1) {
      // Shuttered window + exterior AC condenser unit
      dualRect(aCtx, mCtx, cx - 54, y0 + 50, 108, 128, '#f0ece4', '#00ff00');
      drawGlassPane(aCtx, mCtx, cx - 44, y0 + 58, 88, 112, '#4a3d31', '#485a68', '#222b33', 2, 2, '#0000f0', true);
      drawAcUnit(aCtx, mCtx, cx - 26, y0 + 188, 60, 38);
    } else if (v === 2) {
      // Triple narrow vertical windows with iron bars
      for (const dx of [-66, 0, 66]) {
        dualRect(aCtx, mCtx, cx + dx - 24, y0 + 54, 48, 136, '#f0ece4', '#00ff00');
        drawGlassPane(aCtx, mCtx, cx + dx - 18, y0 + 60, 36, 124, '#3b4f45', '#445562', '#20282f', 1, 3, '#0000e8', true);
      }
      dualRect(aCtx, mCtx, x0 + 30, y0 + 190, 196, 10, '#ebe7de', '#00ff00');
    } else {
      // Half-shuttered window + rain stain
      dualRect(aCtx, mCtx, cx - 52, y0 + 58, 104, 132, '#f0ece4', '#00ff00');
      drawGlassPane(aCtx, mCtx, cx - 44, y0 + 64, 88, 118, '#385f4b', '#465864', '#232c33', 2, 2);
      drawShutters(aCtx, mCtx, cx + 2, y0 + 64, 42, 118, '#38684e');
    }
    return;
  }

  // Ground floor
  dualRect(aCtx, mCtx, x0, y0, CELL, 34, '#ebe7de', '#00ff00');
  drawRect(aCtx, x0, y0 + 34, CELL, 6, 'rgba(0,0,0,0.2)');
  const gVar = col - 4;
  if (gVar === 0) {
    drawShopInterior(aCtx, mCtx, x0 + 16, y0 + 48, 224, 208, rng, '#6a5844', 'goods');
    dualRect(aCtx, mCtx, x0 + 12, y0 + 44, 12, 212, '#ebe7de', '#00ff00');
    dualRect(aCtx, mCtx, x0 + 232, y0 + 44, 12, 212, '#ebe7de', '#00ff00');
  } else if (gVar === 1) {
    drawShopInterior(aCtx, mCtx, x0 + 16, y0 + 48, 224, 208, rng, '#655442', 'tea');
    drawCorrugatedShutter(aCtx, mCtx, x0 + 16, y0 + 48, 224, 96, '#8d9294');
  } else if (gVar === 2) {
    // Closed painted shutter (stays dark at night)
    dualRect(aCtx, mCtx, x0 + 14, y0 + 46, 228, 210, '#2a2a28', '#000000');
    drawCorrugatedShutter(aCtx, mCtx, x0 + 18, y0 + 50, 220, 206, '#3b647d');
    drawRect(aCtx, x0 + 70, y0 + 120, 116, 12, 'rgba(255,255,255,0.22)');
  } else {
    // Dark stairwell doorway (stays dark at night!)
    dualRect(aCtx, mCtx, x0 + 16, y0 + 46, 44, 210, '#ece8de', '#00ff00');
    dualRect(aCtx, mCtx, x0 + 196, y0 + 46, 44, 210, '#ece8de', '#00ff00');
    dualRect(aCtx, mCtx, x0 + 60, y0 + 54, 136, 202, '#1d1b1a', '#000000');
    dualRect(aCtx, mCtx, x0 + 74, y0 + 72, 108, 184, '#2d241d', '#000000');
    drawRect(aCtx, x0 + 126, y0 + 72, 4, 184, '#181411');
  }
}

function paintConcretePlazaCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  drawPlasterWall(aCtx, mCtx, x0, y0, rng, false);

  if (!ground) {
    // Deep horizontal spandrel & recessed concrete sun-breaker hood
    dualRect(aCtx, mCtx, x0, y0 + 184, CELL, 72, '#e4e1d9', '#ff0000');
    dualRect(aCtx, mCtx, x0, y0 + 174, CELL, 14, '#efece4', '#00ff00');
    dualRect(aCtx, mCtx, x0, y0, CELL, 18, '#efece4', '#00ff00');
    drawRect(aCtx, x0, y0 + 18, CELL, 10, 'rgba(0,0,0,0.24)');

    const v = col;
    if (v === 0 || v === 1) {
      drawGlassPane(aCtx, mCtx, x0 + 6, y0 + 28, CELL - 12, 146, '#394148', '#526d7f', '#24313b', 3, 2, '#0000f5');
      if (v === 1) {
        // Horizontal sun louvers in upper third
        aCtx.fillStyle = '#c8cfd4';
        mCtx.fillStyle = '#000000';
        for (let ly = y0 + 36; ly < y0 + 76; ly += 10) {
          aCtx.fillRect(x0 + 10, ly, CELL - 20, 4);
          mCtx.fillRect(x0 + 10, ly, CELL - 20, 4);
        }
      }
    } else if (v === 2) {
      // Concrete mullion piers + twin ribbon windows + AC box
      drawGlassPane(aCtx, mCtx, x0 + 16, y0 + 34, 96, 134, '#3a4248', '#4f6a7c', '#233039', 2, 2);
      drawGlassPane(aCtx, mCtx, x0 + 144, y0 + 34, 96, 134, '#3a4248', '#4f6a7c', '#233039', 2, 2);
      dualRect(aCtx, mCtx, x0 + 114, y0 + 24, 28, 152, '#ebe8e0', '#00ff00');
      drawAcUnit(aCtx, mCtx, x0 + 176, y0 + 190, 56, 36);
    } else {
      // Concrete jali / breeze-block screen over stairwell
      dualRect(aCtx, mCtx, x0 + 22, y0 + 24, 212, 150, '#2a3034', '#000090');
      aCtx.fillStyle = '#ebe8e0';
      mCtx.fillStyle = '#00ff00';
      for (let gy = y0 + 26; gy < y0 + 170; gy += 24) {
        aCtx.fillRect(x0 + 22, gy, 212, 7);
        mCtx.fillRect(x0 + 22, gy, 212, 7);
      }
      for (let gx = x0 + 24; gx < x0 + 234; gx += 26) {
        aCtx.fillRect(gx, y0 + 24, 7, 150);
        mCtx.fillRect(gx, y0 + 24, 7, 150);
      }
    }
    return;
  }

  // Ground showroom / arcade
  dualRect(aCtx, mCtx, x0, y0, CELL, 34, '#ebe8e0', '#00ff00');
  drawRect(aCtx, x0, y0 + 34, CELL, 8, 'rgba(0,0,0,0.28)');
  const gVar = col - 4;
  if (gVar === 0 || gVar === 1) {
    drawShopInterior(aCtx, mCtx, x0 + 10, y0 + 44, CELL - 20, 212, rng, '#58626b', 'showroom');
    // Showroom glass mullions over interior
    dualRect(aCtx, mCtx, x0 + 10, y0 + 44, CELL - 20, 6, '#394046', '#000000');
    dualRect(aCtx, mCtx, x0 + 126, y0 + 44, 5, 212, '#394046', '#000000');
  } else if (gVar === 2) {
    drawShopInterior(aCtx, mCtx, x0 + 14, y0 + 46, CELL - 28, 210, rng, '#5b6268', 'goods');
    drawCorrugatedShutter(aCtx, mCtx, x0 + 14, y0 + 46, CELL - 28, 108, '#878e94');
  } else {
    // Plaza lobby portal
    dualRect(aCtx, mCtx, x0, y0 + 40, 46, 216, '#ebe8e0', '#00ff00');
    dualRect(aCtx, mCtx, x0 + 210, y0 + 40, 46, 216, '#ebe8e0', '#00ff00');
    drawGlassPane(aCtx, mCtx, x0 + 46, y0 + 46, 164, 210, '#364048', '#567082', '#26343e', 2, 2, '#0000f0');
  }
}

function paintGlassTowerCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, _rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  if (!ground) {
    // Rich curtain-wall glazing + dark metallic spandrel + aluminum mullions
    dualRect(aCtx, mCtx, x0, y0, CELL, CELL, '#dfe4e8', '#00ff00');
    drawGlassPane(aCtx, mCtx, x0 + 4, y0 + 4, CELL - 8, 198, '#9aa5ad', '#486c80', '#213440', 2, 2, '#0000ff');
    dualRect(aCtx, mCtx, x0, y0 + 202, CELL, 54, '#c4ccd2', '#887700');
    drawRect(aCtx, x0, y0 + 202, CELL, 5, 'rgba(255,255,255,0.4)');
    if (col === 1) {
      aCtx.fillStyle = '#aeb6bc';
      mCtx.fillStyle = '#00ff00';
      for (let ly = y0 + 16; ly < y0 + 62; ly += 12) {
        aCtx.fillRect(x0 + 8, ly, CELL - 16, 4);
        mCtx.fillRect(x0 + 8, ly, CELL - 16, 4);
      }
    } else if (col === 2) {
      // Extra vertical fins
      dualRect(aCtx, mCtx, x0 + 64, y0, 8, CELL, '#cfd6db', '#00ff00');
      dualRect(aCtx, mCtx, x0 + 188, y0, 8, CELL, '#cfd6db', '#00ff00');
    } else if (col === 3) {
      // Tinted spandrel louver accent
      dualRect(aCtx, mCtx, x0 + 12, y0 + 214, CELL - 24, 30, '#8f9aa3', '#000000');
    }
    return;
  }

  // Ground showroom lobby under crisp canopy band
  dualRect(aCtx, mCtx, x0, y0, CELL, 34, '#e2e6ea', '#00ff00');
  drawRect(aCtx, x0, y0 + 34, CELL, 8, 'rgba(0,0,0,0.3)');
  const gVar = col - 4;
  if (gVar === 3) {
    // Cladded structural column pier
    dualRect(aCtx, mCtx, x0 + 12, y0 + 42, 76, 214, '#cfd5da', '#ff0000');
    drawGlassPane(aCtx, mCtx, x0 + 96, y0 + 42, 148, 214, '#8d98a1', '#4d6f82', '#22333f', 2, 2, '#0000ff');
  } else {
    drawGlassPane(aCtx, mCtx, x0 + 6, y0 + 42, CELL - 12, 214, '#929ca4', '#4e7286', '#22333f', 3, 2, '#0000ff');
    if (gVar === 1) {
      // Corporate double entrance frame
      dualRect(aCtx, mCtx, x0 + 86, y0 + 106, 84, 150, '#bfc7cd', '#000000');
      drawGlassPane(aCtx, mCtx, x0 + 94, y0 + 114, 68, 142, '#5c666e', '#6d92a6', '#2e4452', 2, 1, '#0000ff');
    }
  }
}

function paintApartmentCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  drawPlasterWall(aCtx, mCtx, x0, y0, rng, false);

  if (!ground) {
    drawFloorBand(aCtx, mCtx, x0, y0, 12);
    const v = col;
    if (v === 0) {
      drawGlassPane(aCtx, mCtx, x0 + 28, y0 + 48, 136, 108, '#cfd4d8', '#465c6b', '#222e36', 2, 1, '#0000f5', true);
      dualRect(aCtx, mCtx, x0 + 22, y0 + 156, 148, 10, '#ece8e0', '#00ff00');
      drawAcUnit(aCtx, mCtx, x0 + 178, y0 + 114, 52, 34);
    } else if (v === 1) {
      // Balcony sliding door + tiled terrace apron
      drawGlassPane(aCtx, mCtx, x0 + 54, y0 + 38, 148, 198, '#c8ced2', '#445968', '#202a32', 2, 2, '#0000f0');
      dualRect(aCtx, mCtx, x0 + 34, y0 + 180, 188, 8, '#3f4448', '#000000');
      for (let rx = x0 + 40; rx <= x0 + 216; rx += 18) dualRect(aCtx, mCtx, rx, y0 + 188, 4, 56, '#3f4448', '#000000');
    } else if (v === 2) {
      // Paired apartment windows
      drawGlassPane(aCtx, mCtx, x0 + 22, y0 + 54, 92, 114, '#c7cdd1', '#4a6070', '#232f37', 2, 1, '#0000f0', true);
      drawGlassPane(aCtx, mCtx, x0 + 142, y0 + 54, 92, 114, '#c7cdd1', '#4a6070', '#232f37', 2, 1, '#0000f0', true);
      dualRect(aCtx, mCtx, x0 + 18, y0 + 168, 100, 9, '#ebe7de', '#00ff00');
      dualRect(aCtx, mCtx, x0 + 138, y0 + 168, 100, 9, '#ebe7de', '#00ff00');
    } else {
      // Stairwell ventilation blocks + slim window
      drawGlassPane(aCtx, mCtx, x0 + 84, y0 + 44, 88, 138, '#585f64', '#4a5a64', '#273138', 1, 3, '#0000a8');
      dualRect(aCtx, mCtx, x0 + 30, y0 + 70, 36, 86, '#484d52', '#000000');
      drawRect(aCtx, x0 + 34, y0 + 74, 28, 78, '#262a2d');
    }
    return;
  }

  // Ground floor
  dualRect(aCtx, mCtx, x0, y0, CELL, 26, '#e6e2da', '#00ff00');
  const gVar = col - 4;
  if (gVar === 0) {
    drawShopInterior(aCtx, mCtx, x0 + 18, y0 + 42, 220, 214, rng, '#695948', 'goods');
  } else if (gVar === 1) {
    // Gated residential parking / car porch gate (stays dark at night!)
    dualRect(aCtx, mCtx, x0 + 16, y0 + 40, 224, 216, '#232629', '#000000');
    for (let gx = x0 + 26; gx < x0 + 236; gx += 16) {
      dualRect(aCtx, mCtx, gx, y0 + 48, 6, 208, '#4a555e', '#000000');
    }
    dualRect(aCtx, mCtx, x0 + 16, y0 + 130, 224, 10, '#3a434a', '#000000');
  } else if (gVar === 2) {
    // Ground-floor flat window + compound wall
    drawGlassPane(aCtx, mCtx, x0 + 50, y0 + 54, 156, 114, '#c7cdd1', '#445866', '#212c34', 2, 1, '#0000e8', true);
    dualRect(aCtx, mCtx, x0, y0 + 188, CELL, 68, '#dedad2', '#ff0000');
    dualRect(aCtx, mCtx, x0, y0 + 182, CELL, 8, '#ebe7de', '#00ff00');
  } else {
    drawCorrugatedShutter(aCtx, mCtx, x0 + 20, y0 + 44, 216, 212, '#4e6878');
  }
}

function paintBazaarCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  drawPlasterWall(aCtx, mCtx, x0, y0, rng, true);

  if (!ground) {
    drawFloorBand(aCtx, mCtx, x0, y0, 10);
    const v = col;
    if (v === 0) {
      drawGlassPane(aCtx, mCtx, x0 + 68, y0 + 60, 120, 116, '#503d2c', '#3f505c', '#1e262c', 2, 2, '#0000e8', true);
      drawShutters(aCtx, mCtx, x0 + 34, y0 + 60, 32, 116, '#36603e');
      drawShutters(aCtx, mCtx, x0 + 190, y0 + 60, 32, 116, '#36603e');
    } else if (v === 1) {
      // Compact high window + electrical meter/conduit box
      drawGlassPane(aCtx, mCtx, x0 + 76, y0 + 46, 104, 82, '#4f4032', '#3d4c56', '#1e252a', 2, 1, '#0000d8', true);
      dualRect(aCtx, mCtx, x0 + 44, y0 + 168, 42, 54, '#6e757a', '#000000');
      dualRect(aCtx, mCtx, x0 + 62, y0 + 128, 5, 118, '#2d2d2c', '#000000');
    } else if (v === 2) {
      // Narrow balcony doorway with old iron bars
      drawGlassPane(aCtx, mCtx, x0 + 74, y0 + 40, 108, 198, '#543c29', '#41525e', '#1f282e', 2, 3, '#0000e0');
      dualRect(aCtx, mCtx, x0 + 40, y0 + 172, 176, 8, '#3d3f40', '#000000');
      for (let rx = x0 + 46; rx <= x0 + 210; rx += 15) dualRect(aCtx, mCtx, rx, y0 + 180, 4, 62, '#3d3f40', '#000000');
    } else {
      // Double wooden shuttered window (half closed)
      drawGlassPane(aCtx, mCtx, x0 + 64, y0 + 58, 128, 122, '#5a3d28', '#3f505c', '#1f282e', 2, 2, '#0000e0');
      drawShutters(aCtx, mCtx, x0 + 64, y0 + 58, 54, 122, '#355f78');
    }
    return;
  }

  dualRect(aCtx, mCtx, x0, y0, CELL, 30, '#e6e1d6', '#00ff00');
  const gVar = col - 4;
  if (gVar === 0) {
    drawShopInterior(aCtx, mCtx, x0 + 14, y0 + 40, 228, 216, rng, '#6f5942', 'goods');
  } else if (gVar === 1) {
    drawShopInterior(aCtx, mCtx, x0 + 18, y0 + 42, 220, 214, rng, '#6a533c', 'tea');
  } else if (gVar === 2) {
    drawShopInterior(aCtx, mCtx, x0 + 16, y0 + 42, 224, 214, rng, '#65523d', 'goods');
    drawCorrugatedShutter(aCtx, mCtx, x0 + 16, y0 + 42, 224, 118, '#6f7578');
  } else {
    // Old steel godown door (stays dark at night)
    dualRect(aCtx, mCtx, x0 + 28, y0 + 46, 200, 210, '#4f4338', '#000000');
    drawRect(aCtx, x0 + 126, y0 + 46, 4, 210, '#2a221c');
    drawRect(aCtx, x0 + 42, y0 + 64, 72, 174, 'rgba(0,0,0,0.22)');
    drawRect(aCtx, x0 + 142, y0 + 64, 72, 174, 'rgba(0,0,0,0.22)');
  }
}

function paintClassicalCivicCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  drawAshlarWall(aCtx, mCtx, x0, y0, rng, 20, 56, ground);

  // Classical corner pilasters
  dualRect(aCtx, mCtx, x0, y0, 14, CELL, '#efeae0', '#00ff00');
  dualRect(aCtx, mCtx, x0 + CELL - 14, y0, 14, CELL, '#efeae0', '#00ff00');

  if (!ground) {
    drawFloorBand(aCtx, mCtx, x0, y0, 16);
    const cx = x0 + 128;
    const v = col;
    if (v === 0 || v === 3) {
      // Pedimented tall sash window
      dualRect(aCtx, mCtx, cx - 54, y0 + 52, 108, 148, '#f2ede2', '#00ff00');
      aCtx.fillStyle = '#f2ede2';
      mCtx.fillStyle = '#00ff00';
      aCtx.beginPath();
      aCtx.moveTo(cx - 64, y0 + 52);
      aCtx.lineTo(cx, y0 + 20);
      aCtx.lineTo(cx + 64, y0 + 52);
      aCtx.closePath();
      aCtx.fill();
      mCtx.beginPath();
      mCtx.moveTo(cx - 64, y0 + 52);
      mCtx.lineTo(cx, y0 + 20);
      mCtx.lineTo(cx + 64, y0 + 52);
      mCtx.closePath();
      mCtx.fill();
      drawGlassPane(aCtx, mCtx, cx - 42, y0 + 62, 84, 130, '#e6dfd0', '#485b66', '#242e35', 2, 3);
      if (v === 3) {
        drawShutters(aCtx, mCtx, cx - 42, y0 + 62, 26, 130, '#2e5d4a');
      }
    } else if (v === 1) {
      // Twin arched civic windows
      for (const s of [-1, 1]) {
        const ax = cx + s * 50;
        aCtx.fillStyle = '#f2ede2';
        mCtx.fillStyle = '#00ff00';
        archPath(aCtx, ax, y0 + 200, 40, 144, false);
        aCtx.fill();
        archPath(mCtx, ax, y0 + 200, 40, 144, false);
        mCtx.fill();
        drawGlassPane(aCtx, mCtx, ax - 30, y0 + 76, 60, 118, '#dcd4c4', '#465864', '#222b32', 2, 2);
      }
    } else {
      // Tall window with carved stone balustrade apron
      dualRect(aCtx, mCtx, cx - 50, y0 + 44, 100, 144, '#f2ede2', '#00ff00');
      drawGlassPane(aCtx, mCtx, cx - 38, y0 + 54, 76, 126, '#dcd4c4', '#465864', '#222b32', 2, 3);
      dualRect(aCtx, mCtx, cx - 64, y0 + 188, 128, 10, '#f4efe5', '#00ff00');
      for (let bx = cx - 56; bx <= cx + 52; bx += 14) dualRect(aCtx, mCtx, bx, y0 + 198, 7, 36, '#ebe5d8', '#00ff00');
    }
    return;
  }

  dualRect(aCtx, mCtx, x0, y0, CELL, 34, '#f0ebe0', '#00ff00');
  const cx = x0 + 128;
  const gVar = col - 4;
  if (gVar === 2) {
    // Grand wooden arched doors (stays dark except fanlight)
    aCtx.fillStyle = '#f2ede2';
    mCtx.fillStyle = '#00ff00';
    archPath(aCtx, cx, y0 + 256, 80, 200, false);
    aCtx.fill();
    archPath(mCtx, cx, y0 + 256, 80, 200, false);
    mCtx.fill();
    drawGlassPane(aCtx, mCtx, cx - 64, y0 + 70, 128, 52, '#533925', '#495a66', '#242d34', 3, 1, '#0000c0');
    dualRect(aCtx, mCtx, cx - 64, y0 + 122, 128, 134, '#4e3420', '#000000');
  } else {
    aCtx.fillStyle = '#f2ede2';
    mCtx.fillStyle = '#00ff00';
    archPath(aCtx, cx, y0 + 256, 86, 204, false);
    aCtx.fill();
    archPath(mCtx, cx, y0 + 256, 86, 204, false);
    mCtx.fill();
    aCtx.save();
    archPath(aCtx, cx, y0 + 256, 74, 190, false);
    aCtx.clip();
    mCtx.save();
    archPath(mCtx, cx, y0 + 256, 74, 190, false);
    mCtx.clip();
    drawShopInterior(aCtx, mCtx, cx - 74, y0 + 66, 148, 190, rng, '#685846', gVar === 3 ? 'showroom' : 'goods');
    aCtx.restore();
    mCtx.restore();
  }
}

function paintModernMarketCell(aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng): void {
  const x0 = col * CELL, y0 = row * CELL;
  const ground = col >= 4;
  dualRect(aCtx, mCtx, x0, y0, CELL, CELL, '#eaedef', '#ff0000');
  // Composite cladding grid lines
  aCtx.fillStyle = 'rgba(0,0,0,0.14)';
  for (let y = y0; y < y0 + CELL; y += 64) aCtx.fillRect(x0, y, CELL, 2);
  for (let x = x0; x < x0 + CELL; x += 64) aCtx.fillRect(x, y0, 2, CELL);

  if (!ground) {
    // Accent horizontal fascia bar
    dualRect(aCtx, mCtx, x0, y0 + 216, CELL, 40, '#e2e6ea', '#00ff00');
    const v = col;
    if (v === 0) {
      dualRect(aCtx, mCtx, x0 + 24, y0 + 36, 208, 148, '#e6eaee', '#00ff00');
      drawGlassPane(aCtx, mCtx, x0 + 34, y0 + 46, 188, 128, '#323a42', '#527084', '#23313b', 3, 1, '#0000f5');
    } else if (v === 1) {
      drawGlassPane(aCtx, mCtx, x0 + 26, y0 + 32, 92, 152, '#343c44', '#527084', '#23313b', 1, 2, '#0000f5');
      drawGlassPane(aCtx, mCtx, x0 + 138, y0 + 32, 92, 152, '#343c44', '#527084', '#23313b', 1, 2, '#0000f5');
    } else if (v === 2) {
      drawGlassPane(aCtx, mCtx, x0 + 46, y0 + 34, 164, 178, '#384048', '#547387', '#24323c', 2, 2, '#0000f0');
      dualRect(aCtx, mCtx, x0 + 30, y0 + 162, 196, 48, '#a6c4d4', '#00ff00');
    } else {
      drawGlassPane(aCtx, mCtx, x0 + 28, y0 + 38, 200, 142, '#343c44', '#4e6b7e', '#222f38', 4, 1, '#0000f0');
      for (let fx = x0 + 48; fx < x0 + 212; fx += 40) dualRect(aCtx, mCtx, fx, y0 + 38, 8, 142, '#e2e6ea', '#00ff00');
    }
    return;
  }

  dualRect(aCtx, mCtx, x0, y0, CELL, 38, '#e4e8ec', '#00ff00');
  drawRect(aCtx, x0, y0 + 38, CELL, 6, 'rgba(0,0,0,0.22)');
  const gVar = col - 4;
  if (gVar === 2) {
    drawShopInterior(aCtx, mCtx, x0 + 14, y0 + 46, 228, 210, rng, '#5d656d', 'showroom');
    drawCorrugatedShutter(aCtx, mCtx, x0 + 14, y0 + 46, 228, 102, '#9ca3a8');
  } else {
    drawShopInterior(aCtx, mCtx, x0 + 12, y0 + 46, 232, 210, rng, '#5e666e', gVar === 1 ? 'goods' : 'showroom');
    dualRect(aCtx, mCtx, x0 + 12, y0 + 46, 232, 6, '#394046', '#000000');
  }
}

type CellPainter = (aCtx: CanvasRenderingContext2D, mCtx: CanvasRenderingContext2D, col: number, row: number, rng: Rng) => void;

const PAINTERS: readonly CellPainter[] = [
  paintHeritageCell,
  paintSaddarPlasterCell,
  paintConcretePlazaCell,
  paintGlassTowerCell,
  paintApartmentCell,
  paintBazaarCell,
  paintClassicalCivicCell,
  paintModernMarketCell,
];

/**
 * Generates paired 8x8 Saddar architectural atlases (8 archetypes x [4 upper + 4 ground]):
 * - `albedo`: sRGB architectural facade detail (neutral tintable bases + rich shutters/interiors)
 * - `mask`: linear RGB mask (R=primary wall tint, G=trim tint, B=glass/lit-interior mask; A=255)
 */
export function createCityFacadeAtlases(lowSpec: boolean): CityFacadeAtlases {
  const key = lowSpec ? 'low' : 'high';
  const hit = atlasCache.get(key);
  if (hit) return hit;

  const size = lowSpec ? 1024 : 2048;
  const scale = size / FULL;
  const [aCanvas, aCtx] = makeCanvas(size);
  const [mCanvas, mCtx] = makeCanvas(size);

  aCtx.save();
  mCtx.save();
  aCtx.scale(scale, scale);
  mCtx.scale(scale, scale);

  aCtx.fillStyle = '#ece8de';
  aCtx.fillRect(0, 0, FULL, FULL);
  mCtx.fillStyle = '#000000';
  mCtx.fillRect(0, 0, FULL, FULL);

  const rng = new Rng(20261);
  for (let row = 0; row < ROWS; row++) {
    const painter = PAINTERS[row];
    for (let col = 0; col < COLS; col++) {
      const x0 = col * CELL, y0 = row * CELL;
      aCtx.save();
      mCtx.save();
      aCtx.beginPath();
      aCtx.rect(x0, y0, CELL, CELL);
      aCtx.clip();
      mCtx.beginPath();
      mCtx.rect(x0, y0, CELL, CELL);
      mCtx.clip();
      painter(aCtx, mCtx, col, row, rng);
      aCtx.restore();
      mCtx.restore();
    }
  }

  aCtx.restore();
  mCtx.restore();

  const albedo = new THREE.CanvasTexture(aCanvas);
  albedo.colorSpace = THREE.SRGBColorSpace;
  albedo.anisotropy = 4;
  albedo.wrapS = albedo.wrapT = THREE.ClampToEdgeWrapping;

  const mask = new THREE.CanvasTexture(mCanvas);
  mask.colorSpace = THREE.NoColorSpace;
  mask.anisotropy = 4;
  mask.wrapS = mask.wrapT = THREE.ClampToEdgeWrapping;

  const res = { albedo, mask };
  atlasCache.set(key, res);
  return res;
}
