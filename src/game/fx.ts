import * as THREE from "three";
import { buildCase } from "./gun";
import type { Env } from "./levels";
import { plain } from "./materials";
import { clamp, lerp, rand } from "./math";
import type { Box, Physics, Surface } from "./physics";
import { makeMark, makeSprites } from "./textures";

const MAX = 800;
const BEAMS = 72;
/** floats per particle */
const W = 22;

interface Puff {
  /** seconds */
  life: number;
  /** start and end size, metres */
  size: [number, number];
  color: [number, number, number];
  alpha?: number;
  cell: number;
  /** 0 smoke, 1 light */
  glow?: number;
  fall?: number;
  drag?: number;
  /** length multiplier along the direction of travel */
  stretch?: number;
  spin?: number;
  ease?: number;
}

const smoke = () => (Math.random() * 4) | 0;
const V = new THREE.Vector3();
const M = new THREE.Matrix4();
const Q = new THREE.Quaternion();
const Q2 = new THREE.Quaternion();
const Z = new THREE.Vector3(0, 0, 1);
const S = new THREE.Vector3();

interface Case {
  p: THREE.Vector3;
  v: THREE.Vector3;
  r: THREE.Euler;
  w: THREE.Vector3;
  life: number;
  rang: boolean;
}

/** Everything short-lived: smoke, sparks, tracers, bullet marks, spent cases and flashes of light. */
export class Fx {
  readonly group = new THREE.Group();
  readonly sprites = makeSprites();
  /** player muzzle, and everything else that flashes */
  readonly lights = [new THREE.PointLight(0xffb26a, 0, 14, 2), new THREE.PointLight(0xffa050, 0, 26, 2)];
  onRing: ((p: THREE.Vector3) => void) | null = null;

  private n = 0;
  private f = new Float32Array(MAX * W);
  private aPos: THREE.InstancedBufferAttribute;
  private aCol: THREE.InstancedBufferAttribute;
  private aMisc: THREE.InstancedBufferAttribute;
  private aVel: THREE.InstancedBufferAttribute;
  private geo = new THREE.InstancedBufferGeometry();
  private mat: THREE.ShaderMaterial;

  private beamGeo = new THREE.InstancedBufferGeometry();
  private bA: THREE.InstancedBufferAttribute;
  private bB: THREE.InstancedBufferAttribute;
  private bC: THREE.InstancedBufferAttribute;
  private shots: { a: THREE.Vector3; d: THREE.Vector3; len: number; at: number; speed: number; c: [number, number, number]; w: number }[] = [];
  private lasers: { a: THREE.Vector3; b: THREE.Vector3; c: [number, number, number]; w: number }[] = [];

  private marks: Record<"metal" | "concrete" | "scorch", { mesh: THREE.InstancedMesh; i: number; n: number }>;
  private cases: Case[] = [];
  private caseMesh: THREE.InstancedMesh;
  private caseI = 0;

