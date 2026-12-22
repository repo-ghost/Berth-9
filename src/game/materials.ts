import * as THREE from "three";

/** Uniforms shared by every material in the port. Changing one updates the whole scene. */
export const U = {
  uTime: { value: 0 },
  uWet: { value: 0 },
  uRain: { value: 0 },
  uNoise: { value: null as THREE.Texture | null },
  uDetailN: { value: null as THREE.Texture | null },
  uGround: { value: null as THREE.Texture | null },
  uFabric: { value: null as THREE.Texture | null },
  uYard: { value: null as THREE.Texture | null },
  uYardBox: { value: new THREE.Vector3(-48, -52, 96) },
  uFogSun: { value: new THREE.Color() },
  uSunDir: { value: new THREE.Vector3(0, 1, 0) },
  uFogFall: { value: 0.06 },
  uNvg: { value: 0 },
  /** soft light only people receive, so they never sink into the dark */
  uFill: { value: new THREE.Color() },
  uReflect: { value: null as THREE.Texture | null },
  uReflectM: { value: new THREE.Matrix4() },
  uReflectOn: { value: 0 },
};

/*
 * Fog is rewritten for all materials: it pools near the ground and picks up colour when you
 * look towards the sun. It also hands every shader a camera-to-surface ray in world space.
 */
THREE.ShaderChunk.fog_pars_vertex = /* glsl */ `
#ifdef USE_FOG
  varying vec3 vFogRay;
#endif`;
THREE.ShaderChunk.fog_vertex = /* glsl */ `
#ifdef USE_FOG
  vFogRay = mvPosition.xyz * mat3(viewMatrix);
#endif`;
export const FOG_FN = /* glsl */ `
  vec3 portFog(vec3 col, vec3 ray, vec3 fogCol, vec3 sunCol, vec3 sunDir, float density, float fall) {
    float d = length(ray);
    vec3 rd = ray / max(d, 1e-4);
    float b = max(fall, 1e-4);
    float k = rd.y * b;
    float kt = k * d;
    float path = abs(kt) < 1e-3 ? d : (1.0 - exp(-kt)) / k;
    float amt = density * exp(-max(cameraPosition.y, 0.0) * b) * path;
    float sd = max(dot(rd, sunDir), 0.0);
    vec3 fc = mix(fogCol, sunCol, pow(sd, 5.0) * 0.85);
    return mix(col, fc, 1.0 - exp(-amt));
  }`;
THREE.ShaderChunk.fog_pars_fragment = /* glsl */ `
#ifdef USE_FOG
  uniform vec3 fogColor;
  uniform float fogDensity;
  uniform vec3 uFogSun;
  uniform vec3 uSunDir;
  uniform float uFogFall;
  varying vec3 vFogRay;
  ${FOG_FN}
#endif`;
THREE.ShaderChunk.fog_fragment = /* glsl */ `
#ifdef USE_FOG
  gl_FragColor.rgb = portFog(gl_FragColor.rgb, vFogRay, fogColor, uFogSun, uSunDir, fogDensity, uFogFall);
#endif`;

type Shader = { uniforms: Record<string, THREE.IUniform>; vertexShader: string; fragmentShader: string };

/** The goggles carry their own light, visible only through them. */
const INFRARED = /* glsl */ `
  if (uNvg > 0.) {
    float irD = dot(vViewPosition, vViewPosition);
    float irF = clamp(dot(normalize(vViewPosition), normal), 0., 1.);
    outgoingLight += diffuseColor.rgb * uNvg * (.16 + .84 * irF) * .5 / (1. + irD * .0035);
  }`;

function patch(
  m: THREE.MeshStandardMaterial,
  key: string,
  o: { vPars?: string; vMain?: string; fPars: string; fMain: string; fLight?: string },
  extra: Record<string, THREE.IUniform> = {},
) {
  m.onBeforeCompile = (sh: Shader) => {
    Object.assign(sh.uniforms, U, extra);
    if (o.vPars) sh.vertexShader = sh.vertexShader.replace("#include <common>", `#include <common>\n${o.vPars}`);
    if (o.vMain) sh.vertexShader = sh.vertexShader.replace("#include <begin_vertex>", `#include <begin_vertex>\n${o.vMain}`);
    sh.fragmentShader = sh.fragmentShader
      .replace("#include <common>", `#include <common>\nuniform float uTime, uWet, uRain, uNvg;\nuniform sampler2D uNoise, uDetailN;\n${o.fPars}`)
      .replace("#include <normal_fragment_maps>", `#include <normal_fragment_maps>\n${o.fMain}`);
    sh.fragmentShader = sh.fragmentShader.replace("#include <opaque_fragment>", `${o.fLight ?? ""}\n${INFRARED}\n#include <opaque_fragment>`);
  };
  m.customProgramCacheKey = () => key;
  return m;
}

