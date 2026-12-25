import * as THREE from 'three';
import { Reflector } from 'three/addons/objects/Reflector.js';
import { rng } from '../core/math';
import { Backdrop, type Scene2D } from './backdrop';

export type { Scene2D as Backdrop } from './backdrop';

const GLSL_NOISE = /* glsl */ `
float h21(vec2 p){ p=fract(p*vec2(123.34,456.21)); p+=dot(p,p+45.32); return fract(p.x*p.y); }
float vn(vec2 p){ vec2 i=floor(p), f=fract(p); f=f*f*(3.-2.*f); return mix(mix(h21(i),h21(i+vec2(1,0)),f.x),mix(h21(i+vec2(0,1)),h21(i+vec2(1,1)),f.x),f.y); }`;

const PETAL_VERT = /* glsl */ `
attribute vec4 aSeed; uniform float uTime, uWind; varying float vShade, vNear; varying vec2 vP;
mat3 rot(vec3 k,float a){ float c=cos(a),s=sin(a); return mat3(c+k.x*k.x*(1.-c),k.y*k.x*(1.-c)+k.z*s,k.z*k.x*(1.-c)-k.y*s,k.x*k.y*(1.-c)-k.z*s,c+k.y*k.y*(1.-c),k.z*k.y*(1.-c)+k.x*s,k.x*k.z*(1.-c)+k.y*s,k.y*k.z*(1.-c)-k.x*s,c+k.z*k.z*(1.-c)); }
void main(){
  vec3 B=vec3(11.,5.2,11.); float t=uTime*(.55+.5*aSeed.w);
  vec3 p=aSeed.xyz*B; p.y-=t*.42; p.x-=t*.45*uWind; p.z-=t*.2*uWind;
  p.x+=.35*sin(t*1.3+aSeed.x*40.); p.z+=.3*cos(t*1.1+aSeed.z*40.);
  p=mod(p,B)-B*vec3(.5,0.,.5);
  float ax=length(p.xz); p.xz*=max(1.,(1.05+.5*aSeed.y)/max(ax,.05));
  // Nothing drifts through the view between lens and figure
  vec2 cd=cameraPosition.xz, dir=normalize(cd); float al=dot(p.xz,dir); vec2 sd=vec2(-dir.y,dir.x); float off=dot(p.xz,sd), lane=.75; if(al>0.&&abs(off)<lane) p.xz+=sd*(off<0.?-1.:1.)*(lane-abs(off))*1.6;
  vec3 k=normalize(aSeed.xyz-.5); mat3 R=rot(k,t*(1.4+2.*aSeed.w)+aSeed.x*9.);
  vec3 n=R*vec3(0.,0.,1.); vShade=.55+.45*abs(n.y); vP=position.xy;
  vec4 v=viewMatrix*vec4(p,1.); vNear=smoothstep(1.6,2.6,-v.z);
  gl_Position=projectionMatrix*viewMatrix*vec4(p+R*(position*(.75+.9*aSeed.w)*vNear),1.); }`;

/** Everything around the figure: painted backdrop, falling petals and the wet stone floor. */
export class Environment {
  group = new THREE.Group();
  backdrop = new Backdrop();
  petals: THREE.Mesh; fallen: THREE.InstancedMesh;
  ground: Reflector; private gm: THREE.ShaderMaterial;
  private petalU = { uTime: { value: 0 }, uWind: { value: 1 } };
  kind: Scene2D = 'temple';
  /** whether the floor mirror is redrawn this frame */
  reflectNow = true;
  /** resolves once the painted atlas is decoded */
  get ready() { return this.backdrop.ready; }

