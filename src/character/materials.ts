import * as THREE from 'three';
import { CHIN, H, PAL, RAISE } from './spec';

/** Uniforms shared by every character material, driven by the viewer's lighting controls. */
export const shared = {
  rimColor: { value: new THREE.Color(0xc9b6dc) },
  rimPower: { value: 1 },
  /** direction the rim comes from, view space */
  rimDir: { value: new THREE.Vector3(0.4, 0.6, -0.4) },
  /** direction of the light behind the far cheek, view space */
  backDir: { value: new THREE.Vector3(0.4, 0.6, -0.7) },
  outline: { value: 1 },
  time: { value: 0 },
};

export interface AnimeOpt {
  /** crispness of the terminator: 1 = hard cel edge, 0 = soft */
  toon?: number;
  /** the terminator sits in the middle of this N.L range */
  ramp?: [number, number];
  /** warm, skin-like shadow tone */
  sss?: number;
  /** strength of the pale edge line drawn in post (0..1); rimExp is kept for compatibility */
  rim?: number; rimExp?: number;
  /** tiling height map: [texture, repeats per metre, strength]. Only a faint tone variation in the cel look. */
  micro?: [THREE.Texture, number, number];
  /** painted hair shading, 1 = on */
  strand?: number;
  /** multiplier on the shadow tone */
  lift?: number;
  /** 0..1: the albedo already contains drawn light and shadow. Mostly unlit with a soft cel term, still tinted by the light presets. */
  painted?: number;
  /** pale angular planes where lit cloth turns away at the outline, 0..1 */
  facet?: number;
  /** clean two-tone paint: colour x (1 or `shade`), decided by the key light alone. `face` keeps cast shadows off the face. */
  flat?: { shade: [number, number, number]; face?: [number, number, number]; rim?: number };
}

/** Hair: direction from the middle of the head, so the whole mass can be shaded as one soft form. */
const DOME = /* glsl */ `
  { vec3 dm = normalize( position - vec3( 0.0, ${(CHIN[1] + RAISE + 0.6 * H).toFixed(4)}, ${(CHIN[2] - 0.02 * H).toFixed(4)} ) );
  #ifdef USE_SKINNING
    dm = ( skinMatrix * vec4( dm, 0.0 ) ).xyz;
  #endif
  vDome = normalize( normalMatrix * dm ); }`;
/**
 * Hair, painted: near-black clumps split into a lit and a dark plane, a few broken shards of light round the
 * upper head, and pale mauve where chosen clumps and wisps reach the silhouette.
 * Vertex colour: r tone, g pale amount, b random per clump. uv: across, along.
 */
