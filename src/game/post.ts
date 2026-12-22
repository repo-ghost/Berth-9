import * as THREE from "three";
import { U } from "./materials";
import { makeSpatter } from "./textures";
import type { Quality } from "./world";

/** The gun is drawn into this front slice of the depth range so it never pokes through walls. */
export const GUN_DEPTH = 0.05;

const VERT = /* glsl */ `varying vec2 vUv; void main() { vUv = uv; gl_Position = vec4(position.xy, 0., 1.); }`;

const tri = new THREE.BufferGeometry();
tri.setAttribute("position", new THREE.Float32BufferAttribute([-1, -1, 0, 3, -1, 0, -1, 3, 0], 3));
tri.setAttribute("uv", new THREE.Float32BufferAttribute([0, 0, 2, 0, 0, 2], 2));
const flatCam = new THREE.Camera();

class Pass {
  readonly u: Record<string, THREE.IUniform>;
  readonly mesh: THREE.Mesh<THREE.BufferGeometry, THREE.ShaderMaterial>;
  constructor(uniforms: Record<string, THREE.IUniform>, frag: string, defines: Record<string, string> = {}, add = false) {
    this.u = uniforms;
    this.mesh = new THREE.Mesh(
      tri,
      new THREE.ShaderMaterial({
        uniforms,
        defines,
        vertexShader: VERT,
        fragmentShader: frag,
        depthTest: false,
        depthWrite: false,
        blending: add ? THREE.AdditiveBlending : THREE.NoBlending,
      }),
    );
    this.mesh.frustumCulled = false;
  }
  run(r: THREE.WebGLRenderer, target: THREE.WebGLRenderTarget | null) {
    r.setRenderTarget(target);
    r.render(this.mesh, flatCam);
  }
}

export interface Look {
  exposure: number;
  shadows: THREE.Color;
  highlights: THREE.Color;
  saturation: number;
  contrast: number;
  hurt: number;
  low: number;
  nvg: number;
  colorblind: number;
  ads: number;
  flash: number;
  shock: number;
  fade: number;
}

export class Post {
  private rt: THREE.WebGLRenderTarget;
  private chain: THREE.WebGLRenderTarget[] = [];
  private down: Pass;
  private up: Pass;
  private final: Pass;
  private mirrorRT: THREE.WebGLRenderTarget | null = null;
  private mirrorCam = new THREE.PerspectiveCamera();
  private frustum = new THREE.Frustum();
  private proj = new THREE.Matrix4();
  private corner = new THREE.Vector3();
  private spatter = makeSpatter();
  private w = 1;
  private h = 1;

