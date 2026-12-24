import { TAU, sin, cos, min, max, floor, round, PI, atan2, pow, clamp, lerp, sm, mod, eio, rng, hash, strHash, fmt, mm, rgb, mix, tone, PX, cv, put, rr, circ, line, lg, rg, at, shadow, fitFont, block, clip, T, icon, playIc } from './kit.js';
import { t as say } from '../i18n.js';
import { LOCALE } from '../util.js';
import { VV } from './tv.js';
import { TVS } from './tvsound.js';

/* 35 — VHS. Комната, телевизор, магнитофон и кассеты посчитаны в Blender двумя проходами: свет лампы и свет самого экрана.
   Второй проход красится цветом обложки. Картинку с ленты портит и выводит на люминофор шейдер (без WebGL2 — просто картинка). */
const VH = {};
const vhLoad = () =>
  (VH.p ??= Promise.all(
    ['base', 'glow', 'spec', 'tape'].map(async (n) => {
      const i = new Image();
      i.src = 'img/vh_' + n + '.webp';
      await i.decode();
      VH[n] = i;
    }),
  ));
const VH_FS = `#version 300 es
precision highp float;uniform sampler2D T;uniform vec2 R;uniform float t,sw,hit,on,dir,bad,F,near;in vec2 v;out vec4 o;
float h(vec2 p){p=fract(p*vec2(123.34,456.21));p+=dot(p,p+45.32);return fract(p.x*p.y);}
float n(float x,float s){float i=floor(x),f=fract(x);return mix(h(vec2(i,s)),h(vec2(i+1.,s)),f*f*(3.-2.*f));}
const mat3 Y=mat3(.299,.596,.211,.587,-.274,-.523,.114,-.322,.312),I=mat3(1.,1.,1.,.956,-.272,-1.106,.621,-.647,1.703);
void main(){
 vec2 q=v*2.-1.,p=q*(1.+vec2(.030,.040)*(q.yx*q.yx));vec2 u=p*.5+.5;
 float ln=floor(u.y*420.),y=u.y,dx=0.;
 dx+=(h(vec2(ln,F))-.5)*(.0016+hit*.003)+(n(y*9.+t*1.3,1.)-.5)*.0035;
 float tr=fract(t*.07)*1.5-.2,b=smoothstep(.055,.0,abs(y-tr))*(.35+.65*n(t*.6,4.));dx+=b*(n(y*170.,F)-.35)*.055;
 float hs=smoothstep(.972,1.,y);dx+=hs*(.05+.10*h(vec2(ln,F+2.)));
 dx*=1.-.55*near;
 dx+=(1.-on)*sin(y*3.+t*9.)*.0014*(1.+3.*h(vec2(F,2.)));
 dx+=sw*(sin(y*7.+t*42.)*.05+(n(y*34.,F)-.5)*.22);
 float yy=y+(1.-on)*(h(vec2(F,7.))-.5)*.004;yy=mix(yy,fract(yy+dir*t*3.1),step(.01,sw)*step(.01,abs(dir)));
 vec2 s=vec2(u.x+dx,yy);
 float L=0.,w=0.;for(int i=-2;i<=2;i++){float k=exp(-float(i*i)*.45);L+=dot(texture(T,s+vec2(float(i)*.0016*(1.-.6*near),0.)).rgb,vec3(.299,.587,.114))*k;w+=k;}L/=w;
 float L2=dot(texture(T,s-vec2(.0085,0.)).rgb,vec3(.299,.587,.114)),L3=dot(texture(T,s+vec2(.0065,0.)).rgb,vec3(.299,.587,.114));L+=(L-L2)*.20+(L-L3)*.10;
 vec2 c=vec2(0.);w=0.;for(int i=0;i<9;i++){float k=1.-abs(float(i)-3.)/7.;vec3 a=texture(T,s+vec2((float(i-3)*-.0036-.004)*(1.-.5*near),-.0048)).rgb;c+=(Y*a).yz*k;w+=k;}c/=w;
 c*=1.16*(1.-.75*sw)*(1.-.5*b);c+=(vec2(n(y*60.,F),n(y*44.,F+5.))-.5)*.05;
 float ns=h(vec2(floor(u.x*380.),ln)+F*.37)-.5;L+=ns*(.050+.10*bad+.10*b)*(1.-.6*near);
 float r=h(vec2(ln,F+11.)),x0=h(vec2(ln,F+13.)),dr=step(1.-(.004+.010*bad+b*.42)*(1.-.7*near)-sw*.16,r)*smoothstep(x0+.02+.20*h(vec2(ln,F+17.)),x0,u.x)*step(x0,u.x);L=mix(L,.95,dr*.85);
 vec3 C=I*vec3(L,c);C=max(C,0.);
 C=C*C;vec3 g1=textureLod(T,u+vec2(dx,0.),4.).rgb,g2=textureLod(T,u,6.).rgb;C+=g1*g1*.16+g2*g2*.10;
 float ly=u.y*288.,f=abs(fract(ly)-.5)*2.,br=dot(C,vec3(.333));C*=mix(mix(1.18-.72*f*f,1.04-.22*f*f,clamp(br*1.3,0.,1.)),1.,.45*near);
 vec2 px=v*R;float m=mod(floor(px.x),3.);vec3 k=m<1.?vec3(1.22,.86,.86):m<2.?vec3(.86,1.22,.86):vec3(.86,.86,1.22);float row=mod(floor(px.y/2.)+(mod(floor(px.x/3.),2.)<1.?0.:1.),3.)<1.?.90:1.04;C*=k*row;
 C*=1.+.05*(1.-near)*sin((u.y+t*.35)*6.283);C*=mix(1.12,.62,smoothstep(.35,1.45,length(q)));
 vec2 e=abs(q)*R*.5-(R*.5-R.x*.052);float d=length(max(e,0.))-R.x*.052;C*=smoothstep(0.,-R.x*.009,d);
 C*=step(0.,u.y)*step(u.y,1.);o=vec4(sqrt(C)*1.04,1.);}`;
