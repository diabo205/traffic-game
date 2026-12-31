import * as THREE from 'three';
import { reflectionsOnly } from './pbr';

/**
 * Lambert materials for instanced box buildings:
 * - `makeFacadeMaterial`: legacy world-space 4-bay atlas (used by Route Mode Lyari & towers)
 * - `makeCityFacadeMaterial`: building-local 8-archetype atlas with RGB tint/glass mask,
 *   corner piers, clean parapet crown, 1-step parallax interior mapping, Fresnel sky reflection,
 *   and procedural vertical AO / street grime.
 */
export const GROUND_FLOOR_H = 4;
export const STOREY_H = 3.1;
const BAY_W = 3.4;

export type FacadeTimeOfDay = 'noon' | 'sunset' | 'night' | 'monsoon';

const SKY_REFLECT_HEX: Record<FacadeTimeOfDay, string> = {
  noon: '#b4d6ed',
  sunset: '#f2a169',
  night: '#1b2b4d',
  monsoon: '#5b7288',
};

export function setFacadeNight(mat: THREE.Material | null | undefined, amount: number): void {
  const u = mat?.userData?.nightUniform as { value: number } | undefined;
  if (u) u.value = amount;
}

export function setFacadeTimeOfDay(mat: THREE.Material | null | undefined, tod: FacadeTimeOfDay): void {
  const night = tod === 'night' ? 0.95 : tod === 'monsoon' ? 0.68 : tod === 'sunset' ? 0.35 : 0;
  setFacadeNight(mat, night);
  const sky = mat?.userData?.skyReflectUniform as { value: THREE.Color } | undefined;
  if (sky) sky.value.set(SKY_REFLECT_HEX[tod]);
}

/**
 * Building-local multi-archetype city facade material (0 extra draw calls).
 * Expects instanced attributes on the geometry:
 *   - `aBldgGeom`  (vec4): (widthX, totalH, depthZ, storeysH)
 *   - `aBldgStyle` (vec4): (archetypeIdx 0..7, seed 0..100, bayWidth m, uniformUpper 0|1)
 *   - `aBldgTrim`  (vec3): linear RGB secondary trim/cornice color
 * With `surface` (see `facadeSurfaceAtlas`) the walls become physically based:
 * relief on plaster and frames, and glass that reflects the sky map.
 */