  constructor(
    private r: THREE.WebGLRenderer,
    quality: Quality,
  ) {
    const half = { type: THREE.HalfFloatType, minFilter: THREE.LinearFilter, magFilter: THREE.LinearFilter } as const;
    this.rt = new THREE.WebGLRenderTarget(4, 4, { ...half, samples: quality === "high" ? 4 : quality === "medium" ? 2 : 0 });
    this.rt.depthTexture = new THREE.DepthTexture(4, 4, THREE.UnsignedIntType);
    const levels = quality === "low" ? 4 : 6;
    for (let i = 0; i < levels; i++) this.chain.push(new THREE.WebGLRenderTarget(4, 4, { ...half, depthBuffer: false }));
    if (quality === "high") {
      this.mirrorRT = new THREE.WebGLRenderTarget(4, 4, {
        type: THREE.HalfFloatType,
        generateMipmaps: true,
        minFilter: THREE.LinearMipmapLinearFilter,
        magFilter: THREE.LinearFilter,
      });
      this.mirrorCam.layers.set(0);
    }
    this.down = new Pass(
      { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uFirst: { value: 0 } },
      /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uFirst; varying vec2 vUv;
      vec3 t(float x, float y) {
        vec3 c = texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb;
        return uFirst > .5 ? clamp(c, 0., 48.) : c;
      }
      float k(vec3 c) { return uFirst > .5 ? 1. / (1. + max(c.r, max(c.g, c.b)) * .25) : 1.; }
      void main() {
        vec3 a = t(-2., -2.), b = t(0., -2.), c = t(2., -2.), d = t(-1., -1.), e = t(1., -1.);
        vec3 f = t(-2., 0.), g = t(0., 0.), h = t(2., 0.), i = t(-1., 1.), j = t(1., 1.);
        vec3 l = t(-2., 2.), m = t(0., 2.), n = t(2., 2.);
        vec3 s0 = (d + e + i + j) * .25, s1 = (a + b + f + g) * .25, s2 = (b + c + g + h) * .25;
        vec3 s3 = (f + g + l + m) * .25, s4 = (g + h + m + n) * .25;
        float w0 = k(s0) * .5, w1 = k(s1) * .125, w2 = k(s2) * .125, w3 = k(s3) * .125, w4 = k(s4) * .125;
        gl_FragColor = vec4((s0 * w0 + s1 * w1 + s2 * w2 + s3 * w3 + s4 * w4) / (w0 + w1 + w2 + w3 + w4), 1.);
      }`,
    );
    this.up = new Pass(
      { tSrc: { value: null }, uTexel: { value: new THREE.Vector2() }, uGain: { value: 1 } },
      /* glsl */ `
      uniform sampler2D tSrc; uniform vec2 uTexel; uniform float uGain; varying vec2 vUv;
      vec3 t(float x, float y) { return texture2D(tSrc, vUv + vec2(x, y) * uTexel).rgb; }
      void main() {
        vec3 c = t(0., 0.) * 4. + (t(-1., 0.) + t(1., 0.) + t(0., -1.) + t(0., 1.)) * 2. + t(-1., -1.) + t(1., -1.) + t(-1., 1.) + t(1., 1.);
        gl_FragColor = vec4(c * uGain / 16., 1.);
      }`,
      {},
      true,
    );
    this.final = new Pass(
      {
        tScene: { value: this.rt.texture },
        tDepth: { value: this.rt.depthTexture },
        tBloom: { value: this.chain[0].texture },
        tSpatter: { value: this.spatter },
        uRes: { value: new THREE.Vector2() },
        uTime: { value: 0 },
        uExposure: { value: 1 },
        uShadows: { value: new THREE.Color() },
        uHighlights: { value: new THREE.Color() },
        uSat: { value: 1 },
        uContrast: { value: 1 },
        uHurt: { value: 0 },
        uLow: { value: 0 },
        uNvg: { value: 0 },
        uDalton: { value: 0 },
        uAds: { value: 0 },
        uFlash: { value: 0 },
        uShock: { value: 0 },
        uFade: { value: 0 },
        uClip: { value: new THREE.Vector2(0.05, 600) },
      },
      /* glsl */ `
      uniform sampler2D tScene, tDepth, tBloom, tSpatter;
      uniform vec2 uRes, uClip;
      uniform float uTime, uExposure, uSat, uContrast, uHurt, uLow, uNvg, uAds, uFlash, uShock, uFade, uDalton;
      uniform vec3 uShadows, uHighlights;
      varying vec2 vUv;
      float hash(vec2 p) { vec3 q = fract(vec3(p.xyx) * .1031); q += dot(q, q.yzx + 33.33); return fract((q.x + q.y) * q.z); }
      vec3 aces(vec3 c) {
        c = mat3(.59719, .076, .0284, .35458, .90834, .13383, .04823, .01566, .83777) * c;
        vec3 a = c * (c + .0245786) - .000090537;
        vec3 b = c * (.983729 * c + .432951) + .238081;
        return clamp(mat3(1.60475, -.10208, -.00327, -.53108, 1.10813, -.07276, -.07367, -.00605, 1.07602) * (a / b), 0., 1.);
      }
      vec3 shot(vec2 uv) {
        // single-return style: early returns here made ANGLE's D3D translator
        // warn X4000 "potentially uninitialized variable" on Windows
        vec3 col = texture2D(tScene, uv).rgb;
        if (uShock >= .01) {
          vec2 o = (uv - .5) * uShock * .02;
          col = vec3(texture2D(tScene, uv + o).r, col.g, texture2D(tScene, uv - o).b);
        }
        return col;
      }
      #ifdef DOF
      float near(vec2 uv) {
        float d = texture2D(tDepth, uv).r;
        if (d > ${GUN_DEPTH.toFixed(3)}) return 0.;
        float z = uClip.x * uClip.y / (uClip.y - d / ${GUN_DEPTH.toFixed(3)} * (uClip.y - uClip.x));
        return smoothstep(.34, .13, z) * uAds;
      }
      vec3 lens(vec2 uv) {
        vec3 col = shot(uv);
        if (uAds >= .03) {
          float me = max(near(uv), smoothstep(.55, 1.15, length((uv - .5) * vec2(uRes.x / uRes.y, 1.) * 1.7)) * uAds * .3);
          vec3 sum = col;
          float w = 1.;
          float rot = hash(gl_FragCoord.xy) * 6.283;
          for (int i = 0; i < 18; i++) {
            float r = sqrt((float(i) + .5) / 18.);
            float a = float(i) * 2.399963 + rot;
            vec2 o = vec2(cos(a), sin(a)) * r;
            vec2 q = uv + o * uRes.y * .013 / uRes;
            float reach = max(near(q), me);
            float k = smoothstep(r - .1, r + .12, reach);
            sum += min(texture2D(tScene, q).rgb, 12.) * k;
            w += k;
          }
          col = sum / w;
        }
        return col;
      }
      #else
      vec3 lens(vec2 uv) { vec3 col = shot(uv); return col; }
      #endif
      void main() {
        vec2 uv = vUv;
        float asp = uRes.x / uRes.y;
        vec2 c = (uv - .5) * vec2(asp, 1.) * 2.;
        vec3 col = lens(uv);
        #ifdef SHARP
        vec2 e = 1. / uRes;
        vec3 blur = texture2D(tScene, uv + vec2(e.x, 0.)).rgb + texture2D(tScene, uv - vec2(e.x, 0.)).rgb + texture2D(tScene, uv + vec2(0., e.y)).rgb + texture2D(tScene, uv - vec2(0., e.y)).rgb;
        vec3 d = col - blur * .25;
        col = max(col + clamp(d, -.12, .12) * .55 * (1. - uAds * .5), 0.);
        #endif
        vec3 bloom = texture2D(tBloom, uv).rgb;
        col = mix(col, bloom, .075 + .1 * uNvg);
        float seed = hash(gl_FragCoord.xy + fract(uTime * 7.13) * 511.);
        float r2 = dot(c, c) / (asp * asp + 1.);
        // night-vision grade from the raw frame (uNvg is the 0..1 flip amount)
        float nl = dot(col, vec3(.34, .5, .24)) * uExposure * 5.2;
        nl = 1. - exp(-nl * 1.9);
        nl = mix(nl, nl * nl * (3. - 2. * nl), .35);
        nl += (seed - .5) * (.15 - .09 * nl);
        nl += (hash(floor(gl_FragCoord.xy / 2.) + floor(uTime * 24.)) > .9985 ? .3 : 0.) * (1. - nl);
        vec3 oG = mix(vec3(.012, .04, .032), vec3(.70, 1., .80), clamp(nl, 0., 1.));
        oG = pow(oG, vec3(1.12));
        // normal grade
        col *= uExposure;
        vec3 oN = aces(col * 1.35);
        oN = pow(oN, vec3(1. / 2.2));
        float l = dot(oN, vec3(.2126, .7152, .0722));
        oN = mix(vec3(l), oN, uSat * (1. - uLow * .8));
        oN = (oN - .5) * uContrast + .5;
        oN += (uShadows - .04) * .42 * (1. - smoothstep(0., .5, l));
        oN *= mix(vec3(1.), uHighlights / max(uHighlights.g, .01), smoothstep(.35, .95, l) * .75);
        oN *= 1. - .44 * smoothstep(.12, 1.02, r2);
        oN += (seed - .5) * mix(.052, .02, l);
        // goggles swinging: grades cross-fade while the tubes open, then a landing glow
        vec3 o = mix(oN, oG, smoothstep(.12, .88, uNvg));
        if (uNvg > .001) {
          float x = abs(c.x) - .36 * min(asp / 1.7, 1.);
          float tube = length(vec2(max(x, 0.), c.y));
          float lim = mix(1.02, 1.3, step(asp, 1.));
          lim *= mix(.45, 1., smoothstep(0., .75, uNvg));
          o *= mix(1., smoothstep(lim + .26, lim - .1, tube), smoothstep(.05, .6, uNvg));
          o += oG * exp(-pow((uNvg - .8) / .09, 2.)) * .3;
        }
        if (uDalton > .5) {
          // daltonize: simulate the confusion, push the error into preserved channels
          mat3 sim;
          if (uDalton < 1.5) sim = mat3(.625, .7, 0., .375, .3, .3, 0., 0., .7);
          else if (uDalton < 2.5) sim = mat3(.567, .558, 0., .433, .442, .242, 0., 0., .758);
          else sim = mat3(.95, 0., 0., .05, .433, .475, 0., .567, .525);
          vec3 err = o - sim * o;
          if (uDalton < 2.5) o += vec3(0., .7 * err.r + .3 * err.g, .7 * err.r + .3 * err.b);
          else o += vec3(.3 * err.r + .7 * err.b, .3 * err.g + .7 * err.b, 0.);
          o = clamp(o, 0., 1.);
        }
        if (uHurt > .003 || uLow > .003) {
          float s = texture2D(tSpatter, uv).r;
          float edge = smoothstep(.2, 1., r2);
          float cover = clamp(uHurt * .62 + uLow * .4, 0., .8);
          float m = smoothstep(1. - cover, 1.06 - cover, s);
          o = mix(o, o * vec3(.42, .05, .03) + vec3(.05, .002, 0.), m * .86);
          o *= mix(vec3(1.), vec3(.82, .3, .26), edge * clamp(uHurt * 1.2, 0., 1.));
        }
        o += uFlash * vec3(1., .97, .9);
        o *= 1. - uFade;
        gl_FragColor = vec4(clamp(o, 0., 1.), 1.);
      }`,
      quality === "low" ? {} : { DOF: "", SHARP: "" },
    );
  }

  setSize(w: number, h: number) {
    w = Math.max(2, Math.round(w));
    h = Math.max(2, Math.round(h));
    if (w === this.w && h === this.h) return;
    this.w = w;
    this.h = h;
    this.rt.setSize(w, h);
    let cw = w;
    let ch = h;
    for (const c of this.chain) {
      cw = Math.max(2, cw >> 1);
      ch = Math.max(2, ch >> 1);
      c.setSize(cw, ch);
    }
    this.mirrorRT?.setSize(Math.max(2, w >> 1), Math.max(2, h >> 1));
    this.final.u.uRes.value.set(w, h);
  }

  /** Builds every shader before the first frame, without blocking where the browser allows it. */
  async compile(scene: THREE.Scene, cam: THREE.PerspectiveCamera) {
    this.r.setRenderTarget(this.rt);
    const parallel = this.r.extensions.has("KHR_parallel_shader_compile");
    const all = parallel ? this.r.compileAsync(scene, cam) : void this.r.compile(scene, cam);
    this.r.setRenderTarget(null);
    await all;
  }

  /** Sheds cost in steps: 1 drops puddle mirrors, 2 drops edge smoothing. */
  ease(step: number) {
    if (step >= 1) this.reflections = false;
    if (step >= 2 && this.rt.samples > 0) {
      this.rt.samples = 0;
      this.rt.dispose();
    }
  }
  private reflections = true;

  /** Renders the world upside down for the puddles. */
  private mirror(scene: THREE.Scene, cam: THREE.PerspectiveCamera, reflect = true) {
    const rt = this.mirrorRT;
    if (!rt || !this.reflections || !reflect) {
      U.uReflectOn.value = 0;
      return;
    }
    // Exact saving: if every frustum corner is above y=0.25, the ground
    // plane (and therefore every puddle) is outside the view - the
    // reflection cannot appear in this frame, so skip the second render.
    cam.updateMatrixWorld();
    this.proj.multiplyMatrices(cam.projectionMatrix, cam.matrixWorldInverse);
    this.frustum.setFromProjectionMatrix(this.proj);
    let above = true;
    for (let i = 0; i < 8; i++) {
      this.corner.set(i & 1 ? 1 : -1, i & 2 ? 1 : -1, i & 4 ? 1 : -1).unproject(cam);
      if (this.corner.y <= 0.25) {
        above = false;
        break;
      }
    }
    if (above) {
      U.uReflectOn.value = 0;
      return;
    }
    const m = this.mirrorCam;
    m.position.set(cam.position.x, -cam.position.y, cam.position.z);
    const f = new THREE.Vector3(0, 0, -1).applyQuaternion(cam.quaternion);
    const up = new THREE.Vector3(0, 1, 0).applyQuaternion(cam.quaternion);
    m.up.set(up.x, -up.y, up.z);
    m.lookAt(m.position.x + f.x, m.position.y - f.y, m.position.z + f.z);
    m.near = 0.1;
    m.far = cam.far;
    m.projectionMatrix.copy(cam.projectionMatrix);
    m.projectionMatrixInverse.copy(cam.projectionMatrixInverse);
    m.updateMatrixWorld();
    U.uReflectM.value
      .set(0.5, 0, 0, 0.5, 0, 0.5, 0, 0.5, 0, 0, 0.5, 0.5, 0, 0, 0, 1)
      .multiply(m.projectionMatrix)
      .multiply(m.matrixWorldInverse);
    // never read and write the same texture
    U.uReflect.value = null;
    U.uReflectOn.value = 0;
    this.r.setRenderTarget(rt);
    this.r.clear();
    this.r.render(scene, m);
    U.uReflect.value = rt.texture;
    U.uReflectOn.value = 1;
  }

  render(scene: THREE.Scene, cam: THREE.PerspectiveCamera, look: Look, reflect = true) {
    const r = this.r;
    r.autoClear = false;
    // Shadow maps are NOT force-refreshed here anymore: the game sets
    // shadowMap.needsUpdate from the World's dirty flags (sun flagged while
    // the live sim runs, lamps flagged selectively), so frames where no
    // caster moved — pause screens, frozen scenes — reuse the cached maps
    // bit-for-bit instead of re-rendering every shadow light.
    this.mirror(scene, cam, reflect);
    r.setRenderTarget(this.rt);
    r.clear();
    r.render(scene, cam);

    let src = this.rt;
    this.chain.forEach((dst, i) => {
      this.down.u.tSrc.value = src.texture;
      this.down.u.uTexel.value.set(1 / src.width, 1 / src.height);
      this.down.u.uFirst.value = i === 0 ? 1 : 0;
      this.down.run(r, dst);
      src = dst;
    });
    for (let i = this.chain.length - 1; i > 0; i--) {
      const s = this.chain[i];
      this.up.u.tSrc.value = s.texture;
      this.up.u.uTexel.value.set(1 / s.width, 1 / s.height);
      this.up.u.uGain.value = 0.62;
      this.up.run(r, this.chain[i - 1]);
    }
    const u = this.final.u;
    u.uTime.value = U.uTime.value % 97;
    u.uExposure.value = look.exposure;
    u.uShadows.value.copy(look.shadows);
    u.uHighlights.value.copy(look.highlights);
    u.uSat.value = look.saturation;
    u.uContrast.value = look.contrast;
    u.uHurt.value = look.hurt;
    u.uLow.value = look.low;
    u.uNvg.value = look.nvg;
    u.uAds.value = look.ads;
    u.uDalton.value = look.colorblind;
    u.uFlash.value = look.flash;
    u.uShock.value = look.shock;
    u.uFade.value = look.fade;
    u.uClip.value.set(cam.near, cam.far);
    this.final.run(r, null);
  }

  dispose() {
    this.rt.depthTexture?.dispose();
    this.rt.dispose();
    this.chain.forEach((c) => c.dispose());
    this.mirrorRT?.dispose();
    this.spatter.dispose();
    for (const p of [this.down, this.up, this.final]) p.mesh.material.dispose();
  }
}
