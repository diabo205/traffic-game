import * as THREE from 'three';
import { mergeGeometries } from 'three/examples/jsm/utils/BufferGeometryUtils.js';
import { KERB_H, SIDEWALK } from '../sim/city/cityMap';
import type { Building, CityMap } from '../sim/city/cityMap';
import { pointObbDistance } from '../sim/math';
import { Rng } from '../sim/rng';
import { GROUND_FLOOR_H, STOREY_H } from './facadeMaterial';
import { paint } from './strip';

/** Cell size for near/far toggling. Finer than the 200 m scenery chunks because these props are small. */
const CELL = 48;
/** Cells whose centre is further than this from the player are switched off (m). */
const RANGE_HIGH = 190;
const RANGE_LOW = 120;

const KINDS = [
  'ac', 'pipe', 'meters', 'dish', 'pots',
  'sacks', 'chairs', 'crates', 'cooler', 'rack', 'rubbish',
  'buntingGreen', 'buntingMulti',
] as const;
type Kind = (typeof KINDS)[number];

/** Part of a wall already used by a sign, balcony, etc: [offset min, offset max, y min, y max]. */
export type WallRect = readonly [number, number, number, number];

/** One street-facing wall. Offsets run along (-nz, nx); heights are above the building base. */
export interface WallFace {
  b: Building;
  nx: number;
  nz: number;
  /** wall centre */
  x: number;
  z: number;
  half: number;
  /** three.js yaw that turns local +z out of the wall */
  ry: number;
  primary: boolean;
  /** preferred window-bay width, matching the facade shader */
  bayW: number;
  /** top of the storeys, without the parapet */
  storeysH: number;
  /** curtain-wall towers get no wall clutter */
  glass: boolean;
  taken: WallRect[];
  balconies: Array<{ off: number; y: number; len: number; out: number }>;
}

function finish(parts: Array<[THREE.BufferGeometry, string]>): THREE.BufferGeometry {
  const ready = parts.map(([g, col]) => {
    paint(g, col);
    const ni = g.index ? g.toNonIndexed() : g;
    if (ni !== g) g.dispose();
    for (const k of Object.keys(ni.attributes)) {
      if (k !== 'position' && k !== 'normal' && k !== 'color') ni.deleteAttribute(k);
    }
    return ni;
  });
  const merged = mergeGeometries(ready, false);
  ready.forEach((g) => g.dispose());
  if (!merged) throw new Error('StreetDetail: prototype parts could not be merged');
  return merged;
}

const box = (w: number, h: number, d: number, x: number, y: number, z: number): THREE.BufferGeometry =>
  new THREE.BoxGeometry(w, h, d).translate(x, y, z);

/** Cord with hanging triangular flags, spanning x = -0.5..0.5 so instances scale it to the street width. */
function bunting(cols: readonly string[]): THREE.BufferGeometry {
  const pos: number[] = [];
  const col: number[] = [];
  const tri = (a: number[], b: number[], c: number[], color: THREE.Color) => {
    // Both windings: the shared material is front-side only.
    pos.push(...a, ...b, ...c, ...a, ...c, ...b);
    for (let i = 0; i < 6; i++) col.push(color.r, color.g, color.b);
  };
  const cord = new THREE.Color('#3a3a38');
  const palette = cols.map((c) => new THREE.Color(c));
  const n = 24;
  const sag = (t: number) => -0.7 * 4 * t * (1 - t);
  for (let i = 0; i < n; i++) {
    const t0 = i / n, t1 = (i + 1) / n;
    const a = [t0 - 0.5, sag(t0), 0], b = [t1 - 0.5, sag(t1), 0];
    const a2 = [a[0], a[1] + 0.025, 0], b2 = [b[0], b[1] + 0.025, 0];
    tri(a, b, b2, cord);
    tri(a, b2, a2, cord);
    const g = 0.12 / n;
    tri([a[0] + g, a[1], 0], [(a[0] + b[0]) / 2, (a[1] + b[1]) / 2 - 0.42, 0], [b[0] - g, b[1], 0], palette[i % palette.length]);
  }
  const g = new THREE.BufferGeometry();
  g.setAttribute('position', new THREE.Float32BufferAttribute(pos, 3));
  // Point normals up so both sides catch the same daylight.
  const nor = new Float32Array(pos.length);
  for (let i = 1; i < nor.length; i += 3) nor[i] = 1;
  g.setAttribute('normal', new THREE.BufferAttribute(nor, 3));
  g.setAttribute('color', new THREE.Float32BufferAttribute(col, 3));
  return g;
}

