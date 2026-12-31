import * as THREE from 'three';

/**
 * Physically based surfaces for the high tier. Normal and roughness maps are
 * derived at load time from the existing procedural albedo canvases, so relief
 * lines up with the painted cracks, joints and window frames and nothing is
 * downloaded. Low-spec devices keep the cheaper Lambert/Phong materials.
 */
export interface SurfaceMaps {
  normal: THREE.CanvasTexture;
  roughness: THREE.CanvasTexture;
}

function readPixels(tex: THREE.Texture, size: number): Uint8ClampedArray {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d', { willReadFrequently: true });
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.drawImage(tex.image as CanvasImageSource, 0, 0, size, size);
  return ctx.getImageData(0, 0, size, size).data;
}

function toTexture(px: Uint8ClampedArray<ArrayBuffer>, size: number, like: THREE.Texture): THREE.CanvasTexture {
  const c = document.createElement('canvas');
  c.width = c.height = size;
  const ctx = c.getContext('2d');
  if (!ctx) throw new Error('2D canvas unavailable');
  ctx.putImageData(new ImageData(px, size, size), 0, 0);
  const t = new THREE.CanvasTexture(c);
  t.colorSpace = THREE.NoColorSpace;
  t.wrapS = like.wrapS;
  t.wrapT = like.wrapT;
  t.anisotropy = like.anisotropy;
  return t;
}

/** Brightness 0..1 per pixel: painted cracks and joints are dark, so they read as low. */
function heights(px: Uint8ClampedArray): Float32Array {
  const h = new Float32Array(px.length / 4);
  for (let i = 0; i < h.length; i++) h[i] = (px[i * 4] * 0.299 + px[i * 4 + 1] * 0.587 + px[i * 4 + 2] * 0.114) / 255;
  return h;
}

/**
 * Tangent-space slopes from a height field into R and G of `out`. Neighbours wrap
 * inside each `cell`-sized tile, so repeats stay seamless and atlas tiles never bleed.
 */
function writeNormals(h: Float32Array, size: number, cell: number, strength: number, out: Uint8ClampedArray): void {
  const wrap = (i: number, d: number) => {
    const base = i - (i % cell);
    return base + ((i - base + d + cell) % cell);
  };
  for (let y = 0; y < size; y++) {
    const up = wrap(y, -1) * size, dn = wrap(y, 1) * size;
    for (let x = 0; x < size; x++) {
      const i = y * size + x;
      const dx = (h[y * size + wrap(x, -1)] - h[y * size + wrap(x, 1)]) * strength;
      // Canvas rows run down while V runs up.
      const dy = (h[dn + x] - h[up + x]) * strength;
      const inv = 1 / Math.sqrt(dx * dx + dy * dy + 1);
      out[i * 4] = (dx * inv * 0.5 + 0.5) * 255;
      out[i * 4 + 1] = (dy * inv * 0.5 + 0.5) * 255;
      out[i * 4 + 2] = (inv * 0.5 + 0.5) * 255;
      out[i * 4 + 3] = 255;
    }
  }
}

const surfaceCache = new WeakMap<THREE.Texture, SurfaceMaps>();

/** Maps for a tiling ground texture. Bright (worn, polished) spots come out slightly smoother. */
export function surfaceMaps(albedo: THREE.Texture, strength: number): SurfaceMaps {
  const hit = surfaceCache.get(albedo);
  if (hit) return hit;
  const size = (albedo.image as HTMLCanvasElement).width;
  const h = heights(readPixels(albedo, size));
  let mean = 0;
  for (const v of h) mean += v / h.length;
  const n = new Uint8ClampedArray(size * size * 4);
  writeNormals(h, size, size, strength, n);
  const r = new Uint8ClampedArray(size * size * 4);
  for (let i = 0; i < h.length; i++) {
    r[i * 4 + 1] = 255 * Math.min(1, Math.max(0.6, 0.9 - (h[i] - mean) * 0.9));
    r[i * 4 + 3] = 255;
  }
  const maps = { normal: toTexture(n, size, albedo), roughness: toTexture(r, size, albedo) };
  surfaceCache.set(albedo, maps);
  return maps;
}

const facadeCache = new WeakMap<THREE.Texture, THREE.CanvasTexture>();

