import * as THREE from 'three';
import { Rng } from '../sim/rng';
import type { LiveryId } from '../sim/upgrades';

/** Procedural canvas textures (no external image files). */

function canvas(w: number, h: number): [HTMLCanvasElement, CanvasRenderingContext2D] {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  return [c, ctx];
}

function finish(c: HTMLCanvasElement, repeat = false, anisotropy = 4): THREE.CanvasTexture {
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.SRGBColorSpace;
  t.anisotropy = anisotropy;
  if (repeat) t.wrapS = t.wrapT = THREE.RepeatWrapping;
  return t;
}

const cache = new Map<string, THREE.Texture>();
function cached(key: string, make: () => THREE.Texture): THREE.Texture {
  let t = cache.get(key);
  if (!t) {
    t = make();
    cache.set(key, t);
  }
  return t;
}

/** Grainy asphalt, tinted by vertex colour. */
export function asphaltTexture(): THREE.Texture {
  return cached('asphalt', () => {
    const [c, ctx] = canvas(256, 256);
    const rng = new Rng(11);
    // Sun-bleached, dusty grey: Karachi roads read pale, not black.
    ctx.fillStyle = '#b9b8b4';
    ctx.fillRect(0, 0, 256, 256);
    for (let i = 0; i < 9000; i++) {
      const v = 165 + rng.int(0, 38);
      ctx.fillStyle = `rgb(${v},${v},${v})`;
      ctx.fillRect(rng.int(0, 255), rng.int(0, 255), rng.int(1, 2), rng.int(1, 2));
    }
    // Patches and cracks.
    for (let i = 0; i < 14; i++) {
      ctx.fillStyle = `rgba(70,70,68,${rng.range(0.05, 0.12)})`;
      ctx.beginPath();
      ctx.ellipse(rng.int(0, 255), rng.int(0, 255), rng.int(10, 50), rng.int(6, 30), rng.range(0, 3), 0, Math.PI * 2);
      ctx.fill();
    }
    ctx.strokeStyle = 'rgba(50,50,50,0.25)';
    for (let i = 0; i < 10; i++) {
      ctx.beginPath();
      let x = rng.int(0, 255), y = rng.int(0, 255);
      ctx.moveTo(x, y);
      for (let k = 0; k < 6; k++) {
        x += rng.int(-14, 14);
        y += rng.int(-14, 14);
        ctx.lineTo(x, y);
      }
      ctx.stroke();
    }
    return finish(c, true);
  });
}

export function dirtTexture(): THREE.Texture {
  return cached('dirt', () => {
    const [c, ctx] = canvas(128, 128);
    const rng = new Rng(5);
    ctx.fillStyle = '#c9b089';
    ctx.fillRect(0, 0, 128, 128);
    for (let i = 0; i < 2500; i++) {
      const v = rng.int(-30, 25);
      ctx.fillStyle = `rgb(${190 + v},${165 + v},${125 + v})`;
      ctx.fillRect(rng.int(0, 127), rng.int(0, 127), 2, 2);
    }
    return finish(c, true);
  });
}

/** Building facade with a grid of windows; tinted per-instance. */
export function facadeTexture(): THREE.Texture {
  return cached('facade', () => {
    const [c, ctx] = canvas(128, 256);
    const rng = new Rng(21);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 256);
    for (let i = 0; i < 400; i++) {
      ctx.fillStyle = `rgba(0,0,0,${rng.range(0.02, 0.06)})`;
      ctx.fillRect(rng.int(0, 127), rng.int(0, 255), rng.int(2, 10), rng.int(2, 10));
    }
    for (let row = 0; row < 8; row++) {
      for (let col = 0; col < 4; col++) {
        const x = 10 + col * 29, y = 14 + row * 30;
        const lit = rng.next();
        ctx.fillStyle = lit < 0.15 ? '#6b5a3c' : lit < 0.5 ? '#3a4650' : '#4c5964';
        ctx.fillRect(x, y, 18, 18);
        // Balcony / AC unit.
        if (rng.chance(0.3)) {
          ctx.fillStyle = 'rgba(220,220,210,0.9)';
          ctx.fillRect(x + 2, y + 14, 10, 6);
        }
        ctx.fillStyle = 'rgba(0,0,0,0.18)';
        ctx.fillRect(x - 2, y + 18, 22, 3);
      }
    }
    return finish(c);
  });
}

const ART_PALETTES: readonly (readonly string[])[] = [
  ['#e63946', '#f1c40f', '#2a9d8f', '#ffffff', '#1d3557', '#ff7f11'],
  ['#ff006e', '#ffbe0b', '#3a86ff', '#fb5607', '#ffffff', '#06d6a0'],
  ['#d62828', '#fcbf49', '#003049', '#eae2b7', '#2ec4b6', '#f77f00'],
  ['#9b5de5', '#f15bb5', '#fee440', '#00bbf9', '#00f5d4', '#ffffff'],
  ['#0f4c5c', '#e36414', '#fb8b24', '#9a031e', '#fdf0d5', '#2a9d8f'],
  ['#1b4332', '#ffb703', '#fb8500', '#e63946', '#f1faee', '#219ebc'],
  ['#5f0f40', '#ffbe0b', '#3a86ff', '#ff006e', '#ffffff', '#8ac926'],
  ['#14213d', '#fca311', '#e63946', '#06d6a0', '#ffffff', '#f72585'],
];

const TRUCK_SLOGANS = ['سفر بخیر', 'ماشاءاللہ', 'پاکستان زندہ باد', 'دیکھ مگر پیار سے', 'چمک پٹی اسپیشل'];

/** Pakistani truck-art style panel: bands, arches, florals, mirror dots, calligraphy. */
export function truckArtTexture(variant: number): THREE.Texture {
  return cached(`art${variant % 10}`, () => {
    const [c, ctx] = canvas(512, 256);
    const rng = new Rng(100 + variant);
    const pal = ART_PALETTES[variant % ART_PALETTES.length];
    ctx.fillStyle = pal[0];
    ctx.fillRect(0, 0, 512, 256);
    // Horizontal bands.
    let y = 0;
    while (y < 256) {
      const h = rng.int(16, 42);
      ctx.fillStyle = rng.pick(pal);
      ctx.fillRect(0, y, 512, h);
      const style = rng.int(0, 3);
      ctx.fillStyle = rng.pick(pal);
      if (style === 0) {
        for (let x = 0; x < 512; x += h) {
          ctx.beginPath();
          ctx.moveTo(x, y + h);
          ctx.lineTo(x + h / 2, y + 2);
          ctx.lineTo(x + h, y + h);
          ctx.fill();
        }
      } else if (style === 1) {
        for (let x = h / 2; x < 512; x += h) {
          ctx.beginPath();
          ctx.arc(x, y + h / 2, h / 4, 0, Math.PI * 2);
          ctx.fill();
        }
      } else if (style === 2) {
        for (let x = 0; x < 512; x += h * 1.2) {
          ctx.beginPath();
          ctx.arc(x + h * 0.6, y + h, h * 0.55, Math.PI, 0);
          ctx.fill();
        }
      }
      y += h + 3;
      ctx.fillStyle = '#fff';
      ctx.fillRect(0, y - 3, 512, 2);
    }
    // Framed scalloped borders top/bottom.
    ctx.strokeStyle = '#ffd60a';
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, 500, 244);
    // Big floral medallions & mirror-work centres.
    for (let i = 0; i < 4; i++) {
      const cx = 64 + i * 128 + rng.int(-10, 10), cy = 128 + rng.int(-26, 26);
      const r = rng.int(30, 46);
      for (let p = 0; p < 10; p++) {
        const a = (p / 10) * Math.PI * 2;
        ctx.fillStyle = pal[p % pal.length];
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * r * 0.56, cy + Math.sin(a) * r * 0.56, r * 0.44, r * 0.19, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.27, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = pal[(i + 2) % pal.length];
      ctx.beginPath();
      ctx.arc(cx, cy, r * 0.14, 0, Math.PI * 2);
      ctx.fill();
    }
    if (variant % 3 === 0) {
      ctx.fillStyle = 'rgba(12, 20, 44, 0.85)';
      ctx.fillRect(116, 178, 280, 56);
      ctx.strokeStyle = '#ffd60a';
      ctx.lineWidth = 3;
      ctx.strokeRect(118, 180, 276, 52);
      ctx.fillStyle = '#ffffff';
      ctx.font = 'bold 34px "Noto Nastaliq Urdu", "Noto Naskh Arabic", serif';
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.fillText(TRUCK_SLOGANS[variant % TRUCK_SLOGANS.length], 256, 207);
    }
    return finish(c);
  });
}

/** Karachi route names painted on minibus windscreens. */
const ROUTE_NAMES = ['گلستان', 'کورنگی', 'لیاقت آباد', 'صدر', 'ملیر', 'لانڈھی', 'نارتھ کراچی', 'کیماڑی'];

/**
 * Painted upper half of a minibus windscreen: framed truck-art panel with
 * peacocks, florals and the route name in white Urdu.
 */
export function windscreenArtTexture(variant: number): THREE.Texture {
  return cached(`wsart${variant % 8}`, () => {
    const [c, ctx] = canvas(512, 256);
    const rng = new Rng(300 + variant);
    const pal = ART_PALETTES[variant % ART_PALETTES.length];
    // Dark glass showing through the middle.
    ctx.fillStyle = '#1d2a33';
    ctx.fillRect(0, 0, 512, 256);
    // Painted frame: thick red border with a yellow inner line.
    ctx.fillStyle = '#d62828';
    ctx.fillRect(0, 0, 512, 40);
    ctx.fillRect(0, 0, 34, 256);
    ctx.fillRect(478, 0, 34, 256);
    ctx.fillStyle = '#ffd60a';
    ctx.fillRect(34, 40, 444, 5);
    ctx.fillRect(34, 40, 5, 216);
    ctx.fillRect(473, 40, 5, 216);
    for (let x = 6; x < 512; x += 18) {
      ctx.fillStyle = pal[(x / 18) % pal.length | 0];
      ctx.beginPath();
      ctx.arc(x, 20, 6, 0, Math.PI * 2);
      ctx.fill();
    }
    // Peacock fans in the upper corners.
    for (const [cx, dir] of [[110, 1], [402, -1]] as const) {
      for (let k = 0; k < 7; k++) {
        const a = Math.PI * (0.15 + k * 0.1) * dir + (dir < 0 ? Math.PI : 0);
        ctx.fillStyle = pal[k % pal.length];
        ctx.beginPath();
        ctx.ellipse(cx + Math.cos(a) * 34, 88 - Math.abs(Math.sin(a)) * 26, 22, 9, a, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = '#0a9396';
      ctx.beginPath();
      ctx.ellipse(cx, 104, 18, 11, 0, 0, Math.PI * 2);
      ctx.fill();
    }
    // Central floral medallion.
    for (let p = 0; p < 10; p++) {
      const a = (p / 10) * Math.PI * 2;
      ctx.fillStyle = rng.pick(pal);
      ctx.beginPath();
      ctx.ellipse(256 + Math.cos(a) * 20, 84 + Math.sin(a) * 20, 16, 7, a, 0, Math.PI * 2);
      ctx.fill();
    }
    // Route name.
    ctx.fillStyle = '#ffffff';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 5;
    ctx.font = 'bold 64px "Noto Nastaliq Urdu", "Jameel Noori Nastaleeq", serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const name = ROUTE_NAMES[variant % ROUTE_NAMES.length];
    ctx.strokeText(name, 256, 178);
    ctx.fillText(name, 256, 178);
    return finish(c);
  });
}

/** Front destination board for minibuses. */
export function routeBoardTexture(route: string): THREE.Texture {
  return cached(`route${route}`, () => {
    const [c, ctx] = canvas(256, 64);
    ctx.fillStyle = '#111';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#ffd400';
    ctx.font = 'bold 44px system-ui, sans-serif';
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.fillText(route, 128, 34);
    return finish(c);
  });
}

export function signTexture(lines: readonly string[], bg = '#0b6e3a', fg = '#ffffff', w = 512, h = 192): THREE.Texture {
  return cached(`sign:${lines.join('|')}:${bg}:${w}x${h}`, () => {
    const [c, ctx] = canvas(w, h);
    ctx.fillStyle = bg;
    ctx.fillRect(0, 0, w, h);
    ctx.strokeStyle = fg;
    ctx.lineWidth = 6;
    ctx.strokeRect(8, 8, w - 16, h - 16);
    ctx.fillStyle = fg;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    const size = Math.floor((h - 40) / lines.length * 0.72);
    ctx.font = `800 ${size}px system-ui, sans-serif`;
    lines.forEach((line, i) => {
      ctx.fillText(line, w / 2, 20 + (i + 0.5) * ((h - 40) / lines.length), w - 40);
    });
    return finish(c);
  });
}

const BILLBOARDS: ReadonlyArray<{ lines: string[]; bg: string; fg: string }> = [
  { lines: ['GARMA GARAM', 'CHAI 24/7'], bg: '#c0392b', fg: '#fff6d5' },
  { lines: ['BIRYANI', 'HOUSE'], bg: '#f39c12', fg: '#3b1f0a' },
  { lines: ['SEA VIEW', '5 KM →'], bg: '#1f6f8b', fg: '#ffffff' },
  { lines: ['DRIVE SAFE', 'KARACHI'], bg: '#27ae60', fg: '#ffffff' },
  { lines: ['ROZANA', 'BACHAT BANK'], bg: '#2c3e50', fg: '#f1c40f' },
  { lines: ['MOBILE LOAD', 'YAHAN DASTIAB'], bg: '#8e44ad', fg: '#ffffff' },
  { lines: ['THANDI', 'LASSI'], bg: '#ecf0f1', fg: '#2980b9' },
  { lines: ['TIKKA', 'BOTI'], bg: '#6d214f', fg: '#ffd166' },
];

export function billboardTexture(i: number): THREE.Texture {
  const b = BILLBOARDS[i % BILLBOARDS.length];
  return signTexture(b.lines, b.bg, b.fg, 512, 256);
}

export const BILLBOARD_COUNT = BILLBOARDS.length;

export function stripesTexture(a = '#d62828', b = '#ffffff'): THREE.Texture {
  return cached(`stripes${a}${b}`, () => {
    const [c, ctx] = canvas(128, 32);
    ctx.fillStyle = b;
    ctx.fillRect(0, 0, 128, 32);
    ctx.fillStyle = a;
    for (let x = -32; x < 160; x += 32) {
      ctx.beginPath();
      ctx.moveTo(x, 32);
      ctx.lineTo(x + 16, 0);
      ctx.lineTo(x + 32, 0);
      ctx.lineTo(x + 16, 32);
      ctx.fill();
    }
    return finish(c, true);
  });
}

// ---------------------------------------------------------------------------
// Saddar street dressing
// ---------------------------------------------------------------------------

/**
 * Facade atlas for old Saddar buildings, sampled in world space by
 * facadeMaterial.ts. 4 bay variants across; top half = one upper storey
 * (3.1 m), bottom half = the ground-floor shop (4 m). Mostly light so the
 * per-building tint shows through.
 */
export function saddarFacadeAtlas(): THREE.Texture {
  return cached('saddarAtlas', () => {
    const [c, ctx] = canvas(512, 256);
    const rng = new Rng(77);
    ctx.fillStyle = '#f4f1ea';
    ctx.fillRect(0, 0, 512, 256);
    // Weathering noise everywhere.
    for (let i = 0; i < 3000; i++) {
      ctx.fillStyle = `rgba(70,55,40,${rng.range(0.02, 0.07)})`;
      ctx.fillRect(rng.int(0, 511), rng.int(0, 255), rng.int(1, 4), rng.int(1, 4));
    }
    const SH = ['#3d6b4a', '#2f5d7c', '#6b4a2f', '#4a6b6b'];
    for (let b = 0; b < 4; b++) {
      const x0 = b * 128;
      // ---- Upper storey (rows 0..127): slab ledge at the bottom.
      ctx.fillStyle = 'rgba(0,0,0,0.16)';
      ctx.fillRect(x0, 116, 128, 12);
      ctx.fillStyle = 'rgba(255,255,255,0.35)';
      ctx.fillRect(x0, 114, 128, 3);
      const wx = x0 + 34, wy = 26, ww = 60, wh = 72;
      // Rain / AC streaks below the window.
      for (let k = 0; k < 5; k++) {
        ctx.fillStyle = `rgba(60,50,40,${rng.range(0.06, 0.14)})`;
        ctx.fillRect(wx + rng.int(0, ww), wy + wh, rng.int(2, 6), rng.int(10, 30));
      }
      if (b === 0) {
        // Window with open wooden shutters.
        ctx.fillStyle = '#2b2a28';
        ctx.fillRect(wx, wy, ww, wh);
        ctx.fillStyle = SH[rng.int(0, 3)];
        ctx.fillRect(wx - 16, wy, 15, wh);
        ctx.fillRect(wx + ww + 1, wy, 15, wh);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let y = wy + 4; y < wy + wh; y += 7) {
          ctx.fillRect(wx - 16, y, 15, 2);
          ctx.fillRect(wx + ww + 1, y, 15, 2);
        }
      } else if (b === 1) {
        // Barred window + AC unit.
        ctx.fillStyle = '#34393d';
        ctx.fillRect(wx, wy, ww, wh - 10);
        ctx.fillStyle = '#8c8f91';
        for (let x = wx + 6; x < wx + ww; x += 9) ctx.fillRect(x, wy, 2, wh - 10);
        ctx.fillStyle = '#d9d6cc';
        ctx.fillRect(wx + 8, wy + wh - 6, 44, 24);
        ctx.fillStyle = '#9a978e';
        for (let y = wy + wh - 2; y < wy + wh + 16; y += 4) ctx.fillRect(wx + 12, y, 36, 1);
      } else if (b === 2) {
        // Balcony door with railing.
        ctx.fillStyle = '#26282a';
        ctx.fillRect(wx + 4, wy - 6, ww - 8, wh + 22);
        ctx.fillStyle = '#5a5f63';
        ctx.fillRect(x0 + 10, 78, 108, 4);
        for (let x = x0 + 12; x < x0 + 118; x += 8) ctx.fillRect(x, 78, 2, 36);
      } else {
        // Small vent window + big water stain.
        ctx.fillStyle = '#3a3a38';
        ctx.fillRect(wx + 14, wy + 14, 32, 26);
        const g = ctx.createLinearGradient(0, 30, 0, 116);
        g.addColorStop(0, 'rgba(80,70,55,0)');
        g.addColorStop(1, 'rgba(80,70,55,0.25)');
        ctx.fillStyle = g;
        ctx.fillRect(x0 + 20, 30, 70, 86);
      }

      // ---- Ground-floor shop (rows 128..255): sign band at the top.
      ctx.fillStyle = 'rgba(0,0,0,0.22)';
      ctx.fillRect(x0, 128, 128, 26);
      const sx = x0 + 8, sy = 160, sw = 112, sh = 96;
      if (b === 0 || b === 2) {
        // Rolling shutter, half up on b0, closed + painted on b2.
        const open = b === 0 ? 46 : 0;
        ctx.fillStyle = '#1d1b19';
        ctx.fillRect(sx, sy, sw, sh);
        if (open) {
          for (let i = 0; i < 10; i++) {
            ctx.fillStyle = `hsl(${rng.int(0, 360)},55%,${rng.int(35, 60)}%)`;
            ctx.fillRect(sx + rng.int(0, sw - 16), sy + open + rng.int(0, sh - open - 14), rng.int(8, 20), rng.int(8, 14));
          }
        }
        ctx.fillStyle = b === 2 ? '#5a7d9a' : '#a7a9a8';
        ctx.fillRect(sx, sy, sw, open || sh);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let y = sy + 3; y < sy + (open || sh); y += 5) ctx.fillRect(sx, y, sw, 1);
      } else if (b === 1) {
        // Open shop: lit interior with goods and a tube light.
        ctx.fillStyle = '#2a2622';
        ctx.fillRect(sx, sy, sw, sh);
        ctx.fillStyle = '#fffbe6';
        ctx.fillRect(sx + 20, sy + 6, 70, 4);
        for (let i = 0; i < 18; i++) {
          ctx.fillStyle = `hsl(${rng.int(0, 360)},60%,${rng.int(40, 65)}%)`;
          ctx.fillRect(sx + rng.int(2, sw - 14), sy + rng.int(16, sh - 14), rng.int(6, 14), rng.int(6, 12));
        }
      } else {
        // Stairwell entrance between pillars.
        ctx.fillStyle = '#c9c2b4';
        ctx.fillRect(sx, sy, 16, sh);
        ctx.fillRect(sx + sw - 16, sy, 16, sh);
        ctx.fillStyle = '#151413';
        ctx.fillRect(sx + 34, sy + 8, 44, sh - 8);
      }
    }
    // Mipmapped; facadeMaterial samples with textureGrad to avoid bay seams.
    return finish(c);
  });
}