  constructor(private phys: Physics) {
    const quad = new Float32Array([-0.5, -0.5, 0, 0.5, -0.5, 0, 0.5, 0.5, 0, -0.5, 0.5, 0]);
    this.geo.setAttribute("position", new THREE.BufferAttribute(quad, 3));
    this.geo.setIndex([0, 1, 2, 0, 2, 3]);
    const inst = (g: THREE.InstancedBufferGeometry, name: string, k: number, n: number) => {
      const a = new THREE.InstancedBufferAttribute(new Float32Array(n * k), k);
      a.setUsage(THREE.DynamicDrawUsage);
      g.setAttribute(name, a);
      return a;
    };
    this.aPos = inst(this.geo, "aPos", 4, MAX);
    this.aCol = inst(this.geo, "aCol", 4, MAX);
    this.aMisc = inst(this.geo, "aMisc", 4, MAX);
    this.aVel = inst(this.geo, "aVel", 3, MAX);
    this.mat = new THREE.ShaderMaterial({
      uniforms: { uMap: { value: this.sprites }, uLight: { value: new THREE.Color() } },
      vertexShader: /* glsl */ `
        attribute vec4 aPos, aCol, aMisc; attribute vec3 aVel;
        varying vec2 vUv; varying vec4 vCol; varying float vGlow;
        void main() {
          vec4 mv = viewMatrix * vec4(aPos.xyz, 1.);
          vec2 q = position.xy;
          if (aMisc.w > 0.) {
            vec2 d = (viewMatrix * vec4(aVel, 0.)).xy;
            float l = length(d);
            d = l > 1e-4 ? d / l : vec2(0., 1.);
            mv.xy += (d * q.y * (1. + aMisc.w * min(l, 14.)) + vec2(-d.y, d.x) * q.x) * aPos.w;
          } else {
            float c = cos(aMisc.x), s = sin(aMisc.x);
            mv.xy += mat2(c, s, -s, c) * q * aPos.w;
          }
          vUv = (vec2(mod(aMisc.y, 4.), floor(aMisc.y / 4.)) + q * .97 + .5) * .25;
          vCol = aCol; vGlow = aMisc.z;
          gl_Position = projectionMatrix * mv;
        }`,
      fragmentShader: /* glsl */ `
        uniform sampler2D uMap; uniform vec3 uLight;
        varying vec2 vUv; varying vec4 vCol; varying float vGlow;
        void main() {
          vec4 t = texture2D(uMap, vUv);
          float a = t.a * vCol.a;
          if (a < .003) discard;
          vec3 c = t.rgb * vCol.rgb * mix(uLight, vec3(1.), vGlow);
          gl_FragColor = vec4(c * a, a * (1. - vGlow));
        }`,
      transparent: true,
      depthWrite: false,
      blending: THREE.CustomBlending,
      blendSrc: THREE.OneFactor,
      blendDst: THREE.OneMinusSrcAlphaFactor,
      blendEquation: THREE.AddEquation,
    });
    const puffs = new THREE.Mesh(this.geo, this.mat);
    puffs.frustumCulled = false;
    puffs.renderOrder = 6;

    this.beamGeo.setAttribute("position", new THREE.BufferAttribute(new Float32Array([-0.5, 0, 0, 0.5, 0, 0, 0.5, 1, 0, -0.5, 1, 0]), 3));
    this.beamGeo.setIndex([0, 1, 2, 0, 2, 3]);
    this.bA = inst(this.beamGeo, "aA", 4, BEAMS);
    this.bB = inst(this.beamGeo, "aB", 3, BEAMS);
    this.bC = inst(this.beamGeo, "aC", 3, BEAMS);
    const beams = new THREE.Mesh(
      this.beamGeo,
      new THREE.ShaderMaterial({
        vertexShader: /* glsl */ `
          attribute vec4 aA; attribute vec3 aB, aC; varying vec3 vC; varying vec2 vQ;
          void main() {
            vec3 p = mix(aA.xyz, aB, position.y);
            vec3 side = normalize(cross(aB - aA.xyz, p - cameraPosition));
            float d = length(p - cameraPosition);
            p += side * position.x * max(aA.w, d * .0016);
            vC = aC; vQ = position.xy;
            gl_Position = projectionMatrix * viewMatrix * vec4(p, 1.);
          }`,
        fragmentShader: /* glsl */ `
          varying vec3 vC; varying vec2 vQ;
          void main() { gl_FragColor = vec4(vC * (1. - smoothstep(.1, .5, abs(vQ.x))) * smoothstep(0., .5, vQ.y + .12), 1.); }`,
        transparent: true,
        depthWrite: false,
        blending: THREE.AdditiveBlending,
        side: THREE.DoubleSide,
      }),
    );
    beams.frustumCulled = false;
    beams.renderOrder = 7;

    const mark = (kind: "metal" | "concrete" | "scorch", n: number) => {
      const mesh = new THREE.InstancedMesh(
        new THREE.PlaneGeometry(1, 1),
        plain({
          map: makeMark(kind),
          transparent: true,
          depthWrite: false,
          roughness: kind === "metal" ? 0.4 : 0.95,
          metalness: kind === "metal" ? 0.5 : 0,
          polygonOffset: true,
          polygonOffsetFactor: -4,
          polygonOffsetUnits: -4,
        }),
        n,
      );
      mesh.frustumCulled = false;
      mesh.receiveShadow = true;
      mesh.renderOrder = 1;
      mesh.count = 0;
      this.group.add(mesh);
      return { mesh, i: 0, n };
    };
    this.marks = { metal: mark("metal", 110), concrete: mark("concrete", 110), scorch: mark("scorch", 14) };

    this.caseMesh = new THREE.InstancedMesh(buildCase(), new THREE.MeshStandardMaterial({ vertexColors: true, metalness: 0.9, roughness: 0.3 }), 40);
    this.caseMesh.frustumCulled = false;
    for (let i = 0; i < 40; i++) {
      this.cases.push({ p: new THREE.Vector3(0, -9, 0), v: new THREE.Vector3(), r: new THREE.Euler(), w: new THREE.Vector3(), life: 0, rang: true });
      this.caseMesh.setMatrixAt(i, M.makeTranslation(0, -9, 0));
    }
    this.group.add(puffs, beams, this.caseMesh, ...this.lights);
  }