/** Wall items hang from z = 0 and stick out along +z; ground items stand on y = 0. */
function prototype(kind: Kind): THREE.BufferGeometry {
  switch (kind) {
    case 'ac':
      return finish([
        [box(0.84, 0.56, 0.32, 0, 0.36, 0.24), '#ffffff'],
        [new THREE.CylinderGeometry(0.21, 0.21, 0.02, 10).rotateX(Math.PI / 2).translate(-0.14, 0.36, 0.41), '#3b4146'],
        [box(0.05, 0.05, 0.42, -0.3, 0.05, 0.21), '#5d5f60'],
        [box(0.05, 0.05, 0.42, 0.3, 0.05, 0.21), '#5d5f60'],
      ]);
    case 'pipe':
      return finish([[new THREE.CylinderGeometry(0.055, 0.055, 1, 5, 1, true).translate(0, 0.5, 0.08), '#ffffff']]);
    case 'meters':
      return finish([
        [box(1.0, 0.62, 0.05, 0, 0, 0.03), '#6b4f35'],
        [box(0.24, 0.36, 0.13, -0.32, 0.03, 0.11), '#c9ccc8'],
        [box(0.24, 0.36, 0.13, 0, 0.03, 0.11), '#b9bdb9'],
        [box(0.24, 0.36, 0.13, 0.32, 0.03, 0.11), '#c9ccc8'],
        [box(0.05, 1.5, 0.05, 0.12, 1.0, 0.04), '#2b2b2b'],
      ]);
    case 'dish':
      return finish([
        [box(0.05, 0.05, 0.4, 0, 0, 0.2), '#6e7275'],
        [new THREE.CylinderGeometry(0.4, 0.16, 0.13, 10).rotateX(Math.PI / 2 - 0.6).translate(0, 0.12, 0.5), '#e6e4dd'],
        [box(0.03, 0.03, 0.34, 0, 0.27, 0.7), '#6e7275'],
      ]);
    case 'pots': {
      const parts: Array<[THREE.BufferGeometry, string]> = [];
      ['#4f7d3a', '#5f9145', '#477236'].forEach((leaf, i) => {
        const x = (i - 1) * 0.42;
        parts.push([new THREE.CylinderGeometry(0.13, 0.09, 0.22, 6).translate(x, 0.11, 0), '#b4623a']);
        parts.push([new THREE.IcosahedronGeometry(0.2 + (i % 2) * 0.05, 0).translate(x, 0.38, 0), leaf]);
      });
      parts.push([new THREE.IcosahedronGeometry(0.08, 0).translate(0, 0.6, 0.06), '#d6437a']);
      return finish(parts);
    }
    case 'sacks': {
      const sack = (x: number, y: number, z: number, ry: number) =>
        new THREE.SphereGeometry(0.34, 7, 5).scale(1.15, 0.58, 0.8).rotateY(ry).translate(x, y, z);
      return finish([
        [sack(-0.38, 0.19, 0, 0.1), '#c8ab78'],
        [sack(0.38, 0.19, 0.04, -0.15), '#d8c194'],
        [sack(0, 0.5, 0.02, 0.05), '#bf9f6b'],
      ]);
    }
    case 'chairs': {
      const parts: Array<[THREE.BufferGeometry, string]> = [];
      for (const x of [-0.42, 0.42]) {
        parts.push([box(0.46, 0.05, 0.44, x, 0.44, 0), '#ffffff']);
        parts.push([new THREE.BoxGeometry(0.46, 0.44, 0.04).rotateX(-0.14).translate(x, 0.68, -0.22), '#ffffff']);
        for (const sx of [-0.2, 0.2]) for (const sz of [-0.18, 0.18]) parts.push([box(0.04, 0.44, 0.04, x + sx, 0.22, sz), '#e2e2e2']);
      }
      return finish(parts);
    }
    case 'crates':
      return finish([
        [box(0.62, 0.36, 0.44, -0.33, 0.18, 0), '#b5895a'],
        [box(0.62, 0.36, 0.44, 0.35, 0.18, 0.03), '#a67a4b'],
        [box(0.62, 0.36, 0.44, -0.24, 0.55, 0.02), '#c19767'],
        [box(0.54, 0.08, 0.36, 0.35, 0.39, 0.03), '#e8842a'],
        [box(0.54, 0.08, 0.36, -0.24, 0.76, 0.02), '#7da33f'],
      ]);
    case 'cooler':
      return finish([
        [box(0.5, 0.5, 0.42, 0, 0.25, 0), '#6d4d33'],
        [new THREE.CylinderGeometry(0.2, 0.2, 0.5, 10).translate(0, 0.75, 0), '#2673b8'],
        [new THREE.CylinderGeometry(0.21, 0.21, 0.07, 10).translate(0, 1.03, 0), '#f1f1ec'],
        [box(0.05, 0.05, 0.1, 0, 0.6, 0.24), '#d33a2f'],
      ]);
    case 'rack': {
      const parts: Array<[THREE.BufferGeometry, string]> = [
        [box(1.7, 0.04, 0.04, 0, 1.62, 0), '#8c9195'],
        [box(0.04, 1.62, 0.04, -0.83, 0.81, 0), '#8c9195'],
        [box(0.04, 1.62, 0.04, 0.83, 0.81, 0), '#8c9195'],
        [box(0.05, 0.05, 0.5, -0.83, 0.03, 0), '#8c9195'],
        [box(0.05, 0.05, 0.5, 0.83, 0.03, 0), '#8c9195'],
      ];
      ['#c2185b', '#f2b632', '#00838f', '#f4f0e6', '#5e35b1', '#d84315', '#2e7d32'].forEach((c, i) => {
        parts.push([box(0.17, 0.82 + (i % 3) * 0.12, 0.34, -0.66 + i * 0.22, 1.17 - (i % 3) * 0.06, 0), c]);
      });
      return finish(parts);
    }
    case 'rubbish':
      return finish([
        [new THREE.IcosahedronGeometry(0.33, 0).scale(1.1, 0.8, 0.9).translate(-0.25, 0.24, 0), '#2c2e31'],
        [new THREE.IcosahedronGeometry(0.27, 0).scale(1, 0.85, 1).translate(0.28, 0.21, 0.06), '#d9dde0'],
        [box(0.5, 0.05, 0.36, 0.1, 0.03, 0.26), '#a98254'],
        [new THREE.IcosahedronGeometry(0.2, 0).translate(0.05, 0.42, -0.05), '#3f6fa3'],
      ]);
    case 'buntingGreen':
      return bunting(['#0b7a3b', '#f6f6f0']);
    case 'buntingMulti':
      return bunting(['#e53935', '#fdd835', '#1e88e5', '#43a047', '#fb8c00']);
  }
}