interface ShopSignSpec {
  en: string;
  ur: string;
  bg: string;
  fg: string;
  accent?: string;
  style?: 0 | 1 | 2 | 3 | 4;
}

const SHOPS: ReadonlyArray<ShopSignSpec> = [
  { en: 'AL-MADINA CLOTH HOUSE', ur: 'المدینہ کلاتھ ہاؤس', bg: '#1b5e20', fg: '#ffffff', accent: '#ffd54f', style: 0 },
  { en: 'BISMILLAH MOBILE CENTRE', ur: 'بسم اللہ موبائل سینٹر', bg: '#0d47a1', fg: '#ffeb3b', accent: '#38bdf8', style: 1 },
  { en: 'NEW KARACHI ELECTRONICS', ur: 'نیو کراچی الیکٹرانکس', bg: '#b71c1c', fg: '#ffffff', accent: '#ffd54f', style: 3 },
  { en: 'SADDAR SWEETS & BAKERS', ur: 'صدر سویٹس اینڈ بیکرز', bg: '#ffeb3b', fg: '#b71c1c', accent: '#880e4f', style: 3 },
  { en: 'PAK MEDICAL STORE', ur: 'پاک میڈیکل اسٹور', bg: '#ffffff', fg: '#1b5e20', accent: '#c62828', style: 4 },
  { en: 'ROYAL TAILORS & DRAPERS', ur: 'رائل ٹیلرز', bg: '#4a148c', fg: '#ffffff', accent: '#ffd54f', style: 2 },
  { en: 'STAR PHOTOSTAT & PRESS', ur: 'اسٹار فوٹو اسٹیٹ', bg: '#e65100', fg: '#ffffff', accent: '#fff59d', style: 1 },
  { en: 'SHOE PALACE', ur: 'شو پیلس', bg: '#263238', fg: '#ffc107', accent: '#eceff1', style: 2 },
  { en: 'ZAM ZAM TRAVELS', ur: 'زم زم ٹریولز', bg: '#006064', fg: '#ffffff', accent: '#80deea', style: 1 },
  { en: 'AL-FAISAL HARDWARE', ur: 'الفیصل ہارڈویئر', bg: '#f5f5f5', fg: '#0d47a1', accent: '#d84315', style: 4 },
  { en: 'KARACHI BOOK DEPOT', ur: 'کراچی بک ڈپو', bg: '#1e3a5f', fg: '#fef3c7', accent: '#f59e0b', style: 0 },
  { en: 'MEHRAN OPTICALS', ur: 'مہران آپٹیکلز', bg: '#f8fafc', fg: '#0f766e', accent: '#0284c7', style: 4 },
  { en: 'SINDH ZARI & BANARSI', ur: 'سندھ زری ہاؤس', bg: '#880e4f', fg: '#fde047', accent: '#ffffff', style: 2 },
  { en: 'CHAUDHRY CHAI & PARATHA', ur: 'چوہدری چائے پراٹھا', bg: '#9a3412', fg: '#fffbeb', accent: '#facc15', style: 3 },
  { en: 'SULTAN WATCH CO.', ur: 'سلطان واچ کمپنی', bg: '#18181b', fg: '#facc15', accent: '#d4d4d8', style: 2 },
  { en: 'DECCAN SPICES & DRY FRUIT', ur: 'دکن مصالحہ جات', bg: '#166534', fg: '#fef08a', accent: '#ef4444', style: 3 },
  { en: 'NATIONAL STATIONERS', ur: 'نیشنل اسٹیشنرز', bg: '#1d4ed8', fg: '#ffffff', accent: '#fde047', style: 1 },
  { en: 'CLASSIC BARBER SALON', ur: 'کلاسک ہیئر سیلون', bg: '#1e293b', fg: '#f8fafc', accent: '#e11d48', style: 4 },
  { en: 'QUETTA BOLAN CAFE', ur: 'کوئٹہ بولان کیفے', bg: '#065f46', fg: '#ffffff', accent: '#fbbf24', style: 0 },
  { en: 'TAJ MAHAL JEWELLERS', ur: 'تاج محل جیولرز', bg: '#3b0764', fg: '#fde047', accent: '#f9a8d4', style: 2 },
  { en: 'DELUXE DRY CLEANERS', ur: 'ڈیلکس ڈرائی کلینرز', bg: '#0369a1', fg: '#ffffff', accent: '#bae6fd', style: 4 },
  { en: 'HABIB RADIO & TV', ur: 'حبیب ریڈیو اینڈ ٹی وی', bg: '#b91c1c', fg: '#fef9c3', accent: '#1e293b', style: 1 },
  { en: 'BOMBAY BIRYANI CENTRE', ur: 'بمبئی بریانی سینٹر', bg: '#d97706', fg: '#1f2937', accent: '#7f1d1d', style: 3 },
  { en: 'AL-KARAM FABRICS', ur: 'الکرم فیبرکس', bg: '#312e81', fg: '#ffffff', accent: '#fbbf24', style: 0 },
  { en: 'PREEDY AUTO SPARES', ur: 'پریڈی آٹو اسپیئرز', bg: '#374151', fg: '#fde047', accent: '#f97316', style: 1 },
  { en: 'KHYBER PAAN PALACE', ur: 'خیبر پان پیلس', bg: '#14532d', fg: '#fef08a', accent: '#dc2626', style: 3 },
  { en: 'ORIENT LEATHER WORKS', ur: 'اورینٹ لیدر ورکس', bg: '#451a03', fg: '#fef3c7', accent: '#d97706', style: 2 },
  { en: 'LUCKY SPORTS & CYCLES', ur: 'لکی اسپورٹس', bg: '#0f766e', fg: '#ffffff', accent: '#fde047', style: 0 },
  { en: 'CITY DENTAL CLINIC', ur: 'سٹی ڈینٹل کلینک', bg: '#ffffff', fg: '#0369a1', accent: '#16a34a', style: 4 },
  { en: 'SHAHJAHAN PERFUMES', ur: 'شاہجہاں پرفیومز', bg: '#4c1d95', fg: '#fef08a', accent: '#f472b6', style: 2 },
];
export const SHOP_SIGN_COUNT = SHOPS.length;

function drawShopSign(ctx: CanvasRenderingContext2D, s: ShopSignSpec, x: number, y: number, w: number, h: number): void {
  const st = s.style ?? 0;
  const accent = s.accent ?? s.fg;
  ctx.save();
  ctx.translate(x, y);
  ctx.fillStyle = s.bg;
  ctx.fillRect(0, 0, w, h);

  if (st === 1) {
    // Split header band + contrast Urdu lower strip
    ctx.fillStyle = accent;
    ctx.fillRect(0, h * 0.58, w, h * 0.42);
    ctx.fillStyle = s.fg;
    ctx.fillRect(0, 0, w, 5);
  } else if (st === 2) {
    // Luxury dark plaque with double gold frame and side bars
    ctx.strokeStyle = s.fg;
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);
    ctx.strokeStyle = accent;
    ctx.lineWidth = 1.5;
    ctx.strokeRect(13, 13, w - 26, h - 26);
    ctx.fillStyle = s.fg;
    ctx.fillRect(16, 16, 10, h - 32);
    ctx.fillRect(w - 26, 16, 10, h - 32);
  } else if (st === 3) {
    // Retro painted bazaar fascia with diagonal corner stripes
    ctx.fillStyle = accent;
    ctx.fillRect(0, 0, 26, h);
    ctx.fillRect(w - 26, 0, 26, h);
    ctx.strokeStyle = s.fg;
    ctx.lineWidth = 4;
    ctx.strokeRect(30, 6, w - 60, h - 12);
  } else if (st === 4) {
    // Clean lightbox with left emblem badge
    ctx.fillStyle = s.fg;
    ctx.fillRect(0, 0, 74, h);
    ctx.fillStyle = accent;
    ctx.beginPath();
    ctx.arc(37, h * 0.5, 22, 0, Math.PI * 2);
    ctx.fill();
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(33, h * 0.5 - 12, 8, 24);
    ctx.fillRect(25, h * 0.5 - 4, 24, 8);
    ctx.strokeStyle = s.fg;
    ctx.lineWidth = 5;
    ctx.strokeRect(3, 3, w - 6, h - 6);
  } else {
    ctx.strokeStyle = s.fg;
    ctx.lineWidth = 4;
    ctx.strokeRect(6, 6, w - 12, h - 12);
  }

  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const textX = st === 4 ? (w + 74) * 0.5 : w * 0.5;
  const maxW = st === 4 ? w - 96 : st === 3 ? w - 76 : w - 34;

  ctx.fillStyle = s.fg;
  ctx.font = '900 40px system-ui, sans-serif';
  ctx.fillText(s.en, textX, h * 0.33, maxW);

  ctx.fillStyle = st === 1 ? '#111827' : s.fg;
  ctx.font = '700 32px "Noto Nastaliq Urdu", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif';
  ctx.direction = 'rtl';
  ctx.fillText(s.ur, textX, h * 0.75, maxW);
  ctx.restore();
}

/** Bilingual shop signboard (English + Urdu). */
export function shopSignTexture(i: number): THREE.Texture {
  const s = SHOPS[i % SHOPS.length];
  return cached(`shop${i % SHOPS.length}`, () => {
    const [c, ctx] = canvas(512, 128);
    drawShopSign(ctx, s, 0, 0, 512, 128);
    return finish(c);
  });
}

/** 4x8 texture atlas of all 30 bilingual shop signs (1 draw call per chunk). */
export function shopSignAtlas(): THREE.Texture {
  return cached('shopAtlas', () => {
    const [c, ctx] = canvas(2048, 1024);
    ctx.fillStyle = '#111111';
    ctx.fillRect(0, 0, 2048, 1024);
    SHOPS.forEach((s, i) => {
      const col = i % 4;
      const row = Math.floor(i / 4);
      drawShopSign(ctx, s, col * 512, row * 128, 512, 128);
    });
    return finish(c);
  });
}

/** UV rect [u0, v0, u1, v1] inside shopSignAtlas() for variant i. */
export function shopSignAtlasUv(i: number): readonly [number, number, number, number] {
  const k = ((i % SHOPS.length) + SHOPS.length) % SHOPS.length;
  const col = k % 4;
  const row = Math.floor(k / 4);
  const epsU = 0.0025;
  const epsV = 0.003;
  return [col * 0.25 + epsU, 1 - (row + 1) * 0.125 + epsV, (col + 1) * 0.25 - epsU, 1 - row * 0.125 - epsV];
}

const BANNERS: ReadonlyArray<{ lines: string[]; bg: string; fg: string }> = [
  { lines: ['JASHN-E-AZADI MUBARAK'], bg: '#01411c', fg: '#ffffff' },
  { lines: ['GRAND SALE · 50% OFF'], bg: '#d50000', fg: '#ffeb3b' },
  { lines: ['WELCOME TO SADDAR'], bg: '#ffffff', fg: '#01411c' },
  { lines: ['ROAD SAFETY WEEK · DHYAN SE'], bg: '#ffd600', fg: '#212121' },
  { lines: ['CRICKET TOURNAMENT · FINAL'], bg: '#1565c0', fg: '#ffffff' },
];
export const BANNER_COUNT = BANNERS.length;

export function streetBannerTexture(i: number): THREE.Texture {
  const b = BANNERS[i % BANNERS.length];
  return signTexture(b.lines, b.bg, b.fg, 768, 96);
}

/** Vertical texture atlas containing all street banners (1 draw call). */
export function streetBannerAtlas(): THREE.Texture {
  return cached('bannerAtlas', () => {
    const rows = BANNERS.length;
    const h = rows * 96;
    const [c, ctx] = canvas(768, h);
    BANNERS.forEach((b, i) => {
      const y = i * 96;
      ctx.fillStyle = b.bg;
      ctx.fillRect(0, y, 768, 96);
      ctx.strokeStyle = b.fg;
      ctx.lineWidth = 5;
      ctx.strokeRect(6, y + 6, 756, 84);
      ctx.fillStyle = b.fg;
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '800 42px system-ui, sans-serif';
      ctx.fillText(b.lines[0], 384, y + 48, 730);
    });
    return finish(c);
  });
}

export function streetBannerAtlasUv(i: number): readonly [number, number, number, number] {
  const k = ((i % BANNER_COUNT) + BANNER_COUNT) % BANNER_COUNT;
  const slot = 1 / BANNER_COUNT;
  const eps = 0.005;
  return [eps, 1 - (k + 1) * slot + eps, 1 - eps, 1 - k * slot - eps];
}