  /** Matches smoke brightness to the hour. */
  ambient(e: Env) {
    const c = this.mat.uniforms.uLight.value as THREE.Color;
    c.copy(e.skyLight).multiplyScalar(e.ambient * 0.34);
    c.r += e.sunColor.r * e.sunPower * 0.09 + e.lamps * 0.24;
    c.g += e.sunColor.g * e.sunPower * 0.09 + e.lamps * 0.19;
    c.b += e.sunColor.b * e.sunPower * 0.09 + e.lamps * 0.13;
  }

  puff(x: number, y: number, z: number, vx: number, vy: number, vz: number, o: Puff) {
    if (this.n >= MAX) return;
    const f = this.f;
    const k = this.n++ * W;
    f[k] = x;
    f[k + 1] = y;
    f[k + 2] = z;
    f[k + 3] = vx;
    f[k + 4] = vy;
    f[k + 5] = vz;
    f[k + 6] = 0;
    f[k + 7] = o.life;
    f[k + 8] = o.size[0];
    f[k + 9] = o.size[1];
    f[k + 10] = o.color[0];
    f[k + 11] = o.color[1];
    f[k + 12] = o.color[2];
    f[k + 13] = o.alpha ?? 1;
    f[k + 14] = Math.random() * 6.28;
    f[k + 15] = o.cell;
    f[k + 16] = o.glow ?? 0;
    f[k + 17] = o.stretch ?? 0;
    f[k + 18] = o.fall ?? 0;
    f[k + 19] = o.drag ?? 0;
    f[k + 20] = o.spin ?? 0;
    f[k + 21] = o.ease ?? 0;
  }

  tracer(from: THREE.Vector3, to: THREE.Vector3, hostile: boolean) {
    const d = V.subVectors(to, from);
    const len = d.length();
    if (len < 2 || this.shots.length > 40) return;
    this.shots.push({
      a: from.clone(),
      d: d.clone().divideScalar(len),
      len,
      at: Math.min(2, len * 0.2),
      speed: hostile ? 170 : 300,
      c: hostile ? [9, 3.4, 1.3] : [7, 5, 2.6],
      w: hostile ? 0.03 : 0.02,
    });
  }

  /** Continuous beam, redrawn every frame it is wanted. */
  laser(a: THREE.Vector3, b: THREE.Vector3, c: [number, number, number], w = 0.008) {
    if (this.lasers.length < 20) this.lasers.push({ a: a.clone(), b: b.clone(), c, w });
  }

  flash(i: 0 | 1, p: THREE.Vector3, power: number) {
    const l = this.lights[i];
    if (power < l.intensity * 0.6) return;
    l.position.copy(p);
    l.intensity = power;
  }