const WHITE = new THREE.Color('#ffffff');
const AC_TINTS = ['#e9e7df', '#d9d6cb', '#cfd3d4', '#c8bfac'].map((c) => new THREE.Color(c));
const PIPE_TINTS = ['#8f9497', '#a9a294', '#75614f'].map((c) => new THREE.Color(c));
const CHAIR_TINTS = ['#f2f2ee', '#c62828', '#1c6cb5', '#2e7d32'].map((c) => new THREE.Color(c));

interface Cell {
  cx: number;
  cz: number;
  on: boolean;
  ids: number[];
}

/**
 * Procedural small-scale street clutter for Saddar. Every copy is an instance of
 * one of a few shared prototypes inside a single BatchedMesh, so the whole layer
 * costs one draw call and no geometry per copy. Purely visual: the sim never sees it.
 */
export class StreetDetail {
  mesh: THREE.BatchedMesh | null = null;
  private readonly mat = new THREE.MeshLambertMaterial({ vertexColors: true });
  private readonly items: Array<{ kind: Kind; x: number; z: number; m: THREE.Matrix4; tint: THREE.Color }> = [];
  private readonly cells: Cell[] = [];
  private readonly range: number;
  private readonly density: number;
  private readonly dummy = new THREE.Object3D();
  private lastGx = NaN;
  private lastGz = NaN;