const HAIR = /* glsl */ `
  vec3 hairInk;
  {
    float tone = vColor.r, pale = vColor.g, rnd = vColor.b, u = vUvA.x, v = vUvA.y, only = step( 3.5, u ), broad = step( 1.5, u ) - only;
    u -= 2.0 * broad + 4.0 * only;
    vec3 dm = normalize( vDome ), sn = normalize( vNormal ), V = normalize( vViewPosition );
    if ( only > 0.5 && abs( u - 0.5 ) >= 0.501 * smoothstep( 0.80, 0.93, dot( sn, V ) ) ) discard; // strands drawn for one painting only thin out beside it
    vec3 q0 = normalize( vRest - vec3( 0.0, ${(CHIN[1] + RAISE + 0.6 * H).toFixed(4)}, ${(CHIN[2] - 0.02 * H).toFixed(4)} ) ); float front = q0.z;
    float e = min( u, 1.0 - u ), fw = max( fwidth( u ), 1e-4 ), back = smoothstep( 0.0, -0.5, front ), line = smoothstep( 0.0, max( 0.06 + 0.07 * back, fw * 1.2 ), e ), dv = dot( dm, V );
    float lit = smoothstep( -0.05, 0.09, ( sn.y * 0.8 - sn.x * 0.55 ) * 0.6 + dm.y * 0.3 + ( rnd - 0.5 ) * 0.22 - 0.12 + 0.1 * back - 0.3 * smoothstep( 0.6, 1.0, v ) ) * tone;
    // On the back every clump gets a lit plane and a dark plane, split along its own curve.
    lit = mix( lit, tone * smoothstep( 0.05, -0.05, abs( u - 0.4 ) - 0.27 + 0.32 * v * v + 0.12 * ( rnd - 0.5 ) ) * smoothstep( 0.08, 0.3, v ) * smoothstep( -0.75, 0.25, dm.y ) * ( 0.7 + 0.5 * rnd ), back );
    hairInk = mix( vec3( 0.0036, 0.0028, 0.0040 ), mix( vec3( 0.0165, 0.0124, 0.0172 ), vec3( 0.0260, 0.0215, 0.0330 ), back ), 0.12 + 0.88 * lit );
    // Broad clumps: one quiet tone, a little darker toward the root and the point.
    hairInk = mix( hairInk, mix( vec3( 0.0040, 0.0033, 0.0052 ), vec3( 0.0225, 0.0186, 0.0288 ), tone * tone * ( 0.75 + 0.35 * rnd ) * ( 0.15 + 0.85 * smoothstep( 0.06, 0.16, v - 0.14 * u - 0.08 * rnd ) ) * ( 0.4 + 0.6 * smoothstep( 0.02, -0.02, u - 1.0 + 0.24 * sin( 3.1416 * v ) ) ) * ( 0.8 + 0.2 * smoothstep( -0.6, 0.3, dm.y ) ) ), broad );
    float jag = 0.16 * abs( fract( u * 2.5 + rnd * 7.0 ) - 0.5 );
    float band = smoothstep( 0.36, 0.42, dm.y + jag ) * smoothstep( 0.78, 0.72, dm.y + jag * 2.0 ) * smoothstep( 0.5, 0.55, rnd ) * smoothstep( 0.3, 0.5, front ) * smoothstep( 0.25, 0.3, v - jag ) * smoothstep( 0.75, 0.7, v + jag ) * lit;
    hairInk = mix( hairInk, vec3( 0.105, 0.074, 0.094 ), band * 0.6 );
    // Soft sheen on the back of the crown.
    hairInk = mix( hairInk, vec3( 0.089, 0.069, 0.102 ), 0.5 * ( 1.0 - broad ) * back * lit * smoothstep( 0.05, 0.2, dm.y + jag ) * smoothstep( 0.62, 0.45, dm.y + jag ) * smoothstep( 0.3, 0.42, v - jag ) * smoothstep( 0.8, 0.68, v + jag ) * smoothstep( 0.3, 0.4, rnd ) );
    // One wide soft patch of mauve on the upper left of the crown, laid down in thin strokes.
    vec3 sw = q0 - vec3( -0.424, 0.340, -0.838 );
    float sa = dot( sw, vec3( -0.424, 0.744, 0.517 ) ), sb = dot( sw, vec3( 0.799, 0.574, -0.171 ) ) + 0.5 * sa * sa, sl = ( sb + 0.022 * sin( sa * 11.0 + sb * 23.0 ) ) * 17.0, sh = fract( sin( floor( sl ) * 12.9898 ) * 437.58 );
    float sheen = smoothstep( 1.0, 0.4, abs( sa + ( sh - 0.5 ) * 0.16 ) / ( 0.13 + 0.13 * sh ) ) * smoothstep( 0.17, 0.10, abs( sb ) ) * ( 0.45 + 0.55 * smoothstep( 0.5, 0.1, abs( fract( sl ) - 0.5 ) ) ) * ( 0.3 + 0.7 * sh );
    hairInk = mix( hairInk, vec3( 0.108, 0.078, 0.112 ), 0.75 * broad * sheen );
    float p = smoothstep( 0.0, 0.08, 1.0 - dv + ( rnd - 0.5 ) * 0.16 - mix( 0.8, 0.45, pale ) ) * smoothstep( 0.0, 0.5, pale ) * smoothstep( -0.5, 0.0, dm.y + 0.4 * pale );
    float streak = only * step( 1.6, pale ); p *= 1.0 - streak;
    hairInk = mix( hairInk, vec3( 0.445, 0.296, 0.361 ), p * ( 0.35 + 0.65 * smoothstep( 0.1, 0.75, v ) ) * ( 0.75 + 0.25 * smoothstep( 0.1, 0.3, u ) ) * ( 0.8 + 0.2 * smoothstep( -0.2, 0.4, sn.y ) ) );
    hairInk = mix( hairInk, mix( vec3( 0.050, 0.041, 0.060 ), vec3( 0.330, 0.226, 0.278 ), tone ), streak );
    float st = abs( fract( u * 1.1 + rnd * 5.0 + 0.12 * sin( v * 5.0 + rnd * 9.0 ) ) - 0.5 );
    line *= 1.0 - 0.28 * ( 1.0 - p ) * smoothstep( 0.05 + fw, 0.02, st ) * smoothstep( 0.12, 0.3, v ) * smoothstep( 0.9, 0.65, v ) * smoothstep( 0.3, 0.12, fw );
    float fine = u * 7.0 + rnd * 9.0 + 0.5 * sin( v * 4.0 + rnd * 6.0 ), id = floor( fine ), hs = fract( sin( id * 12.9898 + rnd * 78.2 ) * 437.58 );
    float hair = smoothstep( 0.16, 0.04, abs( fract( fine ) - 0.5 ) * ( 0.6 + v ) ) * smoothstep( hs * 0.6, hs * 0.6 + 0.12, v ) * smoothstep( hs * 0.6 + 0.6, hs * 0.6 + 0.35, v ) * step( 0.35, hs ) * smoothstep( 1.0, 0.4, fwidth( fine ) );
    line = mix( line, smoothstep( 0.01, max( 0.05, fw * 1.6 ), e ) * ( 1.0 - 0.25 * hair * ( 1.0 - min( 1.0, 3.0 * sheen ) ) ), broad );
    hairInk = mix( vec3( 0.0027, 0.0021, 0.0027 ), hairInk, 0.2 + 0.8 * line );
    diffuseColor.rgb = hairInk;
    normal = normalize( mix( normal, dm, 0.5 + 0.5 * broad ) );
  }`;