  /** Muzzle blast from someone other than the player. */
  muzzle(p: THREE.Vector3, d: THREE.Vector3, k = 1) {
    this.puff(p.x + d.x * 0.08, p.y + d.y * 0.08, p.z + d.z * 0.08, 0, 0, 0, { life: 0.055, size: [0.55 * k, 0.8 * k], color: [16, 9, 3.6], cell: 8 + ((Math.random() * 2) | 0), glow: 1 });
    this.puff(p.x, p.y, p.z, 0, 0, 0, { life: 0.07, size: [1.5 * k, 1.1 * k], color: [2.6, 1.4, 0.5], cell: 5, glow: 1 });
    this.puff(p.x + d.x * 0.2, p.y, p.z + d.z * 0.2, d.x * 1.6, 0.35, d.z * 1.6, { life: 0.7, size: [0.16, 0.8], color: [0.6, 0.6, 0.6], alpha: 0.22, cell: smoke(), drag: 3 });
    this.flash(1, p, 32 * k);
  }

  haze(p: THREE.Vector3, d: THREE.Vector3) {
    this.puff(p.x + d.x * 0.1, p.y + d.y * 0.1, p.z + d.z * 0.1, d.x * 1.4 + rand(-0.2, 0.2), d.y * 1.4 + 0.3, d.z * 1.4 + rand(-0.2, 0.2), {
      life: rand(0.5, 0.95),
      size: [0.05, 0.5],
      color: [0.7, 0.7, 0.7],
      alpha: 0.13,
      cell: smoke(),
      drag: 2.6,
      spin: rand(-1, 1),
    });
  }

  /** Bullet striking the scenery. */
  impact(x: number, y: number, z: number, nx: number, ny: number, nz: number, surface: Surface, box: Box | null) {
    const metal = surface === "metal";
    const depth = box ? corrugation(box, x, z, nx, nz) : 0;
    x -= nx * depth;
    z -= nz * depth;
    this.stamp(metal ? "metal" : "concrete", x, y, z, nx, ny, nz, metal ? rand(0.075, 0.11) : rand(0.13, 0.21));
    const sparks = metal ? 7 : surface === "wood" ? 0 : 2;
    for (let i = 0; i < sparks; i++) {
      const s = rand(2, 7);
      this.puff(x, y, z, nx * s + rand(-3, 3), ny * s + rand(-1.5, 4), nz * s + rand(-3, 3), {
        life: rand(0.12, 0.42),
        size: [0.018, 0.008],
        color: [14, 7, 2.4],
        cell: 4,
        glow: 1,
        fall: 9,
        stretch: 1.5,
      });
    }
    if (metal) this.puff(x + nx * 0.03, y, z + nz * 0.03, 0, 0, 0, { life: 0.05, size: [0.3, 0.42], color: [6, 3.4, 1.4], cell: 5, glow: 1 });
    const tone: [number, number, number] = surface === "wood" ? [0.55, 0.42, 0.28] : metal ? [0.5, 0.5, 0.5] : [0.75, 0.72, 0.66];
    for (let i = 0; i < (metal ? 2 : 4); i++)
      this.puff(x, y, z, nx * rand(0.6, 2.2) + rand(-0.5, 0.5), ny * rand(0.6, 2.2) + rand(-0.1, 0.8), nz * rand(0.6, 2.2) + rand(-0.5, 0.5), {
        life: rand(0.35, 0.95),
        size: [0.06, metal ? 0.42 : 0.75],
        color: tone,
        alpha: metal ? 0.22 : 0.42,
        cell: smoke(),
        drag: 3.4,
        spin: rand(-2, 2),
      });
    if (!metal)
      for (let i = 0; i < 4; i++)
        this.puff(x, y, z, nx * rand(1, 4) + rand(-1.4, 1.4), ny * rand(1, 4) + rand(0, 2.4), nz * rand(1, 4) + rand(-1.4, 1.4), {
          life: rand(0.35, 0.7),
          size: [0.028, 0.02],
          color: tone,
          cell: 10,
          fall: 9.8,
          spin: rand(-12, 12),
        });
  }

  stamp(kind: "metal" | "concrete" | "scorch", x: number, y: number, z: number, nx: number, ny: number, nz: number, size: number) {
    const m = this.marks[kind];
    Q.setFromUnitVectors(Z, V.set(nx, ny, nz)).multiply(Q2.setFromAxisAngle(Z, Math.random() * 6.28));
    M.compose(V.set(x + nx * 0.004, y + ny * 0.004, z + nz * 0.004), Q, S.set(size, size, 1));
    m.mesh.setMatrixAt(m.i, M);
    m.i = (m.i + 1) % m.n;
    m.mesh.count = Math.max(m.mesh.count, m.i || m.n);
    m.mesh.instanceMatrix.needsUpdate = true;
  }