/** Fog-aware material with the shared uniforms but no surface treatment. */
export function plain(p: THREE.MeshStandardMaterialParameters) {
  return patch(new THREE.MeshStandardMaterial(p), "plain", { fPars: "", fMain: "" });
}

const AXES = /* glsl */ `
  vec3 wp = vFogRay + cameraPosition;
  vec3 wn = normalize(normal * mat3(viewMatrix));
  vec3 an = abs(wn);
  vec2 duv; vec3 T, B;
  if (an.y > max(an.x, an.z)) { duv = wp.xz; T = vec3(1., 0., 0.); B = vec3(0., 0., 1.); }
  else if (an.x > an.z) { duv = wp.zy; T = vec3(0., 0., 1.); B = vec3(0., 1., 0.); }
  else { duv = wp.xy; T = vec3(1., 0., 0.); B = vec3(0., 1., 0.); }`;

/** Weathered prop surface: world-space dirt, rain runs, wetness and fine relief. */
export function weathered(
  p: THREE.MeshStandardMaterialParameters,
  o: { grime?: number; bump?: number; scale?: number; lift?: number } = {},
) {
  const { grime = 0.8, bump = 0.35, scale = 0.7, lift = 0 } = o;
  return patch(new THREE.MeshStandardMaterial(p), `weathered${grime}|${bump}|${scale}|${lift}`, {
    fPars: "",
    fMain: /* glsl */ `{
      ${AXES}
      vec4 nA = texture2D(uNoise, duv * .17);
      vec4 nB = texture2D(uNoise, duv * 1.31 + .37);
      float up = smoothstep(.5, .9, wn.y);
      float drip = texture2D(uNoise, vec2(duv.x * .8 + nA.g * .02, duv.y * .05)).b;
      float dirt = smoothstep(.4, .85, nA.r * .62 + nB.r * .38);
      float runs = (1. - up) * smoothstep(.45, .9, drip);
      diffuseColor.rgb *= 1. - ${grime.toFixed(3)} * (dirt * .42 + runs * .4);
      diffuseColor.rgb *= .84 + .3 * nB.g;
      diffuseColor.rgb *= mix(.5, 1., smoothstep(-.02, .42, wp.y + ${lift.toFixed(3)}));
      roughnessFactor = clamp(roughnessFactor + (nB.g - .5) * .26 + dirt * .1, .06, 1.);
      float wet = uWet * (.45 + .55 * up);
      diffuseColor.rgb *= 1. - .34 * wet;
      roughnessFactor = mix(roughnessFactor, roughnessFactor * .3 + .05, wet);
      vec3 dn = texture2D(uDetailN, duv * ${scale.toFixed(3)}).xyz * 2. - 1.;
      wn = normalize(wn + (T * dn.x + B * dn.y) * ${bump.toFixed(3)} * (1. - .6 * wet));
      normal = normalize((viewMatrix * vec4(wn, 0.)).xyz);
    }`,
  });
}

