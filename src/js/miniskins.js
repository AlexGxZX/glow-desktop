// Glow для ПК — miniskins.js (1.32): скевоморфные скины мини-плеера.
// Восемь «настоящих» устройств: автомагнитола, стрелочные VU, кассетная дека, ресивер-тюнер,
// проигрыватель винила, матричный 90-х, приборная панель и Night Drive. Корпуса — многослойный
// CSS (miniskins.css), всё живое — Canvas. Спектр, VU и осциллограф берутся из ядра (audio_vis).
// Окно в режиме скина прозрачное и по размеру устройства; ПКМ — меню скинов, масштаба и «поверх окон».

import { EQ_PRESETS } from './audio.js';
import { showMenu } from './dialogs.js';
import { gainsToBands } from './peq.js';
import { cycleRepeat, next as gNext, prev as gPrev, setVolume, toggleShuffle, togglePlay, updateButtons } from './player.js';
import { S as GS, curTrack, engine, saveSettings, settings } from './state.js';
import { applyAudio } from './ui.js';
import { TAURI, UNKNOWN_ARTIST, invoke, toast, picSrc } from './util.js';

const $ = (s, r = document) => r.querySelector(s), $$ = (s, r = document) => [...r.querySelectorAll(s)];
const clamp = (v, a = 0, b = 1) => (v < a ? a : v > b ? b : v);
const fmt = (s) => { s = Math.max(0, Math.floor(s || 0)); return String(Math.floor(s / 60)).padStart(2, '0') + ':' + String(s % 60).padStart(2, '0'); };

/* ---------- иконки, пресеты, состояние ---------- */
// prettier-ignore
const IC={play:'<svg viewBox="0 0 24 24"><path d="M7 4.5v15l13-7.5z"/></svg>',pause:'<svg viewBox="0 0 24 24"><path d="M6 4h4.5v16H6zM13.5 4H18v16h-4.5z"/></svg>',
pp:'<svg viewBox="0 0 24 24"><path d="M3 5v14l9-7zM13 5h3.5v14H13zM18.5 5H22v14h-3.5z"/></svg>',
prev:'<svg viewBox="0 0 24 24"><path d="M5 5h3v14H5zM20 5v14L9 12z"/></svg>',next:'<svg viewBox="0 0 24 24"><path d="M16 5h3v14h-3zM4 5v14l11-7z"/></svg>',
rew:'<svg viewBox="0 0 24 24"><path d="M12 5v14L2 12zM22 5v14l-10-7z"/></svg>',ff:'<svg viewBox="0 0 24 24"><path d="M2 5v14l10-7zM12 5v14l10-7z"/></svg>',
stop:'<svg viewBox="0 0 24 24"><path d="M5 5h14v14H5z"/></svg>',eject:'<svg viewBox="0 0 24 24"><path d="M12 4l9 10H3zM3 16h18v4H3z"/></svg>',
home:'<svg viewBox="0 0 24 24"><path d="M12 3l9 8h-3v9h-5v-6h-2v6H6v-9H3z"/></svg>',note:'<svg viewBox="0 0 24 24"><path d="M9 3v11.6A3.5 3.5 0 1 0 11 18V8h8V3z"/></svg>'};

// Шесть кнопок пресетов устройства → пресеты эквалайзера Glow. Свой эквалайзер показывается как USER.
const PRE = ['FLAT', 'ROCK', 'POP', 'BASS', 'CLUB', 'VOICE'];
PRE[-1] = 'USER';
const PKEYS = ['flat', 'rock', 'pop', 'bass', 'electronic', 'vocal'];

// Состояние, которое читают скины. pos/playing/vol/mute/preset/i обновляются из Glow каждый кадр.
const S = { i: 0, pos: 0, playing: false, vol: 0.8, preset: 0, disp: 0, scale: 1, lamp: 1, volShow: 0, boost: 0, mute: false };

let acted = 0; // скин что-то сделал на этом нажатии → окно не перетаскиваем
let seekT = 0, seekAt = 0, seekTo = 0;
function readState() {
  S.pos = seekT ? seekTo : engine.time || 0;
  S.playing = !!engine.playing;
  S.vol = settings.volume;
  S.mute = !!settings.muted;
  S.i = GS.qi || 0;
  const eq = settings.eq || {};
  S.preset = eq.enabled === false ? 0 : PKEYS.indexOf(eq.preset);
}
const dur = () => engine.duration || T.d || 1;

const A = {
  toggle() { acted = 1; togglePlay(); },
  play() { acted = 1; if (!engine.playing) togglePlay(); },
  pause() { acted = 1; if (engine.playing) engine.pause(); updateButtons(); },
  stop() { acted = 1; if (engine.playing) engine.pause(); engine.seek(0); S.pos = 0; updateButtons(); },
  prev() { acted = 1; gPrev(); },
  next() { acted = 1; gNext(); },
  // Ручки JOG и маховик шлют перемотку на каждое движение мыши — ядру отдаём не чаще раза в 90 мс.
  seek(f) {
    acted = 1;
    const d = engine.duration;
    if (!d) return;
    seekTo = clamp(f) * d; S.pos = seekTo;
    const now = performance.now();
    if (now - seekAt > 90) { seekAt = now; engine.seek(seekTo); }
    else if (!seekT) seekT = setTimeout(() => { seekT = 0; seekAt = performance.now(); engine.seek(seekTo); }, 90);
  },
  seekBy(s) { A.seek((S.pos + s) / dur()); },
  vol(v) { acted = 1; setVolume(clamp(v)); S.vol = settings.volume; S.mute = !!settings.muted; S.volShow = 1.4; },
  preset(i) {
    acted = 1;
    const k = PKEYS[+i];
    if (!k) return;
    const eq = settings.eq;
    eq.bands = gainsToBands(EQ_PRESETS[k].gains);
    eq.preset = k;
    eq.enabled = true;
    applyAudio(); saveSettings(); updateButtons();
    S.preset = +i;
  },
  disp() { acted = 1; S.disp = (S.disp + 1) % 3; settings.miniDisp = S.disp; saveSettings(); },
  mute() { acted = 1; settings.muted = !settings.muted; engine.setMuted(settings.muted); saveSettings(); updateButtons(); S.mute = settings.muted; },
};

/* ---------- текущий трек: название, исполнитель, обложка ---------- */
let T = { t: 'Glow', a: 'Glow Player', d: 0, h: 260, key: '-', img: null, url: '' };
const hue = (s) => { let h = 0; for (let i = 0; i < s.length; i++) h = (h * 31 + s.charCodeAt(i)) >>> 0; return h % 360; };
const tk = () => T;
// Обложка для Canvas: настоящая картинка, пока она грузится (или её нет) — нарисованная кодом.
function cover(t) {
  if (t.img) return t.img;
  const c = document.createElement('canvas');
  c.width = c.height = 256;
  const g = c.getContext('2d'), h = t.h;
  const gr = g.createLinearGradient(0, 0, 256, 256);
  gr.addColorStop(0, `hsl(${h},70%,22%)`); gr.addColorStop(1, `hsl(${h + 50},80%,48%)`);
  g.fillStyle = gr; g.fillRect(0, 0, 256, 256);
  for (let k = 0; k < 7; k++) { g.beginPath(); g.arc(40 + k * 31 % 200, 60 + (k * 67) % 160, 30 + k * 9, 0, 7); g.fillStyle = `hsla(${h + k * 25},90%,${55 + k * 3}%,.18)`; g.fill(); }
  g.strokeStyle = 'rgba(255,255,255,.55)'; g.lineWidth = 3;
  for (let k = 0; k < 6; k++) { g.beginPath(); g.arc(128, 170, 20 + k * 16, Math.PI, 2 * Math.PI); g.stroke(); }
  t.img = c; t.url = c.toDataURL();
  return c;
}
/** true, если трек или его обложка сменились. */
function syncTrack(force) {
  const cur = curTrack();
  const key = cur ? `${cur.path}|${cur.cover || ''}|${cur.title || ''}` : '';
  if (!force && key === T.key) return false;
  T = {
    t: cur ? cur.title || '—' : 'Glow', a: cur ? cur.artist || UNKNOWN_ARTIST : 'Glow Player',
    d: cur ? cur.duration || 0 : 0, h: hue(key || 'glow'), key, img: null, url: '',
  };
  cover(T);
  if (cur && cur.cover) {
    const src = picSrc(cur.cover, 512), im = new Image();
    im.decoding = 'async';
    im.onload = () => { if (T.key !== key) return; T.img = im; T.url = src; if (skin) try { skin.onTrack?.(); } catch (e) { console.warn('mini skin', e); } };
    im.src = src;
  }
  return true;
}

/* ---------- анализ: данные из ядра ---------- */
const NB = 32, AN = { b: new Float32Array(NB), pk: new Float32Array(NB), L: 0, R: 0, w: new Float32Array(128), kick: 0 };
// engine.meters() отдаёт шкалу −48…0 дБFS (0…1); скинам нужна линейная амплитуда (0,5 ≈ 0 VU).
const lin = (k) => (k > 0 ? Math.pow(10, (k * 48 - 48) / 20) : 0);
function analyse(t, dt) {
  const tg = new Float32Array(NB);
  let L = 0, R = 0;
  if (S.playing) {
    const sp = engine.spectrum(NB);
    for (let i = 0; i < NB; i++) tg[i] = Math.pow(sp[i] || 0, 1.4) * 1.15;
    const m = engine.meters();
    L = lin(m.l) * 2.2; R = lin(m.r) * 2.2;
    const w = engine.scope ? engine.scope(128) : null;
    for (let k = 0; k < 128; k++) AN.w[k] += ((w ? w[k] || 0 : 0) * 1.6 - AN.w[k]) * 0.6;
    AN.kick = tg[1];
  } else { AN.w.fill(0); AN.kick = 0; }
  for (let i = 0; i < NB; i++) {
    const v = clamp(tg[i], 0, 1.1), b = AN.b[i];
    AN.b[i] = v > b ? b + (v - b) * Math.min(1, dt * 28) : b + (v - b) * Math.min(1, dt * 7);
    AN.pk[i] = AN.b[i] > AN.pk[i] ? AN.b[i] : Math.max(0, AN.pk[i] - dt * 0.45);
  }
  AN.L += (L - AN.L) * Math.min(1, dt * (L > AN.L ? 20 : 8));
  AN.R += (R - AN.R) * Math.min(1, dt * (R > AN.R ? 20 : 8));
}

/* ---------- помощники и скины (из согласованного макета) ---------- */
// prettier-ignore
/* пружина с инерцией: x->target */
const spr=(o,tg,dt,k=110,d=13)=>{const n=Math.ceil(dt/.008),h=dt/n;for(let j=0;j<n;j++){o.v+=((tg-o.x)*k-o.v*d)*h;o.x+=o.v*h}};

/* ---------- помощники ---------- */
function cv(c,w,h){const r=(devicePixelRatio||1)*S.scale;c.width=Math.round(w*r);c.height=Math.round(h*r);c.style.width=w+'px';c.style.height=h+'px';const g=c.getContext('2d');g.setTransform(r,0,0,r,0,0);return g}
function knobHTML(cls,label){return `<div class="knob ${cls}" role="slider" tabindex="0" aria-label="${label}"><div class="kr"><i class="kd"></i></div><div class="kl"></div></div>`}
function knob(el,o){ /* o: {get,set} или {free:fn(deg)} */
  let last=null,lt=0;
  const ang=e=>{const r=el.getBoundingClientRect();return Math.atan2(e.clientY-(r.top+r.height/2),e.clientX-(r.left+r.width/2))*57.2958};
  el.addEventListener('pointerdown',e=>{el.setPointerCapture(e.pointerId);last=ang(e);lt=performance.now();o.grab?.(true);e.preventDefault()});
  el.addEventListener('pointermove',e=>{if(last==null)return;const a=ang(e);let d=a-last;if(d>180)d-=360;if(d<-180)d+=360;last=a;
    const now=performance.now(),dt=Math.max(1,now-lt)/1000;lt=now;if(o.free)o.free(d,d/dt);else o.set(clamp(o.get()+d/270))});
  const up=()=>{if(last!=null)o.grab?.(false);last=null};el.addEventListener('pointerup',up);el.addEventListener('pointercancel',up);
  el.addEventListener('wheel',e=>{e.preventDefault();if(o.free)o.free(-e.deltaY*.15,0);else o.set(clamp(o.get()-e.deltaY/1600))},{passive:false});
  el.addEventListener('keydown',e=>{const k={ArrowUp:1,ArrowRight:1,ArrowDown:-1,ArrowLeft:-1}[e.key];if(!k)return;e.preventDefault();if(o.free)o.free(k*12,0);else o.set(clamp(o.get()+k*.04))});
}
const volKnob=el=>knob(el,{get:()=>S.vol,set:A.vol});
const rotK=(el,v)=>{el.firstElementChild.style.transform=`rotate(${v}deg)`};
function mq(el,text,t,speed=32){ /* бегущая строка */
  const sp=el.firstElementChild; if(sp.textContent!==text){sp.textContent=text;sp._w=sp.offsetWidth}
  const W=el.clientWidth; if(sp._w<=W){sp.style.transform='';return}
  const span=sp._w+40,x=(t*speed)%span; sp.style.transform=`translateX(${-x}px)`;
  if(!sp._dup){sp._dup=1}
}
function marquee(el,text,t){ /* двойной текст для бесшовного цикла */
  const sp=el.firstElementChild;const full=text+'\u2003\u2003•\u2003\u2003';
  if(sp.dataset.t!==text){sp.dataset.t=text;sp.textContent=text;sp._w=sp.offsetWidth;sp._fits=sp._w<=el.clientWidth;if(!sp._fits){sp.textContent=full+full;sp._w=sp.offsetWidth/2}}
  sp.style.transform=sp._fits?'':`translateX(${-((t*30)%sp._w)}px)`}