/** One atlas for the building shader: normal slopes in RG, roughness in B (glass smooth, plaster rough). */
export function facadeSurfaceAtlas(albedo: THREE.Texture, mask: THREE.Texture, cols: number): THREE.CanvasTexture {
  const hit = facadeCache.get(albedo);
  if (hit) return hit;
  const size = 1024;
  const h = heights(readPixels(albedo, size));
  const m = readPixels(mask, size);
  const out = new Uint8ClampedArray(size * size * 4);
  // Panes are flat and set back; otherwise painted shelves behind glass would emboss it.
  for (let i = 0; i < h.length; i++) h[i] = THREE.MathUtils.lerp(h[i], 0.15, m[i * 4 + 2] / 255);
  writeNormals(h, size, size / cols, 4.5, out);
  for (let i = 0; i < h.length; i++) out[i * 4 + 2] = 255 * THREE.MathUtils.lerp(0.9, 0.12, m[i * 4 + 2] / 255);
  const t = toTexture(out, size, albedo);
  facadeCache.set(albedo, t);
  return t;
}

/**
 * The hemisphere light already supplies tuned ambient colour, so take only
 * reflections from the sky map; adding its diffuse part would wash the city out.
 */
export function reflectionsOnly(fragmentShader: string): string {
  return fragmentShader.replace(
    '#include <lights_fragment_maps>',
    `#include <lights_fragment_maps>
    #if defined( USE_ENVMAP ) && defined( RE_IndirectSpecular )
      iblIrradiance = vec3(0.0);
    #endif`,
  );
}

/** Standard material with maps derived from its albedo. */
export function pbrSurface(params: THREE.MeshStandardMaterialParameters & { map: THREE.Texture }, strength: number): THREE.MeshStandardMaterial {
  const maps = surfaceMaps(params.map, strength);
  const mat = new THREE.MeshStandardMaterial({ metalness: 0, roughness: 1, normalMap: maps.normal, roughnessMap: maps.roughness, ...params });
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = reflectionsOnly(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => 'pbrSurface';
  return mat;
}

/** Per-vertex [roughness, metalness], so merged vehicle parts keep glass, chrome and rubber apart. */
export const SURF_ATTR = 'aSurf';
export type Surf = readonly [roughness: number, metalness: number];
/** Cloth, skin, crates: anything built in code without its own values. */
const MATTE: Surf = [0.85, 0];

export function setSurf(mat: THREE.Material, surf: Surf): void {
  mat.userData.surf = surf;
}

export function getSurf(mat: THREE.Material): Surf {
  return (mat.userData.surf as Surf | undefined) ?? MATTE;
}

export function addSurfAttribute(g: THREE.BufferGeometry, surf: Surf): void {
  const n = g.getAttribute('position').count;
  const a = new Float32Array(n * 2);
  for (let i = 0; i < n; i++) {
    a[i * 2] = surf[0];
    a[i * 2 + 1] = surf[1];
  }
  g.setAttribute(SURF_ATTR, new THREE.BufferAttribute(a, 2));
}

/** Vertex-coloured standard material that reads `SURF_ATTR`. */
export function pbrVertexMaterial(): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial({ color: '#ffffff', vertexColors: true, flatShading: true });
  mat.onBeforeCompile = (shader) => {
    shader.vertexShader = shader.vertexShader
      .replace('#include <common>', `#include <common>\nattribute vec2 ${SURF_ATTR};\nvarying vec2 vSurf;`)
      .replace('#include <begin_vertex>', `#include <begin_vertex>\nvSurf = ${SURF_ATTR};`);
    shader.fragmentShader = reflectionsOnly(shader.fragmentShader)
      .replace('#include <common>', '#include <common>\nvarying vec2 vSurf;')
      .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = vSurf.x;')
      .replace('#include <metalnessmap_fragment>', 'float metalnessFactor = vSurf.y;');
  };
  mat.customProgramCacheKey = () => 'pbrVertex';
  return mat;
}

/** Standard material that takes sky reflections but leaves ambient light to the hemisphere light. */
export function pbrPlain(params: THREE.MeshStandardMaterialParameters): THREE.MeshStandardMaterial {
  const mat = new THREE.MeshStandardMaterial(params);
  mat.onBeforeCompile = (shader) => {
    shader.fragmentShader = reflectionsOnly(shader.fragmentShader);
  };
  mat.customProgramCacheKey = () => 'pbrPlain';
  return mat;
}

export function setReflection(mat: THREE.Material, tex: THREE.Texture): void {
  if (!(mat instanceof THREE.MeshStandardMaterial) || mat.envMap === tex) return;
  if (!mat.envMap) mat.needsUpdate = true;
  mat.envMap = tex;
}
