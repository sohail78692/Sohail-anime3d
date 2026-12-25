import * as THREE from 'three';
import { FXAAShader } from 'three/addons/shaders/FXAAShader.js';
import { shared } from '../character/materials';
import { ready } from './prime';

/**
 * Scene -> multisampled target -> "ink and light" pass (edge light, crease lines, highlight roll-off, display encoding) -> FXAA.
 * The scene is stored display-encoded and clamped, so bright pixels cannot break the multisample resolve into specks.
 */
export class Post {
  readonly scene: THREE.WebGLRenderTarget;
  private mid: THREE.WebGLRenderTarget; private quad: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>; private stage = new THREE.Scene(); private cam = new THREE.OrthographicCamera(-1, 1, 1, -1, 0, 1);
  private ink: THREE.ShaderMaterial; private aa: THREE.ShaderMaterial;

  constructor(private r: THREE.WebGLRenderer) {
    this.scene = this.target(4);
    this.mid = new THREE.WebGLRenderTarget(4, 4, { depthBuffer: false });
    this.ink = new THREE.ShaderMaterial({
      depthTest: false, depthWrite: false, defines: { TAPS: 24 },
      uniforms: { tC: { value: null }, tZ: { value: null }, uPx: { value: new THREE.Vector2() }, uNear: { value: 0.1 }, uFar: { value: 200 }, uW: { value: 2 }, uExp: { value: 1 }, uRimC: shared.rimColor, uRimP: shared.rimPower, uDir: shared.rimDir, uGrade: { value: 1 } },
      vertexShader: 'varying vec2 vUv; void main(){ vUv=uv; gl_Position=vec4(position.xy,0.,1.); }',
      fragmentShader: /* glsl */ `varying vec2 vUv; uniform sampler2D tC, tZ; uniform vec2 uPx; uniform float uNear,uFar,uW,uExp,uRimP,uGrade; uniform vec3 uRimC,uDir;
      float Z(vec2 p){ float d=texture2D(tZ,p).x; return uNear*uFar/(uFar-d*(uFar-uNear)); }
      void main(){
        vec4 s=texture2D(tC,vUv); vec3 c=s.rgb;
        if(s.a<.5){
          float z=Z(vUv), lit=0., all=0., dip=0.; vec2 w=uPx*uW;
          // Two staggered rings of taps, so the line keeps an even weight along slanted edges
          for(int i=0;i<TAPS;i++){
            float a=(float(i)+.5)*.5235988, k=1.; if(i>11){ a+=.2617994; k=.78; } vec2 o=vec2(cos(a),sin(a)); float zi=Z(vUv+o*w*k), gap=smoothstep(.04,.085,zi-z), side=max(0.,dot(o,uDir.xy));
            lit+=gap*side; all+=gap; if(i<12) dip+=clamp(z-zi,-.02,.02);
          }
          lit*=12./float(TAPS); all*=12./float(TAPS);
          // Broader, softer band on the side that faces the moon
          float band=0.; for(int i=0;i<5;i++){ float a=(float(i)-2.)*.42; vec2 o=mat2(cos(a),sin(a),-sin(a),cos(a))*uDir.xy; band+=smoothstep(.045,.09,Z(vUv+o*w*(2.1+.5*float(i%2)))-z); }
          float solid=smoothstep(.5,.3,s.a), str=min(1.,s.a*4.)*solid;
          // Pale line just inside the contour: strong toward the moon, faint elsewhere
          float line=smoothstep(.25,1.9,lit)+smoothstep(1.2,4.4,all)*.26; line*=1.-.9*smoothstep(6.2,8.2,all);
          c=mix(c,max(c,uRimC*.78),clamp(line*min(1.,str*1.6)*uRimP,0.,1.));
          c+=uRimC*(.025+.16*c)*smoothstep(1.4,2.8,band)*str*uRimP;
          // Thin dark line in the pit of a fold; skin and hair (strength 0) draw their own lines
          c*=1.-.75*smoothstep(.0022,.0055,dip/12./(z*.21))*step(0.,dip)*solid*smoothstep(0.,.03,s.a);
        }
        c*=uExp; float peak=max(c.r,max(c.g,c.b)); const float k=.8; if(peak>k){ float d=1.-k, np=1.-d*d/(peak+d-k); c*=np/peak; }
        c=mix(c*12.92,1.055*pow(max(c,vec3(1e-5)),vec3(.41666))-.055,step(.0031308,c));
        gl_FragColor=vec4(c,1.); }`,
    });
    this.aa = new THREE.ShaderMaterial({ uniforms: THREE.UniformsUtils.clone(FXAAShader.uniforms), vertexShader: FXAAShader.vertexShader, fragmentShader: FXAAShader.fragmentShader, depthTest: false, depthWrite: false });
    const g = new THREE.BufferGeometry(); g.setAttribute('position', new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3)); g.setAttribute('uv', new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
    this.quad = new THREE.Mesh(g, this.ink); this.quad.frustumCulled = false; this.stage.add(this.quad);
  }
  private target(samples: number) {
    const t = new THREE.WebGLRenderTarget(4, 4, { samples, type: THREE.UnsignedByteType, colorSpace: THREE.SRGBColorSpace });
    t.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType); return t;
  }
  setSize(w: number, h: number, samples: number) {
    if (samples !== this.scene.samples) { this.scene.dispose(); this.scene.samples = samples; this.ink.defines.TAPS = samples ? 24 : 12; this.ink.needsUpdate = true; }
    this.scene.setSize(w, h); this.mid.setSize(w, h); this.ink.uniforms.uPx.value.set(1 / w, 1 / h); this.aa.uniforms.resolution.value.set(1 / w, 1 / h);
    this.h = h;
  }
  private h = 1;
  /** Compile both screen passes in the background, against the targets they draw to. */
  async warmUp() {
    const jobs = [[this.ink, this.mid], [this.aa, null]] as const;
    for (const [m, t] of jobs) { this.quad.material = m; this.r.setRenderTarget(t); const p = ready(this.r, this.stage, this.cam); this.r.setRenderTarget(null); await p; }
  }
  /** @param reach distance from the camera to the figure, in metres */
  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, reach: number, exposure: number) {
    const r = this.r, u = this.ink.uniforms, keep = r.shadowMap.autoUpdate;
    r.setRenderTarget(this.scene); r.render(scene, cam);
    u.tC.value = this.scene.texture; u.tZ.value = this.scene.depthTexture; u.uNear.value = cam.near; u.uFar.value = cam.far; u.uExp.value = exposure;
    // Reach in pixels, ink contour included: 3.6 at the art's 1536 px height and distance, heavier up close
    u.uW.value = Math.max(4, (this.h / 1536) * 3.6 * THREE.MathUtils.clamp(4.74 / reach, 0.85, 1.8));
    r.shadowMap.autoUpdate = false;
    this.quad.material = this.ink; r.setRenderTarget(this.mid); r.render(this.stage, this.cam);
    this.aa.uniforms.tDiffuse.value = this.mid.texture; this.quad.material = this.aa; r.setRenderTarget(null); r.render(this.stage, this.cam);
    r.shadowMap.autoUpdate = keep;
  }
}