function setText(el,v){if(el.textContent!==v)el.textContent=v}
function setCls(el,c,on){if(el.classList.contains(c)!==!!on)el.classList.toggle(c,!!on)}

/* VFD-сетка */
function mesh(w,h,col){const c=document.createElement('canvas'),g=cv(c,w,h);g.strokeStyle=col;g.lineWidth=.5;
  for(let y=0;y<h;y+=3){g.beginPath();g.moveTo(0,y+.5);g.lineTo(w,y+.5);g.stroke()}for(let x=0;x<w;x+=3){g.beginPath();g.moveTo(x+.5,0);g.lineTo(x+.5,h);g.stroke()}return c}

/* ================= 1. МАГНИТОЛА ================= */
const hu={name:'Магнитола',w:620,h:176,

html(){return `<div class="hu"><div class="hu-face">
 <div class="hu-strip"><b>GLOW</b><em>CR-7 · DSP STEREO RECEIVER · 4×50W</em><button class="hu-rel" aria-label="Снять панель">REL</button></div>
 <span class="torx" style="left:5px;top:6px"></span><span class="torx" style="right:5px;top:6px"></span><span class="tx" style="left:42px;top:153px">VOL · PUSH SEL</span><div class="hu-tk"></div><div class="hu-knobwell"><div class="hu-ring"></div>${knobHTML('vol','Громкость')}</div><div class="hu-ir"></div>
 <span class="hu-pk" style="left:144px;top:26px;width:316px;height:132px"></span><span class="hu-pk" style="left:462px;top:26px;width:140px;height:132px"></span><div class="hu-win"><div class="scr glass"><canvas class="flt"></canvas><i class="gls"></i></div></div>
 <div class="hu-keys">${PRE.map((p,i)=>`<button class="rk" data-a="preset" data-v="${i}" aria-label="Пресет ${p}"><b>${i+1}</b><small>${p}</small></button>`).join('')}</div>
 <div class="hu-right">
  <div class="hu-rock"><button class="rk" data-a="prev" aria-label="Назад">${IC.prev}</button><button class="rk" data-a="next" aria-label="Вперёд">${IC.next}</button></div>
  <button class="rk hu-ej" data-a="stop" aria-label="Стоп">${IC.eject}</button>
  <button class="rk hu-play" data-a="toggle" aria-label="Пуск или пауза">${IC.pp}</button>
  <button class="rk hu-disp" data-a="disp" aria-label="Режим экрана"><b>DISP</b></button>
  <button class="rk hu-band" data-a="mute" aria-label="Без звука"><b>MUTE</b></button>
 </div>
 <span class="hu-mic">MIC</span><span class="seam" style="left:144px;top:26px;bottom:6px"></span><span class="spill" style="left:180px;top:100px;width:260px;height:40px;background:radial-gradient(closest-side,rgba(80,235,255,.10),transparent)"></span><span class="port" style="right:62px;bottom:6px"></span><span class="jack" style="right:42px;bottom:4px"></span><span class="tx" style="right:92px;bottom:6px">USB · AUX</span>
</div>
<span class="lite"></span></div>`},
mount(r){
  const ring=$('.hu-ring',r);ring.innerHTML=Array.from({length:23},(_,i)=>{const a=(-135+i*270/22)*Math.PI/180;return `<i style="left:${62+Math.sin(a)*56}px;top:${62-Math.cos(a)*56}px"></i>`}).join('');
  this.leds=$$('i',ring);this.k=$('.knob',r);volKnob(this.k);
  this.c=$('canvas',r);this.g=cv(this.c,294,74);this.mesh=mesh(294,74,'rgba(80,240,255,.05)');this.keys=$$('.hu-keys .rk',r);this.pk=new Float32Array(16)},
frame(t,dt){
  rotK(this.k,-135+S.vol*270);const lit=Math.round(S.vol*22);this.leds.forEach((l,i)=>setCls(l,'on',i<=lit&&!S.mute));
  this.keys.forEach((k,i)=>setCls(k,'down',i===S.preset));
  const g=this.g,W=294,H=74,C='#62f2ff',G='rgba(98,242,255,.07)';
  g.clearRect(0,0,W,H);g.fillStyle='#021012';g.fillRect(0,0,W,H);
  g.shadowColor='rgba(70,235,255,.9)';
  const txt=(s,x,y,f,c=C,blur=6)=>{g.font=f;g.fillStyle=c;g.shadowBlur=c===G?0:blur;g.fillText(s,x,y)};
  g.textBaseline='alphabetic';
  txt('CD',8,15,'11px "Share Tech Mono"');txt('TRK '+String(S.i+1).padStart(2,'0'),30,15,'11px "Share Tech Mono"');
  txt('EQ '+PRE[S.preset],84,15,'11px "Share Tech Mono"');
  // иконка статуса
  g.fillStyle=C;g.shadowBlur=6;if(S.playing){g.beginPath();g.moveTo(9,25);g.lineTo(9,41);g.lineTo(21,33);g.fill()}else{g.fillRect(9,25,4,16);g.fillRect(16,25,4,16)}
  if(S.volShow>0){S.volShow-=dt;txt('88',30,46,'700 30px "Glow Orbitron"',G);txt('VOL',90,32,'11px "Share Tech Mono"');txt(String(Math.round(S.vol*40)).padStart(2,'0'),30,46,'700 30px "Glow Orbitron"',S.mute?G:C,8)}
  else{txt('88:88',30,46,'700 30px "Glow Orbitron"',G);txt(fmt(S.pos),30,46,'700 30px "Glow Orbitron"',C,8)}
  // бегущая строка
  g.save();g.beginPath();g.rect(8,52,140,18);g.clip();g.font='13px "Share Tech Mono"';const s=`${tk().a} — ${tk().t}`,sw=g.measureText(s).width+40;
  const x=sw-40>140?8-(t*28)%sw:8;g.fillStyle=C;g.shadowBlur=5;g.fillText(s,x,66);if(sw-40>140)g.fillText(s,x+sw,66);g.restore();
  // правая зона
  const X=156,Y=6,w=132,h=62;g.shadowBlur=0;
  g.font='9px "Share Tech Mono"';g.fillStyle='rgba(98,242,255,.55)';g.fillText(['SPECTRUM','LEVEL L/R','WAVE'][S.disp],X,Y+6);
  if(S.disp===0){const n=16,bw=w/n;for(let i=0;i<n;i++){const v=(AN.b[i*2]+AN.b[i*2+1])/2,seg=11,on=Math.round(clamp(v)*seg);
      this.pk[i]=Math.max(on,this.pk[i]-dt*6);
      for(let s2=0;s2<seg;s2++){const lit=s2<on||s2===Math.round(this.pk[i])-1;g.fillStyle=lit?C:G;g.shadowBlur=lit?5:0;g.fillRect(X+i*bw+1,Y+h-s2*4.6-4,bw-2.5,3)}}}
  else if(S.disp===1){[AN.L,AN.R].forEach((v,j)=>{const seg=26,on=Math.round(clamp(v)*seg);for(let s2=0;s2<seg;s2++){const lit=s2<on;g.fillStyle=lit?(s2>20?'#ff6b5a':C):G;g.shadowBlur=lit?5:0;g.fillRect(X+14+s2*4.8,Y+22+j*20,3.4,12)}
      g.fillStyle=C;g.shadowBlur=4;g.font='10px "Share Tech Mono"';g.fillText(j?'R':'L',X,Y+32+j*20)})}
  else{g.strokeStyle=C;g.lineWidth=1.4;g.shadowBlur=6;g.beginPath();for(let k=0;k<128;k++){const xx=X+k*w/127,yy=Y+h/2+4+clamp(AN.w[k],-1,1)*h*.42;k?g.lineTo(xx,yy):g.moveTo(xx,yy)}g.stroke()}
  g.shadowBlur=0;g.drawImage(this.mesh,0,0,W,H);
}};

/* ================= 2. СТРЕЛОЧНЫЕ VU ================= */
const vu={name:'Стрелочные VU',w:520,h:236,

html(){return `<div class="vu"><div class="vu-cheek"></div><div class="vu-face">
 <span class="spill" style="left:0;top:0;width:240px;height:170px;background:radial-gradient(closest-side,rgba(255,200,120,var(--lmp,.16)),transparent)"></span><span class="spill" style="right:0;top:0;width:240px;height:170px;background:radial-gradient(closest-side,rgba(255,200,120,var(--lmp,.16)),transparent)"></span><div class="vu-meter vu-l"><div class="scr"><canvas></canvas><i class="gls lt"></i></div></div>
  <div class="vu-meter vu-r"><div class="scr"><canvas></canvas><i class="gls lt"></i></div></div>
 <span class="vu-ms" style="left:22px;top:20px"></span><span class="vu-ms" style="left:204px;top:20px"></span><span class="vu-ms" style="right:22px;top:20px"></span><span class="vu-ms" style="right:204px;top:20px"></span><span class="seamh" style="left:12px;right:12px;top:161px"></span><span class="seamh" style="left:12px;right:12px;top:198px"></span><span class="vu-lab" style="left:30px">LEFT</span><span class="vu-pk" style="left:200px"></span>
 <span class="vu-pk" style="right:200px"></span><span class="vu-lab" style="right:30px">RIGHT</span>
 <div class="vu-strip"><span class="tm">00:00</span><div class="mq"><span></span></div><span class="pr">FLAT</span><i class="gls"></i></div>
 <div class="vu-bot">
   <button class="chb" data-a="prev" aria-label="Назад">${IC.prev}</button><button class="chb" data-a="toggle" aria-label="Пуск или пауза">${IC.pp}</button><button class="chb" data-a="next" aria-label="Вперёд">${IC.next}</button>
   <span class="lb" style="margin-left:6px;text-align:right;line-height:1.5">WARM<br>LAMP</span><button class="tg on" data-a="lamp" aria-label="Подсветка шкал"><i></i></button><span class="lb" style="margin-left:-2px;margin-right:10px">COOL</span>
   <span class="lb">VOLUME</span>${knobHTML('vol','Громкость')}
   <span class="lb" style="margin-left:auto;margin-right:6px">GLOW VM-2</span><span class="lb">POWER</span><span class="vu-pwr" style="margin-left:0"></span>
 </div>
 <span class="screw" style="left:6px;top:6px;--r:40deg"></span><span class="screw" style="right:6px;top:6px;--r:-20deg"></span>
 <span class="screw" style="left:6px;bottom:6px;--r:10deg"></span><span class="screw" style="right:6px;bottom:6px;--r:70deg"></span>
<span class="lite"></span></div><div class="vu-cheek"></div></div>`},
mount(r){this.cs=$$('canvas',r).map(c=>cv(c,180,110));this.n=[{x:0,v:0},{x:0,v:0}];this.k=$('.knob',r);volKnob(this.k);
  this.pkl=$$('.vu-pk',r);this.tm=$('.tm',r);this.mq=$('.mq',r);this.pr=$('.pr',r);this.pw=$('.vu-pwr',r);this.tg=$('.tg',r);this.faces();},
act(a){if(a==='lamp'){S.lamp=S.lamp?0:1;this.faces();return true}},
faces(){setCls(this.tg,'on',S.lamp);this.face=this.mkFace(S.lamp)},
fr:db=>(Math.pow(10,db/20)-.1)/(Math.pow(10,3/20)-.1),
mkFace(warm){const c=document.createElement('canvas'),g=cv(c,180,110),W=180,H=110,cx=W/2,cy=H*1.12,R=H*.86;
  const bg=g.createRadialGradient(cx,H*.95,8,cx,H*.6,W*.75);
  if(warm){bg.addColorStop(0,'#fff6dc');bg.addColorStop(.55,'#f1d394');bg.addColorStop(1,'#a8783c')}else{bg.addColorStop(0,'#f3f9ff');bg.addColorStop(.55,'#c4dcf2');bg.addColorStop(1,'#6a88a8')}
  g.fillStyle=bg;g.fillRect(0,0,W,H);
  [[W*.22,H*1.02],[W*.78,H*1.02]].forEach(([lx,ly])=>{const hs=g.createRadialGradient(lx,ly,2,lx,ly,W*.48);hs.addColorStop(0,warm?'rgba(255,236,180,.55)':'rgba(220,240,255,.5)');hs.addColorStop(1,'rgba(255,255,255,0)');g.fillStyle=hs;g.fillRect(0,0,W,H)});
  for(let k=0;k<900;k++){g.fillStyle=`rgba(${Math.random()<.5?'60,40,10':'255,255,255'},${Math.random()*.05})`;g.fillRect(Math.random()*W,Math.random()*H,.7,.7)}
  const vg=g.createRadialGradient(W/2,H*.75,W*.2,W/2,H*.6,W*.72);vg.addColorStop(0,'rgba(0,0,0,0)');vg.addColorStop(1,'rgba(40,20,0,.38)');g.fillStyle=vg;g.fillRect(0,0,W,H);
  const A0=-0.86,A1=0.86,ang=f=>A0+(A1-A0)*f-Math.PI/2;
  g.lineWidth=1.2;g.strokeStyle='#1d1a16';g.beginPath();g.arc(cx,cy,R,ang(0),ang(this.fr(0)));g.stroke();
  g.lineWidth=5;g.strokeStyle='#c8291b';g.beginPath();g.arc(cx,cy,R+2.5,ang(this.fr(0)),ang(1));g.stroke();
  g.lineWidth=.8;g.strokeStyle='#1d1a16';g.beginPath();g.arc(cx,cy,R+5,ang(0),ang(this.fr(0)));g.stroke();
  const marks=[-20,-10,-7,-5,-3,-2,-1,0,1,2,3];g.font='600 9px Oswald';g.textAlign='center';
  for(const d of marks){const a=ang(this.fr(d)),c1=Math.cos(a),s1=Math.sin(a),red=d>=0;g.strokeStyle=red?'#c8291b':'#1d1a16';g.lineWidth=1.3;
    g.beginPath();g.moveTo(cx+c1*(R-1),cy+s1*(R-1));g.lineTo(cx+c1*(R+9),cy+s1*(R+9));g.stroke();
    g.fillStyle=red?'#c8291b':'#1d1a16';g.fillText((d>0?'+':'')+d,cx+c1*(R+17),cy+s1*(R+17)+3)}
  for(let f=0;f<=1.001;f+=.05){const a=ang(f);g.strokeStyle='#1d1a16';g.lineWidth=.6;g.beginPath();g.moveTo(cx+Math.cos(a)*(R-6),cy+Math.sin(a)*(R-6));g.lineTo(cx+Math.cos(a)*(R-1),cy+Math.sin(a)*(R-1));g.stroke()}
  g.font='700 20px Oswald';g.fillStyle='#1d1a16';g.fillText('VU',cx,H*.74);g.font='500 7px Oswald';g.fillText('GLOW  ·  0 VU = +4 dBu',cx,H*.84);
  g.fillStyle='#c8291b';g.font='600 8px Oswald';g.fillText('−',18,24);g.fillText('+',W-18,24);
  // корпус оси
  const hg=g.createLinearGradient(0,H-22,0,H);hg.addColorStop(0,'#2a2622');hg.addColorStop(1,'#0c0a09');g.fillStyle=hg;g.beginPath();g.ellipse(cx,H+6,46,22,0,Math.PI,0);g.fill();
  g.strokeStyle='rgba(255,255,255,.15)';g.lineWidth=1;g.beginPath();g.ellipse(cx,H+6,46,22,0,Math.PI,0);g.stroke();
  c._cx=cx;c._cy=cy;c._R=R;c._ang=ang;return c},
frame(t,dt){
  rotK(this.k,-135+S.vol*270);setCls(this.pw,'on',S.playing);
  [AN.L,AN.R].forEach((lv,j)=>{const db=20*Math.log10(Math.max(lv,1e-4)/.5);const f=clamp(this.fr(clamp(db,-26,4)),-.04,1.06);
    spr(this.n[j],f,dt,95,12.5);const g=this.cs[j],F=this.face;g.clearRect(0,0,180,110);g.drawImage(F,0,0,180,110);
    const a=F._ang(clamp(this.n[j].x,-.06,1.08)),L=F._R+14,x2=F._cx+Math.cos(a)*L,y2=F._cy+Math.sin(a)*L;
    g.save();g.filter='blur(1.6px)';g.strokeStyle='rgba(40,20,0,.32)';g.lineWidth=2;g.beginPath();g.moveTo(F._cx+5,F._cy+4);g.lineTo(x2+6,y2+7);g.stroke();g.filter='blur(.6px)';g.strokeStyle='rgba(30,15,0,.25)';g.lineWidth=1.2;g.beginPath();g.moveTo(F._cx+2,F._cy+2);g.lineTo(x2+2.5,y2+3);g.stroke();g.restore();
    g.strokeStyle='#121010';g.lineWidth=1.3;g.beginPath();g.moveTo(F._cx,F._cy);g.lineTo(x2,y2);g.stroke();
    g.strokeStyle='#c8291b';g.lineWidth=1.3;g.beginPath();g.moveTo(F._cx+Math.cos(a)*(L-14),F._cy+Math.sin(a)*(L-14));g.lineTo(x2,y2);g.stroke();
    setCls(this.pkl[j],'on',db>1.2)});
  setText(this.tm,fmt(S.pos));setText(this.pr,PRE[S.preset]);marquee(this.mq,`${tk().a} — ${tk().t}`,t);
}};