  constructor(lowSpec: boolean) {
    this.range = lowSpec ? RANGE_LOW : RANGE_HIGH;
    this.density = lowSpec ? 0.55 : 1;
  }

  /** Sim-space x/z in, instance out. */
  private put(kind: Kind, x: number, y: number, z: number, ry: number, tint = WHITE, sx = 1, sy = 1, sz = 1): void {
    const d = this.dummy;
    d.position.set(x, y, -z);
    d.rotation.set(0, ry, 0);
    d.scale.set(sx, sy, sz);
    d.updateMatrix();
    this.items.push({ kind, x, z, m: d.matrix.clone(), tint });
  }

  /** Fill the layer. Call after all other scenery so `occupied` is complete. */
  populate(map: CityMap, faces: readonly WallFace[], occupied: ReadonlyArray<readonly [number, number, number]>, nearBridge: (x: number, z: number) => boolean): void {
    for (let i = 0; i < faces.length; i++) {
      const f = faces[i];
      // Own stream per wall, so tuning one wall never reshuffles the rest of the city.
      const rng = new Rng((f.b.seed ^ Math.imul(i + 1, 0x9e3779b1)) >>> 0);
      this.wall(f, rng);
    }
    this.ground(map, faces, occupied);
    this.bunting(map, nearBridge);
    this.build();
  }

  private wall(f: WallFace, rng: Rng): void {
    const free = (o0: number, o1: number, y0: number, y1: number): boolean => {
      for (const t of f.taken) if (o0 < t[1] && o1 > t[0] && y0 < t[3] && y1 > t[2]) return false;
      return true;
    };
    const onWall = (kind: Kind, off: number, y: number, tint?: THREE.Color, sy = 1) => {
      this.put(kind, f.x + f.nx * 0.02 - f.nz * off, KERB_H + y, f.z + f.nz * 0.02 + f.nx * off, f.ry, tint, 1, sy, 1);
    };
    const tint = (list: readonly THREE.Color[]) => list[rng.int(0, list.length - 1)];

    for (const bal of f.balconies) {
      if (!rng.chance(0.6 * this.density)) continue;
      const off = bal.off + rng.range(-1, 1) * Math.max(0, bal.len / 2 - 0.8);
      const out = bal.out;
      this.put('pots', f.x + f.nx * out - f.nz * off, KERB_H + bal.y + 0.07, f.z + f.nz * out + f.nx * off, f.ry);
    }
    if (f.glass) return;

    // Drainpipes down the corners.
    for (const side of [-1, 1]) {
      const off = side * (f.half - 0.22);
      if (rng.chance(0.5 * this.density) && free(off - 0.08, off + 0.08, 0, f.storeysH)) {
        onWall('pipe', off, 0, tint(PIPE_TINTS), f.storeysH);
      }
    }

    // Split-AC units on the piers between window bays, same bay maths as the facade shader.
    const faceW = f.half * 2;
    const inner = Math.max(0.5, faceW - 2 * Math.min(0.62, faceW * 0.08));
    const bays = Math.max(1, Math.floor(inner / Math.max(f.bayW, 2.2) + 0.5));
    const acChance = (f.primary ? 0.46 : 0.32) * this.density;
    for (let st = 0; st < f.b.storeys - 1; st++) {
      const y = GROUND_FLOOR_H + st * STOREY_H + 0.12;
      for (let k = 1; k < bays; k++) {
        if (!rng.chance(acChance)) continue;
        const off = -inner / 2 + (k * inner) / bays;
        if (free(off - 0.45, off + 0.45, y, y + 0.66)) onWall('ac', off, y, tint(AC_TINTS));
      }
    }

    if (rng.chance(0.4 * this.density)) {
      const off = (rng.chance(0.5) ? 1 : -1) * (f.half - 0.95);
      if (free(off - 0.5, off + 0.5, 1.2, 3)) onWall('meters', off, 1.55);
    }
    if (f.b.storeys >= 3 && rng.chance(0.3 * this.density)) {
      const off = rng.range(-1, 1) * (f.half - 0.8);
      const y = f.storeysH - rng.range(0.7, 1.2);
      if (free(off - 0.45, off + 0.45, y - 0.4, y + 0.6)) onWall('dish', off, y);
    }
  }