/** Soft conical ground headlight pool projected onto road asphalt. */
export function headlightPoolTexture(): THREE.Texture {
  return cached('headlightPool', () => {
    const [c, ctx] = canvas(128, 128);
    const img = ctx.createImageData(128, 128);
    const data = img.data;
    for (let y = 0; y < 128; y++) {
      const t = 1 - y / 127;
      const halfW = 0.24 + 0.68 * Math.pow(t, 0.85);
      const nr = Math.min(1, t / 0.08);
      const nearFade = nr * nr * (3 - 2 * nr);
      const farFade = Math.pow(Math.max(0, 1 - t), 1.65);
      const lobeSpread = 0.13 + 0.11 * t;
      const lobeW = 0.16 + 0.28 * t;
      const r = Math.round(255);
      const g = Math.round(248 - 26 * t);
      const b = Math.round(222 - 72 * t);
      for (let x = 0; x < 128; x++) {
        const nx = (x - 63.5) / 63.5;
        const latRaw = Math.max(0, 1 - Math.abs(nx) / halfW);
        let lat = latRaw * latRaw * (3 - 2 * latRaw);
        lat = Math.pow(lat, 1.7);
        const lobeL = Math.exp(-Math.pow((nx + lobeSpread) / lobeW, 2));
        const lobeR = Math.exp(-Math.pow((nx - lobeSpread) / lobeW, 2));
        const lobe = 0.55 + 0.45 * Math.min(1, lobeL + lobeR);
        const a = Math.min(1, nearFade * farFade * lat * lobe);
        const idx = (y * 128 + x) * 4;
        data[idx] = r;
        data[idx + 1] = g;
        data[idx + 2] = b;
        data[idx + 3] = Math.round(a * 255);
      }
    }
    ctx.putImageData(img, 0, 0);
    return finish(c);
  });
}

/** Warm circular sidewalk pool under shop signs & streetlamps at night. */
export function warmGlowTexture(): THREE.Texture {
  return cached('warmGlow', () => {
    const [c, ctx] = canvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 2, 64, 64, 62);
    g.addColorStop(0, 'rgba(255, 225, 165, 0.9)');
    g.addColorStop(0.45, 'rgba(255, 198, 110, 0.42)');
    g.addColorStop(1, 'rgba(255, 180, 90, 0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return finish(c);
  });
}

/** Faded yellow and grey stripes on the expressway's concrete barriers. */
export function barrierStripeTexture(): THREE.Texture {
  return cached('barrierStripe', () => {
    const [c, ctx] = canvas(64, 16);
    ctx.fillStyle = '#d9b84a';
    ctx.fillRect(0, 0, 32, 16);
    ctx.fillStyle = '#b9b7b0';
    ctx.fillRect(32, 0, 32, 16);
    ctx.fillStyle = 'rgba(80,75,65,0.18)';
    ctx.fillRect(0, 11, 64, 5);
    const t = finish(c, true);
    t.magFilter = THREE.NearestFilter;
    return t;
  });
}

/** Black-and-yellow kerb paint (repeats along the kerb). */
export function kerbStripeTexture(): THREE.Texture {
  return cached('kerbStripe', () => {
    const [c, ctx] = canvas(64, 16);
    ctx.fillStyle = '#f2c200';
    ctx.fillRect(0, 0, 32, 16);
    ctx.fillStyle = '#1c1c1c';
    ctx.fillRect(32, 0, 32, 16);
    const t = finish(c, true);
    t.magFilter = THREE.NearestFilter;
    return t;
  });
}

// ---------------------------------------------------------------------------
// Landmarks
// ---------------------------------------------------------------------------

/** Victorian-gothic stone wall with pointed-arch windows (Empress Market). */
export function gothicWallTexture(): THREE.Texture {
  return cached('gothic', () => {
    const [c, ctx] = canvas(256, 256);
    const rng = new Rng(9);
    ctx.fillStyle = '#d9b46e';
    ctx.fillRect(0, 0, 256, 256);
    // Ashlar courses.
    ctx.strokeStyle = 'rgba(120,85,40,0.35)';
    ctx.lineWidth = 1;
    for (let y = 0; y < 256; y += 12) {
      ctx.beginPath();
      ctx.moveTo(0, y);
      ctx.lineTo(256, y);
      ctx.stroke();
      for (let x = (y / 12) % 2 ? 0 : 16; x < 256; x += 32) {
        ctx.beginPath();
        ctx.moveTo(x, y);
        ctx.lineTo(x, y + 12);
        ctx.stroke();
      }
    }
    for (let i = 0; i < 800; i++) {
      ctx.fillStyle = `rgba(90,60,30,${rng.range(0.03, 0.1)})`;
      ctx.fillRect(rng.int(0, 255), rng.int(0, 255), rng.int(1, 4), rng.int(1, 4));
    }
    // Two pointed-arch windows per tile.
    for (const cx of [64, 192]) {
      ctx.fillStyle = '#c99f58';
      archPath(ctx, cx, 200, 46, 150);
      ctx.fill();
      ctx.fillStyle = '#2a2420';
      archPath(ctx, cx, 196, 36, 136);
      ctx.fill();
      ctx.fillStyle = '#c99f58';
      ctx.fillRect(cx - 2, 70, 4, 126);
    }
    const t = finish(c, true);
    return t;
  });
}

function archPath(ctx: CanvasRenderingContext2D, cx: number, baseY: number, halfW: number, height: number): void {
  const springY = baseY - height + halfW * 1.2;
  ctx.beginPath();
  ctx.moveTo(cx - halfW, baseY);
  ctx.lineTo(cx - halfW, springY);
  ctx.quadraticCurveTo(cx - halfW, baseY - height + 10, cx, baseY - height);
  ctx.quadraticCurveTo(cx + halfW, baseY - height + 10, cx + halfW, springY);
  ctx.lineTo(cx + halfW, baseY);
  ctx.closePath();
}

export function clockFaceTexture(): THREE.Texture {
  return cached('clock', () => {
    const [c, ctx] = canvas(128, 128);
    ctx.fillStyle = '#d9b46e';
    ctx.fillRect(0, 0, 128, 128);
    ctx.fillStyle = '#f7f2e4';
    ctx.beginPath();
    ctx.arc(64, 64, 54, 0, Math.PI * 2);
    ctx.fill();
    ctx.strokeStyle = '#2b2b2b';
    ctx.lineWidth = 4;
    ctx.stroke();
    for (let i = 0; i < 12; i++) {
      const a = (i / 12) * Math.PI * 2;
      ctx.fillStyle = '#2b2b2b';
      ctx.fillRect(64 + Math.sin(a) * 44 - 2, 64 - Math.cos(a) * 44 - 2, 4, 4);
    }
    ctx.lineWidth = 5;
    ctx.beginPath();
    ctx.moveTo(64, 64);
    ctx.lineTo(64 + 26, 64 - 18);
    ctx.moveTo(64, 64);
    ctx.lineTo(64 - 6, 64 - 40);
    ctx.stroke();
    return finish(c);
  });
}

/** White marble face with one tall Moorish pointed arch (Mazar-e-Quaid). */
export function mazarFaceTexture(): THREE.Texture {
  return cached('mazar', () => {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = '#f4f3ee';
    ctx.fillRect(0, 0, 256, 256);
    ctx.fillStyle = '#e4e2da';
    archPath(ctx, 128, 256, 74, 230);
    ctx.fill();
    ctx.fillStyle = '#7f8a86';
    archPath(ctx, 128, 256, 58, 206);
    ctx.fill();
    // Copper grille lattice inside the arch.
    ctx.strokeStyle = 'rgba(40,60,55,0.6)';
    ctx.lineWidth = 2;
    for (let x = 70; x < 190; x += 12) {
      ctx.beginPath();
      ctx.moveTo(x, 90);
      ctx.lineTo(x, 256);
      ctx.stroke();
    }
    for (let y = 100; y < 256; y += 12) {
      ctx.beginPath();
      ctx.moveTo(70, y);
      ctx.lineTo(186, y);
      ctx.stroke();
    }
    return finish(c);
  });
}

// ---------------------------------------------------------------------------
// Lyari settlements & Shahrah-e-Faisal towers (world-space atlases, same
// layout as saddarFacadeAtlas: 4 variants across, top half = 3.1 m storey,
// bottom half = 4 m ground floor).
// ---------------------------------------------------------------------------

/** Unplastered grey block / red brick riverbank housing. */
export function settlementFacadeAtlas(): THREE.Texture {
  return cached('settlementAtlas', () => {
    const [c, ctx] = canvas(512, 256);
    const rng = new Rng(91);
    const WALLS = ['#a6a39c', '#a8553c', '#b9b2a2', '#97948d'];
    for (let b = 0; b < 4; b++) {
      const x0 = b * 128;
      ctx.fillStyle = WALLS[b];
      ctx.fillRect(x0, 0, 128, 256);
      // Masonry coursing: blocks (big) or bricks (small).
      const brick = b === 1;
      const ch = brick ? 6 : 14, cw = brick ? 18 : 30;
      if (b !== 2) {
        ctx.fillStyle = brick ? 'rgba(235,215,190,0.35)' : 'rgba(60,58,54,0.28)';
        for (let y = 0, r = 0; y < 256; y += ch, r++) {
          ctx.fillRect(x0, y, 128, 1);
          for (let x = (r % 2) * (cw / 2); x < 128; x += cw) ctx.fillRect(x0 + x, y, 1, ch);
        }
        for (let i = 0; i < 40; i++) {
          ctx.fillStyle = `rgba(${brick ? '120,50,30' : '70,70,70'},${rng.range(0.08, 0.2)})`;
          ctx.fillRect(x0 + rng.int(0, 120), rng.int(0, 250), cw - 2, ch - 1);
        }
      } else {
        // Patchy plaster with damp stains.
        for (let i = 0; i < 25; i++) {
          ctx.fillStyle = `rgba(90,80,65,${rng.range(0.05, 0.14)})`;
          ctx.fillRect(x0 + rng.int(0, 100), rng.int(0, 230), rng.int(10, 40), rng.int(10, 40));
        }
      }
      // Concrete slab band between storeys.
      ctx.fillStyle = '#8f8c86';
      ctx.fillRect(x0, 118, 128, 10);
      // Upper storey: small grilled window (+ AC or exhaust fan).
      const wx = x0 + 30 + (b % 2) * 18, wy = 34;
      ctx.fillStyle = '#25292b';
      ctx.fillRect(wx, wy, 46, 48);
      ctx.fillStyle = b === 3 ? '#3d6f8f' : '#6b6f72';
      for (let x = wx + 4; x < wx + 46; x += 8) ctx.fillRect(x, wy, 2, 48);
      ctx.fillRect(wx, wy + 22, 46, 2);
      if (b === 0) {
        ctx.fillStyle = '#d6d2c6';
        ctx.fillRect(wx + 52, wy + 30, 30, 18);
      }
      // Rust / water streaks.
      for (let k = 0; k < 4; k++) {
        ctx.fillStyle = `rgba(70,50,35,${rng.range(0.1, 0.22)})`;
        ctx.fillRect(wx + rng.int(0, 46), wy + 48, rng.int(2, 4), rng.int(12, 40));
      }
      // Ground floor: steel door / shutter / blue door / blank wall + vent.
      const sy = 150;
      if (b === 0) {
        ctx.fillStyle = '#5d6a73';
        ctx.fillRect(x0 + 12, sy, 104, 106);
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let y = sy + 3; y < 256; y += 5) ctx.fillRect(x0 + 12, y, 104, 1);
      } else if (b === 1 || b === 3) {
        ctx.fillStyle = b === 1 ? '#2f6f8f' : '#6e7f3c';
        ctx.fillRect(x0 + 40, sy + 10, 44, 96);
        ctx.fillStyle = 'rgba(0,0,0,0.3)';
        ctx.fillRect(x0 + 44, sy + 16, 16, 40);
        ctx.fillRect(x0 + 64, sy + 16, 16, 40);
      } else {
        ctx.fillStyle = '#2b2b29';
        ctx.fillRect(x0 + 70, sy + 20, 30, 24);
      }
      // Grime near the ground.
      const g = ctx.createLinearGradient(0, 200, 0, 256);
      g.addColorStop(0, 'rgba(60,50,40,0)');
      g.addColorStop(1, 'rgba(60,50,40,0.35)');
      ctx.fillStyle = g;
      ctx.fillRect(x0, 200, 128, 56);
    }
    return finish(c);
  });
}

/** Corporate glass / precast towers along Shahrah-e-Faisal. One style per building. */
export function towerFacadeAtlas(): THREE.Texture {
  return cached('towerAtlas', () => {
    const [c, ctx] = canvas(512, 256);
    const glass = (x: number, y: number, w: number, h: number, top: string, bot: string) => {
      const g = ctx.createLinearGradient(0, y, 0, y + h);
      g.addColorStop(0, top);
      g.addColorStop(1, bot);
      ctx.fillStyle = g;
      ctx.fillRect(x, y, w, h);
    };
    for (let b = 0; b < 4; b++) {
      const x0 = b * 128;
      if (b === 0) {
        // Blue-green curtain wall with thin mullions and a spandrel band.
        glass(x0, 0, 128, 128, '#9cc3cf', '#3f6f80');
        ctx.fillStyle = '#5b7f8c';
        ctx.fillRect(x0, 104, 128, 24);
        ctx.fillStyle = '#d7dee0';
        for (let x = 0; x < 128; x += 32) ctx.fillRect(x0 + x, 0, 3, 128);
        ctx.fillRect(x0, 102, 128, 3);
      } else if (b === 1) {
        // Precast concrete with a dark ribbon window.
        ctx.fillStyle = '#e4ded2';
        ctx.fillRect(x0, 0, 128, 128);
        glass(x0, 22, 128, 64, '#7d93a0', '#2c3a44');
        ctx.fillStyle = '#c9c2b4';
        for (let x = 0; x < 128; x += 42) ctx.fillRect(x0 + x, 22, 4, 64);
      } else if (b === 2) {
        // Dark reflective glass grid.
        glass(x0, 0, 128, 128, '#6f8da3', '#1f2c38');
        ctx.fillStyle = '#9aa7b0';
        for (let x = 0; x < 128; x += 64) ctx.fillRect(x0 + x, 0, 4, 128);
        ctx.fillRect(x0, 124, 128, 4);
        ctx.fillRect(x0, 60, 128, 2);
      } else {
        // Concrete grid with punched square windows.
        ctx.fillStyle = '#d3cec4';
        ctx.fillRect(x0, 0, 128, 128);
        for (let x = 8; x < 128; x += 40) glass(x0 + x, 18, 30, 78, '#8aa1ad', '#34424c');
        ctx.fillStyle = 'rgba(0,0,0,0.12)';
        ctx.fillRect(x0, 120, 128, 8);
      }
      // Ground floor: lobby / showroom glazing under a canopy band.
      ctx.fillStyle = b === 1 || b === 3 ? '#cfc8ba' : '#4d5e68';
      ctx.fillRect(x0, 128, 128, 128);
      ctx.fillStyle = '#e9e6de';
      ctx.fillRect(x0, 128, 128, 22);
      glass(x0 + 6, 156, 116, 100, '#a9bec8', '#3a4a52');
      ctx.fillStyle = '#c8cdd0';
      for (let x = 6; x < 128; x += 29) ctx.fillRect(x0 + x, 156, 3, 100);
    }
    return finish(c);
  });
}

/** Rate-list board at the expressway toll plaza. */
export function tollBoardTexture(): THREE.Texture {
  return cached('tollBoard', () => {
    const [c, ctx] = canvas(256, 320);
    ctx.fillStyle = '#f4f6f8';
    ctx.fillRect(0, 0, 256, 320);
    ctx.fillStyle = '#123f8c';
    ctx.fillRect(0, 0, 256, 64);
    ctx.fillStyle = '#ffffff';
    ctx.font = 'bold 30px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('RATE LIST', 128, 44);
    ctx.fillStyle = '#123f8c';
    ctx.font = 'bold 22px sans-serif';
    const rows = [['CAR / JEEP', '30'], ['HIACE', '50'], ['COASTER', '80'], ['TRUCK', '150']];
    rows.forEach(([k, v], i) => {
      const y = 104 + i * 44;
      ctx.textAlign = 'left';
      ctx.fillText(k, 18, y);
      ctx.textAlign = 'right';
      ctx.fillText(v, 238, y);
      ctx.fillRect(14, y + 12, 228, 2);
    });
    ctx.fillStyle = '#c62828';
    ctx.font = 'bold 18px sans-serif';
    ctx.textAlign = 'center';
    ctx.fillText('HELPLINE 130', 128, 300);
    return finish(c);
  });
}

// ---------------------------------------------------------------------------
// Saddar Free-Roam Landmark Textures
// ---------------------------------------------------------------------------

/**
 * St. Patrick's Cathedral west front (between the towers): yellow Gizri
 * limestone ashlar, triple moulded portals, a great two-light traceried
 * window with a quatrefoil head, and a small quatrefoil in the gable zone.
 * `glow` returns the matching night emissive mask (glass only, rest black).
 */