/* ================= 3. КАССЕТНАЯ ДЕКА ================= */
const cd={name:'Кассетная дека',w:600,h:250,

html(){const K=[['prev',IC.rew,'REW'],['stop',IC.stop,'STOP'],['toggle',IC.pause,'PAUSE'],['play',IC.play,'PLAY'],['next',IC.ff,'F.FWD']];
return `<div class="tp"><div class="tp-board"></div>
 <span class="tp-trace" style="left:378px;top:146px;width:200px;height:20px"></span><span class="tp-trace" style="left:24px;top:160px;width:86px;height:64px"></span>
 <span class="tp-chip" style="left:30px;top:166px"></span><span class="tp-chip" style="left:404px;top:146px;width:26px;height:12px"></span>
 <div class="tp-ribs"></div><span class="tp-logo">Glow</span><span class="tp-type">TD-7 · TYPE II · CrO₂ · 70µs</span>
 <span class="tp-screw" style="left:14px;top:14px;--r:12deg"></span><span class="tp-screw" style="right:14px;top:14px;--r:40deg"></span><span class="tp-screw" style="left:14px;bottom:14px;--r:70deg"></span><span class="tp-screw" style="right:14px;bottom:14px;--r:5deg"></span>
 <span class="tp-rib" style="left:24px;top:76px"></span><span class="tp-rib" style="left:24px;top:116px"></span><span class="tp-rib" style="right:24px;top:160px"></span>
 <div class="tp-win"><div class="scr"><canvas></canvas><i class="gls"></i></div></div>
 <div class="tp-read"><div class="mq"><span></span></div><div class="tp-row"><span>CNT <b class="cnt">000</b></span><span class="tm">00:00</span></div><div class="tp-row"><div class="tp-prog" role="slider" tabindex="0" aria-label="Позиция"></div><span class="du">00:00</span></div><i class="gls"></i></div>
 <div class="tp-lights"><i data-l="PLAY" class="l-pl"></i><i data-l="NR" class="l-nr"></i><i data-l="LOUD" class="l-ld"></i></div>
 <span class="tp-lamp"></span><span class="tp-lab" style="left:60px;top:210px">POWER</span><span class="tp-lab" style="left:520px;top:230px">VOLUME</span>
 <div class="tp-tr">${K.map(([a,ic,l])=>`<button data-a="${a}" class="k-${l}" aria-label="${l}">${ic}<small>${l}</small></button>`).join('')}</div>
 ${knobHTML('vol','Громкость')}<span class="lite"></span></div>`},
mount(r){this.g=cv($('canvas',r),312,100);this.k=$('.knob',r);volKnob(this.k);this.mq=$('.mq',r);this.tm=$('.tm',r);this.du=$('.du',r);this.cnt=$('.cnt',r);
  this.pr=$('.tp-prog',r);this.kp=$('.k-PLAY',r);this.kz=$('.k-PAUSE',r);this.lp=$('.l-pl',r);this.ln=$('.l-nr',r);this.ll=$('.l-ld',r);this.lamp=$('.tp-lamp',r);
  this.aL=0;this.aR=0;this.sp={x:0,v:0};this.head={x:0,v:0};this.bt=0;
  this.pr.addEventListener('pointerdown',e=>{const b=this.pr.getBoundingClientRect();A.seek((e.clientX-b.left)/b.width)});
  this.pr.addEventListener('keydown',e=>{if(e.key==='ArrowRight')A.seekBy(5);if(e.key==='ArrowLeft')A.seekBy(-5)});
  this.film=this.mkFilm()},
mkFilm(){const c=document.createElement('canvas'),R=64,g=cv(c,R*2,R*2);for(let r=R;r>0;r-=.6){g.fillStyle=(Math.round(r/.6)%2)?'#17120f':'#241d19';g.beginPath();g.arc(R,R,r,0,7);g.fill()}
  for(let k=0;k<5;k++){g.strokeStyle='rgba(255,220,180,.06)';g.lineWidth=1.2;g.beginPath();g.arc(R,R,20+k*9+Math.random()*4,0,7);g.stroke()}return c},
act(a){if(a==='prev'||a==='next'){this.boost=a==='next'?1:-1;this.bt=.55}},
frame(t,dt){
  rotK(this.k,-135+S.vol*270);
  setCls(this.kp,'on',S.playing);setCls(this.kz,'on',!S.playing&&S.pos>.3);setCls(this.lp,'on',S.playing);setCls(this.ln,'on',S.preset===5);setCls(this.ll,'on',S.preset===3);setCls(this.lamp,'on',true);
  if(this.bt>0)this.bt-=dt;spr(this.sp,this.bt>0?this.boost*7:(S.playing?1:0),dt,30,11);spr(this.head,S.playing?1:0,dt,60,12);
  const f=clamp(S.pos/dur()),r0=17,R=62,rT=Math.sqrt(r0*r0+f*(R*R-r0*r0)),rS=Math.sqrt(R*R-f*(R*R-r0*r0)),v=20*this.sp.x;this.aL+=v/rS*dt;this.aR+=v/rT*dt;
  const cnt=Math.floor(S.pos*1.9)%1000;setText(this.cnt,String(cnt).padStart(3,'0'));setText(this.tm,fmt(S.pos));setText(this.du,fmt(dur()));this.pr.style.setProperty('--p',(f*100).toFixed(1)+'%');
  marquee(this.mq,`${tk().t} — ${tk().a}`,t);
  const g=this.g,W=312,H=100;g.clearRect(0,0,W,H);
  let bg=g.createLinearGradient(0,0,W*.1,H);bg.addColorStop(0,'#1d1714');bg.addColorStop(.55,'#3d271a');bg.addColorStop(1,'#120f0e');g.fillStyle=bg;g.fillRect(0,0,W,H);
  const P=[{x:W*.235,y:H/2,r:rS,a:this.aL},{x:W*.765,y:H/2,r:rT,a:this.aR}];
  // плёнка
  P.forEach(p=>{g.save();g.translate(p.x,p.y);g.rotate(p.a*.15);g.drawImage(this.film,-p.r,-p.r,p.r*2,p.r*2);g.restore();g.strokeStyle='#130d0a';g.lineWidth=1.2;g.beginPath();g.arc(p.x,p.y,p.r,0,7);g.stroke();
    const sh=g.createRadialGradient(p.x-p.r*.3,p.y-p.r*.4,0,p.x,p.y,p.r);sh.addColorStop(0,'rgba(255,220,180,.10)');sh.addColorStop(1,'rgba(0,0,0,.25)');g.fillStyle=sh;g.beginPath();g.arc(p.x,p.y,p.r,0,7);g.fill()});
  // лента между катушками
  g.strokeStyle='#2a1c14';g.lineWidth=1.4;g.beginPath();g.moveTo(P[0].x,P[0].y+P[0].r);g.lineTo(W*.42,H-4);g.lineTo(W*.58,H-4);g.lineTo(P[1].x,P[1].y+P[1].r);g.stroke();
  // колёса
  P.forEach(p=>{const wr=34;g.save();g.translate(p.x,p.y);
    g.shadowColor='rgba(0,0,0,.8)';g.shadowBlur=6;const cg=g.createConicGradient(p.a,0,0);['#817568','#e2d2b9','#897965','#c3ac92','#817568'].forEach((c,i)=>cg.addColorStop(i/4,c));g.fillStyle=cg;g.beginPath();g.arc(0,0,wr,0,7);g.fill();g.shadowBlur=0;
    g.strokeStyle='#362b23';g.lineWidth=2;g.beginPath();g.arc(0,0,wr-1,0,7);g.stroke();g.strokeStyle='#88755e';g.lineWidth=1;g.beginPath();g.arc(0,0,wr+1,0,7);g.stroke();
    g.rotate(p.a);g.fillStyle='rgba(33,29,25,.67)';for(let k=0;k<8;k++){g.beginPath();g.moveTo(0,0);g.arc(0,0,wr*.91,k*Math.PI/4,k*Math.PI/4+.17);g.closePath();g.fill()}
    g.strokeStyle='#5e5044';g.lineWidth=2.4;g.beginPath();g.arc(0,0,wr*.91,0,7);g.stroke();
    g.fillStyle='#887868';g.beginPath();g.arc(0,0,wr*.62,0,7);g.fill();
    for(let k=0;k<6;k++){g.fillStyle=k%2?'#181310':'#b4a690';g.beginPath();g.moveTo(0,0);g.arc(0,0,wr*.58,k*Math.PI/3,k*Math.PI/3+.35);g.closePath();g.fill()}
    g.fillStyle='#15120f';g.beginPath();g.arc(0,0,wr*.31,0,7);g.fill();g.fillStyle='#d8c8ae';for(let k=0;k<3;k++){g.rotate(Math.PI*2/3);g.fillRect(-1.5,-wr*.31,3,5)}
    const hl=g.createRadialGradient(-wr*.3,-wr*.4,0,0,0,wr);g.rotate(-p.a-Math.PI*2);hl.addColorStop(0,'rgba(255,255,255,.35)');hl.addColorStop(.5,'rgba(255,255,255,0)');g.fillStyle=hl;g.beginPath();g.arc(0,0,wr,0,7);g.fill();
    g.restore()});
  // окошко кассеты
  g.strokeStyle='rgba(255,255,255,.16)';g.lineWidth=1;g.beginPath();g.roundRect(W*.05,H*.1,W*.9,H*.8,6);g.stroke();
  const br=g.createLinearGradient(0,H*.1,0,H*.9);br.addColorStop(0,'rgba(255,255,255,.13)');br.addColorStop(.24,'rgba(255,255,255,.02)');br.addColorStop(.25,'rgba(8,7,6,.35)');br.addColorStop(.78,'rgba(8,7,6,.35)');br.addColorStop(.79,'rgba(235,186,137,.11)');br.addColorStop(1,'rgba(0,0,0,0)');
  g.fillStyle=br;g.beginPath();g.roundRect(W*.05,H*.1,W*.9,H*.8,6);g.fill();
  // головка и ролик
  const up=this.head.x*10,hg=g.createLinearGradient(W/2-16,0,W/2+16,0);hg.addColorStop(0,'#6a6f75');hg.addColorStop(.5,'#f4f5f6');hg.addColorStop(1,'#5a5f65');
  g.fillStyle=hg;g.beginPath();g.roundRect(W/2-15,H-3-up,30,14,3);g.fill();g.fillStyle='#2a2b2e';g.fillRect(W/2-3,H-3-up,6,3);
  g.fillStyle='#0d0d0d';g.beginPath();g.arc(W/2+42,H+4-up,8,0,7);g.fill();
  // оранжевые диоды
  [[14,H-14],[W-30,H-14]].forEach(([x,y])=>{g.shadowColor='#ff7200';g.shadowBlur=S.playing?14:4;g.fillStyle=S.playing?'#ffbc63':'#6a3a10';g.fillRect(x,y,16,4);g.shadowBlur=0});
}};

