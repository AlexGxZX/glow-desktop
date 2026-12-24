// Зеркало на стене: комната снимается в маленький куб по одной грани за кадр, а луч уточняется по стенам,
// поэтому отражение стоит на своих местах и почти ничего не стоит видеокарте.
import * as THREE from './lib/three.module.js';
import { U } from './mats.js';

export class Glass {
  constructor(mesh, lo, hi, size = 1024) {
    this.mesh = mesh; this.i = 0; this.n = 0; this.t = 0; this.dirty = true; this.fr = new THREE.Frustum(); this.M = new THREE.Matrix4(); this.s = null; this.p = new THREE.Vector3();
    this.rt = new THREE.WebGLCubeRenderTarget(size, { type: THREE.HalfFloatType, generateMipmaps: true, minFilter: THREE.LinearMipmapLinearFilter, anisotropy: 4 }); this.cc = new THREE.CubeCamera(.3, 90, this.rt);
    this.u = { t: { value: this.rt.texture }, c: { value: this.p }, lo: { value: new THREE.Vector3(...lo) }, hi: { value: new THREE.Vector3(...hi) }, on: { value: 0 } };
    mesh.material = new THREE.ShaderMaterial({ uniforms: this.u, vertexShader: 'varying vec3 p,n;varying vec2 v;void main(){v=uv-.5;vec4 w=modelMatrix*vec4(position,1.);p=w.xyz;n=normalize(mat3(modelMatrix)*normal);gl_Position=projectionMatrix*viewMatrix*w;}',
      fragmentShader: `varying vec3 p,n;varying vec2 v;uniform samplerCube t;uniform vec3 c,lo,hi;uniform float on;
      void main(){float e=length(v)*2.;vec3 N=normalize(n),d=normalize(p-cameraPosition);
        // фацет по краю: узкая скошенная полоса ломает отражение
        float b=smoothstep(.915,.925,e);N=normalize(N+(e>.001?mat3(1.,0.,0.,0.,1.,0.,0.,0.,1.)*vec3(-v.x,v.y,0.)/max(e,.01)*b*.42:vec3(0.)));
        vec3 r=reflect(d,N),a=max((lo-p)/r,(hi-p)/r);float k=min(min(a.x,a.y),a.z);vec3 q=p+r*k-c;
        vec3 o=textureCube(t,q).rgb*vec3(.86,.90,.89)*on;float l=smoothstep(.012,.0,abs(e-.92));o=o*(1.+.25*b)+o*l*.6+vec3(.004,.006,.006);o*=1.-.25*smoothstep(.985,1.,e);gl_FragColor=vec4(o,1.);}` });
  }
  // одна грань за вызов; грань, глядящая в стену, не нужна
  tick(R, scene, cam, dt = 0) {
    this.t += dt; if (!this.s) { this.mesh.updateWorldMatrix(true, false); this.p.setFromMatrixPosition(this.mesh.matrixWorld); this.p.z -= 1.2; this.cc.position.copy(this.p); this.cc.updateMatrixWorld(true); this.s = new THREE.Sphere(this.p.clone(), 3); }
    if (cam.position.z > this.p.z + 1 || cam.position.distanceTo(this.p) > 60) return; this.M.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse); if (!this.fr.setFromProjectionMatrix(this.M).intersectsSphere(this.s)) return;
    if (this.dirty) { this.dirty = false; this.i = 0; this.n = 0; } else if (this.n >= 5 && this.t < .5) return; this.t = 0; this.n++;
    const c = this.cc; if (c.coordinateSystem !== R.coordinateSystem) { c.coordinateSystem = R.coordinateSystem; c.updateCoordinateSystem(); c.updateMatrixWorld(true); }
    const f = [0, 1, 2, 3, 5][this.i++ % 5], rt = R.getRenderTarget(), au = R.shadowMap.autoUpdate, on = U.uReflTOn.value, vis = this.mesh.visible; R.shadowMap.autoUpdate = false; U.uReflTOn.value = 0; this.mesh.visible = false;
    try { R.setRenderTarget(this.rt, f); R.clear(); R.render(scene, c.children[f]); } finally { R.setRenderTarget(rt); R.shadowMap.autoUpdate = au; U.uReflTOn.value = on; this.mesh.visible = vis; } if (this.n >= 5) this.u.on.value = 1;
  }
}