  /** Bullet striking a body: a dark puff thrown along the shot. */
  strike(p: THREE.Vector3, d: THREE.Vector3, heavy: boolean) {
    for (let i = 0; i < (heavy ? 7 : 4); i++)
      this.puff(p.x, p.y, p.z, d.x * rand(0.5, 3) + rand(-0.8, 0.8), rand(-0.3, 1.2), d.z * rand(0.5, 3) + rand(-0.8, 0.8), {
        life: rand(0.22, 0.55),
        size: [0.07, heavy ? 0.5 : 0.34],
        color: [0.34, 0.035, 0.025],
        alpha: 0.75,
        cell: i % 2 ? 11 : smoke(),
        fall: 2.2,
        drag: 2.4,
        spin: rand(-3, 3),
      });
    this.puff(p.x, p.y, p.z, -d.x, 0.5, -d.z, { life: 0.3, size: [0.05, 0.3], color: [0.6, 0.58, 0.54], alpha: 0.35, cell: smoke(), drag: 3 });
  }

  /** Plate or helmet stopping a round. */
  spark(p: THREE.Vector3, d: THREE.Vector3) {
    for (let i = 0; i < 6; i++)
      this.puff(p.x, p.y, p.z, -d.x * rand(1, 5) + rand(-3, 3), rand(0, 4), -d.z * rand(1, 5) + rand(-3, 3), {
        life: rand(0.1, 0.3),
        size: [0.016, 0.006],
        color: [14, 8, 3],
        cell: 4,
        glow: 1,
        fall: 9,
        stretch: 1.6,
      });
  }

  explode(p: THREE.Vector3, k = 1) {
    const { x, y, z } = p;
    this.flash(1, V.set(x, y + 0.9, z), 1500 * k);
    this.puff(x, y + 0.7, z, 0, 0, 0, { life: 0.13, size: [7 * k, 10 * k], color: [14, 8, 3.4], cell: 5, glow: 1 });
    this.puff(x, y + 0.6, z, 0, 0, 0, { life: 0.1, size: [3 * k, 5.5 * k], color: [22, 13, 6], cell: 9, glow: 1 });
    for (let i = 0; i < 15; i++) {
      const a = Math.random() * 6.28;
      const s = rand(0.6, 5) * k;
      this.puff(x, y + 0.5, z, Math.cos(a) * s, rand(1, 6.5) * k, Math.sin(a) * s, { life: rand(0.26, 0.62), size: [1.1 * k, rand(2, 3.6) * k], color: [8, 3.1, 0.75], cell: 6 + (i % 2), glow: 0.92, drag: 3.6, spin: rand(-3, 3) });
    }
    for (let i = 0; i < 17; i++) {
      const a = Math.random() * 6.28;
      const s = rand(0.4, 3.4) * k;
      this.puff(x + Math.cos(a) * 0.4, y + rand(0.3, 1.4), z + Math.sin(a) * 0.4, Math.cos(a) * s, rand(0.6, 3.6) * k, Math.sin(a) * s, { life: rand(1.3, 3.1), size: [1.2 * k, rand(3.4, 5.6) * k], color: [0.17, 0.16, 0.15], alpha: 0.74, cell: i % 4, drag: 2, spin: rand(-0.6, 0.6), fall: -0.35, ease: 6 });
    }
    for (let i = 0; i < 18; i++) {
      const a = (i / 18) * 6.28;
      const s = rand(6, 10) * k;
      this.puff(x, y + 0.15, z, Math.cos(a) * s, rand(0.1, 0.7), Math.sin(a) * s, { life: rand(0.6, 1.3), size: [0.7, 2.4 * k], color: [0.62, 0.58, 0.52], alpha: 0.4, cell: i % 4, drag: 4.6, spin: rand(-1, 1) });
    }
    for (let i = 0; i < 38; i++) {
      const a = Math.random() * 6.28;
      const s = rand(4, 17) * k;
      this.puff(x, y + 0.4, z, Math.cos(a) * s, rand(2, 13) * k, Math.sin(a) * s, { life: rand(0.35, 1.15), size: [0.05, 0.014], color: [15, 6.4, 1.7], cell: 4, glow: 1, fall: 11, stretch: 1.1, drag: 1.1 });
    }
    for (let i = 0; i < 14; i++) {
      const a = Math.random() * 6.28;
      const s = rand(2, 9);
      this.puff(x, y + 0.3, z, Math.cos(a) * s, rand(4, 11), Math.sin(a) * s, { life: rand(0.8, 1.6), size: [0.11, 0.09], color: [0.16, 0.15, 0.14], cell: 10, fall: 12, spin: rand(-14, 14) });
    }
    const f = this.phys.floor(x, z, 0.1, y + 0.4);
    if (y - f < 1.4) this.stamp("scorch", x, f + 0.004, z, 0, 1, 0, 4.4 * k);
  }