/* ================= 4. РЕСИВЕР-ТЮНЕР ================= */
const rx={name:'Ресивер-тюнер',w:640,h:226,

html(){return `<div class="rx"><span class="rx-wood" style="left:-20px"></span><span class="rx-wood" style="right:-20px"></span><div class="rx-top">
 <div class="rx-freq"><div class="st">TIME · ST</div><div class="t">00:00</div><div class="mq"><span></span></div><i class="gls"></i></div>
 <div class="rx-dial" role="slider" tabindex="0" aria-label="Позиция в треке"><canvas></canvas><i class="gls"></i></div>
 <div class="rx-sig"><canvas></canvas><i class="gls"></i></div></div>
 <div class="rx-low">
  <button class="rx-pwr" data-a="toggle" aria-label="Пуск или пауза">POWER</button>
  <div class="rx-sel">${PRE.map((p,i)=>`<div><i class="led c"></i><button data-a="preset" data-v="${i}">${p}</button></div>`).join('')}</div>
  <div class="rx-tr"><button class="chb" data-a="prev" aria-label="Назад">${IC.prev}</button><button class="chb" data-a="toggle" aria-label="Пуск или пауза">${IC.pp}</button><button class="chb" data-a="next" aria-label="Вперёд">${IC.next}</button><span class="lb">MODE · TAPE · CD · DIRECT</span></div>
  ${knobHTML('vol','Громкость')}<span class="lbl rx-vlab">VOLUME</span>
  ${knobHTML('fly','Маховик настройки')}<span class="lbl rx-flab">TUNING</span>
  <span class="rx-brand">GLOW R-9</span><span class="screw" style="left:4px;top:4px;width:8px;height:8px"></span><span class="screw" style="right:4px;top:4px;width:8px;height:8px;--r:70deg"></span><span class="screw" style="left:4px;bottom:4px;width:8px;height:8px;--r:5deg"></span><span class="screw" style="right:4px;bottom:4px;width:8px;height:8px;--r:40deg"></span><span class="jack" style="left:120px;top:88px"></span><span class="tx l" style="left:138px;top:92px">PHONES</span><span class="rx-tuned"><i class="led g tnd"></i><span class="tx l" style="position:static">TUNED</span><i class="led a"></i><span class="tx l" style="position:static">AFC</span></span>
 </div><span class="lite"></span></div>`},
mount(r){this.dc=cv($('.rx-dial canvas',r),420,80);this.sc=cv($('.rx-sig canvas',r),96,72);this.k=$('.vol',r);volKnob(this.k);
  this.fk=$('.fly',r);this.fa=0;this.fw=0;this.grab=false;
  knob(this.fk,{free:(d,w)=>{this.fa+=d;A.seekBy(d/360*24);this.fw=w},grab:g=>{this.grab=g;if(g)this.fw=0}});
  const dial=$('.rx-dial',r);dial.addEventListener('pointerdown',e=>{const b=dial.getBoundingClientRect();A.seek((e.clientX-b.left-40*b.width/420)/(b.width*340/420))});
  dial.addEventListener('keydown',e=>{if(e.key==='ArrowRight')A.seekBy(5);if(e.key==='ArrowLeft')A.seekBy(-5)});
  this.leds=$$('.rx-sel .led',r);this.tnd=$('.tnd',r);this.btn=$$('.rx-sel button',r);this.t=$('.rx-freq .t',r);this.mq=$('.rx-freq .mq',r);this.n={x:0,v:0};this.sn={x:0,v:0};this.scale=this.mkScale()},
mkScale(){const c=document.createElement('canvas'),g=cv(c,420,80),W=420,H=80;
  const bg=g.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#0b1a1c');bg.addColorStop(.5,'#123236');bg.addColorStop(1,'#0a1517');g.fillStyle=bg;g.fillRect(0,0,W,H);
  const gl=g.createRadialGradient(W/2,H/2,10,W/2,H/2,W*.6);gl.addColorStop(0,'rgba(120,255,235,.22)');gl.addColorStop(1,'transparent');g.fillStyle=gl;g.fillRect(0,0,W,H);
  g.textAlign='center';const x0=40,x1=380;
  g.fillStyle='#bff9ee';g.strokeStyle='#bff9ee';g.shadowColor='rgba(120,255,230,.8)';g.shadowBlur=4;
  g.font='600 10px Oswald';g.fillText('FM',16,20);g.fillText('MHz',W-16,20);
  for(let m=88;m<=108;m+=.5){const x=x0+(m-88)/20*(x1-x0),maj=m%2===0;g.lineWidth=maj?1.2:.6;g.beginPath();g.moveTo(x,26);g.lineTo(x,maj?36:31);g.stroke();if(maj)g.fillText(m,x,20)}
  g.font='600 9px Oswald';g.fillText('AM',16,66);g.fillText('kHz',W-16,66);
  [530,600,700,800,1000,1200,1400,1600].forEach((k,i)=>{const x=x0+i/7*(x1-x0);g.beginPath();g.moveTo(x,46);g.lineTo(x,53);g.stroke();g.fillText(k,x,66)});
  g.lineWidth=.6;g.beginPath();g.moveTo(x0,40);g.lineTo(x1,40);g.stroke();
  [[0,'rgba(255,240,200,.35)'],[W,'rgba(255,240,200,.35)']].forEach(([bx,c])=>{const hb=g.createRadialGradient(bx,H/2,0,bx,H/2,70);hb.addColorStop(0,c);hb.addColorStop(1,'transparent');g.fillStyle=hb;g.fillRect(0,0,W,H)});
  g.strokeStyle='rgba(220,230,230,.35)';g.lineWidth=.5;g.beginPath();g.moveTo(0,3.5);g.lineTo(W,3.5);g.moveTo(0,H-2.5);g.lineTo(W,H-2.5);g.stroke();g.strokeStyle='#bff9ee';
  g.shadowBlur=0;g.font='500 7px Oswald';g.fillStyle='rgba(190,250,240,.5)';g.fillText('LOG SCALE  ·  0  10  20  30  40  50  60  70  80  90  100',W/2,76);
  return c},
frame(t,dt){
  rotK(this.k,-135+S.vol*270);
  if(!this.grab&&Math.abs(this.fw)>4){this.fa+=this.fw*dt;A.seekBy(this.fw*dt/360*24);this.fw*=Math.exp(-dt*2.2)}else if(!this.grab)this.fw=0;
  rotK(this.fk,this.fa);
  this.leds.forEach((l,i)=>setCls(l,'on',i===S.preset));setCls(this.tnd,'on',S.playing);this.btn.forEach((b,i)=>setCls(b,'down',i===S.preset));
  setText(this.t,fmt(S.pos));marquee(this.mq,`${tk().t} · ${tk().a}`,t);
  // шкала и стрелка с инерцией шнура
  spr(this.n,clamp(S.pos/dur()),dt,60,13);const g=this.dc,x=40+this.n.x*340;g.clearRect(0,0,420,80);g.drawImage(this.scale,0,0,420,80);
  g.shadowColor='rgba(255,60,30,.95)';g.shadowBlur=10;g.fillStyle='#ff4a2a';g.fillRect(x-1.2,6,2.4,68);g.shadowBlur=0;g.fillStyle='rgba(255,220,200,.9)';g.fillRect(x-.4,8,.8,64);
  // сигнал
  spr(this.sn,clamp((AN.L+AN.R)*.75),dt,70,12);const q=this.sc,W=96,H=72;
  const bg=q.createLinearGradient(0,0,0,H);bg.addColorStop(0,'#123236');bg.addColorStop(1,'#0a1517');q.fillStyle=bg;q.fillRect(0,0,W,H);
  q.strokeStyle='#bff9ee';q.fillStyle='#bff9ee';q.shadowColor='rgba(120,255,230,.8)';q.shadowBlur=3;q.lineWidth=1;const cx=W/2,cy=H+8,R=60;
  q.beginPath();q.arc(cx,cy,R,-Math.PI*.78,-Math.PI*.22);q.stroke();for(let k=0;k<=5;k++){const a=-Math.PI*.78+k/5*Math.PI*.56;q.beginPath();q.moveTo(cx+Math.cos(a)*R,cy+Math.sin(a)*R);q.lineTo(cx+Math.cos(a)*(R+6),cy+Math.sin(a)*(R+6));q.stroke()}
  q.font='600 8px Oswald';q.textAlign='center';q.fillText('SIGNAL',cx,H-22);q.shadowBlur=0;
  const a=-Math.PI*.78+clamp(this.sn.x)*Math.PI*.56;q.strokeStyle='#ff6a4a';q.lineWidth=1.2;q.beginPath();q.moveTo(cx,cy);q.lineTo(cx+Math.cos(a)*(R+4),cy+Math.sin(a)*(R+4));q.stroke();
  q.fillStyle=S.playing?'#ffd23f':'#3a3410';q.shadowColor='#ffc400';q.shadowBlur=S.playing?8:0;q.font='600 8px Oswald';q.fillText('STEREO',cx,12);q.shadowBlur=0;
}};