/** Skin, brows and eyes: clean two-tone paint. */
const FLAT = /* glsl */ `
  {
    vec3 h = ( vRest - vec3( 0.0, uFlatFace.xy ) ) / uFlatFace.z;
    float onFace = max( smoothstep( -0.003, 0.006, h.y - 0.012 - max( 0.0, 0.34 - h.z ) * 0.47 - max( 0.0, -0.02 - h.z ) * 2.4 ) * step( -0.2, h.y ), step( 0.667, vUvA.x ) );
    float neck = step( 0.0, uFlatFace.x ) * step( -1.1, h.y );
    float lit = min( smoothstep( uRamp.x, uRamp.y, gNL + 0.6 * onFace + 0.2 * neck ), max( max( onFace, neck ), smoothstep( 0.3, 0.7, gShadow ) ) );
    if ( uFlatFace.x > 0.0 && h.y > -0.8 ) {
      // The drawn shadow the jaw throws on the throat: deep in front, rising to the jaw corner at the side.
      float a = atan( abs( h.x ), h.z + 0.12 ), e = mix( -0.14, -0.25, smoothstep( 0.0, 0.5, a ) ) + 0.45 * smoothstep( 0.5, 1.5, a );
      lit = min( lit, 1.0 - ( 1.0 - onFace ) * smoothstep( -0.008, 0.008, h.y - e ) );
    }
    vec3 key = directionalLights[ 0 ].color; float peak = max( key.r, max( key.g, key.b ) );
    // Follow the light's hue and, gently, its strength.
    vec3 tint = mix( vec3( 1.0 ), key / max( peak, 1e-4 ), 0.7 ) * clamp( pow( peak / 2.5, 0.35 ), 0.55, 1.12 );
    outgoingLight = diffuseColor.rgb * mix( uFlatShade, vec3( 0.922, 0.938, 0.93 ), lit ) * tint;
    if ( uFlatFace.x > 0.0 && vUvA.x < 0.667 && h.y > -0.2 ) {
      // Drawn jaw line, from under the ear to the chin
      float d = ( h.y - 0.012 - max( 0.0, 0.34 - h.z ) * 0.47 - max( 0.0, -0.02 - h.z ) * 2.4 ) * ( h.z < -0.02 ? 0.38 : 0.9 );
      outgoingLight *= mix( vec3( 1.0 ), vec3( 0.24, 0.13, 0.13 ), smoothstep( -0.012, -0.008, d ) * smoothstep( 0.001, -0.002, d ) * smoothstep( -0.1, -0.06, h.z ) * smoothstep( 0.35, 0.27, h.z ) );
    }
    // Pale back-light: a crisp line down the far cheek, jaw and neck. It needs the true surface slope,
    // because the painted normals are smoothed; the nose, brows and ears stay clean.
    vec3 facet = normalize( cross( dFdx( vViewPosition ), dFdy( vViewPosition ) ) );
    float edge = smoothstep( 0.29, 0.23, abs( dot( facet, normalize( vViewPosition ) ) ) ) * min( 0.9, uFlatFace.w * uRimPower ) * lit;
    edge *= smoothstep( 0.1, 0.35, normal.x * sign( uBackDir.x ) ) * ( 1.0 - step( 0.667, vUvA.x ) );
    edge *= mix( 1.0, smoothstep( -0.32, -0.18, h.y ) * smoothstep( 0.1, 0.16, abs( h.x ) + step( h.y, 0.0 ) ), step( 0.0, uFlatFace.x ) );
    outgoingLight = mix( outgoingLight, mix( vec3( 1.0, 0.88, 0.82 ), uRimColor, 0.2 ) * tint, edge );
  }`;