export function stPatricksFrontTexture(glow = false): THREE.Texture {
  return cached(`stPatricksFront:${glow}`, () => {
    const W = 512;
    const [c, ctx] = canvas(W, W);
    const stone = glow ? '#000000' : '#dcc28a';
    const dressed = glow ? '#000000' : '#eadbb4';
    const shade = glow ? '#000000' : '#a88d58';
    ctx.fillStyle = stone;
    ctx.fillRect(0, 0, W, W);
    if (!glow) {
      const rng = new Rng(41);
      for (let y = 0; y < W; y += 16) {
        ctx.fillStyle = 'rgba(120,88,45,0.22)';
        ctx.fillRect(0, y, W, 1.5);
        const off = (y / 16) % 2 ? 0 : 22;
        for (let x = off; x < W; x += 44) ctx.fillRect(x, y, 1.5, 16);
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = `rgba(${rng.next() < 0.5 ? '255,245,215' : '140,105,60'},0.10)`;
          ctx.fillRect(rng.next() * W, y + 2, 20 + rng.next() * 30, 12);
        }
      }
      // Plinth and string courses
      ctx.fillStyle = shade;
      ctx.fillRect(0, W - 22, W, 22);
      ctx.fillStyle = dressed;
      ctx.fillRect(0, W - 26, W, 5);
      ctx.fillRect(0, 262, W, 9);
      ctx.fillStyle = shade;
      ctx.fillRect(0, 271, W, 3);
    }
    const glass = ['#1e5fb4', '#b3261e', '#e9b42c', '#2f7d3b', '#7b3fa0', '#1e5fb4'];
    const leaded = (x0: number, y0: number, w: number, h: number, seed: number) => {
      for (let y = y0; y < y0 + h; y += 12) {
        for (let x = x0; x < x0 + w; x += 10) {
          ctx.fillStyle = glass[(seed + ((x / 10) | 0) + ((y / 12) | 0) * 2) % glass.length];
          ctx.fillRect(x + 1, y + 1, 8, 10);
        }
      }
    };
    // Great west window: pointed arch with two lancets + quatrefoil head
    const wcx = W / 2, wBase = 250, wHw = 82, wH = 225;
    ctx.fillStyle = dressed;
    archPath(ctx, wcx, wBase + 6, wHw + 12, wH + 14);
    ctx.fill();
    ctx.fillStyle = '#1b1a20';
    archPath(ctx, wcx, wBase, wHw, wH);
    ctx.fill();
    ctx.save();
    archPath(ctx, wcx, wBase, wHw - 4, wH - 4);
    ctx.clip();
    leaded(wcx - wHw, wBase - wH, wHw * 2, wH, 0);
    ctx.restore();
    // Tracery: mullion, two sub-arches, quatrefoil
    ctx.strokeStyle = dressed;
    ctx.lineWidth = 7;
    ctx.beginPath();
    ctx.moveTo(wcx, wBase);
    ctx.lineTo(wcx, wBase - 120);
    ctx.stroke();
    ctx.lineWidth = 5;
    for (const s of [-1, 1]) {
      archPath(ctx, wcx + s * wHw * 0.5, wBase - 60, wHw * 0.5 - 3, 100);
      ctx.stroke();
    }
    const qy = wBase - 168, qr = 17;
    for (let i = 0; i < 4; i++) {
      const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
      ctx.beginPath();
      ctx.arc(wcx + Math.cos(a) * qr, qy + Math.sin(a) * qr, qr, 0, Math.PI * 2);
      ctx.stroke();
    }
    // Side lancets above the side portals
    for (const s of [-1, 1]) {
      const lx = wcx + s * 170;
      ctx.fillStyle = dressed;
      archPath(ctx, lx, 246, 26, 150);
      ctx.fill();
      ctx.fillStyle = '#1b1a20';
      archPath(ctx, lx, 240, 19, 138);
      ctx.fill();
      ctx.save();
      archPath(ctx, lx, 240, 17, 134);
      ctx.clip();
      leaded(lx - 20, 100, 40, 140, 3);
      ctx.restore();
    }
    // Triple moulded portals (doors stay dark at night)
    const portals: ReadonlyArray<[number, number, number]> = [
      [wcx - 170, 40, 150],
      [wcx, 58, 200],
      [wcx + 170, 40, 150],
    ];
    for (const [px, hw, h] of portals) {
      for (let k = 3; k >= 1; k--) {
        ctx.fillStyle = glow ? '#000' : k % 2 ? dressed : shade;
        archPath(ctx, px, W - 22, hw + k * 7, h + k * 8);
        ctx.fill();
      }
      ctx.fillStyle = glow ? '#000' : '#4a2c1a';
      archPath(ctx, px, W - 22, hw, h);
      ctx.fill();
      if (!glow) {
        // Tympanum panel + door planks
        ctx.fillStyle = '#c9ad74';
        archPath(ctx, px, W - 22 - h * 0.62, hw, h * 0.38);
        ctx.fill();
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        for (let x = px - hw + 6; x < px + hw; x += 9) ctx.fillRect(x, W - 22 - h * 0.6, 2, h * 0.6);
        ctx.fillStyle = '#b38a3a';
        ctx.fillRect(px - 2, W - 22 - h * 0.6, 4, h * 0.6);
      }
    }
    return finish(c);
  });
}

/**
 * One nave/aisle bay of St. Patrick's: limestone wall, a stained-glass
 * pointed lancet with hood moulding. Tile horizontally, one bay per repeat.
 * `glow` = night emissive mask.
 */
export function stainedLancetTexture(glow = false): THREE.Texture {
  return cached(`stainedLancet:${glow}`, () => {
    const [c, ctx] = canvas(128, 256);
    ctx.fillStyle = glow ? '#000' : '#dcc28a';
    ctx.fillRect(0, 0, 128, 256);
    if (!glow) {
      ctx.fillStyle = 'rgba(120,88,45,0.22)';
      for (let y = 0; y < 256; y += 14) {
        ctx.fillRect(0, y, 128, 1.5);
        const off = (y / 14) % 2 ? 0 : 20;
        for (let x = off; x < 128; x += 40) ctx.fillRect(x, y, 1.5, 14);
      }
      ctx.fillStyle = '#eadbb4';
      ctx.fillRect(0, 226, 128, 6); // sill course
      ctx.fillStyle = '#eadbb4';
      archPath(ctx, 64, 222, 34, 196); // hood moulding
      ctx.fill();
    }
    ctx.fillStyle = '#1b1a20';
    archPath(ctx, 64, 218, 27, 186);
    ctx.fill();
    const cols = ['#1e5fb4', '#b3261e', '#e9b42c', '#2f7d3b', '#7b3fa0'];
    ctx.save();
    archPath(ctx, 64, 218, 24, 180);
    ctx.clip();
    for (let y = 30; y < 220; y += 13) {
      for (let x = 38; x < 92; x += 11) {
        ctx.fillStyle = cols[(((x / 11) | 0) + ((y / 13) | 0) * 3) % cols.length];
        ctx.fillRect(x + 1, y + 1, 9, 11);
      }
    }
    ctx.restore();
    // Mullion + small trefoil head
    ctx.fillStyle = glow ? '#000' : '#eadbb4';
    ctx.fillRect(62, 70, 4, 150);
    ctx.strokeStyle = glow ? '#000' : '#eadbb4';
    ctx.lineWidth = 3;
    ctx.beginPath();
    ctx.arc(64, 62, 10, 0, Math.PI * 2);
    ctx.stroke();
    return finish(c, true);
  });
}

/** Colonial stone arcade + timber-louvred verandah (Saddar Dawakhana, Pakistan Chowk, Burns Rd). */
export function colonialVerandahTexture(wallHex = '#dfc388', shutterHex = '#2e6b4e'): THREE.Texture {
  return cached(`verandah:${wallHex}:${shutterHex}`, () => {
    const [c, ctx] = canvas(256, 256);
    ctx.fillStyle = wallHex;
    ctx.fillRect(0, 0, 256, 256);
    // Cornice bands
    ctx.fillStyle = 'rgba(90,65,35,0.35)';
    ctx.fillRect(0, 82, 256, 6);
    ctx.fillRect(0, 166, 256, 8);
    // Upper two floors: timber-louvred verandah shutters + arched fanlights
    for (const fy of [12, 94]) {
      for (let x = 14; x < 246; x += 60) {
        ctx.fillStyle = shutterHex;
        ctx.fillRect(x, fy, 44, 64);
        ctx.fillStyle = 'rgba(0,0,0,0.28)';
        for (let ly = fy + 6; ly < fy + 48; ly += 5) ctx.fillRect(x + 4, ly, 36, 2);
        // Balustrade railing at bottom of bay
        ctx.fillStyle = '#f2ede2';
        ctx.fillRect(x + 2, fy + 50, 40, 12);
        ctx.fillStyle = '#262421';
        for (let bx = x + 6; bx < x + 40; bx += 6) ctx.fillRect(bx, fy + 52, 3, 8);
      }
    }
    // Ground floor: deep stone arches
    for (const cx of [44, 128, 212]) {
      ctx.fillStyle = 'rgba(80,55,30,0.4)';
      archPath(ctx, cx, 256, 32, 76);
      ctx.fill();
      ctx.fillStyle = '#241f1b';
      archPath(ctx, cx, 256, 26, 68);
      ctx.fill();
    }
    return finish(c, true);
  });
}

/** Hand-painted Pakistani cinema hoarding billboard (0 = Paradise Cinema, 1 = Capri Cinema). */
export function cinemaPosterTexture(variant: 0 | 1): THREE.Texture {
  return cached(`cinemaPoster:${variant}`, () => {
    const [c, ctx] = canvas(512, 256);
    const g = ctx.createLinearGradient(0, 0, 512, 256);
    if (variant === 0) {
      g.addColorStop(0, '#1a237e');
      g.addColorStop(0.5, '#b71c1c');
      g.addColorStop(1, '#f57f17');
    } else {
      g.addColorStop(0, '#880e4f');
      g.addColorStop(0.5, '#004d40');
      g.addColorStop(1, '#e65100');
    }
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 512, 256);
    // Sunburst rays
    ctx.fillStyle = 'rgba(255,235,59,0.18)';
    for (let i = 0; i < 16; i += 2) {
      const a0 = (i / 16) * Math.PI * 2;
      const a1 = ((i + 1) / 16) * Math.PI * 2;
      ctx.beginPath();
      ctx.moveTo(256, 128);
      ctx.arc(256, 128, 320, a0, a1);
      ctx.closePath();
      ctx.fill();
    }
    // Painted dramatic portrait silhouettes/medallions
    for (const [px, py, r, col] of [[115, 130, 68, '#ffcc80'], [395, 130, 64, '#ffe0b2']] as const) {
      ctx.fillStyle = '#ffffff';
      ctx.beginPath();
      ctx.arc(px, py, r + 5, 0, Math.PI * 2);
      ctx.fill();
      ctx.fillStyle = col as string;
      ctx.beginPath();
      ctx.arc(px, py, r, 0, Math.PI * 2);
      ctx.fill();
      // Hair & sunglasses
      ctx.fillStyle = '#1b1b1b';
      ctx.beginPath();
      ctx.arc(px, py - 14, r * 0.85, Math.PI, Math.PI * 2);
      ctx.fill();
      ctx.fillRect(px - 36, py - 12, 30, 16);
      ctx.fillRect(px + 6, py - 12, 30, 16);
      ctx.fillRect(px - 6, py - 7, 12, 4);
    }
    // Bold border frame
    ctx.strokeStyle = '#ffd600';
    ctx.lineWidth = 10;
    ctx.strokeRect(8, 8, 496, 240);
    // Film Title Banner
    ctx.fillStyle = '#fff176';
    ctx.strokeStyle = '#000000';
    ctx.lineWidth = 6;
    ctx.textAlign = 'center';
    ctx.textBaseline = 'middle';
    ctx.font = '900 44px system-ui, sans-serif';
    const title = variant === 0 ? 'SHOLAY · PARADISE' : 'MAULA JATT · CAPRI';
    ctx.strokeText(title, 256, 68);
    ctx.fillText(title, 256, 68);
    ctx.fillStyle = '#ffffff';
    ctx.font = '800 30px system-ui, sans-serif';
    const sub = variant === 0 ? 'DAILY 3 · 6 · 9 PM · AIR CONDITIONED' : 'SUPER HIT · 70MM CINEMASCOPE';
    ctx.strokeText(sub, 256, 208);
    ctx.fillText(sub, 256, 208);
    return finish(c);
  });
}


/**
 * One bay of Empress Market's wings (≈4.2 m × 11 m): yellow Jodhpur
 * sandstone with lighter polychrome banding, a tall pointed-arch shop
 * opening packed with produce on the ground floor, a string course, and a
 * pair of Tudor-style lancets above. `glow` = night emissive mask.
 */
export function empressBayTexture(glow = false): THREE.Texture {
  return cached(`empressBay:${glow}`, () => {
    const W = 160, H = 400;
    const [c, ctx] = canvas(W, H);
    const px = H / 11; // pixels per metre
    const y = (m: number) => H - m * px; // metres above ground -> canvas y
    ctx.fillStyle = glow ? '#000' : '#d3ab68';
    ctx.fillRect(0, 0, W, H);
    if (!glow) {
      // Ashlar courses with lighter bands every few courses
      for (let k = 0, yy = H; yy > 0; k++, yy -= 13) {
        if (k % 4 === 0) {
          ctx.fillStyle = '#e6cd96';
          ctx.fillRect(0, yy - 13, W, 13);
        }
        ctx.fillStyle = 'rgba(110,75,35,0.25)';
        ctx.fillRect(0, yy, W, 1.5);
        const off = k % 2 ? 0 : 20;
        for (let x = off; x < W; x += 40) ctx.fillRect(x, yy - 13, 1.5, 13);
      }
      // Plinth, string course, cornice
      ctx.fillStyle = '#a9824a';
      ctx.fillRect(0, y(0.55), W, 0.55 * px);
      ctx.fillStyle = '#ecd7a6';
      ctx.fillRect(0, y(6.6), W, 0.3 * px);
      ctx.fillStyle = '#a9824a';
      ctx.fillRect(0, y(6.3), W, 0.08 * px);
      ctx.fillStyle = '#ecd7a6';
      ctx.fillRect(0, 0, W, 0.35 * px);
      ctx.fillStyle = '#a9824a';
      ctx.fillRect(0, 0.35 * px, W, 0.1 * px);
      // Pilaster strips between bays
      ctx.fillStyle = '#c29a58';
      ctx.fillRect(0, y(10.5), 7, 10 * px);
      ctx.fillRect(W - 7, y(10.5), 7, 10 * px);
    }
    // Ground-floor shop arch with voussoir surround
    const cx = W / 2, base = y(0.55), aHw = 1.45 * px, aH = 5.5 * px;
    if (!glow) {
      ctx.fillStyle = '#ecd7a6';
      archPath(ctx, cx, base, aHw + 9, aH + 10);
      ctx.fill();
      ctx.fillStyle = '#a9824a';
      archPath(ctx, cx, base, aHw + 3, aH + 3);
      ctx.fill();
    }
    ctx.save();
    archPath(ctx, cx, base, aHw, aH);
    ctx.clip();
    ctx.fillStyle = glow ? '#5a3a14' : '#3a2616';
    ctx.fillRect(0, 0, W, H);
    // Shelves of produce, spice sacks and hanging goods
    const goods = ['#e53935', '#fb8c00', '#fdd835', '#7cb342', '#8d6e63', '#c62828', '#f4511e', '#ffee58'];
    let gi = 0;
    for (let sy = base - 0.4 * px; sy > base - aH + 20; sy -= 0.75 * px) {
      ctx.fillStyle = glow ? '#3a2410' : '#6d4c33';
      ctx.fillRect(cx - aHw, sy, aHw * 2, 3);
      for (let gx = cx - aHw + 3; gx < cx + aHw - 6; gx += 9) {
        ctx.fillStyle = glow ? '#c98a3a' : goods[gi++ % goods.length];
        ctx.beginPath();
        ctx.arc(gx + 4, sy - 5, 4.5, 0, Math.PI * 2);
        ctx.fill();
      }
    }
    // Stall counter and striped awning lip
    ctx.fillStyle = glow ? '#4a2e10' : '#8d6e4a';
    ctx.fillRect(cx - aHw, base - 1.0 * px, aHw * 2, 1.0 * px);
    for (let sx = cx - aHw; sx < cx + aHw; sx += 12) {
      ctx.fillStyle = glow ? '#000' : (sx / 12) % 2 < 1 ? '#1565c0' : '#f5f5f5';
      ctx.fillRect(sx, base - aH + 0.55 * aH, 12, 10);
    }
    ctx.restore();
    // Upper floor: twin Tudor lancets under a hood mould
    for (const s of [-1, 1]) {
      const lx = cx + s * 0.62 * px;
      if (!glow) {
        ctx.fillStyle = '#ecd7a6';
        archPath(ctx, lx, y(7.05), 0.48 * px, 2.95 * px);
        ctx.fill();
      }
      ctx.fillStyle = glow ? '#ffcf7a' : '#2a2a30';
      archPath(ctx, lx, y(7.15), 0.36 * px, 2.7 * px);
      ctx.fill();
      if (!glow) {
        ctx.fillStyle = 'rgba(160,190,210,0.35)';
        ctx.fillRect(lx - 0.3 * px, y(9.0), 0.6 * px, 2);
        ctx.fillRect(lx - 1, y(9.6), 2, 2.4 * px);
      }
    }
    if (!glow) {
      // Small quatrefoil roundel between the lancets
      ctx.fillStyle = '#a9824a';
      ctx.beginPath();
      ctx.arc(cx, y(10.0), 0.22 * px, 0, Math.PI * 2);
      ctx.fill();
    }
    return finish(c, true);
  });
}