/* ================= 5. ПРОИГРЫВАТЕЛЬ ================= */
const tt={name:'Проигрыватель',w:420,h:384,

html(){return `<div class="tt"><span class="tt-hinge" style="left:70px"></span><span class="tt-hinge" style="right:70px"></span><div class="tt-plate"><canvas></canvas>
 ${knobHTML('vol','Громкость')}<span class="lbl tt-vlab">VOLUME</span>
 <button class="tt-ss" data-a="toggle" aria-label="Старт или стоп">START<br>STOP</button>
 <div class="tt-sp"><button class="s33 down" data-a="spd" data-v="33">33</button><button class="s45" data-a="spd" data-v="45">45</button></div>
 <div class="tt-lcd"><span class="tm">00:00</span><div class="mq"><span></span></div><i class="gls"></i></div>
 <span class="screw slot" style="left:6px;top:96px;--r:10deg;width:8px;height:8px"></span><span class="screw slot" style="right:6px;bottom:96px;--r:60deg;width:8px;height:8px"></span>
</div><span class="lite"></span></div>`},
mount(r){const c=$('canvas',r);this.g=cv(c,396,360);this.k=$('.knob',r);volKnob(this.k);this.rot=0;this.w=0;this.e33=0;this.e45=0;this.arm={x:this.rest,v:0};this.lift={x:0,v:0};this.spd=33;
  this.tm=$('.tm',r);this.mq=$('.mq',r);this.b33=$('.s33',r);this.b45=$('.s45',r);this.onTrack();
  c.addEventListener('pointerdown',e=>{const b=c.getBoundingClientRect(),k=396/b.width,x=(e.clientX-b.left)*k-this.C.x,y=(e.clientY-b.top)*k-this.C.y,d=Math.hypot(x,y);
    if(d>this.Rin&&d<this.Rout+4){A.seek((this.Rout-d)/(this.Rout-this.Rin));if(!S.playing)A.play()}})},
C:{x:166,y:166},P:{x:350,y:58},L:226,Rout:116,Rin:52,rest:1.68,
act(a,v){if(a==='spd'){this.spd=+v;setCls(this.b33,'down',this.spd===33);setCls(this.b45,'down',this.spd===45);return true}},
onTrack(){const R=122,c=document.createElement('canvas'),g=cv(c,R*2,R*2);
  g.fillStyle='#0a0a0b';g.beginPath();g.arc(R,R,R,0,7);g.fill();
  const gaps=[.19,.38,.56,.75];
  for(let r=46;r<R-2;r+=.32){let a;const f=(this.Rout-r)/(this.Rout-this.Rin);
    if(r>this.Rout+1.5)a=.018;else if(r<this.Rin)a=.012;else a=gaps.some(q=>Math.abs(f-q)<.011)?.006:.03+.04*Math.random();
    g.strokeStyle=`rgba(255,255,255,${a})`;g.lineWidth=.2;g.beginPath();g.arc(R,R,r,0,7);g.stroke()}
  gaps.forEach(q=>{const r=this.Rout-q*(this.Rout-this.Rin);g.strokeStyle='rgba(0,0,0,.8)';g.lineWidth=1.4;g.beginPath();g.arc(R,R,r,0,7);g.stroke();g.strokeStyle='rgba(255,255,255,.05)';g.lineWidth=.3;g.beginPath();g.arc(R,R,r+.8,0,7);g.stroke()});
  g.strokeStyle='rgba(255,255,255,.07)';g.lineWidth=.25;g.beginPath();for(let k=0;k<3;k++)g.arc(R,R,47+k*1.6,k,k+5.5);g.stroke();
  g.strokeStyle='rgba(255,255,255,.28)';g.lineWidth=.7;g.beginPath();g.arc(R,R,R-.6,0,7);g.stroke();g.strokeStyle='rgba(0,0,0,.8)';g.lineWidth=1;g.beginPath();g.arc(R,R,R-2,0,7);g.stroke();
  g.save();g.beginPath();g.arc(R,R,44,0,7);g.clip();g.drawImage(cover(tk()),R-44,R-44,88,88);
  for(let k=0;k<500;k++){g.fillStyle=`rgba(255,255,255,${Math.random()*.06})`;g.fillRect(R-44+Math.random()*88,R-44+Math.random()*88,.6,.6)}
  g.strokeStyle='rgba(255,255,255,.3)';g.lineWidth=.4;g.beginPath();g.arc(R,R,41.5,0,7);g.stroke();
  g.fillStyle='rgba(0,0,0,.45)';g.fillRect(R-40,R+22,80,17);g.restore();
  g.font='600 4.6px Oswald';g.fillStyle='rgba(255,255,255,.85)';const ring='GLOW RECORDS  ·  STEREO  ·  ℗ 2026  ·  33⅓ RPM  ·  ';
  for(let i=0;i<ring.length;i++){g.save();g.translate(R,R);g.rotate(-Math.PI*.95+i*Math.PI*1.9/ring.length);g.translate(0,-37);g.fillText(ring[i],0,0);g.restore()}
  g.textAlign='center';g.font='600 6px Oswald';g.fillText(tk().t.toUpperCase().slice(0,22),R,R+29);g.font='500 4.8px Oswald';g.fillText('SIDE A  ·  '+tk().a.toUpperCase().slice(0,18),R,R+36);
  g.fillStyle='#050505';g.beginPath();g.arc(R,R,3,0,7);g.fill();
  this.rec=c;this.mkStatic()},
mkStatic(){const C=this.C,W=396,H=360;
  // платтер и коврик
  const c=document.createElement('canvas'),g=cv(c,W,H);
  g.save();g.filter='blur(10px)';g.fillStyle='rgba(0,0,0,.55)';g.beginPath();g.arc(C.x+5,C.y+9,141,0,7);g.fill();g.restore();
  g.save();g.filter='blur(2px)';g.fillStyle='rgba(0,0,0,.6)';g.beginPath();g.arc(C.x+1,C.y+2,140.5,0,7);g.fill();g.restore();
  const rim=g.createConicGradient(-.6,C.x,C.y);[['#f7f8f9',0],['#8c9196',.1],['#e3e5e7',.2],['#6d7278',.36],['#eef0f1',.5],['#80858b',.62],['#dfe2e5',.78],['#7a7f85',.9],['#f7f8f9',1]].forEach(([q,o])=>rim.addColorStop(o,q));
  g.fillStyle=rim;g.beginPath();g.arc(C.x,C.y,140,0,7);g.fill();
  for(let r=131;r<140;r+=.45){g.strokeStyle=`rgba(${Math.random()<.5?'255,255,255':'0,0,0'},${Math.random()*.08})`;g.lineWidth=.3;g.beginPath();g.arc(C.x,C.y,r,0,7);g.stroke()}
  g.strokeStyle='rgba(255,255,255,.85)';g.lineWidth=.6;g.beginPath();g.arc(C.x,C.y,139.6,0,7);g.stroke();
  g.strokeStyle='rgba(0,0,0,.45)';g.lineWidth=.8;g.beginPath();g.arc(C.x,C.y,136,0,7);g.stroke();
  const mat=g.createRadialGradient(C.x,C.y,100,C.x,C.y,131);mat.addColorStop(0,'#0f0f11');mat.addColorStop(1,'#1c1c1f');g.fillStyle=mat;g.beginPath();g.arc(C.x,C.y,131,0,7);g.fill();
  g.strokeStyle='rgba(0,0,0,.9)';g.lineWidth=1;g.beginPath();g.arc(C.x,C.y,131,0,7);g.stroke();
  for(let r=123;r<131;r+=1.4){g.strokeStyle='rgba(255,255,255,.04)';g.lineWidth=.5;g.beginPath();g.arc(C.x,C.y,r,0,7);g.stroke()}
  g.save();g.filter='blur(2.5px)';g.strokeStyle='rgba(0,0,0,.95)';g.lineWidth=3;g.beginPath();g.arc(C.x+1,C.y+1.5,122.5,0,7);g.stroke();g.restore();
  this.plat=c;
  // блики винила (свет сверху слева)
  const s=document.createElement('canvas'),q=cv(s,W,H);q.save();q.beginPath();q.arc(C.x,C.y,121.5,0,7);q.arc(C.x,C.y,45,0,7,true);q.clip('evenodd');
  const wedge=(w,al,col)=>{const cg=q.createConicGradient(0,C.x,C.y),st=[];[.125,.625].forEach(m=>{st.push([m-w*4,0],[m-w,al*.35],[m,al],[m+w,al*.35],[m+w*4,0])});
    cg.addColorStop(0,`rgba(${col},0)`);st.sort((a,b)=>a[0]-b[0]).forEach(([o,a])=>cg.addColorStop(clamp(o),`rgba(${col},${a})`));cg.addColorStop(1,`rgba(${col},0)`);q.fillStyle=cg;q.fillRect(0,0,W,H)};
  wedge(.012,.32,'255,255,255');wedge(.03,.07,'255,255,255');
  q.globalCompositeOperation='lighter';
  const ir=q.createConicGradient(0,C.x,C.y);[[.1,'rgba(80,160,255,0)'],[.115,'rgba(80,160,255,.06)'],[.122,'rgba(255,240,180,.0)'],[.13,'rgba(255,120,200,.05)'],[.145,'rgba(255,120,200,0)'],[.6,'rgba(80,160,255,0)'],[.615,'rgba(80,160,255,.05)'],[.635,'rgba(255,120,200,.04)'],[.65,'rgba(255,120,200,0)']].forEach(([o,c2])=>ir.addColorStop(o,c2));q.fillStyle=ir;q.fillRect(0,0,W,H);
  const amb=q.createLinearGradient(C.x-120,C.y-120,C.x+120,C.y+120);amb.addColorStop(0,'rgba(255,255,255,.05)');amb.addColorStop(1,'rgba(255,255,255,0)');q.fillStyle=amb;q.fillRect(0,0,W,H);q.restore();
  this.sheen=s;
  // основание тонарма, подставка, антискейтинг
  const b=document.createElement('canvas'),k=cv(b,W,H),P=this.P;
  k.save();k.filter='blur(4px)';k.fillStyle='rgba(0,0,0,.5)';k.beginPath();k.arc(P.x+3,P.y+5,27,0,7);k.fill();k.restore();
  const bc=k.createConicGradient(-.7,P.x,P.y);[['#fafbfb',0],['#8a8f95',.18],['#e8eaec',.36],['#70757b',.55],['#f2f3f4',.72],['#888d93',.88],['#fafbfb',1]].forEach(([q2,o])=>bc.addColorStop(o,q2));k.fillStyle=bc;k.beginPath();k.arc(P.x,P.y,26,0,7);k.fill();
  for(let r=8;r<26;r+=.5){k.strokeStyle=`rgba(${Math.random()<.5?'255,255,255':'0,0,0'},${Math.random()*.07})`;k.lineWidth=.3;k.beginPath();k.arc(P.x,P.y,r,0,7);k.stroke()}
  k.strokeStyle='rgba(255,255,255,.9)';k.lineWidth=.6;k.beginPath();k.arc(P.x,P.y,25.6,Math.PI*.9,Math.PI*1.9);k.stroke();k.strokeStyle='rgba(0,0,0,.5)';k.beginPath();k.arc(P.x,P.y,25.6,-.2,Math.PI*.85);k.stroke();
  k.fillStyle='#1c1d20';k.beginPath();k.arc(P.x,P.y,17,0,7);k.fill();k.strokeStyle='rgba(255,255,255,.18)';k.lineWidth=.6;for(let a2=0;a2<Math.PI*2;a2+=Math.PI/24){k.beginPath();k.moveTo(P.x+Math.cos(a2)*14.5,P.y+Math.sin(a2)*14.5);k.lineTo(P.x+Math.cos(a2)*16.6,P.y+Math.sin(a2)*16.6);k.stroke()}
  k.font='600 4px Oswald';k.fillStyle='#4a4f55';k.textAlign='center';k.fillText('HEIGHT',P.x-30,P.y+30);
  // подставка
  const rp={x:356,y:292};k.save();k.filter='blur(2px)';k.fillStyle='rgba(0,0,0,.5)';k.beginPath();k.arc(rp.x+2,rp.y+3,8,0,7);k.fill();k.restore();
  const rg=k.createRadialGradient(rp.x-2,rp.y-2,0,rp.x,rp.y,8);rg.addColorStop(0,'#fff');rg.addColorStop(1,'#6d7278');k.fillStyle=rg;k.beginPath();k.arc(rp.x,rp.y,7,0,7);k.fill();
  k.fillStyle='#151518';k.beginPath();k.roundRect(rp.x-8,rp.y-9,16,6,2);k.fill();k.strokeStyle='#cfd3d7';k.lineWidth=1.6;k.beginPath();k.arc(rp.x,rp.y-11,6,Math.PI*1.05,Math.PI*1.95);k.stroke();
  // антискейтинг
  k.save();k.translate(312,28);k.filter='blur(1.5px)';k.fillStyle='rgba(0,0,0,.45)';k.beginPath();k.arc(1.5,2.5,9,0,7);k.fill();k.filter='none';
  const ag=k.createConicGradient(-.7,0,0);[['#fff',0],['#8a8f95',.25],['#eef0f1',.5],['#7a7f85',.75],['#fff',1]].forEach(([q2,o])=>ag.addColorStop(o,q2));k.fillStyle=ag;k.beginPath();k.arc(0,0,8.5,0,7);k.fill();
  k.strokeStyle='#2a2b2e';k.lineWidth=.5;for(let i=0;i<40;i++){const a2=i/40*Math.PI*2;k.beginPath();k.moveTo(Math.cos(a2)*7.5,Math.sin(a2)*7.5);k.lineTo(Math.cos(a2)*8.5,Math.sin(a2)*8.5);k.stroke()}
  k.fillStyle='#c0392b';k.fillRect(-.6,-7,1.2,4);k.restore();k.textAlign='center';k.font='600 5.5px Oswald';k.fillStyle='#4a4f55';k.fillText('ANTI-SKATE',312,45);k.fillText('CUE',379,138);
  // лифт: прорезь
  k.fillStyle='#16171a';k.beginPath();k.roundRect(375,96,8,30,3);k.fill();k.strokeStyle='rgba(255,255,255,.6)';k.lineWidth=.5;k.beginPath();k.roundRect(375,96,8,30,3);k.stroke();
  this.armBase=b},
stylusR(a){const P=this.P;return Math.hypot(P.x+Math.cos(a)*this.L-this.C.x,P.y+Math.sin(a)*this.L-this.C.y)},
angFor(r){let lo=this.rest,hi=2.75;for(let k=0;k<22;k++){const m=(lo+hi)/2;this.stylusR(m)>r?lo=m:hi=m}return(lo+hi)/2},
drawArm(g,a,lift,shadow){const P=this.P,L=this.L;g.save();
  if(shadow){g.translate(4+lift*10,7+lift*12);g.filter=`blur(${2+lift*3}px)`;g.globalAlpha=.42-lift*.12}
  g.translate(P.x,P.y);g.rotate(a);
  const cyl=(x,y,w,h,c)=>{if(shadow){g.fillStyle='#000'}else{const q=g.createLinearGradient(0,y,0,y+h);(c||[['#3a3d41',0],['#9aa0a6',.12],['#ffffff',.3],['#d7dadd',.45],['#8a8f95',.75],['#4a4e53',.92],['#2a2c2f',1]]).forEach(([cc,o])=>q.addColorStop(o,cc));g.fillStyle=q}g.beginPath();g.roundRect(x,y,w,h,Math.min(3,h/3));g.fill()};
  // противовес
  cyl(-58,-11,30,22);if(!shadow){g.fillStyle='rgba(0,0,0,.55)';for(let i=0;i<10;i++)g.fillRect(-57+i*1.2,-11,.5,22);
    g.strokeStyle='rgba(0,0,0,.6)';g.lineWidth=.4;for(let i=0;i<=8;i++){g.beginPath();g.moveTo(-44+i*1.8,-11);g.lineTo(-44+i*1.8,i%4?-8.5:-6.5);g.stroke()}
    g.fillStyle='#222';g.font='600 3.6px Oswald';g.fillText('0',-45,-3.5);g.fillText('1',-38,-3.5);g.fillText('2',-31,-3.5)}
  cyl(-28,-6,6,12,[['#0b0b0c',0],['#3a3a3e',.35],['#111',1]]);
  cyl(-22,-2.6,22,5.2);
  // трубка
  cyl(0,-3,L-24,6);if(!shadow){g.fillStyle='rgba(255,255,255,.75)';g.fillRect(2,-2.1,L-28,.7)}
  // головка
  g.translate(L,0);g.rotate(.38);
  cyl(-30,-2.8,8,5.6);
  if(!shadow){const sh=g.createLinearGradient(0,-8,0,8);sh.addColorStop(0,'#5d6268');sh.addColorStop(.25,'#f2f3f4');sh.addColorStop(.6,'#b9bdc2');sh.addColorStop(1,'#4a4e53');g.fillStyle=sh}else g.fillStyle='#000';
  g.beginPath();g.moveTo(-23,-7);g.lineTo(6,-8);g.lineTo(8,-5);g.lineTo(8,5);g.lineTo(6,8);g.lineTo(-23,7);g.closePath();g.fill();
  if(!shadow){g.strokeStyle='rgba(0,0,0,.35)';g.lineWidth=.5;g.stroke();
    const cb=g.createLinearGradient(0,-5,0,5);cb.addColorStop(0,'#3a3b3f');cb.addColorStop(.3,'#141416');cb.addColorStop(1,'#050506');g.fillStyle=cb;g.beginPath();g.roundRect(-11,-5,17,10,1.5);g.fill();
    g.fillStyle='#b0302a';g.fillRect(-1,-5,7,10);g.fillStyle='rgba(255,255,255,.9)';g.font='600 3.2px Oswald';g.fillText('GLOW',-10,1.2);
    [[-14,-4.5],[-14,4.5]].forEach(([x,y])=>{const sc=g.createRadialGradient(x-.4,y-.4,0,x,y,1.4);sc.addColorStop(0,'#fff');sc.addColorStop(1,'#6d7278');g.fillStyle=sc;g.beginPath();g.arc(x,y,1.3,0,7);g.fill()});
    ['#d33','#2a2','#33d','#eee'].forEach((c,k)=>{g.strokeStyle=c;g.lineWidth=.6;g.beginPath();g.moveTo(-22,-3+k*2);g.bezierCurveTo(-18,-4+k*2.4,-15,-3+k*2,-11,-3.5+k*2.3);g.stroke()});
    g.strokeStyle='#e8c56a';g.lineWidth=.6;g.beginPath();g.moveTo(5,0);g.lineTo(9.5,0);g.stroke();g.fillStyle='#fff';g.beginPath();g.arc(9.6,0,.6,0,7);g.fill()}
  g.strokeStyle=shadow?'#000':'#d6d9dc';g.lineWidth=1.8;g.lineCap='round';g.beginPath();g.moveTo(-6,-8);g.quadraticCurveTo(-10,-14,-20,-17);g.stroke();
  if(!shadow){g.strokeStyle='rgba(255,255,255,.8)';g.lineWidth=.5;g.beginPath();g.moveTo(-6,-8.6);g.quadraticCurveTo(-10,-14.4,-19,-17.6);g.stroke()}
  g.restore()},
frame(t,dt){
  rotK(this.k,-135+S.vol*270);setText(this.tm,fmt(S.pos));marquee(this.mq,`${tk().a} — ${tk().t}`,t);
  const target=S.playing?(this.spd===33?200:270)*Math.PI/180:0;this.w+=(target-this.w)*Math.min(1,dt*(S.playing?1.6:.9));this.rot+=this.w*dt;
  if(S.playing){this.e33+=200*Math.PI/180*dt;this.e45+=270*Math.PI/180*dt}
  const f=clamp(S.pos/dur()),onRec=S.playing||S.pos>.4,ta=onRec?this.angFor(this.Rout-f*(this.Rout-this.Rin)):this.rest;
  spr(this.arm,ta,dt,S.playing?40:14,S.playing?12:8);spr(this.lift,S.playing?0:1,dt,40,10);
  const g=this.g,C=this.C,W=396,H=360;g.clearRect(0,0,W,H);
  g.drawImage(this.plat,0,0,W,H);
  // стробоскоп: два ряда, каждый замирает на своей скорости
  [[137.6,90,this.rot-this.e33],[133.4,72,this.rot-this.e45]].forEach(([r,n,off])=>{for(let k=0;k<n;k++){const a=off+k*Math.PI*2/n;g.save();g.translate(C.x+Math.cos(a)*r,C.y+Math.sin(a)*r);g.rotate(a);g.fillStyle='rgba(25,25,30,.82)';g.fillRect(-1.1,-.9,2.2,1.8);g.fillStyle='rgba(255,255,255,.5)';g.fillRect(-1.1,-.9,2.2,.35);g.restore()}});
  // пластинка
  g.save();g.translate(C.x,C.y);g.rotate(this.rot);g.drawImage(this.rec,-122,-122,244,244);g.restore();
  g.save();g.globalCompositeOperation='screen';g.drawImage(this.sheen,0,0,W,H);g.restore();
  // ось
  const sp=g.createRadialGradient(C.x-1.2,C.y-1.2,0,C.x,C.y,4.2);sp.addColorStop(0,'#fff');sp.addColorStop(.5,'#c9cdd1');sp.addColorStop(1,'#5d6268');
  g.fillStyle='rgba(0,0,0,.5)';g.beginPath();g.arc(C.x+1.2,C.y+1.6,4,0,7);g.fill();g.fillStyle=sp;g.beginPath();g.arc(C.x,C.y,3.8,0,7);g.fill();
  // лампа стробоскопа
  const lp={x:C.x-104,y:C.y+104};g.save();g.globalCompositeOperation='screen';const lg=g.createRadialGradient(lp.x,lp.y,0,lp.x,lp.y,26);lg.addColorStop(0,S.playing?'rgba(255,140,60,.85)':'rgba(120,60,30,.3)');lg.addColorStop(1,'rgba(255,120,40,0)');g.fillStyle=lg;g.beginPath();g.arc(lp.x,lp.y,26,0,7);g.fill();g.restore();
  g.drawImage(this.armBase,0,0,W,H);
  // тонарм: тень, контакт, сам тонарм, шарнир
  const a=this.arm.x,lift=this.lift.x;this.drawArm(g,a,lift,true);
  if(lift<.25){const sx=this.P.x+Math.cos(a)*this.L,sy=this.P.y+Math.sin(a)*this.L;const cs=g.createRadialGradient(sx+1,sy+1,0,sx+1,sy+1,4);cs.addColorStop(0,'rgba(0,0,0,.6)');cs.addColorStop(1,'rgba(0,0,0,0)');g.fillStyle=cs;g.beginPath();g.arc(sx+1,sy+1,4,0,7);g.fill()}
  this.drawArm(g,a,lift,false);
  const P=this.P;g.save();g.filter='blur(2px)';g.fillStyle='rgba(0,0,0,.5)';g.beginPath();g.arc(P.x+2,P.y+3,11,0,7);g.fill();g.restore();
  const gm=g.createRadialGradient(P.x-3,P.y-4,0,P.x,P.y,11);gm.addColorStop(0,'#fff');gm.addColorStop(.35,'#d5d8db');gm.addColorStop(.8,'#6d7278');gm.addColorStop(1,'#3a3d41');g.fillStyle=gm;g.beginPath();g.arc(P.x,P.y,10.5,0,7);g.fill();
  g.strokeStyle='rgba(0,0,0,.5)';g.lineWidth=.6;g.beginPath();g.arc(P.x,P.y,7,0,7);g.stroke();g.fillStyle='#1d1e20';g.beginPath();g.arc(P.x,P.y,2.2,0,7);g.fill();
  // рычаг микролифта
  const ly=lift>.5?99:115;g.fillStyle='rgba(0,0,0,.4)';g.fillRect(374,ly+2,12,9);const lv=g.createLinearGradient(373,0,385,0);lv.addColorStop(0,'#6d7278');lv.addColorStop(.5,'#fff');lv.addColorStop(1,'#6d7278');g.fillStyle=lv;g.beginPath();g.roundRect(373,ly,12,8,2);g.fill();
}};


