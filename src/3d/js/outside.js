// Свой вид из окна: фото или видео с диска стоит за стеклом на расстоянии, поэтому при ходьбе видно, что оно снаружи.
import * as THREE from './lib/three.module.js';
const DB = 'glow3d', ST = 'win', idb = f => new Promise((ok, no) => { const r = indexedDB.open(DB, 1); r.onupgradeneeded = () => r.result.createObjectStore(ST); r.onerror = () => no(r.error); r.onsuccess = () => { const t = r.result.transaction(ST, 'readwrite'), q = f(t.objectStore(ST)); t.oncomplete = () => { r.result.close(); ok(q?.result); }; t.onerror = () => no(t.error); }; });
const MAX = 4096;
export class Outside {
  constructor() { this.on = false; this.name = ''; this.mean = [0, 0, 0]; this.k = 1; this.u = { uI: { value: null }, uS: { value: new THREE.Vector2(1, 1) }, uE: { value: 1 }, uA: { value: .4 }, uD: { value: 13 } }; }
  // плоскость за рамой: прячет город, пока стоит своя картинка
  pane(w, h, hide) { this.w = w; this.h = h; this.hide = hide; const m = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: 'varying vec3 l,c;void main(){l=position;c=(inverse(modelMatrix)*vec4(cameraPosition,1.)).xyz;gl_Position=projectionMatrix*viewMatrix*modelMatrix*vec4(position,1.);}', fragmentShader: `varying vec3 l,c;uniform sampler2D uI;uniform vec2 uS;uniform float uE,uA,uD;
    void main(){vec3 d=l-c;vec2 q=l.xy+d.xy*uD/max(c.z-l.z,.4),u=q/uS+.5;vec3 k=texture2D(uI,u).rgb;gl_FragColor=vec4(k*uE*1.15,uA);}` }); const o = this.o = new THREE.Mesh(new THREE.PlaneGeometry(w, h), m); o.visible = false; return o; }
  drop() { const v = this.v; if (v) { v.pause(); v.removeAttribute('src'); v.load(); this.v = null; } if (this.url) { URL.revokeObjectURL(this.url); this.url = null; } this.u.uI.value?.dispose(); this.u.uI.value = null; }
  // f: файл с диска или сохранённый с прошлого раза; keep: запомнить
  async use(f, keep = true) {
    if (!f || !/^(image|video)\//.test(f.type)) return 'Нужна картинка или видео'; let t, W, H, src;
    if (f.type.startsWith('video')) { const v = document.createElement('video'), url = URL.createObjectURL(f); v.muted = v.loop = v.playsInline = true; v.src = url; const ok = await new Promise(r => { v.onloadeddata = () => r(1); v.onerror = () => r(0); setTimeout(() => r(v.readyState >= 2), 12000); }); if (!ok) { URL.revokeObjectURL(url); return 'Это видео не открывается. Подойдёт MP4 (H.264) или WebM'; } this.drop(); this.v = v; this.url = url; v.play().catch(() => {}); t = new THREE.VideoTexture(v); W = v.videoWidth; H = v.videoHeight; src = v; }
    else { let b; try { b = await createImageBitmap(f); } catch { return 'Эта картинка не открывается. Подойдёт JPG, PNG или WebP'; } const k = Math.min(1, MAX / Math.max(b.width, b.height)), c = document.createElement('canvas'); W = c.width = Math.max(1, Math.round(b.width * k)); H = c.height = Math.max(1, Math.round(b.height * k)); c.getContext('2d').drawImage(b, 0, 0, W, H); b.close(); this.drop(); t = new THREE.CanvasTexture(c); t.generateMipmaps = true; t.minFilter = THREE.LinearMipmapLinearFilter; t.anisotropy = 8; src = c; }
    t.colorSpace = THREE.SRGBColorSpace; t.wrapS = t.wrapT = THREE.MirroredRepeatWrapping; const s = Math.max(this.w * 1.65 / W, this.h * 1.55 / H); this.u.uS.value.set(W * s, H * s); this.u.uI.value = t; this.src = src; this.u.uA.value = this.v ? .1 : .4; this.name = f.name || 'Своя картинка'; this.tone(); this.show(true); if (keep) try { await idb(q => q.put(f, 'f')); } catch { return 'Вид стоит, но запомнить его не вышло: на диске мало места'; } return ''; }
  // средний цвет картинки: таким светом она светит в комнату
  tone() { const c = this.mc ||= Object.assign(document.createElement('canvas'), { width: 12, height: 12 }), g = this.mg ||= c.getContext('2d', { willReadFrequently: true }); try { g.drawImage(this.src, 0, 0, 12, 12); const d = g.getImageData(0, 0, 12, 12).data, m = [0, 0, 0]; for (let i = 0; i < d.length; i += 4) for (let j = 0; j < 3; j++) m[j] += (d[i + j] / 255) ** 2.2 / 144; this.to = m; if (!this.v) this.mean = m; } catch { } }
  show(on) { this.on = on && !!this.u.uI.value; this.o.visible = this.on; this.hide.visible = !this.on; if (this.v) this.on ? this.v.play().catch(() => {}) : this.v.pause(); }
  bright(k) { this.k = k; this.u.uE.value = k; }
  // видео идёт, только пока окно может быть видно
  tick(dt, near) { const v = this.v; if (!v || !this.on) return; if (near !== !v.paused) near ? v.play().catch(() => {}) : v.pause(); this.tt = (this.tt || 0) + dt; if (this.tt > .4) { this.tt = 0; this.tone(); } this.mean = this.mean.map((x, i) => x + ((this.to || this.mean)[i] - x) * Math.min(1, dt * 3)); }
  async load() { try { return await idb(q => q.get('f')); } catch { return null; } }
}