/** Worn sandstone flag paving for market squares (one repeat ≈ 4 m). */
export function flagPavingTexture(): THREE.Texture {
  return cached('flagPaving', () => {
    const [c, ctx] = canvas(256, 256);
    const rng = new Rng(77);
    ctx.fillStyle = '#8f8270';
    ctx.fillRect(0, 0, 256, 256);
    // Running-bond flags, 4 rows of 2.5 slabs, each slightly different
    for (let r = 0; r < 4; r++) {
      const off = r % 2 ? 51 : 0;
      for (let k = -1; k < 3; k++) {
        const x = off + k * 102, y = r * 64;
        const v = 170 + rng.next() * 26;
        ctx.fillStyle = `rgb(${v + 10},${v + 2},${v - 14})`;
        ctx.fillRect(x + 2, y + 2, 98, 60);
        for (let i = 0; i < 14; i++) {
          ctx.fillStyle = `rgba(${rng.next() < 0.5 ? '90,75,55' : '235,225,205'},0.12)`;
          ctx.fillRect(x + 2 + rng.next() * 90, y + 2 + rng.next() * 54, 3 + rng.next() * 10, 2 + rng.next() * 5);
        }
      }
    }
    // Grime in the joints
    ctx.fillStyle = 'rgba(70,58,42,0.4)';
    for (let r = 0; r <= 4; r++) ctx.fillRect(0, r * 64 - 1, 256, 3);
    return finish(c, true);
  });
}

/**
 * One verandah bay of Frere Hall (≈3.2 m × 11.5 m, two storeys): yellow
 * limestone piers with red/grey sandstone banding, Venetian pointed arches
 * with alternating red-and-cream voussoirs opening onto shaded verandahs,
 * a quatrefoil over each upper arch and an upper balustrade.
 * `glow` = night emissive mask (doors and windows deep in the verandahs).
 */
export function frereBayTexture(glow = false): THREE.Texture {
  return cached(`frereBay:${glow}`, () => {
    const W = 128, H = 460;
    const [c, ctx] = canvas(W, H);
    const px = H / 11.5;
    const y = (m: number) => H - m * px;
    const lime = '#dcc283', red = '#a5523a', grey = '#8f8b82', cream = '#efe0b8';
    ctx.fillStyle = glow ? '#000' : lime;
    ctx.fillRect(0, 0, W, H);
    const band = (m: number, h: number, col: string) => {
      if (glow) return;
      ctx.fillStyle = col;
      ctx.fillRect(0, y(m + h), W, h * px);
    };
    // Courses: alternating thin red & grey bands (Venetian polychromy)
    if (!glow) {
      ctx.fillStyle = 'rgba(110,80,40,0.22)';
      for (let yy = H; yy > 0; yy -= 12) ctx.fillRect(0, yy, W, 1.2);
    }
    const storey = (base: number, hgt: number, hw: number) => {
      const cx = W / 2;
      // Voussoirs: alternate red and cream blocks around the arch
      if (!glow) {
        for (let k = 0; k < 9; k++) {
          ctx.fillStyle = k % 2 ? red : cream;
          ctx.save();
          archPath(ctx, cx, y(base), hw + 10, hgt * px + 12);
          ctx.clip();
          const a0 = Math.PI + (k / 9) * Math.PI, a1 = Math.PI + ((k + 1) / 9) * Math.PI;
          ctx.beginPath();
          ctx.moveTo(cx, y(base) - hgt * px * 0.55);
          ctx.arc(cx, y(base) - hgt * px * 0.55, 200, a0, a1);
          ctx.closePath();
          ctx.fill();
          ctx.restore();
        }
        ctx.fillStyle = lime;
        ctx.fillRect(cx - hw - 10, y(base) - hgt * px * 0.55, (hw + 10) * 2, hgt * px * 0.55);
      }
      // Shaded verandah behind the arch, with a door/window at the back
      ctx.fillStyle = glow ? '#000' : '#4a3a2c';
      archPath(ctx, cx, y(base), hw, hgt * px);
      ctx.fill();
      ctx.fillStyle = glow ? '#ffc56e' : '#2a2018';
      archPath(ctx, cx, y(base), hw * 0.45, hgt * px * 0.72);
      ctx.fill();
      if (!glow) {
        ctx.fillStyle = 'rgba(0,0,0,0.25)';
        ctx.fillRect(cx - hw, y(base) - hgt * px * 0.5, hw * 2, hgt * px * 0.5 * 0.15);
      }
      // Slim column shafts either side (grey sandstone) with red capitals
      if (!glow) {
        for (const s of [-1, 1]) {
          ctx.fillStyle = grey;
          ctx.fillRect(cx + s * (hw + 13) - 4, y(base + hgt * 0.62), 8, hgt * 0.62 * px);
          ctx.fillStyle = red;
          ctx.fillRect(cx + s * (hw + 13) - 6, y(base + hgt * 0.62) - 4, 12, 5);
        }
      }
    };
    band(0, 0.7, grey);
    storey(0.7, 4.6, 34);
    band(5.6, 0.25, red);
    band(5.85, 0.45, cream);
    // Upper balustrade in front of the verandah
    storey(6.3, 3.6, 30);
    if (!glow) {
      ctx.fillStyle = cream;
      ctx.fillRect(0, y(7.4), W, 6);
      for (let x = 6; x < W; x += 9) ctx.fillRect(x, y(7.35), 4, 0.9 * px);
      ctx.fillRect(0, y(6.45), W, 5);
    }
    // Quatrefoil in the spandrel above the upper arch
    if (!glow) {
      ctx.fillStyle = red;
      for (let i = 0; i < 4; i++) {
        const a = (i / 4) * Math.PI * 2 + Math.PI / 4;
        ctx.beginPath();
        ctx.arc(W / 2 + Math.cos(a) * 6, y(10.55) + Math.sin(a) * 6, 6, 0, Math.PI * 2);
        ctx.fill();
      }
      ctx.fillStyle = cream;
      ctx.beginPath();
      ctx.arc(W / 2, y(10.55), 3, 0, Math.PI * 2);
      ctx.fill();
    }
    band(10.95, 0.25, red);
    band(11.2, 0.3, cream);
    return finish(c, true);
  });
}

/** Mown lawn with faint mowing stripes and clover patches (one repeat ≈ 8 m). */
export function lawnTexture(): THREE.Texture {
  return cached('lawn', () => {
    const [c, ctx] = canvas(256, 256);
    const rng = new Rng(18);
    for (let x = 0; x < 256; x += 32) {
      ctx.fillStyle = (x / 32) % 2 ? '#7aa055' : '#6f9a4e';
      ctx.fillRect(x, 0, 32, 256);
    }
    for (let i = 0; i < 900; i++) {
      ctx.fillStyle = rng.next() < 0.5 ? 'rgba(40,70,25,0.18)' : 'rgba(170,200,110,0.16)';
      ctx.fillRect(rng.next() * 256, rng.next() * 256, 2 + rng.next() * 4, 2 + rng.next() * 4);
    }
    return finish(c, true);
  });
}

/** Plain coursed sandstone ashlar with soft tonal variation (tileable). */
export function ashlarTexture(): THREE.Texture {
  return cached('ashlar', () => {
    const [c, ctx] = canvas(128, 128);
    const rng = new Rng(102);
    ctx.fillStyle = '#ffffff';
    ctx.fillRect(0, 0, 128, 128);
    for (let r = 0; r < 8; r++) {
      const off = r % 2 ? 0 : 21;
      for (let x = -off; x < 128; x += 42) {
        const v = 228 + rng.next() * 27;
        ctx.fillStyle = `rgb(${v},${v - 4},${v - 12})`;
        ctx.fillRect(x + 1, r * 16 + 1, 40, 14);
      }
    }
    ctx.fillStyle = 'rgba(120,95,60,0.35)';
    for (let r = 0; r <= 8; r++) ctx.fillRect(0, r * 16 - 0.5, 128, 1.2);
    return finish(c, true);
  });
}

/**
 * Mazar-e-Quaid's copper grille: an interlaced octagon-and-square lattice
 * over the shadowed arch recess (one repeat = one octagon cell).
 * `glow` = night mask: the lit interior shining through the gaps.
 */
export function mazarGrilleTexture(glow = false): THREE.Texture {
  return cached(`mazarGrille:${glow}`, () => {
    const S = 128;
    const [c, ctx] = canvas(S, S);
    ctx.fillStyle = glow ? '#ffd9a0' : '#2b3431';
    ctx.fillRect(0, 0, S, S);
    const metal = glow ? '#000000' : '#9aa59d';
    ctx.strokeStyle = metal;
    ctx.lineWidth = 7;
    // Octagon centred in the tile; its diagonal edges meet the neighbours'
    // to leave a small square at each corner.
    const k = S * 0.29; // half the straight edge
    const m = S / 2;
    const oct = (cx: number, cy: number) => {
      ctx.beginPath();
      ctx.moveTo(cx - k, cy - m);
      ctx.lineTo(cx + k, cy - m);
      ctx.lineTo(cx + m, cy - k);
      ctx.lineTo(cx + m, cy + k);
      ctx.lineTo(cx + k, cy + m);
      ctx.lineTo(cx - k, cy + m);
      ctx.lineTo(cx - m, cy + k);
      ctx.lineTo(cx - m, cy - k);
      ctx.closePath();
      ctx.stroke();
    };
    oct(m, m);
    // Eight-point star inside each octagon
    ctx.lineWidth = 4;
    for (const rot of [0, Math.PI / 4]) {
      ctx.save();
      ctx.translate(m, m);
      ctx.rotate(rot);
      ctx.strokeRect(-S * 0.2, -S * 0.2, S * 0.4, S * 0.4);
      ctx.restore();
    }
    if (!glow) {
      ctx.fillStyle = 'rgba(255,255,255,0.12)';
      ctx.fillRect(0, 0, S, 3);
    }
    return finish(c, true);
  });
}

/**
 * Mazar-e-Quaid's dressed white marble: large blocks laid in running bond
 * with crisp grey joints, a soft bevel highlight on each block and gentle
 * block-to-block tone variation (4 courses × 4 blocks per repeat).
 */
export function mazarMarbleTexture(): THREE.Texture {
  return cached('mazarMarble', () => {
    const S = 256;
    const [c, ctx] = canvas(S, S);
    const rng = new Rng(1970);
    ctx.fillStyle = '#b9b7b0';
    ctx.fillRect(0, 0, S, S);
    const rows = 4, cols = 4, bh = S / rows, bw = S / cols;
    for (let r = 0; r < rows; r++) {
      const off = r % 2 ? bw / 2 : 0;
      for (let k = -1; k <= cols; k++) {
        const x = k * bw + off, y = r * bh;
        const v = 236 + rng.next() * 14;
        ctx.fillStyle = `rgb(${v},${v},${v - 4})`;
        ctx.fillRect(x + 2, y + 2, bw - 4, bh - 4);
        // Bevel: light top/left, shade bottom/right
        ctx.fillStyle = 'rgba(255,255,255,0.55)';
        ctx.fillRect(x + 2, y + 2, bw - 4, 3);
        ctx.fillRect(x + 2, y + 2, 3, bh - 4);
        ctx.fillStyle = 'rgba(120,118,110,0.28)';
        ctx.fillRect(x + 2, y + bh - 6, bw - 4, 4);
        ctx.fillRect(x + bw - 6, y + 2, 4, bh - 4);
        for (let i = 0; i < 6; i++) {
          ctx.fillStyle = 'rgba(150,150,140,0.08)';
          ctx.fillRect(x + 6 + rng.next() * (bw - 20), y + 6 + rng.next() * (bh - 16), 6 + rng.next() * 14, 1.5);
        }
      }
    }
    return finish(c, true);
  });
}

/**
 * One bay of the Sindh High Court wings (≈4 m × 12.4 m, two storeys) in red
 * Jodhpur sandstone with cream dressings: a rusticated ground floor with a
 * round-arched opening (cream voussoirs and keystone) onto a shaded
 * verandah, a cornice band, and above a tall window with a cream
 * architrave, small pediment and a balustraded balcony at its foot.
 * `glow` = night emissive mask (doors and windows).
 */
export function highCourtBayTexture(glow = false): THREE.Texture {
  return cached(`shcBay:${glow}`, () => {
    const W = 128, H = 400;
    const [c, ctx] = canvas(W, H);
    const px = H / 12.4;
    const y = (m: number) => H - m * px;
    const red = '#b9654e', cream = '#ead9b4', shade = '#8f4a39';
    ctx.fillStyle = glow ? '#000' : red;
    ctx.fillRect(0, 0, W, H);
    if (!glow) {
      // Rustication on the ground floor, fine ashlar above
      ctx.fillStyle = 'rgba(70,30,20,0.35)';
      for (let yy = y(0); yy > y(6.0); yy -= 0.55 * px) ctx.fillRect(0, yy - 2, W, 2.5);
      ctx.fillStyle = 'rgba(70,30,20,0.18)';
      for (let yy = y(6.6); yy > 0; yy -= 0.4 * px) ctx.fillRect(0, yy, W, 1.2);
      // Pilaster strips
      ctx.fillStyle = shade;
      ctx.fillRect(0, y(12.4), 8, 12.4 * px);
      ctx.fillRect(W - 8, y(12.4), 8, 12.4 * px);
      // Plinth, first-floor cornice, crowning cornice
      ctx.fillStyle = cream;
      ctx.fillRect(0, y(0.5), W, 0.5 * px);
      ctx.fillRect(0, y(6.4), W, 0.4 * px);
      ctx.fillRect(0, 0, W, 0.45 * px);
      ctx.fillStyle = shade;
      ctx.fillRect(0, y(6.0), W, 0.12 * px);
    }
    // Ground floor: round arch
    const cx = W / 2, aw = 1.25 * px, base = y(0.5), sh = 3.3 * px;
    if (!glow) {
      ctx.fillStyle = cream;
      ctx.beginPath();
      ctx.arc(cx, base - sh, aw + 9, Math.PI, 0);
      ctx.lineTo(cx + aw + 9, base);
      ctx.lineTo(cx - aw - 9, base);
      ctx.fill();
      ctx.fillStyle = shade;
      ctx.fillRect(cx - 5, base - sh - aw - 12, 10, 14); // keystone shadow
      ctx.fillStyle = cream;
      ctx.fillRect(cx - 4, base - sh - aw - 12, 8, 13);
    }
    ctx.fillStyle = glow ? '#000' : '#3a2620';
    ctx.beginPath();
    ctx.arc(cx, base - sh, aw, Math.PI, 0);
    ctx.lineTo(cx + aw, base);
    ctx.lineTo(cx - aw, base);
    ctx.fill();
    ctx.fillStyle = glow ? '#ffc97a' : '#5a3a28';
    ctx.fillRect(cx - aw * 0.45, base - sh * 0.95, aw * 0.9, sh * 0.95); // door at the back
    // Upper floor: tall window, architrave, pediment, balcony
    const ww = 0.75 * px, wb = y(7.4), wt = y(10.9);
    if (!glow) {
      ctx.fillStyle = cream;
      ctx.fillRect(cx - ww - 6, wt - 6, (ww + 6) * 2, wb - wt + 6);
      ctx.beginPath();
      ctx.moveTo(cx - ww - 10, wt - 6);
      ctx.lineTo(cx + ww + 10, wt - 6);
      ctx.lineTo(cx, wt - 24);
      ctx.closePath();
      ctx.fill();
    }
    ctx.fillStyle = glow ? '#ffd28a' : '#2c2a2c';
    ctx.fillRect(cx - ww, wt, ww * 2, wb - wt);
    if (!glow) {
      ctx.fillStyle = 'rgba(190,210,220,0.35)';
      ctx.fillRect(cx - 1, wt, 2, wb - wt);
      ctx.fillRect(cx - ww, wt + (wb - wt) * 0.35, ww * 2, 2);
      // Balcony slab + balusters
      // Balcony: slab at floor level, balustrade rising in front of the sill
      const fl = y(6.85), rail = y(7.85);
      ctx.fillStyle = cream;
      ctx.fillRect(cx - ww - 14, fl - 4, (ww + 14) * 2, 6);
      ctx.fillRect(cx - ww - 14, rail, (ww + 14) * 2, 4);
      for (let x = cx - ww - 12; x < cx + ww + 12; x += 7) ctx.fillRect(x, rail + 4, 3.5, fl - rail - 8);
    }
    return finish(c, true);
  });
}

/**
 * One bay (≈3.6 m × 11 m) of DJ Science College's wings: yellow Karachi
 * stone in horizontal banded rustication, a tall round-arched ground-floor
 * window with a light iron grille and keystone, a string course, and a
 * round-arched upper window over a small balustraded balcony on brackets.
 * `glow` = night mask (windows).
 */