/* ================= 6. МАТРИЧНЫЙ 90-х ================= */
const mx={name:'Матричный 90-х',w:560,h:240,

html(){return `<div class="mx"><span class="mx-handle"></span><span class="mx-mount" style="left:140px"></span><span class="mx-mount" style="right:140px"></span><span class="mx-front"></span><span class="mx-seam" style="left:34px;width:92px;top:12px"></span><span class="mx-seam" style="right:34px;width:92px;top:12px"></span><span class="mx-boss" style="left:132px;bottom:16px"></span><span class="mx-boss" style="right:132px;bottom:16px"></span><div class="mx-gr mx-gl"><span class="mx-spk"></span><span class="mx-tw"></span><span class="mx-mesh"></span><span class="mx-badge">2-WAY</span></div><div class="mx-gr mx-grr"><span class="mx-spk"></span><span class="mx-tw"></span><span class="mx-mesh"></span><span class="mx-badge">2-WAY</span></div>
 <div class="mx-mid"><div class="mx-brand"><span>GLOW MX-95</span><em>DIGITAL · DOT MATRIX</em></div>
  <div class="mx-lcdw"><div class="scr"><canvas class="flt" style="filter:drop-shadow(1px 2px 1px rgba(40,50,10,.35))"></canvas><i class="gls lt"></i></div></div>
  <div class="mx-row">
   <button class="mxb" data-a="vdn" aria-label="Тише"><b>VOL−</b></button>
   <button class="mxb" data-a="prev" aria-label="Назад">${IC.prev}</button>
   <div class="mx-jog" tabindex="0" role="slider" aria-label="Перемотка"><div class="kr"></div><i class="mx-jl"></i><button class="mx-play" data-a="toggle" aria-label="Пуск или пауза"><i class="led g"></i>${IC.pp}</button></div>
   <button class="mxb" data-a="next" aria-label="Вперёд">${IC.next}</button>
   <button class="mxb" data-a="vup" aria-label="Громче"><b>VOL+</b></button>
  </div>
  <div class="mx-row" style="margin-top:8px">
   <button class="mxb mx-bass" data-a="bass" aria-label="Усиление баса" style="width:62px"><i class="led a"></i><b>BASS BOOST</b></button>
   <button class="mxb" data-a="disp" aria-label="Режим экрана" style="width:52px"><b>DISPLAY</b></button>
   <button class="mxb" data-a="stop" aria-label="Стоп" style="width:52px"><b>STOP</b></button>
  </div></div><span class="lite"></span></div>`},
mount(r){this.g=cv($('canvas',r),276,76);this.lo=document.createElement('canvas');this.lo.width=92;this.lo.height=25;this.lq=this.lo.getContext('2d',{willReadFrequently:true});
  this.px=new Float32Array(92*25);this.jog=$('.mx-jog',r);this.ja=0;this.gr=$$('.mx-gr',r);this.led=$('.mx-play .led',r);this.bl=$('.mx-bass .led',r);
  knob(this.jog,{free:d=>{this.ja+=d;A.seekBy(d/360*30)}});},
act(a){if(a==='vup')A.vol(S.vol+.05);else if(a==='vdn')A.vol(S.vol-.05);else if(a==='bass')A.preset(S.preset===3?0:3);else return;return true},
frame(t,dt){
  rotK(this.jog,this.ja);setCls(this.led,'on',S.playing);setCls(this.bl,'on',S.preset===3);
  const pump=1+AN.kick*.035*(S.preset===3?1.8:1);this.gr.forEach(e=>e.style.setProperty('--pump',pump.toFixed(3)));
  const q=this.lq,W=92,H=25;q.clearRect(0,0,W,H);q.fillStyle='#000';q.textBaseline='top';
  q.font='8px "Glow Pixel"';const s=`${tk().t} - ${tk().a}`,sw=q.measureText(s).width+24;
  const x=sw-24>W?Math.round(-(t*16)%sw):0;q.fillText(s,x,0);if(sw-24>W)q.fillText(s,x+sw,0);
  if(S.volShow>0){S.volShow-=dt;q.fillText('VOL',0,12);const n=Math.round(S.vol*16);for(let k=0;k<16;k++)q.fillRect(28+k*4,22-Math.round(k*.6),3,Math.round(k*.6)+3-(k<n?0:2)||1)}
  else if(S.disp===2){q.fillText(fmt(S.pos),0,12);q.fillText('TR'+String(S.i+1).padStart(2,'0'),56,12)}
  else{q.fillText(fmt(S.pos),0,12);q.fillRect(0,22,Math.round(40*clamp(S.pos/dur())),2);
    if(S.disp===0){for(let i=0;i<12;i++){const v=Math.round(clamp(AN.b[i*2+1])*13);q.fillRect(46+i*4,25-v,3,v)}}
    else{[AN.L,AN.R].forEach((v,j)=>{const n=Math.round(clamp(v)*22);for(let k=0;k<n;k++)q.fillRect(46+k*2,12+j*7,1,5)})}}
  if(S.playing){q.beginPath();q.moveTo(86,12);q.lineTo(86,20);q.lineTo(91,16);q.fill()}else{q.fillRect(85,12,2,8);q.fillRect(89,12,2,8)}
  const d=q.getImageData(0,0,W,H).data,g=this.g,p=3;g.clearRect(0,0,276,76);
  for(let i=0;i<W*H;i++){const on=d[i*4+3]>110?1:0,v=this.px[i];this.px[i]=on>v?v+(on-v)*Math.min(1,dt*22):v+(on-v)*Math.min(1,dt*7)}
  g.fillStyle='rgba(30,45,10,.07)';for(let y=0;y<H;y++)for(let x2=0;x2<W;x2++)g.fillRect(x2*p+1,y*p+1,2.4,2.4);
  g.fillStyle='rgba(30,45,10,.22)';for(let i=0;i<W*H;i++){const v=this.px[i];if(v>.05){g.globalAlpha=v;g.fillRect((i%W)*p+1.9,Math.floor(i/W)*p+1.9,2.4,2.4)}}
  g.fillStyle='#1b260c';for(let i=0;i<W*H;i++){const v=this.px[i];if(v>.05){g.globalAlpha=v*.92;g.fillRect((i%W)*p+1,Math.floor(i/W)*p+1,2.4,2.4)}}
  g.globalAlpha=1;
}};