  constructor(_renderer: THREE.WebGLRenderer, private scene: THREE.Scene) {
    /* Petals: long, notched, slightly folded */
    const pg = new THREE.InstancedBufferGeometry(), shape = [[0, -0.024, 0], [0.0085, -0.013, 0.003], [0.0135, 0.001, 0.005], [0.0105, 0.015, 0.004], [0.003, 0.025, 0.001], [0, 0.018, 0], [-0.004, 0.022, 0.001], [-0.0105, 0.013, 0.004], [-0.012, -0.001, 0.005], [-0.0075, -0.014, 0.003]];
    pg.setAttribute('position', new THREE.Float32BufferAttribute(shape.flat(), 3)); pg.setIndex([0, 1, 5, 1, 2, 5, 2, 3, 5, 3, 4, 5, 5, 6, 7, 5, 7, 8, 5, 8, 9, 5, 9, 0]);
    const n = 170, seeds = new Float32Array(n * 4), R = rng(77); for (let k = 0; k < n * 4; k++) seeds[k] = R();
    pg.setAttribute('aSeed', new THREE.InstancedBufferAttribute(seeds, 4)); pg.instanceCount = n;
    this.petals = new THREE.Mesh(pg, new THREE.ShaderMaterial({ uniforms: this.petalU, side: THREE.DoubleSide, vertexShader: PETAL_VERT, fragmentShader: 'varying float vShade, vNear; varying vec2 vP; void main(){ float two=step(0.,vP.x+.12*vP.y); vec3 c=mix(vec3(.60,.21,.36),vec3(.90,.47,.62),smoothstep(.62,.7,vShade)*(.55+.45*two)); gl_FragColor=vec4(c*(.8+8.*abs(vP.y)),1.); }' }));
    this.petals.frustumCulled = false; this.petals.layers.set(1);
    const flat = new THREE.BufferGeometry(); flat.setAttribute('position', pg.getAttribute('position')); flat.setIndex(pg.index);
    this.fallen = new THREE.InstancedMesh(flat, new THREE.MeshBasicMaterial({ color: 0xffffff, side: THREE.DoubleSide, fog: false }), 110);
    const o = new THREE.Object3D(), col = new THREE.Color(); for (let k = 0; k < 110; k++) { const a = R() * 6.28, d = 0.55 + 6.5 * Math.sqrt(R()); o.position.set(Math.cos(a) * d, 0.006, Math.sin(a) * d); o.rotation.set(-Math.PI / 2 + (R() - 0.5) * 0.5, (R() - 0.5) * 0.5, R() * 6.28); o.scale.setScalar(1 + 0.9 * R()); o.updateMatrix(); this.fallen.setMatrixAt(k, o.matrix); this.fallen.setColorAt(k, col.set(0xb86d8c).lerp(new THREE.Color(0xe59ab6), R())); }
    this.fallen.layers.set(1);

    /* Wet dark stone */
    this.ground = new Reflector(new THREE.CircleGeometry(95, 64), {
      textureWidth: 768, textureHeight: 768, clipBias: 0.001, multisample: 0,
      shader: {
        name: 'WetStone',
        uniforms: { color: { value: null }, tDiffuse: { value: null }, textureMatrix: { value: null }, uTime: { value: 0 }, uFeet: { value: [new THREE.Vector4(0, 0, 0, 1), new THREE.Vector4(0, 0, 0, 1)] }, uBase: { value: new THREE.Color() }, uGlint: { value: new THREE.Color() }, uFar: { value: new THREE.Color() }, uRefl: { value: 1 } },
        vertexShader: 'uniform mat4 textureMatrix; varying vec4 vUvP; varying vec3 vW; void main(){ vUvP=textureMatrix*vec4(position,1.); vec4 w=modelMatrix*vec4(position,1.); vW=w.xyz; gl_Position=projectionMatrix*viewMatrix*w; }',
        fragmentShader: /* glsl */ `uniform sampler2D tDiffuse; uniform float uTime,uRefl; uniform vec4 uFeet[2]; uniform vec3 uBase,uFar,uGlint; varying vec4 vUvP; varying vec3 vW; ${GLSL_NOISE}
        void main(){
          vec2 g=vW.xz; vec3 D=cameraPosition-vW; float dist=length(D), rd=length(g); vec3 V=D/dist; vec2 fw=normalize(D.xz), sd=vec2(fw.y,-fw.x);
          // Irregular flagstones: nearest and second nearest of jittered centres
          vec2 q=g*vec2(1.25,1.25)+.05*(vec2(vn(g*4.),vn(g*4.+7.))-.5), qi=floor(q), qf=q-qi, id=vec2(0.), best=vec2(0.); float d1=9., edge=9.;
          for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 n=vec2(float(i),float(j)), o=n+.5+.42*(vec2(h21(qi+n),h21(qi+n+31.7))*2.-1.)-qf; float d=dot(o,o); if(d<d1){ d1=d; best=o; id=qi+n; } }
          for(int j=-1;j<=1;j++) for(int i=-1;i<=1;i++){ vec2 n=vec2(float(i),float(j)), o=n+.5+.42*(vec2(h21(qi+n),h21(qi+n+31.7))*2.-1.)-qf, e=o-best; if(dot(e,e)>1e-4) edge=min(edge,dot(.5*(best+o),normalize(e))); }
          float px=length(fwidth(q))*.5, seen=1.-smoothstep(.10,.6,px), joint=(1.-smoothstep(0.,.012+px*.9,edge))*seen, tone=mix(.5,h21(id+5.),seen), tilt=mix(.5,h21(id+17.),seen);
          // Long vertical reflections: each stone tilts the mirror a little, water breaks it sideways
          vec2 v=vec2(dot(g,sd),dot(g,fw)); float near=1.-smoothstep(4.,16.,dist), br=mix(.5,vn(vec2(v.x*11.,v.y*2.+uTime*.05)),near), fine=mix(.5,vn(vec2(v.x*30.,v.y*5.-uTime*.08)),near);
          vec2 s=vUvP.xy/vUvP.w; float len=.016+.045*near; s.x+=(fine-.5)*.012*near; s.y+=((br-.5)*.7+(tilt-.5)*1.5)*len;
          vec3 r=vec3(0.); for(int i=-3;i<=3;i++) r+=texture2D(tDiffuse,vec2(s.x+float(i)*.0006,clamp(s.y+float(i)*len*.36,.002,.998))).rgb*(i==0?.22:.13);
          float fr=mix(.14,1.,pow(1.-max(V.y,0.),4.)), wet=smoothstep(.30,.78,tone*.75+.35*vn(g*1.7+4.));
          vec3 c=uBase*(.55+.7*tone)*(.9+.2*vn(g*14.));
          c+=r*fr*uRefl*mix(.16,.74,wet);
          // Moonlight pooled on the wettest stones, gathered around the figure
          float gl=smoothstep(.58,.8,tone*.6+br*.4)*smoothstep(.3,.7,vn(vec2(v.x*3.1+9.,v.y*.5))); c+=uGlint*gl*(.35+.65*fine)*fr*uRefl*exp(-rd*.36)*1.5;
          c*=1.-.8*joint; c+=uGlint*.22*fr*seen*smoothstep(.012+px*.9,.02+px*1.6,edge)*(1.-smoothstep(.02+px*1.6,.034+px*2.6,edge))*step(.62,tilt);
          float ao=1.; for(int k=0;k<2;k++){ vec2 d=g-uFeet[k].xz; float h=uFeet[k].y; ao*=1.-uFeet[k].w*.86*exp(-dot(d,d)/(.02+h*.25))/(1.+h*9.); } c*=ao;
          c=mix(c,uFar*mix(.62,1.,smoothstep(20.,90.,rd)),smoothstep(8.,45.,rd)*.8);
          gl_FragColor=vec4(c,1.);
        }`,
      },
    });
    const mirror = this.ground.onBeforeRender; this.ground.onBeforeRender = (...a) => { if (this.reflectNow) mirror.apply(this.ground, a); };
    this.ground.rotation.x = -Math.PI / 2; this.gm = this.ground.material as THREE.ShaderMaterial;
    this.group.add(this.backdrop.group, this.backdrop.ring, this.petals, this.fallen, this.ground);
    scene.add(this.group); this.set('temple');
  }
  set(k: Scene2D) {
    this.kind = k; this.backdrop.set(k); this.mistVisible = this.mistOn;
    const [base, far, glint] = { temple: [0x100f19, 0x443f5e, 0xc6a6cc], enso: [0x120f14, 0x544b59, 0xd2b6c4], studio: [0x2b2930, 0x46434d, 0x8d8894] }[k];
    this.gm.uniforms.uBase.value.set(base); this.gm.uniforms.uFar.value.set(far); this.gm.uniforms.uGlint.value.set(glint);
  }
  private mistOn = true;
  /** -1 / +1: side the moonlight comes from on screen */
  get moonSide() { return this.backdrop.moonSide; }
  set moonVisible(v: boolean) { this.backdrop.moonVisible = v; }
  get moonVisible() { return this.backdrop.moonVisible; }
  set mistVisible(v: boolean) { this.mistOn = v; this.backdrop.mistGroup.visible = v && this.kind !== 'studio'; }
  get mistVisible() { return this.mistOn; }
  set petalsVisible(v: boolean) { this.petals.visible = this.fallen.visible = v; }
  get petalsVisible() { return this.petals.visible; }
  set reflections(v: number) { this.gm.uniforms.uRefl.value = v; }
  set wind(v: number) { this.petalU.uWind.value = v; }
  setReflectionSize(n: number) { this.ground.getRenderTarget().setSize(n, n); }

  update(dt: number, cam: THREE.PerspectiveCamera, azimuth: number, feet: THREE.Vector3[]) {
    this.petalU.uTime.value += dt; this.gm.uniforms.uTime.value += dt;
    this.backdrop.update(dt, cam, azimuth, this.petalU.uWind.value);
    feet.forEach((f, k) => { const u = this.gm.uniforms.uFeet.value[k] as THREE.Vector4; u.set(f.x, Math.max(0, f.y - 0.11), f.z, 1); });
  }
}
