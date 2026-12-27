// Glow для ПК — outglsl.js (2.4): картина «Цвета обложки» для обоев и заставки. Общее (шум, обложка, волны) — SCAPE_HEAD.
// Шёлковые полотна света: цвет берётся из обложки, бас качает складки, удары пускают по ним блик.

export const FLOW_FS = `
void main(){
  vec2 p = vec2(gl_FragCoord.x, R.y*px-gl_FragCoord.y)/px, uv = p/R; float as = R.x/R.y; vec2 q = vec2(uv.x*as,uv.y);
  float t = T*.045; vec3 col = vec3(.006,.007,.011)+textureLod(art,vec2(.5),5.).rgb*.035;
  // three folds, each further and softer
  for (int i=0;i<3;i++) {
    float k = float(i), z = 1.+k*.55; vec2 w = vec2(F2(q*.9*z+vec2(t*1.3,k*7.)),F2(q*.8*z+vec2(k*3.,-t)))-.5;
    float y = .52+(.14-.13*k)+.30*w.x+.10*sin(q.x*1.35*z+t*3.+k*2.1)*(1.+.5*bass);
    float d = uv.y-y, side = smoothstep(-.36-.05*k,.0,d)*smoothstep(.42,.0,d);
    float fold = .5+.5*sin((d*9.+w.y*7.+q.x*.8)*(1.6+k*.4)); fold = mix(.35,1.,fold*fold);
    vec3 c = textureLod(art,clamp(vec2(uv.x*.8+.1+w.y*.35,.22+k*.28+w.x*.4),.04,.96),2.5).rgb; c = up(sat(c,1.2),.82);
    float rim = exp(-abs(d)*mix(46.,20.,k*.5)); 
    col += c*(side*fold*(.30-.07*k)+rim*(.34-.09*k)*(.7+.8*(k<.5?bass:k<1.5?mid:high)));
    for (int n=0;n<4;n++) { float x = wa[n]*.42; col += c*rim*ws[n]*exp(-sq((abs(uv.x-.5)-x)*7.))*exp(-wa[n]*1.3)*.8*play; }
  }
  col *= mix(1.,.72,sq(length((uv-.5)*vec2(1.05,1.2))*1.25)); col = 1.-exp(-col*1.35);
  o = vec4(min(max(col,0.),1.)+dn(gl_FragCoord.xy),1.);
}`;