/* ================= 7. ПРИБОРНАЯ ПАНЕЛЬ ================= */
const db={name:'Приборная панель',w:700,h:270,

html(){return `<div class="db"><div class="db-dash"></div><div class="db-stitch"></div><div class="db-stitch b"></div><div class="db-amb"></div>
 <div class="db-keys"><button class="hk on" data-a="none" aria-label="Медиа">${IC.note}</button><button class="hk" data-a="disp" aria-label="Режим"><b>DISP</b></button><button class="hk" data-a="eq" aria-label="Эквалайзер"><b>EQ</b></button><button class="hk" data-a="none" aria-label="Домой">${IC.home}</button></div>
 <div class="db-bez"><div class="db-scr"><div class="db-bg"></div><div class="db-ui">
   <div class="db-cov"></div>
   <div class="db-col"><div class="db-src">Glow · Локальная медиатека</div><div class="db-t"></div><div class="db-a"></div>
    <div class="db-bar" role="slider" tabindex="0" aria-label="Позиция"><i></i></div><div class="db-tm"><span class="e">0:00</span><span class="eq">FLAT</span><span class="l">0:00</span></div>
    <div class="db-ctl"><button data-a="prev" aria-label="Назад">${IC.prev}</button><button class="pp" data-a="toggle" aria-label="Пуск или пауза">${IC.play}</button><button data-a="next" aria-label="Вперёд">${IC.next}</button><canvas class="db-spec"></canvas></div>
   </div></div><div class="db-clock">12:00</div><i class="gls"></i></div></div>
 <div class="db-ring"></div>${knobHTML('vol','Громкость')}
 <button class="hk db-mute" data-a="mute" aria-label="Без звука"><b>MUTE</b></button>
 <span class="lite" style="border-radius:34px 34px 20px 20px"></span><div class="db-vent a"></div><div class="db-vent b"></div><span class="db-vtab" style="left:200px"></span><span class="db-vtab" style="right:200px"></span><button class="db-haz" data-a="haz" aria-label="Аварийка"><i></i></button><span class="tx" style="left:600px;top:162px">VOL · PUSH ⏻</span>
</div>`},
mount(r){this.root=r;this.haz=$('.db-haz',r);this.k=$('.knob',r);volKnob(this.k);this.ring=$('.db-ring',r);this.bg=$('.db-bg',r);this.cov=$('.db-cov',r);this.t=$('.db-t',r);this.a=$('.db-a',r);
  this.bar=$('.db-bar i',r);this.e=$('.db-tm .e',r);this.l=$('.db-tm .l',r);this.eq=$('.db-tm .eq',r);this.pp=$('.db-ctl .pp',r);this.clock=$('.db-clock',r);this.mute=$('.db-mute',r);
  this.sg=cv($('.db-spec',r),70,26);const bar=$('.db-bar',r);bar.addEventListener('pointerdown',e=>{const b=bar.getBoundingClientRect();A.seek((e.clientX-b.left)/b.width)});
  bar.addEventListener('keydown',e=>{if(e.key==='ArrowRight')A.seekBy(5);if(e.key==='ArrowLeft')A.seekBy(-5)});this.onTrack()},
onTrack(){const c=cover(tk());this.bg.style.backgroundImage=this.cov.style.backgroundImage=`url(${tk().url})`;setText(this.t,tk().t);setText(this.a,tk().a)},
act(a){if(a==='eq'){A.preset((S.preset+1)%6);return true}if(a==='haz'){this.hz=!this.hz;return true}},
frame(t,dt){
  setCls(this.haz,'on',this.hz&&(t*1.6%1)<.5);this.root.style.setProperty('--amb',`hsl(${tk().h} 80% 68%)`);
  rotK(this.k,-135+S.vol*270);this.ring.style.setProperty('--v',S.mute?0:S.vol);setCls(this.mute,'on',S.mute);
  this.bar.style.width=(clamp(S.pos/dur())*100).toFixed(2)+'%';setText(this.e,fmt(S.pos));setText(this.l,fmt(dur()));setText(this.eq,'EQ '+PRE[S.preset]);
  const ic=S.playing?IC.pause:IC.play;if(this.pp._ic!==ic){this.pp.innerHTML=ic;this.pp._ic=ic}
  const d=new Date();setText(this.clock,d.getHours()+':'+String(d.getMinutes()).padStart(2,'0'));
  this.cov.style.transform=`scale(${1+AN.kick*.015})`;
  const g=this.sg;g.clearRect(0,0,70,26);g.fillStyle='rgba(255,255,255,.85)';for(let i=0;i<14;i++){const v=clamp(AN.b[i*2])*24+1;g.beginPath();g.roundRect(i*5,26-v,3,v,1.5);g.fill()}
}};

/* ================= 8. NIGHT DRIVE ================= */
const nd={name:'Night Drive',w:700,h:270,

eqMode:false,
html(){const T=[['prev',IC.rew,'SEEK−'],['stop',IC.stop,'STOP'],['pause',IC.pause,'PAUSE'],['play',IC.play,'PLAY'],['next',IC.ff,'SEEK+']];
 return `<div class="nd"><div class="nd-rim"></div><div class="nd-body"></div><div class="nd-rail"></div><div class="nd-rail lo"></div>
 <span class="nd-logo">Glow</span><span class="nd-model">ND-1 · NIGHT DRIVE · 4×55W</span><span class="nd-slot"></span><span class="nd-slotlab">CD · FLAC · HI-RES</span>
 <span class="nd-screw" style="left:44px;top:18px"></span><span class="nd-screw" style="right:44px;top:18px"></span>
 <div class="nd-face"></div>
 <span class="nd-vent" style="left:8px"></span><span class="nd-vent r" style="right:8px"></span>
 <span class="nd-spill" style="left:-20px"></span><span class="nd-spill" style="right:-20px"></span>
 <span class="nd-slash" style="left:24px;transform:rotate(-50deg)"></span><span class="nd-slash" style="right:24px;transform:rotate(50deg)"></span>
 <button class="ndk side" style="top:64px" data-a="stop" aria-label="Стоп и в начало">${IC.eject}</button>
 <button class="ndk side nd-eq" style="top:122px" data-a="eqm" aria-label="Пресеты эквалайзера"><svg viewBox="0 0 24 24"><path d="M4 14h3v6H4zM10.5 8h3v12h-3zM17 11h3v9h-3zM4 10h3v2H4zM10.5 4h3v2h-3zM17 7h3v2h-3z"/></svg></button>
 <span class="nd-lab" style="left:60px;top:109px">OPEN</span><span class="nd-lab" style="left:60px;top:167px">EQ · BANK</span>
 <span class="nd-usb" style="top:180px"></span><span class="nd-aux" style="top:177px"></span><span class="nd-mic" style="top:182px"></span><span class="nd-lab" style="left:56px;top:193px">USB  AUX  MIC</span>
 <div class="nd-well"></div><div class="nd-ticks"></div><div class="nd-rspill"></div><div class="nd-ring"></div>${knobHTML('vol','Громкость')}
 <span class="nd-lab" style="left:162px;top:52px">VOL · PUSH PWR</span>
 <span class="nd-ir"></span>
 <div class="nd-win"><div class="nd-win2"><div class="scr"><canvas class="flt"></canvas><i class="gls"></i></div></div></div>
 <div class="nd-tray"></div>
 <div class="nd-menu"><button class="ndk" data-a="disp" aria-label="Режим экрана"><svg viewBox="0 0 24 24"><path d="M4 6h16v2H4zM4 11h16v2H4zM4 16h16v2H4z"/></svg></button></div>
</div>`},
tray(){const T=[['prev',IC.rew,'SEEK−'],['stop',IC.stop,'STOP'],['pause',IC.pause,'PAUSE'],['play',IC.play,'PLAY'],['next',IC.ff,'SEEK+']];
  this.tr.innerHTML=this.eqMode?PRE.map((p,i)=>`<button class="ndk k-eq" data-a="preset" data-v="${i}" aria-label="Пресет ${p}"><b>${p}</b></button>`).join('')
   :T.map(([a,ic,l])=>`<button class="ndk k-${a}" data-a="${a}" aria-label="${l}">${ic}<small>${l}</small></button>`).join('');
  this.pl=$('.k-play',this.tr);this.pa=$('.k-pause',this.tr);this.eqk=$$('.k-eq',this.tr)},
mount(r){this.k=$('.knob',r);volKnob(this.k);this.r=r;this.ring=$('.nd-ring',r);this.sp=$('.nd-rspill',r);this.g=cv($('canvas',r),354,118);this.tr=$('.nd-tray',r);
  { const c=$('canvas',r); c.style.cursor='pointer'; c.addEventListener('pointerdown',e=>{const b=c.getBoundingClientRect(),k=354/b.width,x=(e.clientX-b.left)*k,y=(e.clientY-b.top)*k;if(y>92)A.seek((x-14)/(354-28))}); }this.eqb=$('.nd-eq',r);this.eqShow=0;this.pk=new Float32Array(48);this.tray()},
act(a){if(a==='eqm'){this.eqMode=!this.eqMode;this.tray();return true}if(a==='preset'){A.preset(arguments[1]);this.eqShow=1.6;return true}},
frame(t,dt){
  rotK(this.k,-135+S.vol*270);const v=S.mute?0:S.vol;this.ring.style.setProperty('--v',v);this.sp.style.setProperty('--v',v);
  setCls(this.eqb,'on',this.eqMode);
  if(this.pl){setCls(this.pl,'on',S.playing);setCls(this.pa,'on',!S.playing&&S.pos>.3)}
  this.eqk.forEach((k,i)=>setCls(k,'on',i===S.preset));
  const g=this.g,W=354,H=118,CY='#47faff',PU='#e386ff',GH='rgba(71,250,255,.06)';g.clearRect(0,0,W,H);
  const bg=g.createLinearGradient(0,0,W,H);bg.addColorStop(0,'#050509');bg.addColorStop(.65,'#0c0814');bg.addColorStop(1,'#090710');g.fillStyle=bg;g.fillRect(0,0,W,H);
  // строка статуса
  g.font='600 8px Oswald';g.textBaseline='alphabetic';const st=[['BT',1],['ST',S.playing],['RPT',0],['RND',0],['LOUD',S.preset===3],['EQ',S.preset>0]];
  let sx=14;st.forEach(([s,on])=>{g.fillStyle=on?'rgba(227,134,255,.95)':'rgba(227,134,255,.16)';g.shadowColor=PU;g.shadowBlur=on?6:0;g.fillText(s,sx,13);sx+=g.measureText(s).width+9});
  g.textAlign='right';g.fillStyle='rgba(71,250,255,.55)';g.shadowBlur=0;g.fillText('TRK '+String(S.i+1).padStart(2,'0')+' · '+PRE[S.preset],W-14,13);g.textAlign='left';
  // иконка
  g.fillStyle=CY;g.shadowColor='#00cfff';g.shadowBlur=9;
  if(S.playing){g.beginPath();g.moveTo(14,22);g.lineTo(14,40);g.lineTo(28,31);g.fill()}else{g.fillRect(14,22,5,18);g.fillRect(23,22,5,18)}
  let right=fmt(S.pos).replace(/^0/,'')+' / '+fmt(dur()).replace(/^0/,'');
  if(S.volShow>0){S.volShow-=dt;right='VOL '+String(Math.round(S.vol*40)).padStart(2,'0')}else if(this.eqShow>0){this.eqShow-=dt;right='EQ '+PRE[S.preset]}
  g.font='italic 17px "Share Tech Mono"';g.textAlign='right';g.shadowBlur=0;g.fillStyle='rgba(227,134,255,.07)';g.fillText('8:88 / 8:88',W-14,38);
  g.shadowColor='#cd53ff';g.shadowBlur=8;g.fillStyle=PU;g.fillText(right,W-14,38);g.textAlign='left';
  const rw=Math.max(g.measureText('8:88 / 8:88').width,g.measureText(right).width),box=W-14-rw-12-38;
  g.save();g.beginPath();g.rect(38,16,box,30);g.clip();g.font='italic 27px "Share Tech Mono"';
  const s=tk().t.toUpperCase(),sw=g.measureText(s).width+50,scroll=sw-50>box,x=scroll?38-(t*34)%sw:38;
  g.fillStyle=CY;g.shadowColor='#00cfff';g.shadowBlur=10;g.fillText(s,x,41);if(scroll)g.fillText(s,x+sw,41);g.restore();
  // спектр
  const n=48,X=14,bw=(W-28)/n,top=50,bot=H-14,h=bot-top,seg=S.disp===1?7:15,sh=(S.disp===1?h/2:h)/seg;
  const grad=g.createLinearGradient(0,bot,0,top);grad.addColorStop(0,'#1fd7ff');grad.addColorStop(.26,'#56f6ff');grad.addColorStop(.55,'#8c74f4');grad.addColorStop(.9,'#e45eff');
  // призрачные сегменты
  g.shadowBlur=0;g.fillStyle='rgba(120,140,255,.045)';
  if(S.disp!==2)for(let i=0;i<n;i++)for(let k=0;k<seg;k++){if(S.disp===1){g.fillRect(X+i*bw+1,top+h/2-(k+1)*sh+1,bw-2.2,sh-1.5)}else g.fillRect(X+i*bw+1,bot-(k+1)*sh+1,bw-2.2,sh-1.5)}
  if(S.disp===2){g.strokeStyle=grad;g.lineWidth=2;g.shadowColor=PU;g.shadowBlur=8;g.beginPath();for(let k=0;k<128;k++){const xx=X+k*(W-28)/127,yy=top+h/2+clamp(AN.w[k],-1,1)*h*.45;k?g.lineTo(xx,yy):g.moveTo(xx,yy)}g.stroke()}
  else{g.fillStyle=grad;g.shadowColor='rgba(0,170,255,.7)';g.shadowBlur=5;const mir=S.disp===1;
    for(let i=0;i<n;i++){const fi=i/(n-1)*(NB-1),i0=Math.floor(fi),vv=clamp(AN.b[i0]*(1-(fi-i0))+AN.b[Math.min(NB-1,i0+1)]*(fi-i0));this.pk[i]=Math.max(vv,this.pk[i]-dt*.5);
      const on=Math.round(vv*seg);
      for(let k=0;k<on;k++){if(mir){g.globalAlpha=1;g.fillRect(X+i*bw+1,top+h/2-(k+1)*sh+1,bw-2.2,sh-1.5);g.globalAlpha=.4;g.fillRect(X+i*bw+1,top+h/2+k*sh+1,bw-2.2,sh-1.5);g.globalAlpha=1}else g.fillRect(X+i*bw+1,bot-(k+1)*sh+1,bw-2.2,sh-1.5)}
      if(!mir){const p=Math.round(this.pk[i]*seg);if(p>0){g.fillStyle='#ffb8ff';g.fillRect(X+i*bw+1,bot-p*sh+1,bw-2.2,1.3);g.fillStyle=grad}}}}
  // прогресс
  g.shadowBlur=0;g.fillStyle='rgba(73,234,252,.18)';g.fillRect(X,H-7,W-28,1.2);const pf=clamp(S.pos/dur());g.fillStyle='rgba(73,234,252,.75)';g.shadowColor='#00cfff';g.shadowBlur=6;g.fillRect(X,H-7,(W-28)*pf,1.2);
  g.beginPath();g.arc(X+(W-28)*pf,H-6.4,2,0,7);g.fill();g.shadowBlur=0;
}};