/** Hand-inked look: two crisp tones plus a deep third, chosen by the key light and its shadow. Lit = albedo under the Moonlit preset. */
const CEL = /* glsl */ `
  vec3 outgoingLight = totalEmissiveRadiance, celAlb = diffuseColor.rgb;
  {
    vec3 V = normalize( vViewPosition ), L = vec3( 0., 1., 0. ), K = vec3( 0. ), A = ambientLightColor;
    #if NUM_DIR_LIGHTS > 0
      L = directionalLights[ 0 ].direction; K = directionalLights[ 0 ].color * 0.27;
    #endif
    #if NUM_HEMI_LIGHTS > 0
      A += mix( hemisphereLights[ 0 ].groundColor, hemisphereLights[ 0 ].skyColor, 0.58 + 0.12 * normal.y );
    #endif
    float raw = dot( normal, L ), ao = 1.;
    #ifdef USE_COLOR
      ao = clamp( vColor.r, 0., 1. );
    #endif
    float th = 0.5 * ( uRamp.x + uRamp.y ), nl = raw - ( 1. - ao ) * 0.3, w = max( fwidth( raw ) * 0.8, 0.012 + 0.05 * ( 1. - uToon ) );
    float lit = smoothstep( th - w, th + w, nl ), sh = 1., gNL = raw, gShadow = 1.;
    #if defined( USE_SHADOWMAP ) && NUM_DIR_LIGHT_SHADOWS > 0 && defined( SHADOWMAP_TYPE_PCF )
      if ( receiveShadow ) {
        vec3 sc = vDirectionalShadowCoord[ 0 ].xyz / vDirectionalShadowCoord[ 0 ].w; sc.z += directionalLightShadows[ 0 ].shadowBias;
        if ( sc.x > 0. && sc.x < 1. && sc.y > 0. && sc.y < 1. && sc.z < 1. ) {
          vec2 e = 1. / directionalLightShadows[ 0 ].shadowMapSize;
          sh = 0.25 * ( texture( directionalShadowMap[ 0 ], vec3( sc.xy + e * vec2( -0.4, -1.2 ), sc.z ) ) + texture( directionalShadowMap[ 0 ], vec3( sc.xy + e * vec2( 1.2, -0.4 ), sc.z ) )
            + texture( directionalShadowMap[ 0 ], vec3( sc.xy + e * vec2( 0.4, 1.2 ), sc.z ) ) + texture( directionalShadowMap[ 0 ], vec3( sc.xy + e * vec2( -1.2, 0.4 ), sc.z ) ) );
          gShadow = sh; sh = smoothstep( 0.22, 0.78, sh );
        }
      }
    #endif
    lit *= sh;
    // The shadow side keeps two tones of its own, split by the faint light from the moon
    float moon = dot( normal, normalize( uRimDir + vec3( 0., 0., 0.75 ) ) );
    float deep = uSss > 0. ? smoothstep( -0.5 - w, -0.5 + w, nl ) : smoothstep( 0.56 - w, 0.56 + w, moon - ( 1. - ao ) * 0.3 );
    vec3 tint = uSss > 0. ? vec3( 1.25, 0.84, 0.72 ) : vec3( 0.95, 0.88, 0.86 );
    vec3 cel = celAlb * ( A * uLift * tint * mix( uSss > 0. ? 0.86 : 0.58, uSss > 0. ? 1. : 1.22, deep ) * ( 1. - lit * 0.0 ) + K * lit + A * lit * ( 1. - tint * uLift ) );
    float soft = smoothstep( th - 0.22, th + 0.22, raw ) * mix( 0.6, 1., sh );
    vec3 painted = celAlb * ( A + K ) * mix( uSss > 0. ? vec3( 0.84, 0.76, 0.75 ) : vec3( 0.7, 0.69, 0.74 ), vec3( 1. ), soft );
    cel = mix( cel, painted, uPainted );
    #ifdef FACET
      float turn = saturate( dot( normal, V ) );
      cel = mix( cel, vec3( 0.082, 0.058, 0.073 ) * ( A + K ), uFacet * smoothstep( 0.32, 0.28, turn ) * smoothstep( 0.3, 0.5, ao ) * smoothstep( 0.006, 0.0085, celAlb.g ) );
    #endif
    // Black cloth never closes up completely: folds stay readable
    cel += vec3( 0.0019, 0.0016, 0.0023 ) * exp( -dot( cel, vec3( 60. ) ) ) * ( A.g + K.g );
    #ifdef GLOSS
    {
      // Metal, lacquer and rubber: a graphic reflection with hard steps
      vec3 env = getIBLRadiance( V, normal, roughnessFactor ); float nv = saturate( dot( normal, V ) );
      float k = dot( env, vec3( 0.333 ) ), hi = pow( saturate( dot( normal, normalize( L + V ) ) ), 90. ) * sh;
      cel = mix( cel, celAlb * ( ( A + K ) * 0.34 + env * 1.15 + K * 0.5 * smoothstep( 0.45, 0.62, k ) ), metalnessFactor );
      cel += ( 1. - metalnessFactor ) * uGloss * ( env * ( 0.05 + 0.5 * pow( 1. - nv, 5. ) ) );
      cel += K * smoothstep( 0.35, 0.6, hi ) * mix( 0.35 * uGloss, 0.9, metalnessFactor );
    }
    #endif
    #ifdef STRAND
      // Drawn colour: mostly its own light, so the near-black mass and the pale tips hold in every scene.
      cel = mix( cel, hairInk, 0.75 ) + cel * 0.15;
    #endif
    outgoingLight += cel;
    #ifdef FLAT
${FLAT}
    #endif
  }`;