/** The yard floor: slabs, worn road paint, puddles that mirror the scene, rain rings, baked contact shade. */
export function yard(p: THREE.MeshStandardMaterialParameters) {
  return patch(new THREE.MeshStandardMaterial(p), "yard", {
    fPars: /* glsl */ `
      uniform sampler2D uGround, uYard, uReflect;
      uniform vec3 uYardBox;
      uniform mat4 uReflectM;
      uniform float uReflectOn;
      float gPuddle, gShade;
      vec3 gWp, gWn;
      vec2 ring(vec2 p, float t) {
        vec2 ip = floor(p); vec2 fp = fract(p) - .5;
        vec3 h = fract(sin(vec3(dot(ip, vec2(127.1, 311.7)), dot(ip, vec2(269.5, 183.3)), dot(ip, vec2(419.2, 371.9)))) * 43758.5453);
        float tt = fract(t + h.z);
        vec2 d = fp - (h.xy - .5) * .5;
        float l = length(d);
        float w = sin((l - tt * .45) * 60.) * (1. - smoothstep(0., .1, abs(l - tt * .45))) * (1. - tt);
        return d / max(l, 1e-3) * w;
      }`,
    fMain: /* glsl */ `{
      vec3 wp = vFogRay + cameraPosition;
      vec2 g = wp.xz;
      vec4 alb = texture2D(uGround, g * .2);
      vec4 far = texture2D(uGround, g * .073 + .31);
      vec4 ctl = texture2D(uYard, (g - uYardBox.xy) / uYardBox.z);
      vec4 nA = texture2D(uNoise, g * .041);
      vec4 nB = texture2D(uNoise, g * .57);
      vec3 col = alb.rgb * (.62 + 1.1 * far.g);
      float rough = alb.a;
      float worn = (nB.r - .5) * .55 + (alb.g - .4) * .5;
      float white = smoothstep(.42, .56, ctl.r - worn * .8) * (.62 + .3 * nB.g);
      float yel = smoothstep(.42, .56, ctl.g - worn * .8) * (.62 + .3 * nB.g);
      col = mix(col, vec3(.44, .44, .41), white);
      col = mix(col, vec3(.44, .27, .05), yel);
      rough = mix(rough, .6, max(white, yel));
      col *= 1. - .5 * ctl.b * (.6 + .6 * nB.r);
      rough -= ctl.b * .16;
      float wetA = nA.r * .74 + nB.r * .1 + nA.b * .16;
      float pud = smoothstep(.61 - uWet * .19, .68 - uWet * .15, wetA) * (1. - .6 * max(white, yel) * (1. - uWet));
      float damp = max(smoothstep(.5 - uWet * .3, .68 - uWet * .2, wetA), uWet * .8);
      col *= 1. - .42 * damp;
      rough = mix(rough, .42, damp * .75);
      vec3 dn = texture2D(uDetailN, g * .2).xyz * 2. - 1.;
      vec2 rip = vec2(0.);
      if (uRain > 0.) rip = (ring(g * 3.1, uTime * 1.6) + ring(g * 4.3 + 7.7, uTime * 1.9 + .4)) * uRain;
      vec2 tilt = dn.xy * .75 * (1. - pud) + rip * (.05 + .16 * pud);
      gWn = normalize(vec3(tilt.x, 1., tilt.y));
      normal = normalize((viewMatrix * vec4(gWn, 0.)).xyz);
      col *= mix(1., .32, ctl.a);
      gShade = ctl.a;
      gPuddle = pud;
      gWp = wp;
      diffuseColor.rgb = col * mix(1., .5, pud);
      roughnessFactor = mix(clamp(rough, .1, 1.), .035, pud);
    }`,
    fLight: /* glsl */ `
      outgoingLight *= mix(1., .55, gShade);
      if (uReflectOn > 0.) {
        float wetness = max(gPuddle, uWet * .34);
        if (wetness > .01) {
          vec4 rc = uReflectM * vec4(gWp, 1.);
          vec2 ruv = rc.xy / rc.w + gWn.xz * .11;
          float blur = mix(5., 0., gPuddle);
          vec3 refl = textureLod(uReflect, ruv, blur).rgb;
          float f = .03 + .97 * pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 5.);
          outgoingLight = mix(outgoingLight, totalDiffuse + reflectedLight.directSpecular + refl * (f * 1.15 + .035), wetness * uReflectOn);
        }
      }`,
  });
}

/** Sea beside the quay. */
export function sea(p: THREE.MeshStandardMaterialParameters) {
  return patch(new THREE.MeshStandardMaterial(p), "sea", {
    fPars: "",
    fMain: /* glsl */ `{
      vec3 wp = vFogRay + cameraPosition;
      vec2 g = wp.xz;
      vec2 a = texture2D(uNoise, g * .031 + vec2(uTime * .006, uTime * .004)).rb - .5;
      vec2 b = texture2D(uNoise, g * .12 - vec2(uTime * .011, -uTime * .008)).gr - .5;
      vec3 wn = normalize(vec3((a.x + b.x * .5) * .5, 1., (a.y + b.y * .5) * .5));
      normal = normalize((viewMatrix * vec4(wn, 0.)).xyz);
    }`,
  });
}

/**
 * Cloth, nylon and leather on soldiers and on the player's arms. The alpha channel of the
 * vertex colour picks the finish: 1 camo cloth, 0.5 nylon, 0 hard and smooth.
 */