export function djBayTexture(glow = false): THREE.Texture {
  return cached(`djBay:${glow}`, () => {
    const W = 128, H = 392;
    const [c, ctx] = canvas(W, H);
    const px = H / 11;
    const y = (m: number) => H - m * px;
    const stone = '#e8c587', light = '#f3dcab', shade = '#b8945a';
    ctx.fillStyle = glow ? '#000' : stone;
    ctx.fillRect(0, 0, W, H);
    if (!glow) {
      // Banded rustication: deep horizontal joints every ~0.45 m
      for (let yy = H; yy > 0; yy -= 0.45 * px) {
        ctx.fillStyle = 'rgba(95,65,25,0.45)';
        ctx.fillRect(0, yy - 2.5, W, 2.5);
        ctx.fillStyle = 'rgba(255,240,205,0.25)';
        ctx.fillRect(0, yy - 0.45 * px, W, 1.5);
      }
      ctx.fillStyle = shade;
      ctx.fillRect(0, y(0.6), W, 0.6 * px);
      ctx.fillStyle = light;
      ctx.fillRect(0, y(5.7), W, 0.35 * px); // string course
      ctx.fillRect(0, 0, W, 0.45 * px); // cornice
      ctx.fillStyle = shade;
      ctx.fillRect(0, 0.45 * px, W, 0.1 * px);
    }
    const arch = (cx: number, base: number, hw: number, spring: number, fill: string) => {
      ctx.fillStyle = fill;
      ctx.beginPath();
      ctx.moveTo(cx - hw, base);
      ctx.lineTo(cx - hw, spring);
      ctx.arc(cx, spring, hw, Math.PI, 0);
      ctx.lineTo(cx + hw, base);
      ctx.closePath();
      ctx.fill();
    };
    const grille = (cx: number, base: number, hw: number, spring: number) => {
      ctx.save();
      arch(cx, base, hw, spring, 'rgba(0,0,0,0)');
      ctx.clip();
      ctx.strokeStyle = glow ? '#000' : 'rgba(200,205,205,0.75)';
      ctx.lineWidth = 1.5;
      for (let d = -40; d < 120; d += 7) {
        ctx.beginPath();
        ctx.moveTo(cx - hw + d, base);
        ctx.lineTo(cx - hw + d + 60, base - 120);
        ctx.moveTo(cx + hw - d, base);
        ctx.lineTo(cx + hw - d - 60, base - 120);
        ctx.stroke();
      }
      ctx.restore();
    };
    const cx = W / 2;
    // Ground floor: tall round-arched window with grille and keystone
    const gb = y(1.0), gs = y(3.9), ghw = 0.82 * px;
    if (!glow) arch(cx, gb, ghw + 6, gs, light);
    arch(cx, gb, ghw, gs, glow ? '#ffc879' : '#2b2724');
    grille(cx, gb, ghw, gs);
    if (!glow) {
      ctx.fillStyle = light;
      ctx.fillRect(cx - 5, gs - ghw - 9, 10, 12);
      ctx.fillRect(cx - ghw - 10, gb, (ghw + 10) * 2, 5); // sill
    }
    // Upper floor: round-arched window over a balustraded balcony
    const ub = y(6.7), us = y(9.1), uhw = 0.72 * px;
    if (!glow) arch(cx, ub, uhw + 6, us, light);
    arch(cx, ub, uhw, us, glow ? '#ffd28a' : '#2b2724');
    grille(cx, ub, uhw, us);
    if (!glow) {
      ctx.fillStyle = light;
      ctx.fillRect(cx - 5, us - uhw - 9, 10, 12);
      const bw = uhw + 12, fl = y(6.05), rail = y(6.95);
      ctx.fillRect(cx - bw, fl - 5, bw * 2, 7);
      ctx.fillRect(cx - bw, rail, bw * 2, 5);
      for (let x = cx - bw + 3; x < cx + bw - 2; x += 6) ctx.fillRect(x, rail + 5, 3, fl - rail - 10);
      ctx.fillStyle = shade; // brackets
      ctx.fillRect(cx - bw + 4, fl + 2, 5, 12);
      ctx.fillRect(cx + bw - 9, fl + 2, 5, 12);
    }
    return finish(c, true);
  });
}

/**
 * One bay (≈4.6 m × 13.5 m, three storeys) of Karachi Grammar School's
 * 1875 range: smooth buff Gizri sandstone ashlar, thin string courses, and
 * on each floor a group of tall narrow windows filled with pierced stone
 * jali screens. `glow` = night mask (light through the jali).
 */
export function kgsBayTexture(glow = false): THREE.Texture {
  return cached(`kgsBay:${glow}`, () => {
    const W = 160, H = 470;
    const [c, ctx] = canvas(W, H);
    const px = H / 13.5;
    const y = (m: number) => H - m * px;
    const stone = '#d9bd8a', light = '#e8d3a8', shade = '#b59a6a';
    ctx.fillStyle = glow ? '#000' : stone;
    ctx.fillRect(0, 0, W, H);
    if (!glow) {
      const rng = new Rng(1875);
      for (let r = 0, yy = H; yy > 0; r++, yy -= 0.38 * px) {
        ctx.fillStyle = 'rgba(120,95,55,0.18)';
        ctx.fillRect(0, yy, W, 1);
        for (let x = (r % 2) * 22; x < W; x += 44) {
          ctx.fillRect(x, yy - 0.38 * px, 1, 0.38 * px);
          ctx.fillStyle = `rgba(${rng.next() < 0.5 ? '255,245,220' : '150,120,80'},0.08)`;
          ctx.fillRect(x + 1, yy - 0.38 * px + 1, 42, 0.38 * px - 2);
          ctx.fillStyle = 'rgba(120,95,55,0.18)';
        }
      }
      ctx.fillStyle = shade;
      ctx.fillRect(0, y(0.6), W, 0.6 * px);
      ctx.fillStyle = light;
      for (const m of [4.55, 9.0]) ctx.fillRect(0, y(m), W, 0.18 * px);
    }
    const jali = (cx: number, base: number, w: number, h: number) => {
      ctx.fillStyle = glow ? '#000' : light;
      ctx.fillRect(cx - w / 2 - 3, base - h - 3, w + 6, h + 6);
      ctx.fillStyle = glow ? '#ffcf86' : '#4c3f30';
      ctx.fillRect(cx - w / 2, base - h, w, h);
      // pierced lattice: diagonal stone grid leaving small diamonds open
      ctx.strokeStyle = glow ? '#000' : '#cdb183';
      ctx.lineWidth = 2.6;
      ctx.save();
      ctx.beginPath();
      ctx.rect(cx - w / 2, base - h, w, h);
      ctx.clip();
      for (let d = -h; d < w + h; d += 6) {
        ctx.beginPath();
        ctx.moveTo(cx - w / 2 + d, base - h);
        ctx.lineTo(cx - w / 2 + d - h, base);
        ctx.moveTo(cx - w / 2 + d - h, base - h);
        ctx.lineTo(cx - w / 2 + d, base);
        ctx.stroke();
      }
      ctx.restore();
    };
    // Each floor: three tall narrow jali windows (ground floor slightly shorter)
    const floors: ReadonlyArray<[number, number]> = [[1.3, 2.6], [5.4, 2.8], [9.8, 2.8]];
    for (const [b, hh] of floors) {
      for (const dx of [-30, 0, 30]) jali(W / 2 + dx, y(b), 0.42 * px, hh * px);
    }
    return finish(c, true);
  });
}

// ---------------------------------------------------------------------------
// Neon signage
// ---------------------------------------------------------------------------

const NEON_H: ReadonlyArray<{ en: string; ur: string; col: string; col2: string }> = [
  { en: 'SADDAR BAZAR', ur: 'صدر بازار', col: '#ff3d7f', col2: '#38e1ff' },
  { en: 'TEA SHOP', ur: 'چائے خانہ', col: '#3dff8c', col2: '#ffd23d' },
  { en: 'BIRYANI HOUSE', ur: 'بریانی', col: '#ffb02e', col2: '#ff3d3d' },
  { en: 'MOBILE ZONE', ur: 'موبائل', col: '#38b6ff', col2: '#ff5ce1' },
  { en: 'HOTEL MEHRAN', ur: 'ہوٹل', col: '#ff5ce1', col2: '#ffffff' },
  { en: 'JEWELLERS', ur: 'جیولرز', col: '#ffe14d', col2: '#ff3d7f' },
  { en: 'SWEETS & BAKERS', ur: 'مٹھائی', col: '#ff6b3d', col2: '#3dfff0' },
  { en: 'PHARMACY', ur: 'دواخانہ', col: '#3dff8c', col2: '#ffffff' },
  { en: 'KARAHI POINT', ur: 'کڑاہی', col: '#ff5722', col2: '#ffd600' },
  { en: 'CLOTH HOUSE', ur: 'کپڑا', col: '#38e1ff', col2: '#ff5ce1' },
  { en: 'VIDEO GAMES', ur: 'گیم زون', col: '#a855f7', col2: '#22d3ee' },
  { en: 'BOOK PALACE', ur: 'کتاب گھر', col: '#facc15', col2: '#4ade80' },
  { en: 'KARACHI BAKERY', ur: 'بیکری', col: '#fb7185', col2: '#fde047' },
  { en: 'OPTICALS 24/7', ur: 'عینک ساز', col: '#22d3ee', col2: '#ffffff' },
  { en: 'SHOE CORNER', ur: 'جوتے', col: '#f43f5e', col2: '#38bdf8' },
  { en: 'LASSI & JUICE', ur: 'لسی جوس', col: '#4ade80', col2: '#facc15' },
];
const NEON_V: ReadonlyArray<{ lines: string[]; col: string }> = [
  { lines: ['صدر', 'کڑاہی', 'ہاؤس'], col: '#38e1ff' },
  { lines: ['چائے', 'پراٹھا'], col: '#ff3d7f' },
  { lines: ['ٹیلر', 'ماسٹر'], col: '#ffe14d' },
  { lines: ['کباب', 'تکہ'], col: '#ff6b3d' },
  { lines: ['HOTEL'], col: '#ff5ce1' },
  { lines: ['کلینک', '24/7'], col: '#3dff8c' },
  { lines: ['پان', 'شاپ'], col: '#ff3d3d' },
  { lines: ['CAFE'], col: '#38b6ff' },
  { lines: ['بریانی', 'ہاؤس'], col: '#ffb02e' },
  { lines: ['موبائل', 'مارکیٹ'], col: '#22d3ee' },
  { lines: ['کپڑا', 'بازار'], col: '#f472b6' },
  { lines: ['BOOKS'], col: '#facc15' },
  { lines: ['مٹھائی', 'بیکرز'], col: '#fb7185' },
  { lines: ['OPTIC'], col: '#4ade80' },
  { lines: ['جیولری', 'سینٹر'], col: '#fde047' },
  { lines: ['CHAI'], col: '#ff6b3d' },
];
export const NEON_H_COUNT = NEON_H.length;
export const NEON_V_COUNT = NEON_V.length;
const URDU_FONT = '"Noto Nastaliq Urdu", "Noto Naskh Arabic", "Segoe UI", Tahoma, sans-serif';

/** Neon tube text: a soft halo then a bright core. `mask` draws tubes only (for emissiveMap). */
function neonText(ctx: CanvasRenderingContext2D, text: string, x: number, y: number, col: string, maxW: number, mask: boolean): void {
  ctx.save();
  ctx.lineJoin = 'round';
  ctx.shadowColor = col;
  ctx.shadowBlur = mask ? 6 : 14;
  ctx.strokeStyle = col;
  ctx.lineWidth = 5;
  ctx.strokeText(text, x, y, maxW);
  ctx.shadowBlur = 0;
  ctx.strokeStyle = mask ? '#ffffff' : '#fff8f0';
  ctx.globalAlpha = mask ? 0.75 : 0.9;
  ctx.lineWidth = 1.6;
  ctx.strokeText(text, x, y, maxW);
  ctx.restore();
}

function neonPanel(ctx: CanvasRenderingContext2D, w: number, h: number, col: string, mask: boolean): void {
  if (!mask) {
    ctx.fillStyle = '#17121f';
    ctx.fillRect(0, 0, w, h);
    ctx.fillStyle = 'rgba(255,255,255,0.05)';
    ctx.fillRect(0, 0, w, h * 0.45);
  }
  ctx.save();
  ctx.strokeStyle = col;
  ctx.shadowColor = col;
  ctx.shadowBlur = mask ? 4 : 10;
  ctx.lineWidth = 3;
  ctx.beginPath();
  ctx.roundRect(8, 8, w - 16, h - 16, 10);
  ctx.stroke();
  ctx.restore();
}

/**
 * Combined neon signage atlas (2048x1024):
 * - Top half (y 0..512): 4x4 grid of 16 horizontal bilingual boards (512x128)
 * - Bottom half (y 512..1024): 16x1 strip of vertical blade signs (128x512)
 */
export function neonAtlas(mask = false): THREE.Texture {
  return cached(`neonCombined:${mask}`, () => {
    const [c, ctx] = canvas(2048, 1024);
    ctx.fillStyle = '#000';
    ctx.fillRect(0, 0, 2048, 1024);
    NEON_H.forEach((s, i) => {
      ctx.save();
      ctx.translate((i % 4) * 512, Math.floor(i / 4) * 128);
      neonPanel(ctx, 512, 128, s.col2, mask);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      ctx.font = '900 46px system-ui, sans-serif';
      neonText(ctx, s.en, 200, 66, s.col, 330, mask);
      ctx.font = `700 46px ${URDU_FONT}`;
      ctx.direction = 'rtl';
      neonText(ctx, s.ur, 430, 62, s.col2, 130, mask);
      ctx.restore();
    });
    NEON_V.forEach((s, i) => {
      ctx.save();
      ctx.translate(i * 128, 512);
      neonPanel(ctx, 128, 512, s.col, mask);
      ctx.textAlign = 'center';
      ctx.textBaseline = 'middle';
      const n = s.lines.length;
      s.lines.forEach((t, k) => {
        const latin = /^[A-Z0-9/ ]+$/.test(t);
        if (latin) {
          // Latin words run letter by letter down the blade
          ctx.font = '900 44px system-ui, sans-serif';
          const letters = t.split('');
          letters.forEach((ch, j) => neonText(ctx, ch, 64, 256 + (j - (letters.length - 1) / 2) * 60, s.col, 100, mask));
        } else {
          ctx.font = `700 42px ${URDU_FONT}`;
          ctx.direction = 'rtl';
          neonText(ctx, t, 64, 256 + (k - (n - 1) / 2) * 118, s.col, 104, mask);
        }
      });
      ctx.restore();
    });
    return finish(c);
  });
}

/** @deprecated Use neonAtlas(). Kept for backwards compatibility. */
export function neonHAtlas(mask = false): THREE.Texture {
  return neonAtlas(mask);
}

export function neonHAtlasUv(i: number): readonly [number, number, number, number] {
  const k = ((i % NEON_H_COUNT) + NEON_H_COUNT) % NEON_H_COUNT;
  const col = k % 4, row = Math.floor(k / 4);
  return [col * 0.25 + 0.002, 1 - (row + 1) * 0.125 + 0.002, (col + 1) * 0.25 - 0.002, 1 - row * 0.125 - 0.002];
}

/** @deprecated Use neonAtlas(). Kept for backwards compatibility. */
export function neonVAtlas(mask = false): THREE.Texture {
  return neonAtlas(mask);
}

export function neonVAtlasUv(i: number): readonly [number, number, number, number] {
  const k = ((i % NEON_V_COUNT) + NEON_V_COUNT) % NEON_V_COUNT;
  return [k / 16 + 0.0015, 0.002, (k + 1) / 16 - 0.0015, 0.5 - 0.002];
}

function makeBoxShadowTexture(cacheKey: string, coreEnd: number, power: number): THREE.Texture {
  return cached(cacheKey, () => {
    const S = 128;
    const [c, ctx] = canvas(S, S);
    const img = ctx.createImageData(S, S);
    for (let y = 0; y < S; y++) {
      for (let x = 0; x < S; x++) {
        const dx = Math.abs((x + 0.5) / S - 0.5) * 2, dy = Math.abs((y + 0.5) / S - 0.5) * 2;
        const d = Math.max(dx, dy);
        const a = 1 - smooth(coreEnd, 1.0, d);
        const v = Math.round(255 * Math.pow(a, power));
        const o = (y * S + x) * 4;
        img.data[o] = img.data[o + 1] = img.data[o + 2] = v;
        img.data[o + 3] = 255;
      }
    }
    ctx.putImageData(img, 0, 0);
    const t = finish(c);
    t.colorSpace = THREE.NoColorSpace;
    return t;
  });
}

/** Soft rectangular contact shadow: opaque core fading out over the outer ~30% (alpha in red). */
export function contactShadowTexture(): THREE.Texture {
  return makeBoxShadowTexture('contactShadow', 0.62, 2);
}

/** Soft skirt shadow for rectangular buildings: full core out to wall edge, fading smoothly across exterior apron. */
export function buildingContactShadowTexture(): THREE.Texture {
  return makeBoxShadowTexture('buildingContactShadow', 0.82, 1.3);
}