  /** Shop goods and seating tight against primary shopfronts, leaving the kerb side walkable. */
  private ground(map: CityMap, faces: readonly WallFace[], occupied: ReadonlyArray<readonly [number, number, number]>): void {
    const G = 6;
    const grid = new Map<string, Array<readonly [number, number, number]>>();
    const claim = (o: readonly [number, number, number]) => {
      const key = `${Math.floor(o[0] / G)},${Math.floor(o[1] / G)}`;
      const list = grid.get(key);
      if (list) list.push(o);
      else grid.set(key, [o]);
    };
    occupied.forEach(claim);
    const isClear = (x: number, z: number, r: number): boolean => {
      const gx = Math.floor(x / G), gz = Math.floor(z / G);
      for (let i = -1; i <= 1; i++) {
        for (let j = -1; j <= 1; j++) {
          for (const o of grid.get(`${gx + i},${gz + j}`) ?? []) {
            if ((x - o[0]) ** 2 + (z - o[1]) ** 2 < (r + o[2]) ** 2) return false;
          }
        }
      }
      return true;
    };

    const rng = new Rng(9107);
    const R = 0.85;
    for (const f of faces) {
      if (!f.primary) continue;
      for (let off = -f.half + rng.range(1, 3); off < f.half - 1; off += rng.range(1.9, 3.8)) {
        if (!rng.chance(0.8 * this.density)) continue;
        const kind = rng.weighted({ sacks: 2, chairs: 2.5, crates: 2.5, cooler: 1, rack: 1.6, rubbish: 1.2 }) as Kind;
        const x = f.x + f.nx * 0.5 - f.nz * off, z = f.z + f.nz * 0.5 + f.nx * off;
        if (map.nearRoad(x, z, 1) || map.onIsland(x, z) || !isClear(x, z, R)) continue;
        if (map.yards.some((y) => pointObbDistance(x, z, y) < 1.5) || map.ramps.some((r) => pointObbDistance(x, z, r) < 2)) continue;
        let hit = false;
        map.forEachSolidNear(x, z, 2, (s) => {
          if (s !== f.b && pointObbDistance(x, z, s) < R) hit = true;
        });
        if (hit) continue;
        claim([x, z, R]);
        const tint = kind === 'chairs' ? CHAIR_TINTS[rng.int(0, CHAIR_TINTS.length - 1)] : WHITE;
        this.put(kind, x, KERB_H, z, f.ry + rng.range(-0.08, 0.08), tint);
      }
    }
  }

