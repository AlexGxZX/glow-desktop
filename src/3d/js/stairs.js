// Проходы на концерте и в мире альбома: светящиеся рамы, лестницы на сцену, где можно ходить.
import * as THREE from './lib/three.module.js';
import { prism, rrect, tube } from './geo.js';
import { lamp } from './mats.js';
import { edge, DK } from './venue.js';
import { SZ } from './stage.glsl.js';
import * as art from './art.js';
const { abs, min, max, sin, cos, hypot } = Math, cl = (x, a = 0, b = 1) => min(b, max(a, x));
const text = t => { const c = document.createElement('canvas'); c.width = 1024; c.height = 160; const g = c.getContext('2d'); g.fillStyle = '#000'; g.fillRect(0, 0, 1024, 160); g.fillStyle = '#fff'; g.font = '600 96px Onest, "Segoe UI", sans-serif'; g.textAlign = 'center'; g.textBaseline = 'middle'; g.letterSpacing = '6px'; g.fillText(t, 512, 84); return art.tx(c); };
export const gateShow = () => [{ to: 'room', t: 'Комната', x: -9, y: 0, z: 51.62, ry: Math.PI, w: 1.9, h: 2.15, at: .34 }, { to: 'world', t: 'Мир альбома', x: 0, y: DK, z: SZ + .25, ry: 0, w: 19, h: 9, at: .40, flat: 1 }];
export const STAIR = { x: 10.5, z0: 2.95, w: 1.7 };
// рама: тёмный металл, внутри светящаяся трубка цвета обложки, на полу отсвет
export class Rim {
  constructor(gates, root) { this.gates = gates; this.p = []; this.root = root; }
  make(root = this.root) { this.root = root; for (const g of this.gates) { if (g.flat) continue; const { w, h } = g, o = new THREE.Group(); o.position.set(g.x, g.y, g.z); o.rotation.y = g.ry; root.add(o);
    const body = new THREE.Mesh(prism(rrect(w + .34, h + .34, .10, 8), [[0, -.10], [0, .12, .03], [-.13, .14, .02], [-.15, .08, .01], [-.15, -.10]], { top: false, arc: 4 }).rotateX(Math.PI / 2), new THREE.ShaderMaterial({ vertexShader: 'varying vec3 n,p;void main(){n=normalize(mat3(modelMatrix)*normal);vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;gl_Position=projectionMatrix*viewMatrix*w;}', fragmentShader: 'varying vec3 n,p;uniform vec3 c;void main(){vec3 N=normalize(n),V=normalize(cameraPosition-p);float f=pow(1.-max(dot(N,V),0.),4.),u=N.y*.5+.5;gl_FragColor=vec4(vec3(.012,.013,.016)*(.4+u)+c*(.05+.5*f),1.);}', uniforms: { c: { value: new THREE.Vector3() } } })); body.position.y = h / 2;
    const led = lamp('#ffffff', 5), a = w / 2 + .02, b = h + .02, tb = new THREE.Mesh(tube([[-a, 0, .1], [-a, b * .5, .1], [-a, b - .10, .1], [-a + .10, b, .1], [0, b, .1], [a - .10, b, .1], [a, b - .10, .1], [a, b * .5, .1], [a, 0, .1]], .018, 220, 10, .1), led);
    const sg = lamp('#ffffff', 2); sg.map = text(g.t); sg.blending = THREE.AdditiveBlending; sg.transparent = true; sg.depthWrite = false; const s = new THREE.Mesh(new THREE.PlaneGeometry(1.5, .234), sg); s.position.set(0, h + .40, .1);
    const gl = new THREE.Mesh(new THREE.PlaneGeometry(w * 3.2, 4.4).rotateX(-Math.PI / 2), new THREE.ShaderMaterial({ transparent: true, depthWrite: false, blending: THREE.AdditiveBlending, uniforms: { c: { value: new THREE.Vector3() } }, vertexShader: 'varying vec2 v;void main(){v=uv;gl_Position=projectionMatrix*modelViewMatrix*vec4(position,1.);}', fragmentShader: `varying vec2 v;uniform vec3 c;void main(){vec2 p=vec2((v.x-.5)*${(w * 3.2).toFixed(2)},(1.-v.y)*4.4);float x=max(0.,abs(p.x)-${(w / 2).toFixed(2)}),k=exp(-x*2.2-p.y*1.1)*smoothstep(4.4,3.,p.y)*smoothstep(0.,.5,${(w * 1.6).toFixed(2)}-abs(p.x));gl_FragColor=vec4(c*k,0.);}` })); gl.position.set(0, .03, 2.25); gl.renderOrder = 3;
    o.add(body, tb, s, gl); this.p.push({ g, o, led, sg, body, gl, slope: 0 }); } return this; }
  light(acc, k, floor) { const m = max(...acc, .01), c = acc.map(v => v / m); for (const q of this.p) { q.led.userData.c.setRGB(...c.map(v => v + .06)); q.led.set(k); q.sg.userData.c.setRGB(...c.map(v => .35 + v * .65)); q.sg.set(.8); q.body.material.uniforms.c.value.set(...c); q.gl.material.uniforms.c.value.set(...c.map(v => v * .06 * k)); if (floor) { const y = floor(q.g.x, q.g.z); q.g.y = y; q.o.position.y = y; if (q.g.gate) q.g.gate.o.position.y = y + q.g.h / 2; } } }
}
// Концерт: зал, проход за барьером, лестницы, сама сцена и экран
export function stageWalk(show) {
  const on = (x, z) => abs(x) < 15 && z < edge(x) && z > -12.5, cor = (x, z) => abs(abs(x) - STAIR.x) < STAIR.w / 2 && z < STAIR.z0 + .1 && z > edge(x) - .7;
  const floor = (x, z) => cor(x, z) && !on(x, z) ? DK * cl((STAIR.z0 - z) / (STAIR.z0 - edge(STAIR.x))) : on(x, z) ? DK : 0; let W = null;
  return { floor, bind(w) { W = w; }, slow: p => p.z > 4.5 && p.z < 47 && abs(p.x) < 25 ? .72 : 1, box: [[-3.9, 3.9, 28.8, 33.3]],
    keep(p, r) { const high = p.y - 1.7 > .9 && on(p.x, p.z);
      if (cor(p.x, p.z)) { const s = p.x < 0 ? -1 : 1, a = STAIR.w / 2 - .22; p.x = cl(p.x, s * STAIR.x - a, s * STAIR.x + a); return; }
      if (high) { p.x = cl(p.x, -14.2, 14.2); p.z = cl(p.z, abs(p.x) < 11.6 ? SZ + p.x * p.x / 95 + r + .2 : -11.6, edge(p.x) - .3); if (abs(p.x) < 2.7 + r && p.z > -5.5 - r && p.z < -1.9 + r) { const q = [[2.7 + r - abs(p.x), 0], [p.z + 5.5 + r, 1], [-1.9 + r - p.z, 2]].sort((a, b) => a[0] - b[0])[0]; if (q[1] === 0) p.x = (p.x < 0 ? -1 : 1) * (2.7 + r); else p.z = q[1] === 1 ? -5.5 - r : -1.9 + r; } return; }
      if (abs(p.x) < 19.7 + r && abs(p.z - 3.1) < .45 + r) p.z = p.z > 3.1 ? 3.55 + r : 2.65 - r;
      if (abs(p.x) < 15 + r && p.z < edge(p.x) + r && p.z > -13) { const a = 15 + r - abs(p.x), b = edge(p.x) + r - p.z; if (a < b) p.x = (p.x < 0 ? -1 : 1) * (15 + r); else p.z = edge(p.x) + r; }
      p.z = max(p.z, -5); if (show.s.hall === 'arena') { const f = ((abs(p.x) / 26) ** 3.4 + (abs(p.z - 12) / 39.45) ** 3.4) ** (1 / 3.4); if (f > 1) { p.x /= f; p.z = 12 + (p.z - 12) / f; } } else { p.x = cl(p.x, -34, 34); p.z = min(p.z, 55); } } };
}