function vhGL(w, h) {
  const c = document.createElement('canvas');
  c.width = w;
  c.height = h;
  const g = c.getContext('webgl2', { alpha: false, antialias: false, powerPreference: 'low-power' });
  if (!g) return null;
  const p = g.createProgram();
  for (const [t, s] of [
    [
      g.VERTEX_SHADER,
      `#version 300 es\nout vec2 v;void main(){vec2 p=vec2(gl_VertexID&1,gl_VertexID>>1)*2.;v=vec2(p.x,1.-p.y);gl_Position=vec4(p*2.-1.,0.,1.);}`,
    ],
    [g.FRAGMENT_SHADER, VH_FS],
  ]) {
    const o = g.createShader(t);
    g.shaderSource(o, s);
    g.compileShader(o);
    if (!g.getShaderParameter(o, g.COMPILE_STATUS)) {
      console.error(g.getShaderInfoLog(o));
      return null;
    }
    g.attachShader(p, o);
  }
  g.linkProgram(p);
  g.useProgram(p);
  g.bindTexture(g.TEXTURE_2D, g.createTexture());
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_S, g.CLAMP_TO_EDGE);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_WRAP_T, g.CLAMP_TO_EDGE);
  g.texParameteri(g.TEXTURE_2D, g.TEXTURE_MIN_FILTER, g.LINEAR_MIPMAP_LINEAR);
  const U = {};
  for (const n of ['R', 't', 'sw', 'hit', 'on', 'dir', 'bad', 'F', 'near']) U[n] = g.getUniformLocation(p, n);
  return {
    c,
    lost: () => g.isContextLost(),
    lose: () => g.getExtension('WEBGL_lose_context')?.loseContext(),
    up(s) {
      g.texImage2D(g.TEXTURE_2D, 0, g.RGBA, g.RGBA, g.UNSIGNED_BYTE, s);
      g.generateMipmap(g.TEXTURE_2D);
    },
    draw(o) {
      g.viewport(0, 0, c.width, c.height);
      g.uniform2f(U.R, c.width, c.height);
      for (const k in o) g.uniform1f(U[k], o[k]);
      g.drawArrays(g.TRIANGLES, 0, 3);
    },
  };
}
/* Кадр «домашнего видео» до ленты: обложка, титры, служебные надписи. */
function vhFrame(q, G, s, vw, vh) {
  const { tk } = G,
    Hj = '"Glow Handjet",monospace',
    on = G.playing,
    sw = G.tc < 1.25 && G.tc >= 0,
    blue = sw && G.tc > 0.5 && G.tc < 0.95;
  q.globalAlpha = 1;
  if (blue) {
    q.fillStyle = '#1626d2';
    q.fillRect(0, 0, vw, vh);
  } else {
    const vid = VV.cur(),
      k = sw && G.tc <= 0.5 ? G.pv || tk : tk,
      im = k.img,
      n = im.width,
      zm = 1 + 0.05 * sin(G.t * 0.11) + G.kick * 0.014;
    if (vid) {
      const e = vid.el,
        a = e.videoWidth / e.videoHeight,
        V = vw / vh;
      q.fillStyle = '#000';
      q.fillRect(0, 0, vw, vh);
      // широкое кино — с полосами, как на старом телевизоре; почти 4:3 — на весь экран
      const w = a > 1.5 ? vw * 1.16 : a < 1.1 ? vh * a : vw,
        h = w / a;
      q.drawImage(e, (vw - w) / 2, (vh - h) / 2, w, h);
    } else {
      q.drawImage(
        G.layer('bk' + (k === tk ? 1 : 0), vw / 8, vh / 8, k.id + (k.rev || 0), (z) => {
          z.drawImage(im, 0, n * 0.12, n, n * 0.75, 0, 0, vw / 8, vh / 8);
          z.fillStyle = 'rgba(0,0,0,.40)';
          z.fillRect(0, 0, vw, vh);
        }),
        -24 - sin(G.t * 0.2) * 12,
        -18,
        vw + 48,
        vh + 36,
      );
      const C = 304 * zm,
        cx = vw / 2 + sin(G.t * 0.17) * 6,
        cy = vh / 2 - 14 + cos(G.t * 0.13) * 4;
      q.fillStyle = 'rgba(0,0,0,.35)';
      q.fillRect(cx - C / 2 + 6, cy - C / 2 + 8, C, C);
      q.drawImage(im, cx - C / 2, cy - C / 2, C, C);
    }
    if (!sw && !G.solo) {
      q.lineJoin = 'round';
      const f = (S) => `700 ${S}px "Glow Inter",sans-serif`,
        ta = vid ? 1 - sm(7, 8, G.time) : 1;
      // титры лежат на плашке: под ними не видно надписей самой обложки. Поверх видео плашка держится первые 8 секунд песни
      if (ta > 0) {
        q.globalAlpha = ta;
        const S = fitFont(q, tk.title, f, vw - 70, 40),
          y = vh - 98,
          wt = q.measureText(tk.title).width;
        q.font = f(21);
        const a = clip(q, tk.artist, vw - 80),
          bw = max(wt, q.measureText(a).width) + 44;
        q.fillStyle = 'rgba(10,12,74,.90)';
        q.fillRect((vw - bw) / 2, y - S * 0.98, bw, S * 0.98 + 43);
        q.fillStyle = '#ffe640';
        q.fillRect((vw - bw) / 2, y - S * 0.98 - 3, bw, 3);
        q.font = f(S);
        q.fillStyle = '#05052e';
        T(q, tk.title, vw / 2 + 2.5, y + 2.5, 'center');
        q.fillStyle = '#ffe640';
        T(q, tk.title, vw / 2, y, 'center');
        q.font = f(21);
        q.fillStyle = '#fff';
        T(q, a, vw / 2, y + 30, 'center');
        q.globalAlpha = 1;
      }
      if (G.line) {
        const b = block(q, G.line, (S) => f(S), vw - 80, 66, 27, 1.12);
        q.font = f(b.s || 27);
        b.lines.forEach((l, i) => {
          const Y = 84 + b.lh * i,
            w = q.measureText(l).width + 20;
          q.fillStyle = 'rgba(0,0,0,.86)';
          q.fillRect((vw - w) / 2, Y - b.lh * 0.8, w, b.lh + 0.6);
          q.fillStyle = '#fff';
          T(q, l, vw / 2, Y, 'center');
        });
      }
    }
  }
  const osd = (t, x, y, S, al) => {
      q.font = `700 ${S}px ${Hj}`;
      q.fillStyle = 'rgba(0,0,0,.7)';
      T(q, t, x + 2, y + 2, al);
      q.fillStyle = '#f6fff6';
      T(q, t, x, y, al);
    },
    d = new Date(),
    m = 30;
  /* в «Только видео» служебные надписи гаснут через 3 секунды, картинка остаётся чистой */
  if (G.solo && !sw && on && performance.now() - VV.osd > 3000) return;
  osd(sw ? (G.dir < 0 ? say('◄◄ НАЗАД') : say('►► ВПЕРЁД')) : on ? say('► ВОСПР') : say('❚❚ ПАУЗА'), m, 46, 32);
  osd(blue || (VV.t && performance.now() - VV.t < 2600) ? (VV.ch ? `${say('ВИДЕО')} ${VV.ch}` : say('ОБЛОЖКА')) : 'SP ' + mm(G.time), vw - m, 46, 32, 'right');
  osd(
    d
      .toLocaleDateString(LOCALE, { day: '2-digit', month: 'short', year: 'numeric' })
      .replace(/ г\.?|\./g, '')
      .toUpperCase(),
    m,
    vh - 27,
    26,
  );
  osd(String(d.getHours()).padStart(2, '0') + ':' + String(d.getMinutes()).padStart(2, '0'), vw - m, vh - 27, 26, 'right');
}
/* Обложка кассеты: печать на картоне, умножается на отрендеренную коробку. */
function vhSleeve(p, tk, w, h) {
  const im = tk.img,
    n = im.width,
    P = tk.pal,
    Pn = 'Oswald,sans-serif',
    b = cv(24, 42, 1);
  b.g.drawImage(im, n * 0.22, 0, n * 0.56, n, 0, 0, 24, 42);
  p.imageSmoothingQuality = 'high';
  p.drawImage(b, 0, 0, 24, 42, 0, 0, w, h);
  p.fillStyle = lg(p, 0, 0, 0, h, 'rgba(0,0,0,.6)', [0.16, 'rgba(0,0,0,.45)'], [0.24, 'rgba(0,0,0,.05)'], [0.6, 'rgba(0,0,0,.25)'], [1, 'rgba(0,0,0,.72)']);
  p.fillRect(0, 0, w, h);
  const c = cv(w, w),
    z = c.g,
    Y = h * 0.155;
  z.drawImage(im, 0, 0, w, w);
  z.globalCompositeOperation = 'destination-in';
  z.fillStyle = lg(z, 0, 0, 0, w, 'rgba(0,0,0,0)', [0.07, '#000'], [0.8, '#000'], [1, 'rgba(0,0,0,0)']);
  z.fillRect(0, 0, w, w);
  put(p, c, 0, Y);
  p.fillStyle = lg(p, 0, h * 0.56, 0, h * 0.74, 'rgba(4,5,10,0)', 'rgba(4,5,10,.80)');
  p.fillRect(0, h * 0.56, w, h * 0.44);
  p.fillStyle = '#f3efe4';
  p.fillRect(0, 0, w, h * 0.075);
  p.fillStyle = rgb(tone(P.a, 0.42, 0.8));
  p.fillRect(0, h * 0.075, w, 4);
  p.fillStyle = rgb(tone(P.b, 0.5, 0.8));
  p.fillRect(0, h * 0.075 + 4, w, 3);
  p.fillStyle = '#17171c';
  p.font = `700 ${h * 0.047}px ${Pn}`;
  p.letterSpacing = '1px';
  T(p, 'GLOW HOME VIDEO', 10, h * 0.054);
  p.letterSpacing = '0px';
  p.font = `700 ${h * 0.036}px ${Pn}`;
  T(p, '№' + tk.n, w - 10, h * 0.052, 'right');
  p.fillStyle = 'rgba(255,255,255,.92)';
  p.font = `700 ${h * 0.036}px ${Pn}`;
  T(p, clip(p, tk.artist.toUpperCase(), w - 20), w / 2, h * 0.125, 'center');
  const o = block(p, tk.title, (S) => `700 ${S}px "Glow Inter",sans-serif`, w - 22, h * 0.17, h * 0.082, 1.0);
  o.lines.forEach((l, i) => {
    const y = h * 0.8 + o.lh * (i - (o.lines.length - 1) * 0.5);
    p.fillStyle = 'rgba(0,0,0,.55)';
    T(p, l, w / 2 + 2, y + 2, 'center');
    p.fillStyle = '#fffbe8';
    T(p, l, w / 2, y, 'center');
  });
  p.fillStyle = '#f3efe4';
  p.fillRect(w - 62, h - 42, 52, 32);
  p.fillStyle = '#111';
  const r = rng(strHash(tk.id));
  for (let x = w - 58; x < w - 15; ) {
    const a = r() < 0.4 ? 2 : 1;
    p.fillRect(x, h - 39, a, 20);
    x += a + 1 + r() * 1.5;
  }
  p.font = `400 7px ${Pn}`;
  T(p, '4 607' + (strHash(tk.title) % 900000), w - 36, h - 12, 'center');
  p.fillStyle = 'rgba(255,255,255,.85)';
  p.font = `700 ${h * 0.03}px ${Pn}`;
  T(p, 'VHS PAL · Hi-Fi', 10, h - 26);
  p.font = `400 ${h * 0.026}px ${Pn}`;
  T(p, fmt(tk.dur) + ' · ' + say('цветной'), 10, h - 13);
  // потёртые кромки
  const q = rng(9);
  for (let i = 0; i < 150; i++) {
    const e = (q() * 4) | 0,
      t = q(),
      x = e < 2 ? t * w : e === 2 ? q() * 3 : w - q() * 3,
      y = e > 1 ? t * h : e ? h - q() * 3 : q() * 3;
    p.fillStyle = `rgba(255,250,240,${q() * 0.5})`;
    p.fillRect(x, y, q() * 3 + 0.5, q() * 3 + 0.5);
  }
}
export default {
  id: 'vhs',
  fonts: ['700 40px "Glow Handjet"', '700 40px "Glow Caveat"', '700 40px Oswald', '700 40px "Glow Inter"'],
  load: vhLoad,
  free() {
    VH.gl?.lose();
    for (const k in VH) delete VH[k];
  },
  make() {
    return { z: VV.zoom ? 1 : 0 };
  },
  draw(g, G, s) {
    G = VV.face(G);
    TVS.tick(G);
    const { W, H, tk } = G,
      P = tk.pal,
      c = W / 2,
      Hj = '"Glow Handjet",monospace',
      key = tk.id + (tk.rev || 0),
      on = G.playing,
      kf = min(1, W / 1540),
      kz = min(W / 994, 900 / 534),
      sw = G.tc < 1.25 && G.tc >= 0,
      blue = sw && G.tc > 0.5 && G.tc < 0.95;
    /* камера: обычный вид комнаты или вплотную к телевизору, чтобы экран и обе ручки занимали всё окно */
    s.z = clamp((s.z || 0) + ((VV.zoom ? 1 : -1) * G.dt) / 0.75);
    const ez = eio(s.z),
      k0 = kf * pow(kz / kf, ez),
      kq = (k0 - kf) / (kz - kf),
      ox = lerp(c * (1 - kf), c - (c - 208) * kz, kq),
      oy = lerp(450 * (1 - kf), 450 - 315 * kz, kq),
      tx = (x) => x * k0 + ox,
      ty = (y) => y * k0 + oy;
    const tz = G.btn('tvz', tx(c - 672), ty(63), 674 * k0, 504 * k0),
      idle = performance.now() - (G.ptr.t || -1e9);
    g.save();
    g.translate(ox, oy);
    g.scale(k0, k0);
    const bx = c - 1080,
      by = -100,
      bg = G.layer('base', 2160, 1100, VH.base ? 1 : 0, (q) => {
        q.fillStyle = '#1a120c';
        q.fillRect(0, 0, 2160, 1100);
        if (VH.base) {
          q.imageSmoothingQuality = 'high';
          q.drawImage(VH.base, 0, 0, 2160, 1100);
        }
      });
    put(g, bg, bx, by);
    /* свет экрана, крашеный обложкой */
    const vd = VV.cur() && !sw ? VV : null,
      col = vd?.col || mix(tone(P.a, 0.62, 0.75), P.l, 0.4),
      gl = (n) =>
        VH.glow &&
        G.layer('gl' + n, 1080, 550, n ? 'b' : vd?.col ? 'v' + vd.col.map((x) => x >> 3) : key, (q) => {
          q.drawImage(VH.glow, 0, 0, 1080, 550);
          q.globalCompositeOperation = 'multiply';
          q.fillStyle = n ? '#3a50ff' : rgb(col);
          q.fillRect(0, 0, 1080, 550);
          q.globalCompositeOperation = 'source-over';
        });
    const fl =
      (blue ? 0.8 : vd?.col ? 0.25 + vd.lum * 0.95 + 0.1 * G.kick : 0.62 + 0.2 * G.lvl + 0.3 * G.kick) *
      (on ? 1 : 0.8) *
      (1 + (hash(floor(G.t * 25)) - 0.5) * (sw ? 0.5 : 0.05));
    if (VH.glow) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = clamp(fl);
      const L = gl(blue ? 1 : 0);
      g.drawImage(L, 0, 0, L.width, L.height, bx, by, 2160, 1100);
      g.restore();
    }
    /* печать: наклейки кассет и коробка */
    const BX = c + 430,
      BY = 61,
      BW = 220,
      BH = 390,
      STK = [
        [542, 0],
        [532, 50],
        [552, 100],
        [538, 150],
      ];
    g.save();
    g.globalCompositeOperation = 'multiply';
    put(
      g,
      G.layer('sl', BW, BH, key, (p) => vhSleeve(p, tk, BW, BH)),
      BX,
      BY,
    );
    put(
      g,
      G.layer('stk', 420, 210, key + G.ti, (p) => {
        const qs = G.queue(5).slice(1);
        qs.forEach((k, i) => {
          const [x, y] = STK[3 - i],
            X = x - 166 - 340,
            Y = 200 - y - 44,
            r = rng(strHash(k.id));
          p.fillStyle = rgb(tone(k.pal.a, 0.5, 0.75));
          p.fillRect(X, Y, 14, 39);
          p.fillStyle = rgb(tone(k.pal.b, 0.55, 0.7));
          p.fillRect(X + 14, Y, 6, 39);
          p.strokeStyle = 'rgba(60,70,110,.35)';
          p.lineWidth = 0.8;
          line(p, X + 28, Y + 31, X + 324, Y + 31);
          p.save();
          p.translate(X + 32, Y + 28);
          p.rotate(r.r(-0.012, 0.008));
          p.fillStyle = i % 2 ? '#1b1b26' : '#1f3a94';
          p.font = '700 30px "Glow Caveat"';
          T(p, clip(p, k.title, 220), 0, 0);
          p.fillStyle = '#a02a22';
          p.font = '700 24px "Glow Caveat"';
          T(p, fmt(k.dur), 290, 0, 'right');
          p.restore();
        });
      }),
      c + 340,
      451,
    );
    g.restore();
    if (VH.spec) {
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.globalAlpha = 0.34;
      const i = VH.spec,
        q = i.width / 2160;
      g.drawImage(i, 1510 * q, 161 * q, BW * q, BH * q, BX, BY, BW, BH);
      g.restore();
    }
    /* === экран === */
    const sx = c - 672,
      sy = 63,
      sW = 674,
      sH = 504,
      vw = 560,
      vh = 420;
    s.a ??= Object.assign(document.createElement('canvas'), { width: vw, height: vh });
    const F = floor(G.t * 25),
      kr = VV.zoom || s.z > 0 ? kz : kf,
      dw = round(sW * PX * kr),
      dh = round(sH * PX * kr),
      ss = VV.zoom || s.z > 0 ? 1.6 : 1;
    if (s.a.width !== round(vw * ss)) {
      s.a.width = round(vw * ss);
      s.a.height = round(vh * ss);
      s.F = -1;
    }
    // Холст WebGL один на все размеры окна; видеокарта могла его отобрать — тогда заводим новый.
    if (VH.gl === undefined || VH.gl?.lost()) VH.gl = vhGL(dw, dh);
    if (s.gl !== VH.gl) {
      s.gl = VH.gl;
      s.F = -1;
    }
    if (s.gl && (s.gl.c.width !== dw || s.gl.c.height !== dh)) {
      s.gl.c.width = dw;
      s.gl.c.height = dh;
    }
    VV.seen = performance.now();
    if (s.F !== F || s.k !== key) {
      s.F = F;
      s.k = key;
      const q = s.a.getContext('2d');
      q.setTransform(ss, 0, 0, ss, 0, 0);
      q.imageSmoothingQuality = 'high';
      vhFrame(q, G, s, vw, vh);
      s.gl?.up(s.a);
      if (VV.cur() && F % 5 === 0) VV.light(VV.cur().el);
    }
    s.gl?.draw({
      t: mod(G.t, 900),
      sw: sw ? (blue ? 0.12 : 1) : 0,
      hit: G.kick * G.kick,
      on: on ? 1 : 0,
      dir: sw && !blue ? (G.dir < 0 ? -1 : 1) : 0,
      bad: G.sec === 'C' ? 0.5 : 0.2,
      F: F % 997,
      near: ez,
    });
    g.save();
    rr(g, sx - 3, sy - 3, sW + 6, sH + 6, 40);
    g.clip();
    g.fillStyle = 'rgba(0,0,0,.72)';
    g.fillRect(sx - 3, sy - 3, sW + 6, sH + 6);
    g.globalCompositeOperation = 'lighter';
    g.drawImage(s.gl ? s.gl.c : s.a, sx - 3, sy - 3, sW + 6, sH + 6);
    g.restore();
    /* подсказка «приблизить» и пульт поверх экрана, пока мышь движется */
    {
      const f = 1 - pow(0.0006, G.dt),
        fn = (S) => `700 ${S}px "Glow Inter",sans-serif`;
      s.zh = lerp(s.zh || 0, !VV.zoom && s.z < 0.2 && tz.h > 0.3 && idle < 2500 ? 1 : 0, f);
      s.zc = lerp(s.zc || 0, VV.zoom && s.z > 0.7 && (idle < 2600 || !on) ? 1 : 0, f);
      const pill = (x, y, w, h, a) => {
        g.globalAlpha = a;
        g.fillStyle = 'rgba(8,10,34,.92)';
        rr(g, x, y, w, h, 8);
        g.fill();
        g.strokeStyle = 'rgba(230,236,255,.30)';
        g.lineWidth = 1.2;
        g.stroke();
      };
      if (s.zh > 0.02) {
        g.save();
        pill(sx + sW / 2 - 118, sy + 22, 236, 40, s.zh);
        g.fillStyle = '#f3f7ff';
        g.font = fn(19);
        T(g, say('Щёлкни: приблизить'), sx + sW / 2, sy + 49, 'center');
        g.restore();
      }
      if (s.zc > 0.02) {
        const x = sx + 34,
          w = sW - 68,
          h = 46,
          y = sy + sH - 66 + (1 - s.zc) * 10,
          m = y + h / 2,
          B0 = x + 200,
          B1 = x + w - 172;
        g.save();
        pill(x, y, w, h, s.zc);
        const live = s.zc > 0.4,
          z = (n, X, w) => (live ? G.btn(n, tx(X), ty(y), w * k0, h * k0) : { h: 0, p: 0 }),
          hl = (b, X, w) => {
            if (b.h > 0.02) {
              g.fillStyle = `rgba(230,236,255,${b.h * 0.16})`;
              rr(g, X, y + 4, w, h - 8, 5);
              g.fill();
            }
          };
        // сначала подложка пульта: щелчок мимо кнопок не должен уводить от экрана
        if (live) G.btn('tvp', tx(x), ty(y), w * k0, h * k0);
        for (const [n, X] of [
          ['prev', x + 6],
          ['play', x + 52],
          ['next', x + 98],
        ]) {
          hl(z(n, X, 44), X, 44);
          g.fillStyle = '#f3f7ff';
          icon(g, n === 'play' ? playIc(G) : n, X + 22, m, 19);
        }
        g.font = fn(15);
        g.fillStyle = '#dfe6ff';
        T(g, fmt(G.time), B0 - 12, m + 5, 'right');
        T(g, fmt(G.solo ? VV.dur() : tk.dur), B1 + 12, m + 5);
        if (live) G.bar('seek', tx(B0 - 6), ty(y), (B1 - B0 + 12) * k0, h * k0, (X) => (X - tx(B0)) / ((B1 - B0) * k0));
        g.fillStyle = 'rgba(230,236,255,.25)';
        rr(g, B0, m - 3, B1 - B0, 6, 3);
        g.fill();
        g.fillStyle = '#ffe640';
        rr(g, B0, m - 3, max(6, (B1 - B0) * G.p), 6, 3);
        g.fill();
        circ(g, B0 + (B1 - B0) * G.p, m, 8);
        g.fill();
        const X = x + w - 118;
        hl(z('tvo', X, 112), X, 112);
        g.fillStyle = '#f3f7ff';
        g.font = fn(16);
        T(g, say('Отдалить'), X + 56, m + 6, 'center');
        g.restore();
      }
    }
    /* подсказка на экране: видна, пока мышь на ручке «Канал» или её только что повернули */
    {
      const kn = G.bar('tvk', tx(c + 165 - 50), ty(128 - 50), 100 * k0, 100 * k0, (X, Y) => [X - tx(c + 165), Y - ty(128)]),
        tg = VV.tm ?? VV.m,
        ls = [
          ['scr0', say('Обложка'), 62, 103, 52, 40],
          ['scr1', say('Песня + видео'), 100, 44, 130, 30],
          ['scr2', say('Только видео'), 222, 103, 56, 40],
        ].map(([id, , x, y, w, h]) => G.btn(id, tx(c + x), ty(y), w * k0, h * k0));
      const hv = max(kn.h, ...ls.map((b) => b.h)),
        hi = ls.findIndex((b) => b.h > 0.5),
        sh = hi >= 0 ? hi : tg;
      s.mn = lerp(
        s.mn || 0,
        (hv > 0.3 && performance.now() - (G.ptr.t || -1e9) < 6000) || performance.now() - (VV.t || -1e9) < 1800 ? 1 : 0,
        1 - pow(0.0006, G.dt),
      );
      // надписи вокруг ручки: выбранная подсвечена
      const tl = (t, x, y, al, i) => {
        const o = tg === i,
          h = ls[i].h;
        g.font = '700 13px Oswald,sans-serif';
        if (o) {
          g.save();
          g.shadowColor = 'rgba(255,120,50,.9)';
          g.shadowBlur = 9 * PX;
          g.fillStyle = '#ffb27a';
          T(g, t, c + x, y, al);
          g.restore();
        } else {
          g.fillStyle = h > 0.3 ? '#fff4e2' : '#c9c0b2';
          T(g, t, c + x, y, al);
        }
      };
      tl(say('ОБЛОЖКА'), 110, 132, 'right', 0);
      tl(say('ПЕСНЯ + ВИДЕО'), 165, 68, 'center', 1);
      tl(say('ТОЛЬКО'), 222, 126, 'left', 2);
      tl(say('ВИДЕО'), 222, 141, 'left', 2);
      const to = VV.ta ?? PI + (tg * PI) / 2;
      s.ka = s.ka === undefined ? to : lerp(s.ka, to, 1 - pow(0.00001, G.dt));
      if (s.mn > 0.02) {
        const ds = VV.any
            ? [say('Обложка песни на экране'), say('Видео под песню, со строками'), say('Звук видео, без песни и надписей')]
            : [say('Обложка песни на экране'), say('Щёлкни и выбери видео с компьютера'), say('Щёлкни и выбери видео с компьютера')],
          its = [
            [say('Обложка'), 150],
            [say('Песня + видео'), 206],
            [say('Только видео'), 188],
          ],
          w = its.reduce((a, b) => a + b[1], 0) + 12,
          h = 104,
          X0 = sx + (sW - w) / 2,
          Y0 = sy + sH - 172 - ez * 8 + (1 - s.mn) * 14;
        g.save();
        g.globalAlpha = s.mn;
        g.fillStyle = 'rgba(8,10,34,.94)';
        rr(g, X0, Y0, w, h, 8);
        g.fill();
        g.strokeStyle = 'rgba(230,236,255,.35)';
        g.lineWidth = 1.5;
        g.stroke();
        let X = X0 + 6;
        its.forEach(([t, wd], i) => {
          const o = tg === i;
          if (o || sh === i) {
            g.fillStyle = o ? '#ffe640' : 'rgba(230,236,255,.16)';
            rr(g, X, Y0 + 6, wd, 46, 5);
            g.fill();
          }
          g.fillStyle = o ? '#10163a' : '#f3f7ff';
          g.font = '700 23px "Glow Inter",sans-serif';
          T(g, t, X + wd / 2, Y0 + 37, 'center');
          X += wd;
        });
        g.fillStyle = '#dfe6ff';
        g.font = '700 19px "Glow Inter",sans-serif';
        T(g, ds[sh], sx + sW / 2, Y0 + 83, 'center');
        g.restore();
      }
    }
    /* решётка динамика: щелчок включает и выключает звук телевизора */
    {
      const b = G.btn('tvs', tx(c + 70), ty(388), 192 * k0, 152 * k0);
      s.sh = lerp(s.sh || 0, b.h > 0.3 && idle < 4000 ? 1 : 0, 1 - pow(0.0006, G.dt));
      if (s.sh > 0.02) {
        g.save();
        g.globalAlpha = s.sh;
        g.fillStyle = 'rgba(8,10,34,.94)';
        rr(g, c + 66, 424, 200, 82, 8);
        g.fill();
        g.strokeStyle = 'rgba(230,236,255,.35)';
        g.lineWidth = 1.2;
        g.stroke();
        g.font = '700 16px "Glow Inter",sans-serif';
        g.fillStyle = '#f3f7ff';
        T(g, say('Звук телевизора'), c + 166, 450, 'center');
        g.fillStyle = TVS.on ? '#ffe640' : '#dfe6ff';
        T(g, TVS.on ? say('включён') : say('выключен'), c + 166, 472, 'center');
        g.fillStyle = '#b9c2e6';
        g.font = '400 13px "Glow Inter",sans-serif';
        T(g, TVS.on ? say('щёлкни: чистый звук') : say('щёлкни: как из динамика'), c + 166, 493, 'center');
        g.restore();
      }
    }
    /* === ручки и лампочка телевизора === */
    G.bar(
      'vol',
      tx(c + 165 - 60),
      ty(262 - 60),
      120 * k0,
      120 * k0,
      (X, Y) => clamp(mod(atan2(Y - ty(262), X - tx(c + 165)) - PI * 0.7 + 0.4, TAU) - 0.4, 0, PI * 1.6) / (PI * 1.6),
    );
    for (const [y, v] of [
      [128, s.ka],
      [262, PI * 0.7 + G.vol * PI * 1.6],
    ])
      at(g, c + 167, y, v, 1, (p) => {
        p.fillStyle = 'rgba(0,0,0,.55)';
        rr(p, 11, -2.2, 22, 6, 2);
        p.fill();
        p.fillStyle = '#ff6a3c';
        rr(p, 11, -2.6, 22, 5, 2);
        p.fill();
        p.fillStyle = 'rgba(255,235,215,.55)';
        p.fillRect(12, -2.2, 20, 1);
      });
    {
      const X = c + 166,
        Y = 370,
        a = on ? 1 : 0.35;
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = rg(g, X, Y, 0, 16, `rgba(255,70,50,${0.8 * a})`, [0.25, `rgba(255,40,25,${0.35 * a})`], [1, 'rgba(255,30,20,0)']);
      g.fillRect(X - 16, Y - 16, 32, 32);
      g.restore();
      g.fillStyle = on ? '#ff5a45' : '#7a1f18';
      circ(g, X, Y, 3.6);
      g.fill();
    }
    /* === видеомагнитофон: кассета за шторкой === */
    const fx = c - 700,
      fy = 736,
      fw = 405,
      fh = 56,
      tape = (n, t) =>
        VH.tape &&
        t &&
        G.layer(n, 410, 62, t.id + (t.rev || 0), (q) => {
          q.imageSmoothingQuality = 'high';
          q.drawImage(VH.tape, 0, 0, 410, 62);
          q.globalCompositeOperation = 'multiply';
          q.fillStyle = rgb(tone(t.pal.a, 0.5, 0.75));
          q.fillRect(39, 13, 14, 39);
          q.fillStyle = rgb(tone(t.pal.b, 0.55, 0.7));
          q.fillRect(53, 13, 6, 39);
          q.fillStyle = '#1f3a94';
          fitFont(q, t.title, (S) => `700 ${S}px "Glow Caveat"`, 290, 32);
          T(q, t.title, 212, 41, 'center');
        });
    {
      const t = G.tc,
        old = sw && t < 0.62,
        T0 = tape(old ? 'tpo' : 'tp', old ? G.pv || tk : tk),
        out = !sw ? 0 : t < 0.62 ? eio(t / 0.42) * (1 - eio((t - 0.46) / 0.16)) : eio((t - 0.62) / 0.2) * (1 - eio((t - 0.86) / 0.36)),
        op = clamp(out * 2.2);
      if (!sw) G.drop('tpo');
      if (T0) {
        g.save();
        if (out < 0.28) {
          rr(g, fx + 1, fy + 1, fw - 2, fh - 2, 3);
          g.clip();
        }
        const k = 0.965 + out * 0.13,
          X = fx + fw / 2,
          Y = fy + fh / 2 + out * 9;
        if (out > 0.28) {
          g.fillStyle = 'rgba(0,0,0,.55)';
          g.filter = `blur(${6 * PX}px)`;
          g.fillRect(X - 195 * k, Y + 6, 390 * k, 26 * k + out * 14);
          g.filter = 'none';
        }
        g.globalAlpha = lerp(0.4, 1, op);
        g.drawImage(T0, X - 205 * k, Y - 31 * k, 410 * k, 62 * k);
        g.restore();
      }
      if (op < 1) {
        g.save();
        g.globalAlpha = 1 - op;
        g.fillStyle = lg(
          g,
          fx,
          fy,
          fx + fw * 0.7,
          fy + fh,
          'rgba(190,205,255,.20)',
          [0.3, 'rgba(190,205,255,.07)'],
          [0.31, 'rgba(190,205,255,.02)'],
          [1, 'rgba(255,190,130,.05)'],
        );
        rr(g, fx + 1, fy + 1, fw - 2, fh - 2, 3);
        g.fill();
        g.restore();
      }
    }
    /* табло: вакуумно-люминесцентный индикатор */
    {
      const x = c - 265,
        y = 736,
        w = 365,
        h = 56,
        C = '#8dfbe6',
        dim = 'rgba(120,255,225,.07)';
      g.save();
      rr(g, x + 2, y + 2, w - 4, h - 4, 3);
      g.clip();
      g.fillStyle = 'rgba(6,16,16,.6)';
      g.fillRect(x, y, w, h);
      const L = G.layer('vfd', w, h, [mm(G.time), on, sw, G.on('shuf'), G.on('rep'), G.on('like'), G.dir].join(), (p) => {
        p.font = `700 53px ${Hj}`;
        p.fillStyle = dim;
        T(p, '88:88', 12, 45);
        p.shadowColor = 'rgba(60,255,215,.75)';
        p.shadowBlur = 9 * PX;
        p.fillStyle = C;
        T(p, mm(G.time), 12, 45);
        p.shadowBlur = 5 * PX;
        p.font = `700 17px ${Hj}`;
        T(p, sw ? (G.dir < 0 ? say('◄◄ ПЕРЕМ') : say('►► ПЕРЕМ')) : on ? say('► ВОСПР') : say('❚❚ ПАУЗА'), 134, 20);
        p.font = '700 12px Oswald';
        let X = 214;
        for (const [n, t] of [
          ['shuf', say('СЛУЧ')],
          ['rep', say('ПОВТ')],
          ['like', '♥'],
        ]) {
          const o = G.on(n);
          p.fillStyle = o ? (n === 'like' ? '#ff7a5c' : C) : dim;
          p.shadowColor = o ? 'rgba(60,255,215,.7)' : 'transparent';
          T(p, t, X, 19);
          X += 30;
        }
      });
      put(g, L, x, y);
      g.fillStyle = C;
      const n = 20;
      for (const [j, v] of [
        [0, G.L],
        [1, G.R],
      ])
        for (let i = 0; i < n; i++) {
          g.fillStyle = i / n < v ? (i > 15 ? '#ff7a5c' : C) : dim;
          g.fillRect(x + 134 + i * 8.2, y + 28 + j * 10, 6.4, 7);
        }
      // значок кассеты с катушками
      const X = x + w - 30,
        Y = y + 36;
      g.strokeStyle = C;
      g.lineWidth = 1.3;
      rr(g, X - 22, Y - 12, 44, 24, 3);
      g.stroke();
      for (const [a, f] of [
        [-10, 1 - G.p],
        [10, G.p],
      ]) {
        g.globalAlpha = 0.45;
        circ(g, X + a, Y, 4 + f * 4.5);
        g.stroke();
        g.globalAlpha = 1;
        at(g, X + a, Y, G.time * 2 + (sw ? G.t * 26 * (G.dir < 0 ? -1 : 1) : 0), 1, (p) => {
          p.beginPath();
          for (let i = 0; i < 3; i++) {
            p.moveTo(0, 0);
            p.lineTo(cos((i * TAU) / 3) * 3.6, sin((i * TAU) / 3) * 3.6);
          }
          p.stroke();
        });
      }
      g.fillStyle = 'rgba(0,0,0,.16)';
      for (let i = 0; i < h; i += 2) g.fillRect(x, y + i, w, 0.7);
      g.fillStyle = lg(g, x, y, x + w * 0.6, y + h, 'rgba(200,215,255,.13)', [0.35, 'rgba(200,215,255,.03)'], [0.36, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,0)']);
      g.fillRect(x, y, w, h);
      g.restore();
    }
    /* перемотка: светящаяся дорожка в прорези и рычажок */
    {
      const x = c - 300,
        w = 560,
        y = 836,
        hv = G.bar('seek', tx(x - 8), ty(y - 17), (w + 16) * k0, 34 * k0, (X) => (X - tx(x)) / (w * k0)),
        X = x + w * G.p;
      g.save();
      rr(g, x, y - 4, w, 8, 2);
      g.clip();
      g.fillStyle = '#070707';
      g.fillRect(x, y - 4, w, 8);
      g.fillStyle = lg(g, 0, y - 4, 0, y + 4, '#7a1f0c', '#ff7a3c', '#8a260e');
      g.fillRect(x, y - 3, X - x, 6);
      g.restore();
      g.save();
      g.globalCompositeOperation = 'lighter';
      g.fillStyle = 'rgba(255,90,30,.10)';
      g.fillRect(x, y - 10, X - x, 20);
      g.restore();
      put(
        g,
        G.layer('sld', 40, 54, '', (p) => {
          p.translate(20, 27);
          shadow(p, 'rgba(0,0,0,.8)', 7, 3, 5, (p) => {
            p.fillStyle = '#111';
            rr(p, -9, -16, 18, 32, 3);
            p.fill();
          });
          p.fillStyle = lg(p, -9, 0, 9, 0, '#5a5a60', '#d8d6d0', [0.55, '#c0beb8'], [1, '#45454a']);
          rr(p, -9, -16, 18, 32, 3);
          p.fill();
          p.fillStyle = lg(p, 0, -16, 0, 16, 'rgba(255,240,220,.5)', [0.2, 'rgba(255,255,255,0)'], [0.7, 'rgba(0,0,0,0)'], [1, 'rgba(0,0,0,.45)']);
          rr(p, -9, -16, 18, 32, 3);
          p.fill();
          for (let i = -3; i <= 3; i++) {
            p.fillStyle = 'rgba(0,0,0,.45)';
            p.fillRect(-7, i * 3.4, 14, 1);
            p.fillStyle = 'rgba(255,255,255,.35)';
            p.fillRect(-7, i * 3.4 + 1.2, 14, 0.7);
          }
          p.fillStyle = '#ff5a30';
          p.fillRect(-0.9, -15, 1.8, 30);
        }),
        X - 20,
        y - 27 - hv.h,
      );
    }
    /* клавиши: пластик из рендера, рисунок напечатан, при нажатии клавиша уходит внутрь */
    const cut = (x, y, w, h, k, d) => {
      const q = bg.width / 2160;
      g.drawImage(bg, (x - bx) * q, (y - by) * q, w * q, h * q, x + (w * (1 - k)) / 2, y + (h * (1 - k)) / 2 + d, w * k, h * k);
    };
    for (const [n, x, w] of [
      ['prev', -700, 90],
      ['play', -605, 170],
      ['next', -430, 90],
    ]) {
      const X = c + x,
        Y = 817,
        h = 38,
        b = G.btn(n, tx(X), ty(Y), w * k0, h * k0),
        o = n === 'play' && on,
        d = max(b.p, o ? 0.45 : 0);
      if (d > 0.02 || b.h > 0.02) {
        g.save();
        rr(g, X, Y, w, h, 5);
        g.clip();
        if (d > 0.02) {
          g.fillStyle = '#060606';
          g.fillRect(X, Y, w, h);
          cut(X, Y, w, h, 1 - d * 0.028, d * 1.6);
          g.fillStyle = `rgba(0,0,0,${d * 0.3})`;
          g.fillRect(X, Y, w, h);
          g.fillStyle = lg(g, 0, Y, 0, Y + 12, `rgba(0,0,0,${d * 0.6})`, 'rgba(0,0,0,0)');
          g.fillRect(X, Y, w, 12);
        }
        g.fillStyle = `rgba(255,225,190,${b.h * 0.14})`;
        g.fillRect(X, Y, w, h);
        g.restore();
      }
      g.fillStyle = 'rgba(255,255,255,.28)';
      icon(g, n === 'play' ? playIc(G) : n, X + w / 2, Y + h / 2 + 1 + d * 1.5, 20);
      g.fillStyle = '#1d1d22';
      icon(g, n === 'play' ? playIc(G) : n, X + w / 2, Y + h / 2 + d * 1.5, 20);
    }
    for (const [n, x] of [
      ['shuf', 145],
      ['rep', 200],
      ['like', 255],
    ]) {
      const X = c + x,
        Y = 764,
        b = G.btn(n, tx(X - 26), ty(Y - 26), 52 * k0, 52 * k0),
        o = G.on(n);
      if (b.p > 0.02 || b.h > 0.02 || o) {
        g.fillStyle = b.p > 0.02 ? `rgba(0,0,0,${b.p * 0.4})` : `rgba(255,225,190,${b.h * 0.16})`;
        circ(g, X, Y, 18);
        g.fill();
      }
      g.fillStyle = o ? (n === 'like' ? '#d8261c' : '#c8430f') : '#1d1d22';
      icon(g, n, X, Y + b.p, 17);
      if (o) {
        g.save();
        g.globalCompositeOperation = 'lighter';
        g.fillStyle = rg(g, X, Y, 0, 30, 'rgba(255,110,50,.30)', 'rgba(255,80,30,0)');
        g.fillRect(X - 30, Y - 30, 60, 60);
        g.restore();
      }
    }
    /* по краям комнаты темнее */
    g.restore();
    g.globalAlpha = 1 - 0.7 * ez;
    put(
      g,
      G.layer('vg', W, H, '', (q) => {
        q.fillStyle = rg(q, W * 0.45, H * 0.42, H * 0.5, max(W, H) * 0.78, 'rgba(0,0,0,0)', 'rgba(6,3,2,.55)');
        q.fillRect(0, 0, W, H);
      }),
    );
  },
};