/** Cel material. Metalness, roughness and maps stay physically meaningful so the GLB export still looks right elsewhere. */
export function anime(params: THREE.MeshPhysicalMaterialParameters, o: AnimeOpt = {}) {
  const { clearcoat = 0, clearcoatRoughness: _cr, ...rest } = params, m = new THREE.MeshPhysicalMaterial({ vertexColors: true, ...rest });
  const ramp = o.ramp ?? [0.02, 0.32], toon = o.toon ?? 0.75;
  const gloss = Math.max(clearcoat, (params.roughness ?? 1) < 0.5 ? 0.35 : 0), shiny = !o.flat && ((params.metalness ?? 0) > 0.3 || gloss > 0);
  const u = {
    uToon: { value: toon },
    uRamp: { value: new THREE.Vector2(...ramp) },
    uSss: { value: o.sss ?? 0 },
    uRim: { value: o.rim ?? 0.5 },
    uStrand: { value: o.strand ?? 0 },
    uLift: { value: o.lift ?? 1 },
    uGloss: { value: gloss },
    uFlatShade: { value: new THREE.Vector3(...(o.flat?.shade ?? [1, 1, 1])) },
    uFlatFace: { value: new THREE.Vector4(...(o.flat?.face ?? [-9, 0, 1]), o.flat?.rim ?? 0) },
    uRimColor: shared.rimColor, uRimPower: shared.rimPower, uBackDir: shared.backDir, uRimDir: shared.rimDir,
    uPainted: { value: o.painted ?? 0 }, uFacet: { value: o.facet ?? 0 },
  };
  m.userData.anime = u;
  m.onBeforeCompile = (s) => {
    Object.assign(s.uniforms, u);
    s.vertexShader = s.vertexShader
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying vec2 vUvA; varying vec3 vDome;')
      .replace('#include <begin_vertex>', '#include <begin_vertex>\nvRest = position; vUvA = uv;' + (o.strand ? DOME : ''));
    const f = s.fragmentShader, i = f.indexOf('#include <lights_physical_fragment>'), j = f.indexOf('#include <opaque_fragment>');
    if (i < 0 || j < 0) console.error('cel shader does not fit this three.js version');
    s.fragmentShader = (f.slice(0, i) + (o.strand ? HAIR : '') + CEL + '\n' + f.slice(j))
      .replace('#include <common>', '#include <common>\nvarying vec3 vRest; varying vec2 vUvA; varying vec3 vDome; uniform float uToon, uLift, uSss, uStrand, uRim, uGloss, uPainted, uFacet, uRimPower; uniform vec2 uRamp; uniform vec3 uFlatShade, uRimColor, uBackDir, uRimDir; uniform vec4 uFlatFace;')
      // The alpha channel carries the edge-line strength to the post pass: 0..0.25 figure, 0.75 ink, 1 scenery.
      .replace('#include <dithering_fragment>', 'gl_FragColor = vec4( min( gl_FragColor.rgb, vec3( 1. ) ), clamp( uRim, 0., 1. ) * 0.25 );');
  };
  m.defines = { ...m.defines, ...(shiny ? { GLOSS: '' } : {}), ...(o.strand ? { STRAND: '' } : {}), ...(o.flat ? { FLAT: '' } : {}), ...(o.facet ? { FACET: '' } : {}) };
  m.customProgramCacheKey = () => 'cel' + (shiny ? 'g' : '') + (o.strand ? 's' : '') + (o.flat ? 'f' : '') + (o.facet ? 'e' : '');
  return m;
}