  drop(p: THREE.Vector3, v: THREE.Vector3) {
    const c = this.cases[this.caseI];
    this.caseI = (this.caseI + 1) % this.cases.length;
    c.p.copy(p);
    c.v.copy(v);
    c.r.set(rand(0, 6), rand(0, 6), 0);
    c.w.set(rand(-22, 22), rand(-22, 22), rand(-22, 22));
    c.life = 7;
    c.rang = false;
  }

  clear() {
    this.n = 0;
    this.shots.length = 0;
    for (const m of Object.values(this.marks)) {
      m.i = 0;
      m.mesh.count = 0;
    }
    for (const c of this.cases) {
      c.life = 0;
      c.p.y = -9;
    }
  }

  update(dt: number) {
    for (const [i, l] of this.lights.entries()) l.intensity *= Math.exp(-dt * (i ? 15 : 32));

    const f = this.f;
    const P = this.aPos.array as Float32Array;
    const C = this.aCol.array as Float32Array;
    const N = this.aMisc.array as Float32Array;
    const T = this.aVel.array as Float32Array;
    for (let i = 0; i < this.n; i++) {
      const k = i * W;
      f[k + 6] += dt;
      if (f[k + 6] >= f[k + 7]) {
        this.n--;
        if (i < this.n) f.copyWithin(k, this.n * W, this.n * W + W);
        i--;
        continue;
      }
      const fall = f[k + 18];
      const ease = f[k + 21];
      const q = Math.exp(-f[k + 19] * dt);
      f[k + 3] *= q;
      f[k + 4] = f[k + 4] * q - fall * dt;
      f[k + 5] *= q;
      f[k] += f[k + 3] * dt;
      f[k + 1] += f[k + 4] * dt;
      f[k + 2] += f[k + 5] * dt;
      if (fall > 5 && f[k + 1] < 0.02) {
        f[k + 1] = 0.02;
        f[k + 4] *= -0.35;
        f[k + 3] *= 0.6;
        f[k + 5] *= 0.6;
      }
      f[k + 14] += f[k + 20] * dt;
      const t = f[k + 6] / f[k + 7];
      const grow = 1 - (1 - t) * (1 - t);
      P[i * 4] = f[k];
      P[i * 4 + 1] = f[k + 1];
      P[i * 4 + 2] = f[k + 2];
      P[i * 4 + 3] = lerp(f[k + 8], f[k + 9], grow);
      C[i * 4] = f[k + 10];
      C[i * 4 + 1] = f[k + 11];
      C[i * 4 + 2] = f[k + 12];
      C[i * 4 + 3] = f[k + 13] * Math.pow(1 - t, 1.25) * (ease ? Math.min(1, t * ease) : 1);
      N[i * 4] = f[k + 14];
      N[i * 4 + 1] = f[k + 15];
      N[i * 4 + 2] = f[k + 16];
      N[i * 4 + 3] = f[k + 17];
      T[i * 3] = f[k + 3];
      T[i * 3 + 1] = f[k + 4];
      T[i * 3 + 2] = f[k + 5];
    }
    this.geo.instanceCount = this.n;
    for (const a of [this.aPos, this.aCol, this.aMisc, this.aVel]) {
      a.clearUpdateRanges();
      a.addUpdateRange(0, this.n * a.itemSize);
      a.needsUpdate = true;
    }

    let b = 0;
    const A = this.bA.array as Float32Array;
    const B = this.bB.array as Float32Array;
    const D = this.bC.array as Float32Array;
    const put = (a: THREE.Vector3, e: THREE.Vector3, c: number[], w: number) => {
      if (b >= BEAMS) return;
      A.set([a.x, a.y, a.z, w], b * 4);
      B.set([e.x, e.y, e.z], b * 3);
      D.set(c, b * 3);
      b++;
    };
    for (let i = this.shots.length - 1; i >= 0; i--) {
      const s = this.shots[i];
      s.at += s.speed * dt;
      const tail = s.at - Math.min(7, s.len * 0.4);
      if (tail > s.len) {
        this.shots.splice(i, 1);
        continue;
      }
      put(V.copy(s.a).addScaledVector(s.d, Math.max(0, tail)), S.copy(s.a).addScaledVector(s.d, Math.min(s.len, s.at)), s.c, s.w);
    }
    for (const l of this.lasers) put(l.a, l.b, l.c, l.w);
    this.lasers.length = 0;
    this.beamGeo.instanceCount = b;
    this.bA.needsUpdate = this.bB.needsUpdate = this.bC.needsUpdate = true;

    let any = false;
    this.cases.forEach((c, i) => {
      if (c.life <= 0) return;
      any = true;
      c.life -= dt;
      if (c.life <= 0) c.p.y = -9;
      else {
        const slow = c.v.lengthSq() < 0.02 && c.rang;
        if (!slow) {
          c.v.y -= 11 * dt;
          c.p.addScaledVector(c.v, dt);
          c.r.x += c.w.x * dt;
          c.r.y += c.w.y * dt;
          const g = this.phys.floor(c.p.x, c.p.z, 0.01, c.p.y + 0.15) + 0.006;
          if (c.p.y < g) {
            c.p.y = g;
            if (!c.rang) this.onRing?.(c.p);
            c.rang = true;
            c.v.set(c.v.x * 0.45, Math.abs(c.v.y) > 0.7 ? -c.v.y * 0.36 : 0, c.v.z * 0.45);
            c.w.multiplyScalar(0.5);
            if (Math.abs(c.v.y) < 0.4) c.r.x = 0;
          }
        }
      }
      this.caseMesh.setMatrixAt(i, M.makeRotationFromEuler(c.r).setPosition(c.p));
    });
    if (any) this.caseMesh.instanceMatrix.needsUpdate = true;
  }