function smooth(a: number, b: number, x: number): number {
  const t = Math.max(0, Math.min(1, (x - a) / (b - a)));
  return t * t * (3 - 2 * t);
}

// ---------------------------------------------------------------------------
// 3-zone 1024x1024 tri-planar livery atlas helpers (Band A Top, B Side, C Face)
// ---------------------------------------------------------------------------

const LIVERY_SIZE = 1024;
const topX = (pz: number): number => 16 + pz * 992;
const topY = (px: number): number => 16 + px * 352;
const sideX = (pz: number): number => 16 + pz * 992;
const sideY = (py: number): number => 752 - py * 336;
const frontX = (px: number): number => 16 + px * 480;
const rearX = (px: number): number => 528 + px * 480;
const faceY = (py: number): number => 1008 - py * 208;

function drawLotusRosette(
  ctx: CanvasRenderingContext2D,
  cx: number,
  cy: number,
  r: number,
  petalCol: string,
  innerCol: string,
  coreCol: string,
): void {
  const petals = 10;
  ctx.save();
  ctx.translate(cx, cy);
  // Outer dark ink halo
  ctx.fillStyle = '#141824';
  ctx.beginPath();
  ctx.arc(0, 0, r * 1.06, 0, Math.PI * 2);
  ctx.fill();

  // Outer teardrop lotus petals
  for (let i = 0; i < petals; i++) {
    const a = (i / petals) * Math.PI * 2;
    ctx.save();
    ctx.rotate(a);
    ctx.fillStyle = petalCol;
    ctx.strokeStyle = '#141824';
    ctx.lineWidth = 1.6;
    ctx.beginPath();
    ctx.moveTo(0, -r * 0.28);
    ctx.quadraticCurveTo(r * 0.28, -r * 0.62, 0, -r * 0.98);
    ctx.quadraticCurveTo(-r * 0.28, -r * 0.62, 0, -r * 0.28);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(0, -r * 0.72, Math.max(1.3, r * 0.065), 0, Math.PI * 2);
    ctx.fill();
    ctx.restore();
  }

  // Inner scalloped corolla
  ctx.fillStyle = innerCol;
  ctx.strokeStyle = '#141824';
  ctx.lineWidth = 1.8;
  ctx.beginPath();
  for (let i = 0; i < petals; i++) {
    const a0 = (i / petals) * Math.PI * 2;
    const aMid = ((i + 0.5) / petals) * Math.PI * 2;
    const xOuter = Math.cos(aMid) * r * 0.56;
    const yOuter = Math.sin(aMid) * r * 0.56;
    const xInner = Math.cos(a0) * r * 0.34;
    const yInner = Math.sin(a0) * r * 0.34;
    if (i === 0) ctx.moveTo(xInner, yInner);
    ctx.quadraticCurveTo(xOuter, yOuter, Math.cos(((i + 1) / petals) * Math.PI * 2) * r * 0.34, Math.sin(((i + 1) / petals) * Math.PI * 2) * r * 0.34);
  }
  ctx.closePath();
  ctx.fill();
  ctx.stroke();

  // Gold stamen ring + chamak-patti center mirror dot
  ctx.fillStyle = coreCol;
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.27, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#141824';
  ctx.lineWidth = 1.5;
  ctx.stroke();

  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(0, 0, Math.max(2, r * 0.12), 0, Math.PI * 2);
  ctx.fill();
  ctx.restore();
}

