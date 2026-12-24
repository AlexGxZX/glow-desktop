// Палитра материалов: вещи из разных материалов одного вида рисуются одной командой.
// Цвет, шероховатость, металл и прочее лежат строкой в маленькой таблице, номер строки приходит с вершиной.
// Таблица каждый кадр сверяется с самими материалами, поэтому смена стиля и живые цвета работают как раньше.
import * as THREE from './lib/three.module.js';
const W = 6, N = 512, D = new Float32Array(W * N * 4), T = new THREE.DataTexture(D, W, N, THREE.RGBAFormat, THREE.FloatType), uPal = { value: T }, rows = new Map(), list = [], fam = new Map(); T.needsUpdate = true;
const ROW = new Float32Array(W * 4);
const fill = m => { const R = ROW, c = m.color; if (m.isMeshBasicMaterial) { R.fill(0); R[0] = c.r; R[1] = c.g; R[2] = c.b; R[19] = m.opacity; return; } const e = m.emissive, k = m.emissiveIntensity, s = m.sheenColor, q = m.sheen, p = m.specularColor; R[0] = c.r; R[1] = c.g; R[2] = c.b; R[3] = m.roughness; R[4] = e.r * k; R[5] = e.g * k; R[6] = e.b * k; R[7] = m.metalness; R[8] = m.clearcoat; R[9] = m.clearcoatRoughness; R[10] = m.ior; R[11] = m.specularIntensity; R[12] = s.r * q; R[13] = s.g * q; R[14] = s.b * q; R[15] = m.sheenRoughness; R[16] = p.r; R[17] = p.g; R[18] = p.b; R[19] = m.opacity; R[20] = m.userData.fl ? m.userData.fl.value : 0; };
const kind = m => [m.type, m.isMeshBasicMaterial ? '' : m.customProgramCacheKey(), Object.keys(m.defines || {}).sort(), m.combine, m.side, m.shadowSide, m.toneMapped, m.dithering, m.flatShading, m.vertexColors, m.depthTest, m.depthWrite, m.colorWrite, m.polygonOffset, m.polygonOffsetFactor, m.polygonOffsetUnits, m.blending, m.transparent, m.premultipliedAlpha, m.forceSinglePass, m.fog, m.clearcoat > 0, m.sheen > 0, m.alphaTest > 0, m.visible].join();
/** Подходит ли материал: свой у него только набор чисел, без картинок и особых входов. */
export const fits = m => m.isMeshBasicMaterial ? !Object.hasOwn(m, 'onBeforeCompile') && !m.map && !m.envMap && !m.alphaMap && !m.aoMap && !m.lightMap && !m.specularMap && !m.wireframe && !m.clippingPlanes : m.isMeshPhysicalMaterial && m.userData.own === false && !m.map && !m.envMap && !m.transmission && !m.iridescence && !m.anisotropy && !m.dispersion && !m.normalMap && !m.bumpMap && !m.roughnessMap && !m.metalnessMap && !m.emissiveMap && !m.aoMap && !m.alphaMap && !m.wireframe && !m.clippingPlanes;
export const family = m => fits(m) ? 'п' + kind(m) : m.uuid;
export function row(m) { let r = rows.get(m); if (r === undefined) { r = list.length; if (r >= N) return -1; rows.set(m, r); list.push({ m, k: kind(m), bad: 0 }); fill(m); D.set(ROW, r * W * 4); T.needsUpdate = true; } return r; }
const NUM = /uniform (vec3|float) (diffuse|emissive|roughness|metalness|opacity|ior|specularIntensity|specularColor|clearcoat|clearcoatRoughness|sheenColor|sheenRoughness|uFl);/g, cell = x => `texelFetch(uPal, ivec2(${x}, int(vM_ + .5)), 0)`;
const BASIC = ` diffuse = ${cell(0)}.rgb; opacity = ${cell(4)}.a;`, FULL = `
  { vec4 a_ = ${cell(0)}, b_ = ${cell(4)}; diffuse = a_.rgb; roughness = a_.a; opacity = b_.a; a_ = ${cell(1)}; emissive = a_.rgb; metalness = a_.a; uFl = ${cell(5)}.x; a_ = ${cell(2)};
  #ifdef IOR
    ior = a_.z;
  #endif
  #ifdef USE_SPECULAR
    specularIntensity = a_.w; specularColor = b_.rgb;
  #endif
  #ifdef USE_CLEARCOAT
    clearcoat = a_.x; clearcoatRoughness = a_.y;
  #endif
  #ifdef USE_SHEEN
    a_ = ${cell(3)}; sheenColor = a_.rgb; sheenRoughness = a_.a;
  #endif
  }`;
/** Общий материал семьи. */
export function shared(m) { const k = kind(m); let p = fam.get(k); if (p) return p; p = new m.constructor(); p.copy(m); p.userData = m.userData; p.defines = { ...m.defines }; p.customProgramCacheKey = () => m.customProgramCacheKey() + 'палитра';
  p.onBeforeCompile = (s, r) => { if (!m.isMeshBasicMaterial) m.onBeforeCompile(s, r); s.uniforms.uPal = uPal; s.vertexShader = s.vertexShader.replace('void main() {', 'attribute float aM; flat varying float vM_;\nvoid main() { vM_ = aM;');
    s.fragmentShader = s.fragmentShader.replace(NUM, '$1 $2;').replace('void main() {', `flat varying float vM_; uniform highp sampler2D uPal;\nvoid main() {${m.isMeshBasicMaterial ? BASIC : FULL}`); };
  fam.set(k, p); return p; }
/** Раз в кадр: что поменялось у материалов, переписывается в таблицу. Возвращает материалы, которые стали другими по виду. */
let turn = 0; export function sync() { let ch = false, bad = null; turn++; for (let r = 0; r < list.length; r++) { const q = list[r]; if (q.bad) continue; fill(q.m); const o = r * W * 4; for (let i = 0; i < W * 4; i++) if (D[o + i] !== ROW[i]) { D[o + i] = ROW[i]; ch = true; } if ((r + turn) % 16 === 0 && kind(q.m) !== q.k) { q.bad = 1; (bad ||= new Set()).add(q.m); } } if (ch) T.needsUpdate = true; return bad; }
export const stat = () => ({ rows: list.length, fam: fam.size });