export function makeCityFacadeMaterial(
  albedo: THREE.Texture,
  mask: THREE.Texture,
  key = 'cityFacadeV2',
  surface: THREE.Texture | null = null,
): THREE.MeshLambertMaterial | THREE.MeshStandardMaterial {
  const mat = surface
    ? new THREE.MeshStandardMaterial({ map: albedo, roughness: 1, metalness: 0 })
    : new THREE.MeshLambertMaterial({ map: albedo });
  const nightUniform = { value: 0 };
  const maskUniform = { value: mask };
  const skyReflectUniform = { value: new THREE.Color(SKY_REFLECT_HEX.noon) };
  mat.userData.nightUniform = nightUniform;
  mat.userData.skyReflectUniform = skyReflectUniform;

  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightUniform;
    shader.uniforms.uMaskMap = maskUniform;
    shader.uniforms.uSkyReflect = skyReflectUniform;
    if (surface) shader.uniforms.uSurfaceMap = { value: surface };

    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        attribute vec4 aBldgGeom;
        attribute vec4 aBldgStyle;
        attribute vec3 aBldgTrim;
        flat varying vec4 vGeom;
        flat varying vec4 vStyle;
        flat varying vec3 vTrimCol;
        varying vec4 vFaceCoord;
        varying vec3 vViewTS;
        varying vec2 vRoofXZ;
        flat varying vec3 vWallT;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          float sx = max(aBldgGeom.x, 0.5);
          float totalH = max(aBldgGeom.y, 1.0);
          float sz = max(aBldgGeom.z, 0.5);
          float isRoof = objectNormal.y > 0.5 ? 1.0 : 0.0;
          float isSideX = abs(objectNormal.x) > 0.5 ? 1.0 : 0.0;
          float faceW = mix(sx, sz, isSideX);
          vec3 localT = abs(objectNormal.y) > 0.5
            ? vec3(1.0, 0.0, 0.0)
            : (isSideX > 0.5 ? vec3(0.0, 0.0, -sign(objectNormal.x)) : vec3(sign(objectNormal.z), 0.0, 0.0));
          float localU = (dot(transformed, localT) + 0.5) * faceW;
          float localY = transformed.y * totalH;

          vGeom = aBldgGeom;
          vStyle = aBldgStyle;
          vTrimCol = aBldgTrim;
          vFaceCoord = vec4(localU, localY, faceW, isRoof);
          vRoofXZ = vec2(transformed.x * sx, transformed.z * sz);

          vec4 cfWorld = vec4(transformed, 1.0);
          mat3 cfInstMat3 = mat3(1.0);
          #ifdef USE_INSTANCING
            cfWorld = instanceMatrix * cfWorld;
            cfInstMat3 = mat3(instanceMatrix);
          #endif
          cfWorld = modelMatrix * cfWorld;
          mat3 cfRot = mat3(modelMatrix) * cfInstMat3;
          vec3 wn = normalize(cfRot * objectNormal);
          vec3 wt = normalize(cfRot * localT);
          vec3 wb = normalize(cfRot * vec3(0.0, 1.0, 0.0));
          vWallT = wt;
          vec3 cfRay = cfWorld.xyz - cameraPosition;
          vViewTS = vec3(dot(cfRay, wt), dot(cfRay, wb), dot(cfRay, wn));
        }`,
      );

    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNight;
        uniform sampler2D uMaskMap;
        uniform vec3 uSkyReflect;
        flat varying vec4 vGeom;
        flat varying vec4 vStyle;
        flat varying vec3 vTrimCol;
        varying vec4 vFaceCoord;
        varying vec3 vViewTS;
        varying vec2 vRoofXZ;
        flat varying vec3 vWallT;
        ${surface ? 'uniform sampler2D uSurfaceMap;' : ''}
        float cfHash(float n) { return fract(sin(n) * 43758.5453123); }`,
      )
      .replace(
        '#include <map_fragment>',
        `vec3 cfSurf = vec3(0.5, 0.5, 0.9);
        {
          #if defined( USE_COLOR ) || defined( USE_COLOR_ALPHA )
            vec3 wallCol = vColor.rgb;
          #else
            vec3 wallCol = vec3(1.0);
          #endif

          float localU = vFaceCoord.x;
          float localY = vFaceCoord.y;
          float faceW = vFaceCoord.z;
          float isRoof = vFaceCoord.w;
          float totalH = max(vGeom.y, 1.0);
          float storeysH = min(vGeom.w, totalH);
          float archRow = floor(vStyle.x + 0.5);
          float bSeed = vStyle.y;
          float bayPref = max(vStyle.z, 2.2);
          float uniformUpper = vStyle.w;

          float pierW = min(0.62, faceW * 0.08);
          float innerW = max(0.5, faceW - 2.0 * pierW);
          float bayCount = max(1.0, floor(innerW / bayPref + 0.5));
          float actualBayW = innerW / bayCount;
          float bayF = (localU - pierW) / actualBayW;
          float bayIdx = floor(clamp(bayF, 0.0, bayCount - 0.001));
          float u = clamp(bayF - bayIdx, 0.0, 1.0);

          float row = localY < ${GROUND_FLOOR_H.toFixed(1)} ? -1.0 : floor((localY - ${GROUND_FLOOR_H.toFixed(1)}) / ${STOREY_H.toFixed(2)});
          float localV = row < 0.0
            ? clamp(localY / ${GROUND_FLOOR_H.toFixed(1)}, 0.0, 1.0)
            : clamp(fract((localY - ${GROUND_FLOOR_H.toFixed(1)}) / ${STOREY_H.toFixed(2)}), 0.0, 1.0);

          float colIdx;
          if (row < 0.0) {
            colIdx = 4.0 + min(3.0, floor(cfHash(bayIdx * 3.17 + bSeed * 1.91 + 0.4) * 4.0));
          } else if (uniformUpper > 0.5) {
            colIdx = min(3.0, floor(cfHash(bSeed * 2.31 + 1.7) * 4.0));
          } else {
            colIdx = min(3.0, floor(cfHash(bayIdx * 1.73 + row * 7.19 + bSeed * 1.37) * 4.0));
          }

          float cu = mix(0.006, 0.994, u);
          float cv = mix(0.006, 0.994, localV);
          vec2 cellUv = vec2((colIdx + cu) * 0.125, 1.0 - (archRow + 1.0 - cv) * 0.125);
          vec2 cont = vec2(
            (localU - pierW) / (actualBayW * 8.0),
            (row < 0.0 ? localY / ${GROUND_FLOOR_H.toFixed(1)} : (localY - ${GROUND_FLOOR_H.toFixed(1)}) / ${STOREY_H.toFixed(2)}) * 0.125
          );
          vec4 texel = textureGrad(map, cellUv, dFdx(cont), dFdy(cont));
          vec4 msk = textureGrad(uMaskMap, cellUv, dFdx(cont), dFdy(cont));

          if (isRoof > 0.5) {
            float edgeDist = min(vGeom.x * 0.5 - abs(vRoofXZ.x), vGeom.z * 0.5 - abs(vRoofXZ.y));
            float coarse = cfHash(floor(vRoofXZ.x * 0.75) * 19.3 + floor(vRoofXZ.y * 0.75) * 37.1);
            float fine = cfHash(floor(vRoofXZ.x * 2.8) * 11.7 + floor(vRoofXZ.y * 2.8) * 23.9);
            vec3 roofCol = vec3(0.58, 0.56, 0.52) * (0.90 + 0.14 * coarse + 0.06 * fine);
            float rimAo = mix(0.70, 1.0, smoothstep(0.0, 1.35, edgeDist));
            roofCol *= rimAo;
            roofCol = mix(mix(wallCol * 0.85, vTrimCol, 0.45), roofCol, smoothstep(0.16, 0.28, edgeDist));
            texel = vec4(roofCol, 1.0);
          } else if (localY >= storeysH) {
            float crownY = localY - storeysH;
            vec3 crownCol = wallCol * 0.92;
            if (crownY < 0.13) {
              crownCol = wallCol * 0.66;
            } else if (crownY < 0.32) {
              crownCol = vTrimCol * 0.96;
            } else if (totalH - localY < 0.12) {
              crownCol = mix(wallCol, vTrimCol, 0.5) * 1.04;
            }
            float grain = 0.96 + 0.08 * cfHash(floor(localU * 3.0) * 7.1 + floor(localY * 3.0) * 13.7 + bSeed);
            texel = vec4(crownCol * grain, 1.0);
          } else if (localU < pierW || localU > faceW - pierW) {
            float edge = min(localU, faceW - localU);
            float cornerShade = mix(0.76, 0.96, smoothstep(0.0, 0.16, edge));
            float quoin = (archRow < 0.5 || (archRow > 5.5 && archRow < 6.5))
              ? mix(0.92, 1.04, step(0.5, fract(localY / 0.62)))
              : 1.0;
            vec3 pierCol = mix(wallCol, vTrimCol, archRow > 5.5 && archRow < 6.5 ? 0.35 : 0.12);
            texel = vec4(pierCol * cornerShade * quoin, 1.0);
          } else {
            vec3 tint = mix(vec3(1.0), wallCol, msk.r);
            tint = mix(tint, vTrimCol, msk.g);
            texel.rgb *= tint;
            ${surface ? 'cfSurf = textureGrad(uSurfaceMap, cellUv, dFdx(cont), dFdy(cont)).rgb;' : ''}

            if (msk.b > 0.12) {
              vec3 vDir = normalize(vViewTS);
              float dz = min(vDir.z, -0.02);
              float roomDepth = row < 0.0 ? 0.85 : 0.65;
              float tBack = -roomDepth / dz;
              float tX = ((vDir.x >= 0.0 ? 1.0 : 0.0) - u) / (abs(vDir.x) > 1e-4 ? vDir.x : 1e-4);
              float tY = ((vDir.y >= 0.0 ? 1.0 : 0.0) - localV) / (abs(vDir.y) > 1e-4 ? vDir.y : 1e-4);
              float tHit = min(tBack, min(max(tX, 0.0), max(tY, 0.0)));
              vec3 hit = vec3(u, localV, 0.0) + vDir * tHit;

              float roomHash = cfHash(bayIdx * 5.13 + row * 13.7 + bSeed * 2.11);
              vec3 roomTone = mix(vec3(0.28, 0.26, 0.24), vec3(0.36, 0.32, 0.27), fract(roomHash * 3.7));
              if (hit.y > 0.985) roomTone *= 1.18;
              else if (hit.y < 0.015) roomTone *= 0.45;
              else if (tHit < tBack - 0.005) roomTone *= 0.76;

              float hasCurtain = step(0.52, fract(roomHash * 11.3));
              float curtainBand = step(0.35, abs(u - 0.5)) * hasCurtain;
              roomTone = mix(roomTone, vec3(0.42, 0.38, 0.33), curtainBand * 0.55);

              texel.rgb = mix(texel.rgb, texel.rgb * 0.62 + roomTone * 0.42, msk.b * 0.72);

              float isGlassTower = step(2.5, archRow) * step(archRow, 3.5);
              float fresnel = mix(0.16, 0.62, pow(clamp(1.0 - abs(vDir.z), 0.0, 1.0), 2.5));
              texel.rgb = mix(texel.rgb, uSkyReflect, fresnel * msk.b * mix(0.40, 0.76, isGlassTower)${surface ? ' * 0.55' : ''});

              if (uNight > 0.001) {
                float litProb = row < 0.0 ? 0.72 : 0.42;
                float litOn = step(1.0 - litProb, roomHash);
                vec3 warmCol = mix(vec3(1.0, 0.72, 0.34), vec3(0.78, 0.90, 1.0), step(0.68, fract(roomHash * 7.3)));
                float depthLit = mix(0.50, 1.22, smoothstep(-roomDepth, 0.0, hit.z) * 0.35 + smoothstep(0.08, 0.95, hit.y) * 0.65);
                float str = msk.b * litOn * uNight * (row < 0.0 ? 1.0 : 0.84);
                if (row < 0.0) {
                  vec3 emMod = mix(vec3(0.32), texel.rgb * 1.85, 0.68);
                  totalEmissiveRadiance += warmCol * emMod * str * depthLit;
                } else {
                  float winMod = mix(0.68, 1.16, clamp(dot(roomTone, vec3(0.33)) * 2.4, 0.0, 1.0)) * (1.0 - curtainBand * 0.42);
                  totalEmissiveRadiance += warmCol * winMod * str * depthLit;
                }
                texel.rgb = mix(texel.rgb, warmCol * 0.85, clamp(str * 0.30, 0.0, 0.36));
              }
            }

            // Subtle under-ledge shadow near top of each storey
            texel.rgb *= mix(1.0, 0.84, smoothstep(0.92, 1.0, localV));
          }

          if (isRoof < 0.5) {
            float vAo = mix(0.70, 1.02, smoothstep(0.0, 4.0, localY));
            float grime = (1.0 - smoothstep(0.0, 1.75, localY)) * 0.22;
            texel.rgb *= vAo;
            texel.rgb = mix(texel.rgb, texel.rgb * vec3(0.80, 0.75, 0.66), grime);
          }

          diffuseColor *= texel;
        }`,
      )
      .replace(
        '#include <color_fragment>',
        '/* vColor applied selectively via wall mask in map_fragment */',
      );
    if (surface) {
      shader.fragmentShader = reflectionsOnly(shader.fragmentShader)
        .replace('#include <roughnessmap_fragment>', 'float roughnessFactor = roughness * cfSurf.b;')
        .replace(
          '#include <normal_fragment_maps>',
          `{
            vec2 cfSlope = cfSurf.xy * 2.0 - 1.0;
            vec3 cfT = normalize((viewMatrix * vec4(vWallT, 0.0)).xyz);
            vec3 cfB = cross(normal, cfT);
            normal = normalize(cfT * cfSlope.x + cfB * cfSlope.y + normal * sqrt(max(0.05, 1.0 - dot(cfSlope, cfSlope))));
          }`,
        );
    }
  };
  mat.customProgramCacheKey = () => (surface ? `${key}:pbr` : key);
  return mat;
}