function drawChamakPattiRibbon(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  y: number,
  h: number,
  colors: readonly string[],
): void {
  const step = Math.max(12, h * 0.85);
  const midY = y + h * 0.5;
  const count = Math.max(1, Math.floor((x1 - x0) / step));
  const dx = (x1 - x0) / count;

  ctx.save();
  ctx.fillStyle = '#141824';
  ctx.fillRect(x0, y, x1 - x0, h);
  ctx.fillStyle = '#ffbe0b';
  ctx.fillRect(x0, y, x1 - x0, 2.5);
  ctx.fillRect(x0, y + h - 2.5, x1 - x0, 2.5);

  for (let i = 0; i < count; i++) {
    const lx = x0 + i * dx;
    const cx = lx + dx * 0.5;
    const c1 = colors[i % colors.length];
    const c2 = colors[(i + 2) % colors.length];

    // Upper & lower edge triangles
    ctx.fillStyle = c2;
    ctx.beginPath();
    ctx.moveTo(lx + 1, y + 3);
    ctx.lineTo(lx + dx - 1, y + 3);
    ctx.lineTo(cx, midY - 1);
    ctx.closePath();
    ctx.fill();

    ctx.beginPath();
    ctx.moveTo(lx + 1, y + h - 3);
    ctx.lineTo(lx + dx - 1, y + h - 3);
    ctx.lineTo(cx, midY + 1);
    ctx.closePath();
    ctx.fill();

    // Central chamak-patti diamond + mirror dot
    ctx.fillStyle = c1;
    ctx.strokeStyle = '#141824';
    ctx.lineWidth = 1.5;
    ctx.beginPath();
    ctx.moveTo(cx, y + 4);
    ctx.lineTo(lx + dx - 1.5, midY);
    ctx.lineTo(cx, y + h - 4);
    ctx.lineTo(lx + 1.5, midY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(cx, midY, Math.max(1.5, h * 0.1), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawMughalArchFrieze(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  baseY: number,
  archW: number,
  archH: number,
  fillA: string,
  fillB: string,
): void {
  const count = Math.max(1, Math.round((x1 - x0) / archW));
  const w = (x1 - x0) / count;
  ctx.save();
  for (let i = 0; i < count; i++) {
    const ax = x0 + i * w;
    const mid = ax + w * 0.5;
    ctx.fillStyle = i % 2 === 0 ? fillA : fillB;
    ctx.strokeStyle = '#ffbe0b';
    ctx.lineWidth = 2.2;
    ctx.beginPath();
    ctx.moveTo(ax, baseY);
    ctx.quadraticCurveTo(ax + w * 0.14, baseY - archH * 0.72, mid, baseY - archH);
    ctx.quadraticCurveTo(ax + w * 0.86, baseY - archH * 0.72, ax + w, baseY);
    ctx.closePath();
    ctx.fill();
    ctx.stroke();

    ctx.strokeStyle = '#141824';
    ctx.lineWidth = 1.4;
    ctx.beginPath();
    ctx.moveTo(ax + 3, baseY - 1);
    ctx.quadraticCurveTo(ax + w * 0.18, baseY - archH * 0.62, mid, baseY - archH * 0.84);
    ctx.quadraticCurveTo(ax + w * 0.82, baseY - archH * 0.62, ax + w - 3, baseY - 1);
    ctx.stroke();

    ctx.fillStyle = '#ffffff';
    ctx.beginPath();
    ctx.arc(mid, baseY - archH * 0.42, Math.max(1.6, archH * 0.12), 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawVineScroll(
  ctx: CanvasRenderingContext2D,
  x0: number,
  x1: number,
  cy: number,
  amp: number,
  leafCol: string,
  budCol: string,
): void {
  const loops = Math.max(2, Math.round((x1 - x0) / 42));
  const step = (x1 - x0) / loops;
  ctx.save();
  ctx.strokeStyle = '#ffbe0b';
  ctx.lineWidth = 2.6;
  ctx.beginPath();
  ctx.moveTo(x0, cy);
  for (let i = 0; i < loops; i++) {
    const sx = x0 + i * step;
    const dir = i % 2 === 0 ? -1 : 1;
    ctx.quadraticCurveTo(sx + step * 0.5, cy + dir * amp * 1.4, sx + step, cy);
  }
  ctx.stroke();

  for (let i = 0; i < loops; i++) {
    const sx = x0 + i * step;
    const mx = sx + step * 0.5;
    const dir = i % 2 === 0 ? -1 : 1;
    const ly = cy + dir * amp * 0.72;
    ctx.save();
    ctx.translate(mx, ly);
    ctx.rotate(dir * 0.35);
    ctx.fillStyle = leafCol;
    ctx.strokeStyle = '#141824';
    ctx.lineWidth = 1.2;
    ctx.beginPath();
    ctx.moveTo(-9, 0);
    ctx.quadraticCurveTo(0, -6, 9, 0);
    ctx.quadraticCurveTo(0, 6, -9, 0);
    ctx.fill();
    ctx.stroke();
    ctx.restore();

    ctx.fillStyle = budCol;
    ctx.beginPath();
    ctx.arc(mx, cy - dir * amp * 0.45, 3, 0, Math.PI * 2);
    ctx.fill();
  }
  ctx.restore();
}

function drawCrescentMedallion(ctx: CanvasRenderingContext2D, cx: number, cy: number, r: number): void {
  ctx.save();
  ctx.translate(cx, cy);
  // Outer scalloped bezel
  ctx.fillStyle = '#ffbe0b';
  ctx.strokeStyle = '#141824';
  ctx.lineWidth = 2.2;
  ctx.beginPath();
  ctx.arc(0, 0, r, 0, Math.PI * 2);
  ctx.fill();
  ctx.stroke();

  // Radial sunburst ticks
  for (let i = 0; i < 16; i++) {
    const a = (i / 16) * Math.PI * 2;
    ctx.strokeStyle = i % 2 === 0 ? '#ff006e' : '#06d6a0';
    ctx.lineWidth = 2;
    ctx.beginPath();
    ctx.moveTo(Math.cos(a) * r * 0.74, Math.sin(a) * r * 0.74);
    ctx.lineTo(Math.cos(a) * r * 0.94, Math.sin(a) * r * 0.94);
    ctx.stroke();
  }

  // Deep indigo interior
  ctx.fillStyle = '#0f2744';
  ctx.beginPath();
  ctx.arc(0, 0, r * 0.72, 0, Math.PI * 2);
  ctx.fill();
  ctx.strokeStyle = '#06d6a0';
  ctx.lineWidth = 1.8;
  ctx.stroke();

  // Upright crescent + 5-point star
  ctx.fillStyle = '#ffffff';
  ctx.beginPath();
  ctx.arc(-r * 0.04, 0, r * 0.4, 0, Math.PI * 2);
  ctx.fill();
  ctx.fillStyle = '#0f2744';
  ctx.beginPath();
  ctx.arc(r * 0.1, -r * 0.04, r * 0.32, 0, Math.PI * 2);
  ctx.fill();

  ctx.fillStyle = '#ffbe0b';
  ctx.beginPath();
  for (let i = 0; i < 10; i++) {
    const a = (i / 10) * Math.PI * 2 - Math.PI / 2;
    const rad = i % 2 === 0 ? r * 0.17 : r * 0.075;
    const sx = r * 0.22 + Math.cos(a) * rad;
    const sy = -r * 0.12 + Math.sin(a) * rad;
    if (i === 0) ctx.moveTo(sx, sy);
    else ctx.lineTo(sx, sy);
  }
  ctx.closePath();
  ctx.fill();
  ctx.restore();
}

function drawPolygon(
  ctx: CanvasRenderingContext2D,
  pts: readonly (readonly [number, number])[],
  fill?: string,
  stroke?: string,
  lineWidth = 2,
): void {
  ctx.beginPath();
  pts.forEach(([x, y], i) => (i === 0 ? ctx.moveTo(x, y) : ctx.lineTo(x, y)));
  ctx.closePath();
  if (fill) {
    ctx.fillStyle = fill;
    ctx.fill();
  }
  if (stroke) {
    ctx.strokeStyle = stroke;
    ctx.lineWidth = lineWidth;
    ctx.stroke();
  }
}

/**
 * High-resolution 1024×1024 3-zone tri-planar livery atlas for player vehicles:
 *   - Band A (y 16..368): Top / Hood / Roof
 *   - Band B (y 416..752): Left & Right Body Sides
 *   - Band C (y 800..1008): Front Nose (x 16..496) & Rear Tailgate (x 528..1008)
 */
export function vehicleLiveryTexture(livery: Exclude<LiveryId, 'none'>, baseHex: number): THREE.Texture {
  const hexKey = baseHex.toString(16).padStart(6, '0');
  return cached(`livery_v2:${livery}:${hexKey}`, () => {
    const [c, ctx] = canvas(LIVERY_SIZE, LIVERY_SIZE);
    const baseCol = `#${hexKey}`;
    const r = (baseHex >> 16) & 255;
    const g = (baseHex >> 8) & 255;
    const b = baseHex & 255;
    const lum = (0.299 * r + 0.587 * g + 0.114 * b) / 255;
    const ink = lum > 0.52 ? '#111827' : '#f8fafc';
    const inkRim = lum > 0.52 ? 'rgba(0,0,0,0.28)' : 'rgba(15,23,42,0.55)';
    const pop =
      lum > 0.52
        ? '#e11d48'
        : r > g + 60 && r > b + 60
          ? '#ffd166'
          : '#ffbe0b';

    // Fill entire canvas (including 16px safety gutters) with hero vehicle paint.
    ctx.fillStyle = baseCol;
    ctx.fillRect(0, 0, LIVERY_SIZE, LIVERY_SIZE);

    const clipBand = (x: number, y: number, w: number, h: number, fn: () => void): void => {
      ctx.save();
      ctx.beginPath();
      ctx.rect(x, y, w, h);
      ctx.clip();
      fn();
      ctx.restore();
    };

    if (livery === 'taxi-check') {
      // ---- Band A: Top / Hood / Roof ----
      clipBand(16, 16, 992, 352, () => {
        // Tapered twin hood accent pins near front nose (pz 0.05..0.28)
        for (const sign of [-1, 1]) {
          const yOuter = topY(0.5 + sign * 0.11);
          const yInner = topY(0.5 + sign * 0.082);
          drawPolygon(
            ctx,
            [
              [topX(0.05), yOuter],
              [topX(0.28), topY(0.5 + sign * 0.14)],
              [topX(0.28), topY(0.5 + sign * 0.12)],
              [topX(0.05), yInner],
            ],
            '#141824',
          );
          ctx.fillStyle = '#f5b700';
          ctx.fillRect(topX(0.05), Math.min(yOuter, yInner) - 2, topX(0.28) - topX(0.05), 2);
        }

        // Sleek chamfered black roof contrast panel framed by double amber pinstripe
        const rx0 = topX(0.36);
        const rx1 = topX(0.83);
        const ry0 = topY(0.14);
        const ry1 = topY(0.86);
        const ch = 18;
        drawPolygon(
          ctx,
          [
            [rx0 + ch, ry0],
            [rx1 - ch, ry0],
            [rx1, ry0 + ch],
            [rx1, ry1 - ch],
            [rx1 - ch, ry1],
            [rx0 + ch, ry1],
            [rx0, ry1 - ch],
            [rx0, ry0 + ch],
          ],
          '#141824',
          '#f5b700',
          4,
        );
        ctx.strokeStyle = 'rgba(245, 183, 0, 0.45)';
        ctx.lineWidth = 2;
        ctx.strokeRect(rx0 + 18, ry0 + 14, rx1 - rx0 - 36, ry1 - ry0 - 28);
      });

      // ---- Band B: Left & Right Sides ----
      clipBand(16, 416, 992, 336, () => {
        // Lower rocker skirt trim + gold hairline
        const skirtTop = sideY(0.13);
        ctx.fillStyle = '#141824';
        ctx.fillRect(16, skirtTop, 992, 752 - skirtTop);
        ctx.fillStyle = '#f5b700';
        ctx.fillRect(16, skirtTop - 3, 992, 3);

        // Crisp 2-row square-tile Saddar taxi checkerboard beltline
        const checkTop = sideY(0.45);
        const checkBot = sideY(0.34);
        const cell = (checkBot - checkTop) * 0.5;
        const xStart = sideX(0.02);
        const xEnd = sideX(0.98);
        ctx.fillStyle = '#141824';
        ctx.fillRect(xStart, checkTop - 7, xEnd - xStart, checkBot - checkTop + 14);
        ctx.fillStyle = '#f5b700';
        ctx.fillRect(xStart, checkTop - 4, xEnd - xStart, 3);
        ctx.fillRect(xStart, checkBot + 1, xEnd - xStart, 3);

        const cols = Math.ceil((xEnd - xStart) / cell);
        for (let row = 0; row < 2; row++) {
          for (let col = 0; col < cols; col++) {
            const tx = xStart + col * cell;
            const tw = Math.min(cell, xEnd - tx);
            const ty = checkTop + row * cell;
            ctx.fillStyle = (row + col) % 2 === 0 ? '#111827' : '#f8fafc';
            ctx.fillRect(tx, ty, tw, cell);
            ctx.strokeStyle = 'rgba(17,24,39,0.22)';
            ctx.lineWidth = 1;
            ctx.strokeRect(tx, ty, tw, cell);
          }
        }

        // Circular gold-rimmed Saddar Cab door crest
        const ex = sideX(0.45);
        const ey = sideY(0.24);
        ctx.fillStyle = '#141824';
        ctx.strokeStyle = '#f5b700';
        ctx.lineWidth = 4;
        ctx.beginPath();
        ctx.arc(ex, ey, 25, 0, Math.PI * 2);
        ctx.fill();
        ctx.stroke();

        ctx.fillStyle = '#f5b700';
        ctx.beginPath();
        ctx.arc(ex - 2, ey, 11, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#141824';
        ctx.beginPath();
        ctx.arc(ex + 3, ey - 1, 9, 0, Math.PI * 2);
        ctx.fill();
        ctx.fillStyle = '#f8fafc';
        ctx.beginPath();
        ctx.arc(ex + 6, ey - 3, 3.2, 0, Math.PI * 2);
        ctx.fill();
      });

      // ---- Band C: Front Nose & Rear Tailgate ----
      const drawTaxiFace = (fnX: (px: number) => number, xMin: number): void => {
        clipBand(xMin, 800, 480, 208, () => {
          const valY = faceY(0.13);
          ctx.fillStyle = '#141824';
          ctx.fillRect(xMin, valY, 480, 1008 - valY);
          ctx.fillStyle = '#f5b700';
          ctx.fillRect(xMin, valY - 3, 480, 3);

          const rx0 = fnX(0.16);
          const rx1 = fnX(0.84);
          const ry0 = faceY(0.23);
          const ry1 = faceY(0.15);
          const cell = ry1 - ry0;
          ctx.fillStyle = '#141824';
          ctx.fillRect(rx0 - 3, ry0 - 3, rx1 - rx0 + 6, cell + 6);
          const cols = Math.ceil((rx1 - rx0) / cell);
          for (let col = 0; col < cols; col++) {
            const tx = rx0 + col * cell;
            ctx.fillStyle = col % 2 === 0 ? '#111827' : '#f8fafc';
            ctx.fillRect(tx, ry0, Math.min(cell, rx1 - tx), cell);
          }
        });
      };
      drawTaxiFace(frontX, 16);
      drawTaxiFace(rearX, 528);
    } else if (livery === 'street-stripe') {
      const drawTwinTopStripes = (yOffsetPx: number, widthPx: number, x0: number, x1: number, vertical: boolean): void => {
        if (!vertical) {
          // Top band runs along X axis (front->rear) at symmetric Y offsets around topY(0.5)
          const cy = topY(0.5);
          for (const sign of [-1, 1]) {
            const sy = cy + sign * yOffsetPx - widthPx * 0.5;
            ctx.fillStyle = inkRim;
            ctx.fillRect(x0, sy - 1.5, x1 - x0, widthPx + 3);
            ctx.fillStyle = ink;
            ctx.fillRect(x0, sy, x1 - x0, widthPx);

            // Subtle carbon-weave diagonal shimmer inside stripe
            ctx.save();
            ctx.beginPath();
            ctx.rect(x0, sy, x1 - x0, widthPx);
            ctx.clip();
            ctx.strokeStyle = lum > 0.52 ? 'rgba(255,255,255,0.08)' : 'rgba(15,23,42,0.14)';
            ctx.lineWidth = 2;
            for (let hx = x0 - widthPx; hx < x1 + widthPx; hx += 10) {
              ctx.beginPath();
              ctx.moveTo(hx, sy + widthPx);
              ctx.lineTo(hx + widthPx, sy);
              ctx.stroke();
            }
            ctx.restore();

            // Outer razor-sharp accent pinstripe
            const py = cy + sign * (yOffsetPx + widthPx * 0.5 + 8) - 2.5;
            ctx.fillStyle = pop;
            ctx.fillRect(x0, py, x1 - x0, 5);
          }
        }
      };

      // ---- Band A: Top / Hood / Roof ----
      clipBand(16, 16, 992, 352, () => {
        // Center distance: px span 352px -> 0.084 * 352 ≈ 29.5px offset, width ~34px
        drawTwinTopStripes(31, 34, 16, 1008, false);
      });

      // ---- Band B: Left & Right Sides ----
      clipBand(16, 416, 992, 336, () => {
        const bandTop = sideY(0.22);
        const bandBot = sideY(0.08);
        const gapStart = sideX(0.18);
        const gapEnd = sideX(0.31);
        const tailStart = sideX(0.77);

        // Front bumper lead-in + main door rocker stripe
        for (const [sx0, sx1] of [
          [sideX(0.02), gapStart],
          [gapEnd, tailStart],
        ]) {
          ctx.fillStyle = inkRim;
          ctx.fillRect(sx0, bandTop - 2, sx1 - sx0, bandBot - bandTop + 4);
          ctx.fillStyle = ink;
          ctx.fillRect(sx0, bandTop, sx1 - sx0, bandBot - bandTop);
          ctx.fillStyle = pop;
          ctx.fillRect(sx0, bandTop - 7, sx1 - sx0, 4.5);
          ctx.fillRect(sx0, bandBot + 2.5, sx1 - sx0, 4.5);
        }

        // Three slanted motorsport slashes behind front wheel arch (///)
        for (let k = 0; k < 3; k++) {
          const sx = gapStart + 14 + k * 34;
          drawPolygon(
            ctx,
            [
              [sx, bandBot],
              [sx + 20, bandBot],
              [sx + 38, bandTop],
              [sx + 18, bandTop],
            ],
            k === 1 ? pop : ink,
            inkRim,
            1.5,
          );
        }

        // Rear-quarter diagonal kick-up wedge
        drawPolygon(
          ctx,
          [
            [tailStart, bandBot],
            [tailStart + 72, bandBot],
            [sideX(0.95), sideY(0.36)],
            [sideX(0.89), sideY(0.36)],
          ],
          ink,
        );
        drawPolygon(
          ctx,
          [
            [tailStart + 76, bandBot],
            [tailStart + 92, bandBot],
            [sideX(0.97), sideY(0.36)],
            [sideX(0.956), sideY(0.36)],
          ],
          pop,
        );

        // Crisp symmetric GT diamond crest centered on door (keeps pillars & mirrors clean paint)
        const gx = sideX(0.47);
        const gy = sideY(0.34);
        drawPolygon(
          ctx,
          [
            [gx - 34, gy],
            [gx - 18, gy - 17],
            [gx + 18, gy - 17],
            [gx + 34, gy],
            [gx + 18, gy + 17],
            [gx - 18, gy + 17],
          ],
          ink,
          pop,
          3.5,
        );
        ctx.fillStyle = pop;
        ctx.fillRect(gx - 16, gy - 4, 32, 8);
        ctx.fillStyle = ink;
        ctx.fillRect(gx - 6, gy - 4, 12, 8);
      });

      // ---- Band C: Front & Rear aligned twin stripes + lower splitter lip ----
      const drawStripeFace = (fnX: (px: number) => number, xMin: number): void => {
        clipBand(xMin, 800, 480, 208, () => {
          const cx = fnX(0.5);
          // Proportionally match Top band offset: top span=352, face span=480 -> scale by 480/352 ≈ 1.364
          const scale = 480 / 352;
          const off = 31 * scale;
          const w = 34 * scale;
          const pinOff = (31 + 17 + 8) * scale;
          for (const sign of [-1, 1]) {
            const sx = cx + sign * off - w * 0.5;
            ctx.fillStyle = inkRim;
            ctx.fillRect(sx - 2, 800, w + 4, 208);
            ctx.fillStyle = ink;
            ctx.fillRect(sx, 800, w, 208);
            ctx.fillStyle = pop;
            ctx.fillRect(cx + sign * pinOff - 3, 800, 6, 208);
          }

          const splY = faceY(0.11);
          ctx.fillStyle = '#0f172a';
          ctx.fillRect(xMin, splY, 480, 1008 - splY);
          ctx.fillStyle = pop;
          ctx.fillRect(xMin, splY - 3, 480, 3);
        });
      };
      drawStripeFace(frontX, 16);
      drawStripeFace(rearX, 528);
    } else if (livery === 'truck-art') {
      const chamakColors = ['#ff006e', '#ffbe0b', '#06d6a0', '#ffffff', '#3a86ff', '#fb5607'];

      // ---- Band A: Top / Hood / Roof ----
      clipBand(16, 16, 992, 352, () => {
        // Symmetrical Mughal diamond-lotus hood crest tapering toward front nose (pz 0.08..0.30)
        const hcx = topX(0.19);
        const hcy = topY(0.5);
        drawPolygon(
          ctx,
          [
            [topX(0.08), hcy],
            [hcx, hcy - 54],
            [topX(0.30), hcy],
            [hcx, hcy + 54],
          ],
          '#132238',
          '#ffbe0b',
          4,
        );
        ctx.strokeStyle = '#06d6a0';
        ctx.lineWidth = 2;
        ctx.beginPath();
        ctx.moveTo(topX(0.11), hcy);
        ctx.lineTo(hcx, hcy - 40);
        ctx.lineTo(topX(0.27), hcy);
        ctx.lineTo(hcx, hcy + 40);
        ctx.closePath();
        ctx.stroke();

        // Pointed emerald leaf wings extending forward and aft along hood center
        for (const dir of [-1, 1]) {
          ctx.fillStyle = '#06d6a0';
          ctx.strokeStyle = '#141824';
          ctx.lineWidth = 1.6;
          for (const side of [-1, 1]) {
            ctx.beginPath();
            ctx.moveTo(hcx + dir * 24, hcy + side * 12);
            ctx.quadraticCurveTo(hcx + dir * 64, hcy + side * 34, hcx + dir * 88, hcy + side * 4);
            ctx.quadraticCurveTo(hcx + dir * 56, hcy + side * 6, hcx + dir * 24, hcy + side * 12);
            ctx.fill();
            ctx.stroke();
          }
        }
        drawLotusRosette(ctx, hcx, hcy, 34, '#ff006e', '#06d6a0', '#ffbe0b');

        // Ornate roof crown panel (pz 0.39..0.82, px 0.17..0.83) leaving outer paint clean
        const rx0 = topX(0.39);
        const rx1 = topX(0.82);
        const ry0 = topY(0.17);
        const ry1 = topY(0.83);
        const rw = rx1 - rx0;
        const rh = ry1 - ry0;
        drawPolygon(
          ctx,
          [
            [rx0 + 22, ry0],
            [rx1 - 22, ry0],
            [rx1, ry0 + 22],
            [rx1, ry1 - 22],
            [rx1 - 22, ry1],
            [rx0 + 22, ry1],
            [rx0, ry1 - 22],
            [rx0, ry0 + 22],
          ],
          '#132238',
          '#ffbe0b',
          5,
        );
        ctx.strokeStyle = '#06d6a0';
        ctx.lineWidth = 2.5;
        ctx.strokeRect(rx0 + 18, ry0 + 14, rw - 36, rh - 28);

        // Chamak-patti strips fore & aft on roof frame
        drawChamakPattiRibbon(ctx, rx0 + 28, rx1 - 28, ry0 + 20, 18, chamakColors);
        drawChamakPattiRibbon(ctx, rx0 + 28, rx1 - 28, ry1 - 38, 18, chamakColors);

        // Centered crescent medallion flanked by twin rosettes & floral vines
        const rcx = (rx0 + rx1) * 0.5;
        const rcy = (ry0 + ry1) * 0.5;
        drawVineScroll(ctx, rx0 + 36, rcx - 48, rcy, 12, '#06d6a0', '#ff006e');
        drawVineScroll(ctx, rcx + 48, rx1 - 36, rcy, 12, '#06d6a0', '#ff006e');
        drawCrescentMedallion(ctx, rcx, rcy, 44);
        drawLotusRosette(ctx, rx0 + 62, rcy, 25, '#fb5607', '#ffbe0b', '#06d6a0');
        drawLotusRosette(ctx, rx1 - 62, rcy, 25, '#fb5607', '#ffbe0b', '#06d6a0');
      });

      // ---- Band B: Left & Right Sides ----
      clipBand(16, 416, 992, 336, () => {
        // 1. Lower rocker chamak-patti reflective diamond ribbon (py 0.04..0.15)
        const rTop = sideY(0.15);
        const rBot = sideY(0.04);
        drawChamakPattiRibbon(ctx, sideX(0.04), sideX(0.96), rTop, rBot - rTop, chamakColors);

        // 2. Sculpted royal-indigo side gallery panel (pz 0.13..0.89, py 0.19..0.44)
        const gx0 = sideX(0.13);
        const gx1 = sideX(0.89);
        const gyTop = sideY(0.44);
        const gyBot = sideY(0.19);
        const ch = 16;

        // Mughal scalloped arch crown along top border of gallery
        drawMughalArchFrieze(ctx, gx0 + 20, gx1 - 20, gyTop + 2, 42, 22, '#ff006e', '#06d6a0');

        drawPolygon(
          ctx,
          [
            [gx0 + ch, gyTop],
            [gx1 - ch, gyTop],
            [gx1, gyTop + ch],
            [gx1, gyBot - ch],
            [gx1 - ch, gyBot],
            [gx0 + ch, gyBot],
            [gx0, gyBot - ch],
            [gx0, gyTop + ch],
          ],
          '#132238',
          '#ffbe0b',
          4.5,
        );
        ctx.strokeStyle = '#06d6a0';
        ctx.lineWidth = 2;
        ctx.strokeRect(gx0 + 18, gyTop + 8, gx1 - gx0 - 36, gyBot - gyTop - 16);

        const gcx = (gx0 + gx1) * 0.5;
        const gcy = (gyTop + gyBot) * 0.5;
        drawVineScroll(ctx, gx0 + 32, gcx - 42, gcy, 11, '#06d6a0', '#ff006e');
        drawVineScroll(ctx, gcx + 42, gx1 - 32, gcy, 11, '#06d6a0', '#ff006e');

        drawCrescentMedallion(ctx, gcx, gcy, 31);
        drawLotusRosette(ctx, sideX(0.25), gcy, 25, '#ff006e', '#ffbe0b', '#06d6a0');
        drawLotusRosette(ctx, sideX(0.77), gcy, 25, '#ff006e', '#ffbe0b', '#06d6a0');

        // 3. Delicate gold + turquoise shoulder pinstripe at py = 0.54 (pillars & mirrors stay clean paint)
        const beltY = sideY(0.54);
        ctx.fillStyle = '#141824';
        ctx.fillRect(sideX(0.06), beltY - 3, sideX(0.94) - sideX(0.06), 7);
        ctx.fillStyle = '#ffbe0b';
        ctx.fillRect(sideX(0.06), beltY - 1.5, sideX(0.94) - sideX(0.06), 3);
        ctx.fillStyle = '#06d6a0';
        ctx.fillRect(sideX(0.10), beltY + 3, sideX(0.90) - sideX(0.10), 2);
      });

      // ---- Band C: Front Nose & Rear Tailgate ----
      clipBand(16, 800, 480, 208, () => {
        const y0 = faceY(0.16);
        const y1 = faceY(0.05);
        drawChamakPattiRibbon(ctx, frontX(0.14), frontX(0.86), y0, y1 - y0, chamakColors);
        drawLotusRosette(ctx, frontX(0.5), faceY(0.36), 24, '#ff006e', '#ffbe0b', '#06d6a0');
      });

      clipBand(528, 800, 480, 208, () => {
        const y0 = faceY(0.16);
        const y1 = faceY(0.05);
        drawChamakPattiRibbon(ctx, rearX(0.10), rearX(0.90), y0, y1 - y0, chamakColors);

        // Ornate Mughal-arched rear tailgate panel centered for chase cam
        const rx0 = rearX(0.20);
        const rx1 = rearX(0.80);
        const ryTop = faceY(0.58);
        const ryBot = faceY(0.24);
        drawMughalArchFrieze(ctx, rx0 + 18, rx1 - 18, ryTop + 2, 48, 22, '#ff006e', '#06d6a0');
        drawPolygon(
          ctx,
          [
            [rx0 + 14, ryTop],
            [rx1 - 14, ryTop],
            [rx1, ryTop + 14],
            [rx1, ryBot - 14],
            [rx1 - 14, ryBot],
            [rx0 + 14, ryBot],
            [rx0, ryBot - 14],
            [rx0, ryTop + 14],
          ],
          '#132238',
          '#ffbe0b',
          4,
        );
        const rcx = rearX(0.5);
        const rcy = (ryTop + ryBot) * 0.5;
        drawVineScroll(ctx, rx0 + 18, rcx - 32, rcy, 8, '#06d6a0', '#ffbe0b');
        drawVineScroll(ctx, rcx + 32, rx1 - 18, rcy, 8, '#06d6a0', '#ffbe0b');
        drawLotusRosette(ctx, rcx, rcy, 27, '#ff006e', '#06d6a0', '#ffbe0b');
      });
    }

    return finish(c, false, 8);
  });
}

/** Soft white radial gradient texture tinted per underglow color. */
export function underglowTexture(): THREE.Texture {
  return cached('underglow_v2', () => {
    const [c, ctx] = canvas(128, 128);
    const g = ctx.createRadialGradient(64, 64, 16, 64, 64, 63);
    g.addColorStop(0, 'rgba(255,255,255,1.0)');
    g.addColorStop(0.55, 'rgba(255,255,255,0.72)');
    g.addColorStop(0.82, 'rgba(255,255,255,0.24)');
    g.addColorStop(1, 'rgba(255,255,255,0)');
    ctx.fillStyle = g;
    ctx.fillRect(0, 0, 128, 128);
    return finish(c);
  });
}