/** Inverted-hull ink line. `w` is its thickness in metres at the reference distance; the width is constant on screen. */
export function inkMaterial(w: number, color = 0x070609) {
  const m = new THREE.MeshBasicMaterial({ color, side: THREE.BackSide });
  m.onBeforeCompile = (s) => {
    s.uniforms.uW = { value: w }; s.uniforms.uOutline = shared.outline;
    s.vertexShader = s.vertexShader.replace('#include <common>', '#include <common>\nuniform float uW, uOutline;')
      .replace('#include <begin_vertex>', 'vec3 transformed = position + normal * uW * uOutline;');
    s.fragmentShader = s.fragmentShader.replace('#include <dithering_fragment>', 'gl_FragColor.a = 0.75;');
  };
  m.customProgramCacheKey = () => 'ink';
  return m;
}
export const ink = { black: PAL.lacquer };

/** Plain colours for the hair, for files opened elsewhere: its own vertex colours are shading data that only HAIR can read. */
export function hairColors(g: THREE.BufferGeometry) {
  const c = g.attributes.color, uv = g.attributes.uv, out = new Float32Array(c.count * 3), ink = [0.0045, 0.0036, 0.005], lit = [0.022, 0.017, 0.025], mauve = [0.33, 0.226, 0.278];
  for (let k = 0; k < c.count; k++) {
    const p = 0.6 * Math.min(1, c.getY(k)) * THREE.MathUtils.smoothstep(uv.getY(k), 0.2, 0.9);
    for (let j = 0; j < 3; j++) out[k * 3 + j] = THREE.MathUtils.lerp(THREE.MathUtils.lerp(ink[j], lit[j], Math.min(1, c.getX(k))), mauve[j], p);
  }
  return new THREE.BufferAttribute(out, 3);
}