/**
 * @param key unique program cache key per atlas
 * @param perBuilding one bay variant for the whole building (curtain-wall
 *   towers) instead of a random variant per bay (patchwork old blocks)
 */
export function makeFacadeMaterial(atlas: THREE.Texture, key = 'saddarFacade', perBuilding = false): THREE.MeshLambertMaterial {
  const mat = new THREE.MeshLambertMaterial({ map: atlas });
  const nightUniform = { value: 0 };
  mat.userData.nightUniform = nightUniform;
  mat.onBeforeCompile = (shader) => {
    shader.uniforms.uNight = nightUniform;
    shader.vertexShader = shader.vertexShader
      .replace(
        '#include <common>',
        `#include <common>
        varying vec3 vFacade;
        flat varying float vSeed;`,
      )
      .replace(
        '#include <begin_vertex>',
        `#include <begin_vertex>
        {
          vec4 fw = vec4(transformed, 1.0);
          mat3 nm = mat3(modelMatrix);
          #ifdef USE_INSTANCING
            fw = instanceMatrix * fw;
            nm = nm * mat3(instanceMatrix);
          #endif
          fw = modelMatrix * fw;
          vec3 fn = normalize(nm * objectNormal);
          vec2 horiz = vec2(-fn.z, fn.x);
          float hLen = length(horiz);
          float along = hLen > 1e-4 ? dot(fw.xz, horiz / hLen) : 0.0;
          vFacade = vec3(along, fw.y, fn.y > 0.5 ? 1.0 : 0.0);
          #ifdef USE_INSTANCING
            vSeed = float(gl_InstanceID);
          #else
            vSeed = 0.0;
          #endif
        }`,
      );
    shader.fragmentShader = shader.fragmentShader
      .replace(
        '#include <common>',
        `#include <common>
        uniform float uNight;
        varying vec3 vFacade;
        flat varying float vSeed;
        float fHash(float n) { return fract(sin(n) * 43758.5453123); }`,
      )
      .replace(
        '#include <map_fragment>',
        `{
          vec4 texel;
          if (vFacade.z > 0.5) {
            texel = vec4(0.72, 0.70, 0.66, 1.0);
          } else {
            float bay = floor(vFacade.x / ${BAY_W.toFixed(2)});
            float u = fract(vFacade.x / ${BAY_W.toFixed(2)});
            float row = vFacade.y < ${GROUND_FLOOR_H.toFixed(1)} ? -1.0 : floor((vFacade.y - ${GROUND_FLOOR_H.toFixed(1)}) / ${STOREY_H.toFixed(2)});
            float variant = floor(fHash(${perBuilding ? 'vSeed * 0.731 + 3.1' : 'dot(vec3(bay, row, vSeed), vec3(1.37, 7.11, 0.731))'}) * 4.0);
            vec2 uv;
            float localV;
            if (row < 0.0) {
              localV = vFacade.y / ${GROUND_FLOOR_H.toFixed(1)};
              uv = vec2((variant + u) * 0.25, localV * 0.5);
            } else {
              localV = fract((vFacade.y - ${GROUND_FLOOR_H.toFixed(1)}) / ${STOREY_H.toFixed(2)});
              uv = vec2((variant + u) * 0.25, 0.5 + localV * 0.5);
            }
            // Explicit gradients from the continuous coordinate: lets mipmaps
            // work across the fract() seams between bays/storeys.
            vec2 cont = vec2(vFacade.x / ${BAY_W.toFixed(2)} * 0.25, vFacade.y / ${STOREY_H.toFixed(2)} * 0.5);
            texel = textureGrad(map, uv, dFdx(cont), dFdy(cont));
            if (uNight > 0.001) {
              float luma = dot(texel.rgb, vec3(0.299, 0.587, 0.114));
              float roomHash = fHash(dot(vec3(bay, row, vSeed), vec3(5.13, 13.7, 1.91)));
              float glowMask = 0.0;
              float litOn = 0.0;
              if (row < 0.0) {
                glowMask = step(0.10, u) * step(u, 0.90) * step(0.06, localV) * step(localV, 0.72) * smoothstep(${perBuilding ? '0.66, 0.34' : '0.44, 0.18'}, luma);
                litOn = step(0.32, roomHash);
              } else {
                glowMask = ${perBuilding
                  ? 'step(0.08, u) * step(u, 0.92) * step(0.18, localV) * step(localV, 0.86) * smoothstep(0.66, 0.34, luma);'
                  : 'step(0.18, u) * step(u, 0.82) * step(0.18, localV) * step(localV, 0.80) * smoothstep(0.40, 0.20, luma);'}
                litOn = step(0.54, roomHash);
              }
              vec3 warmCol = mix(vec3(1.0, 0.78, 0.42), vec3(0.84, 0.93, 1.0), step(0.72, fract(roomHash * 7.3)));
              float str = glowMask * litOn * uNight;
              totalEmissiveRadiance += warmCol * str * (row < 0.0 ? 0.95 : 0.80);
              texel.rgb = mix(texel.rgb, warmCol, clamp(str * 0.55, 0.0, 0.55));
            }
          }
          diffuseColor *= texel;
        }`,
      );
  };
  // Distinct program cache key so other Lambert materials aren't affected.
  mat.customProgramCacheKey = () => key;
  return mat;
}
