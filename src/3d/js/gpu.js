// время видеокарты по частям кадра: каждый кадр меряется одна часть, ответ приходит через несколько кадров
const NM = { pre: 'экраны и отражения', main: 'сцена', air: 'дым', post: 'обработка' };
export class Gpu {
  constructor(gl) { this.gl = gl; this.x = gl.getExtension('EXT_disjoint_timer_query_webgl2'); this.t = {}; this.q = []; this.n = 0; this.cpu = 0; this.on = null; }
  reset() { this.t = {}; this.cpu = 0; }
  frame(list) { this.pick = list[this.n++ % list.length]; this.t0 = performance.now(); if (!this.x) return; const { gl, x } = this;
    while (this.q.length && gl.getQueryParameter(this.q[0][1], gl.QUERY_RESULT_AVAILABLE)) { const [k, q] = this.q.shift(), v = gl.getQueryParameter(q, gl.QUERY_RESULT) / 1e6; gl.deleteQuery(q); if (!gl.getParameter(x.GPU_DISJOINT_EXT) && v < 1000) this.t[k] = this.t[k] === undefined ? v : this.t[k] * .8 + v * .2; } }
  begin(k) { if (!this.x || k !== this.pick || this.q.length > 12) return; const q = this.gl.createQuery(); this.gl.beginQuery(this.x.TIME_ELAPSED_EXT, q); this.on = [k, q]; }
  end() { if (!this.on) return; this.gl.endQuery(this.x.TIME_ELAPSED_EXT); this.q.push(this.on); this.on = null; }
  done() { const v = performance.now() - this.t0; this.cpu = this.cpu ? this.cpu * .95 + v * .05 : v; }
  text() { const f = v => v.toFixed(1).replace('.', ','), l = Object.keys(NM).filter(k => this.t[k] !== undefined).map(k => NM[k] + ' ' + f(this.t[k])); return (l.length ? 'Видеокарта, мс: ' + l.join(', ') + '. ' : '') + 'Процессор ' + f(this.cpu) + ' мс.'; }
}