  /** Flag strings between facing buildings on the narrower streets. */
  private bunting(map: CityMap, nearBridge: (x: number, z: number) => boolean): void {
    const buildings = new Set<object>(map.buildings);
    const rng = new Rng(1408);
    const Y = 7.1;
    for (const l of map.links) {
      if (l.turnaround || l.cls === 'arterial' || l.len < 30 || !(l.oneway || l.id < l.reverse)) continue;
      const green = rng.chance(0.6);
      for (let s = rng.range(9, 20); s < l.len - 9; s += rng.range(12, 22) / this.density) {
        if (!rng.chance(0.85)) continue;
        // Street banners hang near these fractions of the link.
        if ((l.len >= 125 ? [0.28, 0.72] : [0.5]).some((q) => Math.abs(s - l.len * q) < 10)) continue;
        const ends: Array<{ x: number; z: number }> = [];
        for (const side of [1, -1]) {
          for (let d = l.hw + 1; d <= l.hw + SIDEWALK + 4; d += 0.25) {
            const p = map.linkPoint(l, s, side * d);
            let wall = false;
            map.forEachSolidNear(p.x, p.z, 1, (o) => {
              if (buildings.has(o) && (o as Building).h > Y + 0.4 && pointObbDistance(p.x, p.z, o) < 0.05) wall = true;
            });
            if (wall) {
              ends.push(p);
              break;
            }
          }
        }
        if (ends.length < 2) continue;
        const [a, b] = ends;
        const x = (a.x + b.x) / 2, z = (a.z + b.z) / 2;
        if (nearBridge(x, z)) continue;
        this.put(green ? 'buntingGreen' : 'buntingMulti', x, Y, z, -l.heading, WHITE, Math.hypot(a.x - b.x, a.z - b.z));
      }
    }
  }

  private build(): void {
    if (this.items.length === 0) return;
    const protos = KINDS.map(prototype);
    const verts = protos.reduce((n, g) => n + g.getAttribute('position').count, 0);
    const mesh = new THREE.BatchedMesh(this.items.length, verts, 0, this.mat);
    mesh.sortObjects = false;
    mesh.frustumCulled = false;
    mesh.perObjectFrustumCulled = true;
    mesh.castShadow = false;
    mesh.receiveShadow = true;
    const gids = new Map<Kind, number>();
    KINDS.forEach((k, i) => gids.set(k, mesh.addGeometry(protos[i])));
    protos.forEach((g) => g.dispose());

    const byKey = new Map<string, Cell>();
    for (const it of this.items) {
      const id = mesh.addInstance(gids.get(it.kind)!);
      mesh.setMatrixAt(id, it.m);
      mesh.setColorAt(id, it.tint);
      mesh.setVisibleAt(id, false);
      const gx = Math.floor(it.x / CELL), gz = Math.floor(it.z / CELL);
      const key = `${gx},${gz}`;
      let c = byKey.get(key);
      if (!c) {
        c = { cx: (gx + 0.5) * CELL, cz: (gz + 0.5) * CELL, on: false, ids: [] };
        byKey.set(key, c);
        this.cells.push(c);
      }
      c.ids.push(id);
    }
    this.items.length = 0;
    this.mesh = mesh;
  }

  /** Switch cells on and off around the player. Does nothing until the player has moved a few metres. */
  update(x: number, z: number): void {
    if (!this.mesh) return;
    const gx = Math.floor(x / 8), gz = Math.floor(z / 8);
    if (gx === this.lastGx && gz === this.lastGz) return;
    this.lastGx = gx;
    this.lastGz = gz;
    const r2 = this.range * this.range;
    for (const c of this.cells) {
      const on = (c.cx - x) ** 2 + (c.cz - z) ** 2 < r2;
      if (on === c.on) continue;
      c.on = on;
      for (const id of c.ids) this.mesh.setVisibleAt(id, on);
    }
  }

  dispose(): void {
    this.mesh?.dispose();
    this.mat.dispose();
    this.cells.length = 0;
  }
}