  dispose() {
    this.sprites.dispose();
    this.geo.dispose();
    this.beamGeo.dispose();
    this.mat.dispose();
    for (const m of Object.values(this.marks)) {
      (m.mesh.material as THREE.MeshStandardMaterial).map?.dispose();
      (m.mesh.material as THREE.Material).dispose();
      m.mesh.dispose();
    }
    this.caseMesh.dispose();
  }
}

/** How far the pressed steel sits behind a container's collision face, so marks land on the metal. */
function corrugation(b: Box, x: number, z: number, nx: number, nz: number) {
  if (b.surface !== "metal" || b.tag < 0 || b.tag > 5 || b.hx < 2.9) return 0;
  const dx = x - b.x;
  const dz = z - b.z;
  const lx = dx * b.c - dz * b.s;
  const side = nx * b.s + nz * b.c;
  if (Math.abs(side) < 0.7) return 0.024;
  const len = b.hx * 2 - 0.32;
  const s = side > 0 ? lx + b.hx - 0.16 : b.hx - 0.16 - lx;
  if (s < 0 || s > len) return 0;
  const p = len / Math.round(len / 0.278);
  const u = (s % p) / p;
  const d = u < 0.26 ? 0 : u < 0.5 ? (u - 0.26) / 0.24 : u < 0.76 ? 1 : 1 - (u - 0.76) / 0.24;
  return 0.012 + clamp(d, 0, 1) * 0.036;
}