/* ---------- каркас Glow ---------- */
const SKINS = { hu, vu, cd, rx, tt, mx, db, nd };
export const SKIN_IDS = Object.keys(SKINS);
export const SCALES = [0.75, 1, 1.25, 1.5];
// Прозрачные поля вокруг устройства: под мягкие тени и ручку «Матричного» над корпусом.
const PAD = { x: 34, top: 22, bottom: 58 }, EXTRA_TOP = { mx: 38 };
const CLASSIC = { w: 400, h: 164 }; // 1.32.1: выше на 24 px, чтобы меню по ПКМ влезало целиком

let skin = null, root = null, raf = 0, lt = 0, fontsP = null, gen = 0;

export const miniSkinId = () => (SKINS[settings.miniSkin] ? settings.miniSkin : 'classic');
const miniScale = () => (SCALES.includes(+settings.miniScale) ? +settings.miniScale : 1);

/** Логический размер окна мини-плеера для скина. */
export function miniGeom(id = miniSkinId(), k = miniScale()) {
  const top = settings.miniTop !== false;
  if (!SKINS[id]) return { w: CLASSIC.w, h: CLASSIC.h, top, skin: false };
  const s = SKINS[id];
  return {
    w: Math.round((s.w + PAD.x * 2) * k),
    h: Math.round((s.h + PAD.top + PAD.bottom + (EXTRA_TOP[id] || 0)) * k),
    top, skin: true,
  };
}

function fonts() {
  if (!fontsP) {
    const list = ['500 10px Oswald', '600 10px Oswald', '700 10px Oswald', '10px "Share Tech Mono"', '700 10px "Glow Orbitron"', '600 10px "Glow Inter"', '10px "Glow Pixel"'];
    fontsP = Promise.race([Promise.all(list.map((f) => document.fonts.load(f).catch(() => null))), new Promise((r) => setTimeout(r, 1500))]);
  }
  return fontsP;
}

function stop() { if (raf) cancelAnimationFrame(raf); raf = 0; }
function start() {
  if (raf || !skin || !GS.mini || document.hidden) return;
  lt = performance.now();
  raf = requestAnimationFrame(frame);
}
let errs = 0;
function frame(now) {
  raf = 0;
  if (!skin || !GS.mini || document.hidden) return;
  const dt = Math.min(0.05, Math.max(0, (now - lt) / 1000));
  lt = now;
  const t = now / 1000;
  try {
    readState();
    if (syncTrack()) skin.onTrack?.();
    analyse(t, dt);
    skin.frame(t, dt);
  } catch (e) { if (errs++ < 3) console.warn('mini skin frame', e); }
  raf = requestAnimationFrame(frame);
}
document.addEventListener('visibilitychange', () => { if (!document.hidden) start(); });

/* ---------- окно: клики сквозь прозрачные поля и проверка размера (1.32.1) ---------- */
let hitT = 0, fixTries = 0, want = null;
/** Сообщить Rust, где у окна «твёрдое» устройство (и открытое меню); остальное пропускает клики. */
function sendHit() {
  clearTimeout(hitT);
  hitT = setTimeout(() => {
    if (!skin || !root || !GS.mini) { invoke('mini_hit', { rects: [] }).catch(() => {}); return; }
    let u = null;
    for (const el of [root, ...root.querySelectorAll('*')]) {
      const r = el.getBoundingClientRect();
      if (!r.width || !r.height) continue;
      u = u ? { l: Math.min(u.l, r.left), t: Math.min(u.t, r.top), r: Math.max(u.r, r.right), b: Math.max(u.b, r.bottom) } : { l: r.left, t: r.top, r: r.right, b: r.bottom };
    }
    const rects = [];
    if (u) rects.push([Math.max(0, u.l), Math.max(0, u.t), Math.min(innerWidth, u.r) - Math.max(0, u.l), Math.min(innerHeight, u.b) - Math.max(0, u.t)]);
    const m = $('#menu');
    if (m && !m.classList.contains('hidden')) { const r = m.getBoundingClientRect(); rects.push([r.left - 6, r.top - 6, r.width + 12, r.height + 12]); }
    const tst = $('#toast');
    if (tst && tst.classList.contains('show')) { const r = tst.getBoundingClientRect(); if (r.width) rects.push([r.left, r.top, r.width, r.height]); }
    invoke('mini_hit', { rects }).catch(() => {});
  }, 40);
}
const menuEl = $('#menu');
if (menuEl) new MutationObserver(() => { if (skin) sendHit(); }).observe(menuEl, { attributes: true, attributeFilter: ['class'] });
// Если Windows не дал окну нужный размер (так было у тестера с проигрывателем) — просим ещё раз.
function checkSize() {
  if (!GS.mini || !want) return;
  if ((Math.abs(innerWidth - want.w) > 3 || Math.abs(innerHeight - want.h) > 3) && fixTries < 3) {
    fixTries++;
    invoke('mini_geom', want).catch(() => {});
  }
}
addEventListener('resize', () => { if (GS.mini && want) { setTimeout(checkSize, 250); if (skin) sendHit(); } });

/** Показать выбранный скин (или классический мини-плеер) и подогнать окно. Вызывать при входе в мини и при смене настроек. */
export async function applyMiniSkin() {
  const my = ++gen;
  stop();
  const host = $('#mini-skin'), id = miniSkinId(), on = GS.mini && id !== 'classic';
  if (!host) return;
  want = GS.mini ? miniGeom(id) : null;
  fixTries = 0;
  if (GS.mini) { invoke('mini_geom', want).catch(() => {}); setTimeout(checkSize, 400); setTimeout(checkSize, 1200); }
  if (!on) {
    document.body.classList.remove('mini-skinned');
    host.innerHTML = ''; skin = null; root = null;
    invoke('mini_hit', { rects: [] }).catch(() => {});
    return;
  }
  await fonts();
  if (my !== gen || !GS.mini) return;
  const s = SKINS[id], k = miniScale();
  S.scale = k;
  S.disp = (+settings.miniDisp || 0) % 3;
  readState(); syncTrack(true);
  document.body.classList.add('mini-skinned');
  host.style.padding = `${(PAD.top + (EXTRA_TOP[id] || 0)) * k}px ${PAD.x * k}px ${PAD.bottom * k}px`;
  host.innerHTML = `<div class="dev sk-${id}" style="zoom:${k}">${s.html()}</div>`;
  root = host.firstElementChild;
  skin = s;
  try { s.mount(root); } catch (e) { console.warn('mini skin mount', e); }
  start();
  requestAnimationFrame(() => setTimeout(sendHit, 60));
}

/** Выход из мини-плеера: останавливаем отрисовку и убираем устройство. */
export function leaveMiniSkin() {
  gen++;
  want = null;
  invoke('mini_hit', { rects: [] }).catch(() => {});
  stop();
  skin = null; root = null;
  const host = $('#mini-skin');
  if (host) host.innerHTML = '';
  document.body.classList.remove('mini-skinned');
}

const NAMES = () => [['classic', 'Классический'], ...SKIN_IDS.map((k) => [k, SKINS[k].name])];

/** ПКМ по мини-плееру: скин, масштаб, «поверх окон», обычное окно. */
export function miniMenu(e, setMini) {
  e.preventDefault();
  const id = miniSkinId(), k = miniScale(), top = settings.miniTop !== false;
  const b = (m, text, on = false, title = '') => `<button class="mm-b${on ? ' on' : ''}" data-m="${m}"${title ? ` title="${title}"` : ''}>${text}</button>`;
  const html = `<div class="mm">
    <div class="mm-grid">${NAMES().map(([key, name]) => b(`skin:${key}`, name, key === id)).join('')}</div>
    <div class="mm-row"><span class="mm-l">Масштаб</span>${SCALES.map((v) => b(`scale:${v}`, `${Math.round(v * 100)}%`, v === k)).join('')}</div>
    <div class="mm-row">${b('shuffle', 'Перемешать', GS.shuffle)}${b('repeat', { off: 'Повтор: нет', all: 'Повтор: очередь', one: 'Повтор: трек' }[GS.repeat] || 'Повтор: нет', GS.repeat !== 'off')}${b('cont', 'Похожие дальше', settings.autoContinue !== false, 'Когда очередь кончилась — тот же исполнитель, жанр и любимые')}</div>
    <div class="mm-row">${b('top', 'Поверх окон', top)}${b('full', 'Обычное окно')}</div></div>`;
  showMenu(html, e.clientX, e.clientY, (cmd) => {
    if (cmd.startsWith('skin:')) {
      settings.miniSkin = cmd.slice(5);
      if (settings.miniSkin !== 'classic' && !settings.miniSkinHint) { settings.miniSkinHint = true; toast('Ручки крутятся мышью и колесом. ПКМ — другой скин'); }
    } else if (cmd.startsWith('scale:')) settings.miniScale = +cmd.slice(6);
    else if (cmd === 'top') settings.miniTop = !top;
    else if (cmd === 'full') { setMini(false); return; }
    else if (cmd === 'shuffle') { toggleShuffle(); return; }
    else if (cmd === 'repeat') { cycleRepeat(); return; }
    else if (cmd === 'cont') { settings.autoContinue = settings.autoContinue === false; saveSettings(); toast(settings.autoContinue ? 'После очереди — похожие треки' : 'После очереди — стоп', 1400); return; }
    saveSettings();
    applyMiniSkin();
  });
}

/** Обработчики на контейнере скинов: кнопки устройства и перетаскивание окна за корпус. */
export function bindMiniSkins(setMini) {
  const host = $('#mini-skin');
  if (!host) return;
  host.addEventListener('click', (e) => {
    const b = e.target.closest('[data-a]');
    if (!b || !skin || !root || !root.contains(b)) return;
    const a = b.dataset.a, v = b.dataset.v;
    if (skin.act?.(a, v)) return;
    if (A[a]) A[a](v);
  });
  host.addEventListener('pointerdown', () => { acted = 0; }, true);
  host.addEventListener('pointerdown', (e) => {
    if (e.button !== 0 || e.defaultPrevented || acted) return;
    if (e.target.closest('button, [data-a], input, [role="slider"], [tabindex]')) return;
    const w = TAURI?.window?.getCurrentWindow?.();
    if (w) w.startDragging().catch(() => {});
  });
  host.addEventListener('contextmenu', (e) => miniMenu(e, setMini));
}