export function cloth(
  p: THREE.MeshStandardMaterialParameters,
  o: { scale?: number; bump?: number; camo?: [string, string]; rim?: number } = {},
) {
  const { scale = 2.2, bump = 0.004, camo = ["#39402f", "#1f2119"], rim = 0 } = o;
  return patch(
    new THREE.MeshStandardMaterial({ vertexColors: true, ...p }),
    `cloth${scale}|${bump}|${rim}`,
    {
      vPars: "varying vec3 vRest; varying vec3 vRestN;",
      vMain: "vRest = position; vRestN = normal;",
      fPars: /* glsl */ `
        uniform sampler2D uFabric;
        uniform vec3 uCamoA, uCamoB, uFill;
        varying vec3 vRest; varying vec3 vRestN;
        float gHard;`,
      fMain: /* glsl */ `{
        vec3 w = pow(abs(normalize(vRestN)), vec3(5.));
        w /= dot(w, vec3(1.));
        vec3 q = vRest * ${scale.toFixed(3)};
        vec4 cam = texture2D(uFabric, q.zy) * w.x + texture2D(uFabric, q.xz) * w.y + texture2D(uFabric, q.xy) * w.z;
        vec3 f = vRest * ${(scale * 3.4).toFixed(3)};
        float weave = texture2D(uFabric, f.zy).r * w.x + texture2D(uFabric, f.xz).r * w.y + texture2D(uFabric, f.xy).r * w.z;
        float kind = vColor.a;
        float soft = smoothstep(.25, .5, kind);
        float isCamo = smoothstep(.75, .95, kind);
        diffuseColor.rgb = mix(diffuseColor.rgb, uCamoA * (diffuseColor.r + diffuseColor.g + diffuseColor.b) * 4., cam.g * isCamo * .8);
        diffuseColor.rgb = mix(diffuseColor.rgb, uCamoB * (diffuseColor.r + diffuseColor.g + diffuseColor.b) * 4., cam.b * isCamo * .85);
        diffuseColor.rgb *= mix(1., .7 + .6 * weave, soft);
        diffuseColor.rgb *= .8 + .4 * cam.a;
        roughnessFactor = mix(.3 + .2 * cam.a, mix(.72, .92, isCamo), soft);
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        float hx = dFdx(weave), hy = dFdy(weave);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        vec3 grad = sign(det) * (hx * r1 + hy * r2);
        normal = normalize(abs(det) * normal - ${bump.toFixed(5)} * soft * grad);
        gHard = 1. - soft;
      }`,
      fLight: /* glsl */ `{
        float rimF = pow(1. - clamp(dot(normalize(vViewPosition), normal), 0., 1.), 3.);
        outgoingLight += (totalDiffuse + .02) * rimF * ${rim.toFixed(3)};
        outgoingLight += diffuseColor.rgb * uFill * ${rim > 0 ? "1." : "0."} * (.45 + .55 * clamp(dot(normalize(vViewPosition), normal), 0., 1.));
        outgoingLight += vec3(.012) * uNvg * ${rim > 0 ? "1." : "0."} * (.4 + 2.2 * rimF);
      }`,
    },
    {
      uCamoA: { value: new THREE.Color(camo[0]) },
      uCamoB: { value: new THREE.Color(camo[1]) },
    },
  );
}

/** Machined metal and polymer for the weapons, with bare metal showing through on worn edges. */
export function gunmetal(p: THREE.MeshStandardMaterialParameters, o: { wear?: number; bare?: string; grain?: number } = {}) {
  const { wear = 0.7, bare = "#8d8a84", grain = 0.24 } = o;
  return patch(
    new THREE.MeshStandardMaterial({ vertexColors: true, ...p }),
    `gun${wear}|${grain}`,
    {
      vPars: "attribute float wear; varying float vWear; varying vec3 vRest; varying vec3 vRestN;",
      vMain: "vWear = wear; vRest = position; vRestN = normal;",
      fPars: "uniform vec3 uBare; varying float vWear; varying vec3 vRest; varying vec3 vRestN;",
      fMain: /* glsl */ `{
        vec3 an = abs(vRestN);
        vec2 q = an.x > max(an.y, an.z) ? vRest.zy : (an.y > an.z ? vRest.xz : vRest.xy);
        vec4 fine = texture2D(uNoise, q * 16.);
        vec4 wide = texture2D(uNoise, q * 3.1 + .4);
        float w = smoothstep(.42, .95, vWear * (.3 + wide.r * .9 + (fine.g - .5) * .7)) * ${wear.toFixed(3)};
        diffuseColor.rgb *= .82 + .36 * fine.g;
        diffuseColor.rgb = mix(diffuseColor.rgb, uBare, w);
        roughnessFactor = clamp(roughnessFactor + (fine.g - .5) * ${grain.toFixed(3)} + (wide.r - .5) * .22, .12, 1.);
        roughnessFactor = mix(roughnessFactor, .34, w);
        metalnessFactor = mix(metalnessFactor, .9, w);
        float h = fine.g;
        vec3 sx = dFdx(-vViewPosition), sy = dFdy(-vViewPosition);
        vec3 r1 = cross(sy, normal), r2 = cross(normal, sx);
        float det = dot(sx, r1);
        vec3 grad = sign(det) * (dFdx(h) * r1 + dFdy(h) * r2);
        normal = normalize(abs(det) * normal - .00016 * grad);
      }`,
    },
    { uBare: { value: new THREE.Color(bare) } },
  );
}
