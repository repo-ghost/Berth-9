import * as THREE from "three";
import { mergeGeometries } from "three/addons/utils/BufferGeometryUtils.js";

export type TacticalEnemyMode = "idle" | "walk" | "run" | "aim" | "hit";

export interface TacticalEnemyAnimationState {
  mode?: TacticalEnemyMode;
  speed?: number;
  crouch?: number;
  downed?: boolean;
  dead?: boolean;
  aiming?: boolean;
  fallRoll?: number;
  pitch?: number;
}

export interface TacticalHitbox extends THREE.Mesh {
  userData: THREE.Mesh["userData"] & {
    hitZone: "head" | "torso" | "limbs";
    damageMultiplier: number;
    hitJoint: number;
    bodyPart?: "arms" | "legs";
  };
}

export interface TacticalEnemyJoints {
  root: THREE.Group;
  pelvis: THREE.Group;
  spine: THREE.Group;
  chest: THREE.Group;
  neck: THREE.Group;
  head: THREE.Group;
  leftShoulder: THREE.Group;
  leftElbow: THREE.Group;
  leftWrist: THREE.Group;
  rightShoulder: THREE.Group;
  rightElbow: THREE.Group;
  rightWrist: THREE.Group;
  leftHip: THREE.Group;
  leftKnee: THREE.Group;
  leftAnkle: THREE.Group;
  rightHip: THREE.Group;
  rightKnee: THREE.Group;
  rightAnkle: THREE.Group;
  rightHandWeaponMount: THREE.Group;
}

export interface TacticalEnemyModel {
  group: THREE.Group;
  joints: TacticalEnemyJoints;
  hitboxes: TacticalHitbox[];
  setWeapon(slot: 0 | 1 | 2): void;
  setShield(on: boolean): void;
  setDetail(distance: number): void;
  getMuzzlePosition(target: THREE.Vector3): THREE.Vector3;
  releaseWeapon(): void;
  updateAnimation(dt: number, state: TacticalEnemyAnimationState): void;
  dispose(): void;
}

const TAU = Math.PI * 2;
const CAMO = ["#414638", "#59604a", "#313a35", "#766d58", "#242b29"];

function makeTexture(draw: (ctx: CanvasRenderingContext2D, size: number) => void, size = 128) {
  const canvas = document.createElement("canvas");
  canvas.width = canvas.height = size;
  const ctx = canvas.getContext("2d");
  if (ctx) draw(ctx, size);
  const texture = new THREE.CanvasTexture(canvas);
  texture.colorSpace = THREE.SRGBColorSpace;
  texture.wrapS = texture.wrapT = THREE.RepeatWrapping;
  texture.anisotropy = 4;
  return texture;
}

function random(seed: number) {
  let s = seed >>> 0;
  return () => {
    s = (1664525 * s + 1013904223) >>> 0;
    return s / 0x1_0000_0000;
  };
}

function camoTexture() {
  const rng = random(90317);
  return makeTexture((ctx, size) => {
    ctx.fillStyle = "#4c5141";
    ctx.fillRect(0, 0, size, size);
    for (let i = 0; i < 170; i++) {
      const x = rng() * size, y = rng() * size;
      const w = 4 + rng() * 18, h = 3 + rng() * 11;
      ctx.fillStyle = CAMO[Math.floor(rng() * CAMO.length)];
      ctx.beginPath();
      ctx.moveTo(x, y);
      ctx.lineTo(x + w, y + (rng() - 0.5) * 8);
      ctx.lineTo(x + w * 0.7, y + h);
      ctx.lineTo(x - w * 0.25, y + h * 0.65);
      ctx.closePath();
      ctx.fill();
    }
    ctx.globalAlpha = 0.13;
    ctx.strokeStyle = "#d7d3bd";
    ctx.lineWidth = 0.6;
    for (let i = 0; i < size; i += 3) {
      ctx.beginPath(); ctx.moveTo(i, 0); ctx.lineTo(i, size); ctx.stroke();
      ctx.beginPath(); ctx.moveTo(0, i); ctx.lineTo(size, i); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
}

function noiseTexture(seed: number, low = 115, high = 148) {
  const rng = random(seed);
  const texture = makeTexture((ctx, size) => {
    const image = ctx.createImageData(size, size);
    for (let i = 0; i < image.data.length; i += 4) {
      const value = Math.round(low + rng() * (high - low));
      image.data[i] = image.data[i + 1] = image.data[i + 2] = value;
      image.data[i + 3] = 255;
    }
    ctx.putImageData(image, 0, 0);
    ctx.globalAlpha = 0.25;
    ctx.strokeStyle = "#f3f3f3";
    ctx.lineWidth = 1;
    for (let y = 0; y < size; y += 4) {
      ctx.beginPath(); ctx.moveTo(0, y); ctx.lineTo(size, y + 1); ctx.stroke();
    }
    ctx.globalAlpha = 1;
  });
  texture.colorSpace = THREE.NoColorSpace;
  return texture;
}

function roundedExtrusion(width: number, height: number, depth: number, radius: number) {
  const x = -width / 2, y = -height / 2, r = Math.min(radius, width / 2, height / 2);
  const shape = new THREE.Shape();
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y); shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r); shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height); shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r); shape.quadraticCurveTo(x, y, x + r, y);
  return new THREE.ExtrudeGeometry(shape, { depth, bevelEnabled: true, bevelSegments: 2, steps: 1, bevelSize: r * 0.25, bevelThickness: r * 0.25, curveSegments: 4 });
}

function taperedSegment(length: number, radius: number, bulge = 1) {
  const points = [
    new THREE.Vector2(0, 0),
    new THREE.Vector2(radius * 0.63, 0.025),
    new THREE.Vector2(radius * 0.9, length * 0.12),
    new THREE.Vector2(radius * bulge, length * 0.42),
    new THREE.Vector2(radius * 0.92, length * 0.72),
    new THREE.Vector2(radius * 0.66, length * 0.94),
    new THREE.Vector2(0, length),
  ];
  const geometry = new THREE.LatheGeometry(points, 10);
  geometry.translate(0, -length, 0);
  return geometry;
}

function addMesh<T extends THREE.BufferGeometry>(
  parent: THREE.Object3D,
  geometry: T,
  material: THREE.Material,
  position: THREE.Vector3,
  scale?: THREE.Vector3,
  castShadow = false,
) {
  const mesh = new THREE.Mesh(geometry, material);
  mesh.position.copy(position);
  if (scale) mesh.scale.copy(scale);
  mesh.castShadow = castShadow;
  mesh.receiveShadow = castShadow;
  parent.add(mesh);
  return mesh;
}

/** Merge static meshes that share a rigid joint, material, and shadow state. */
function mergeRigidParts(root: THREE.Group, geometries: Set<THREE.BufferGeometry>, excluded: Set<THREE.Object3D>) {
  const parents: THREE.Object3D[] = [];
  root.traverse((object) => parents.push(object));
  for (const parent of parents) {
    const buckets = new Map<string, THREE.Mesh[]>();
    for (const child of parent.children) {
      const mesh = child as THREE.Mesh;
      if (!mesh.isMesh || (mesh as THREE.InstancedMesh).isInstancedMesh || !mesh.visible || mesh.userData.hitZone || excluded.has(mesh) || Array.isArray(mesh.material)) continue;
      const key = `${mesh.material.id}:${mesh.castShadow ? 1 : 0}:${mesh.receiveShadow ? 1 : 0}`;
      const bucket = buckets.get(key) ?? [];
      bucket.push(mesh);
      buckets.set(key, bucket);
    }
    for (const meshes of buckets.values()) {
      if (meshes.length < 2) continue;
      const parts: THREE.BufferGeometry[] = [];
      for (const mesh of meshes) {
        mesh.updateMatrix();
        const clone = mesh.geometry.clone();
        const part = clone.index ? clone.toNonIndexed() : clone;
        if (clone !== part) clone.dispose();
        part.applyMatrix4(mesh.matrix);
        parts.push(part);
      }
      let merged: THREE.BufferGeometry | null = null;
      try { merged = mergeGeometries(parts, false); } catch { /* retain originals for incompatible attributes */ }
      for (const part of parts) part.dispose();
      if (!merged) continue;
      geometries.add(merged);
      const combined = new THREE.Mesh(merged, meshes[0].material);
      combined.castShadow = meshes[0].castShadow;
      combined.receiveShadow = meshes[0].receiveShadow;
      parent.add(combined);
      for (const mesh of meshes) mesh.removeFromParent();
    }
  }
}

/** Procedurally builds a 1.8m masked rifleman facing local +Z. */
export function createTacticalEnemy(): TacticalEnemyModel {
  const geometries = new Set<THREE.BufferGeometry>();
  const materials = new Set<THREE.Material>();
  const textures = new Set<THREE.Texture>();
  const ownGeo = <T extends THREE.BufferGeometry>(geometry: T) => (geometries.add(geometry), geometry);
  const ownMat = <T extends THREE.Material>(material: T) => (materials.add(material), material);
  const ownTex = <T extends THREE.Texture>(texture: T) => (textures.add(texture), texture);

  const fabricMap = ownTex(camoTexture());
  const fabricBump = ownTex(noiseTexture(7001, 105, 162));
  const fabricRough = ownTex(noiseTexture(3029, 215, 250));
  const polymerMap = ownTex(makeTexture((ctx, size) => {
    ctx.fillStyle = "#515344"; ctx.fillRect(0, 0, size, size);
    const rng = random(412);
    for (let i = 0; i < 260; i++) {
      ctx.fillStyle = rng() > 0.5 ? "rgba(12,15,14,.15)" : "rgba(225,222,197,.07)";
      ctx.fillRect(rng() * size, rng() * size, 1 + rng() * 4, 1 + rng() * 2);
    }
  }));
  const polymerBump = ownTex(noiseTexture(619, 122, 142));
  const polymerRough = ownTex(noiseTexture(993, 100, 128));

  const fabric = ownMat(new THREE.MeshStandardMaterial({ map: fabricMap, bumpMap: fabricBump, roughnessMap: fabricRough, roughness: 0.86, metalness: 0, bumpScale: 0.018 }));
  const polymer = ownMat(new THREE.MeshStandardMaterial({ map: polymerMap, bumpMap: polymerBump, roughnessMap: polymerRough, roughness: 0.46, metalness: 0.16, bumpScale: 0.008 }));
  const plate = ownMat(new THREE.MeshStandardMaterial({ color: 0x292f2e, roughness: 0.68, metalness: 0.24 }));
  const webbing = ownMat(new THREE.MeshStandardMaterial({ color: 0x3b4037, map: fabricMap, roughness: 0.88, metalness: 0.02 }));
  const rubber = ownMat(new THREE.MeshStandardMaterial({ color: 0x222625, roughness: 0.82, metalness: 0.02 }));
  const metal = ownMat(new THREE.MeshStandardMaterial({ color: 0x3a4141, roughness: 0.31, metalness: 0.82 }));
  const darkMetal = ownMat(new THREE.MeshStandardMaterial({ color: 0x151919, roughness: 0.28, metalness: 0.76 }));
  const goggleLens = ownMat(new THREE.MeshPhysicalMaterial({ color: 0x243733, roughness: 0.16, metalness: 0.32, clearcoat: 0.62, clearcoatRoughness: 0.13, transparent: true, opacity: 0.91 }));
  const lensGlint = ownMat(new THREE.MeshBasicMaterial({ color: 0x8ca99b, toneMapped: false }));

  const root = new THREE.Group();
  root.name = "procedural-tactical-enemy";
  const lodDetails: THREE.Object3D[] = [];
  const pelvis = new THREE.Group(); pelvis.name = "pelvis"; pelvis.position.y = 0.94; root.add(pelvis);
  const spine = new THREE.Group(); spine.name = "spine"; spine.position.y = 0.11; pelvis.add(spine);
  const chest = new THREE.Group(); chest.name = "chest"; chest.position.y = 0.24; spine.add(chest);
  const neck = new THREE.Group(); neck.name = "neck"; neck.position.y = 0.22; chest.add(neck);
  const head = new THREE.Group(); head.name = "head"; head.position.y = 0.075; neck.add(head);

  const torsoGeo = ownGeo(new THREE.LatheGeometry([
    new THREE.Vector2(0.105, -0.205), new THREE.Vector2(0.145, -0.17), new THREE.Vector2(0.165, -0.08),
    new THREE.Vector2(0.185, 0.02), new THREE.Vector2(0.205, 0.105), new THREE.Vector2(0.172, 0.18), new THREE.Vector2(0.125, 0.215),
  ], 14));
  const torso = addMesh(chest, torsoGeo, fabric, new THREE.Vector3(0, 0, 0), new THREE.Vector3(1, 1, 0.72));
  torso.userData.hitZone = "torso";
  torso.castShadow = torso.receiveShadow = true;

  const pelvisGeo = ownGeo(new THREE.LatheGeometry([
    new THREE.Vector2(0.08, -0.1), new THREE.Vector2(0.14, -0.08), new THREE.Vector2(0.165, -0.015),
    new THREE.Vector2(0.15, 0.07), new THREE.Vector2(0.11, 0.11),
  ], 12));
  addMesh(pelvis, pelvisGeo, fabric, new THREE.Vector3(0, -0.04, 0), new THREE.Vector3(1, 1, 0.68));

  // Contoured plate carrier with a padded edge, three front mag pouches, radio, and belt kit.
  const vestGeo = ownGeo(roundedExtrusion(0.37, 0.38, 0.075, 0.065));
  addMesh(chest, vestGeo, webbing, new THREE.Vector3(0, -0.015, 0.112), undefined, true);
  const plateGeo = ownGeo(roundedExtrusion(0.28, 0.29, 0.024, 0.05));
  addMesh(chest, plateGeo, plate, new THREE.Vector3(0, -0.02, 0.19));
  const pouchGeo = ownGeo(roundedExtrusion(0.075, 0.105, 0.052, 0.018));
  const pouches = new THREE.InstancedMesh(pouchGeo, polymer, 3);
  const pouchFlaps = new THREE.InstancedMesh(ownGeo(roundedExtrusion(0.067, 0.028, 0.009, 0.008)), webbing, 3);
  const pouchMatrix = new THREE.Matrix4();
  for (const [i, x] of [-0.092, 0, 0.092].entries()) {
    pouchMatrix.makeTranslation(x, -0.09, 0.229);
    pouches.setMatrixAt(i, pouchMatrix);
    pouchMatrix.makeTranslation(x, -0.048, 0.286);
    pouchFlaps.setMatrixAt(i, pouchMatrix);
  }
  pouches.instanceMatrix.needsUpdate = pouchFlaps.instanceMatrix.needsUpdate = true;
  pouches.castShadow = pouchFlaps.castShadow = false;
  chest.add(pouches, pouchFlaps);
  lodDetails.push(pouches, pouchFlaps);
  const beltGeo = ownGeo(new THREE.TorusGeometry(0.145, 0.022, 5, 16));
  const belt = addMesh(pelvis, beltGeo, webbing, new THREE.Vector3(0, -0.015, 0), new THREE.Vector3(1, 0.72, 1));
  belt.rotation.x = Math.PI / 2;
  const beltBuckle = addMesh(pelvis, ownGeo(roundedExtrusion(0.075, 0.055, 0.018, 0.012)), metal, new THREE.Vector3(0, -0.01, 0.15));
  const dropPouch = addMesh(pelvis, ownGeo(roundedExtrusion(0.105, 0.15, 0.07, 0.025)), polymer, new THREE.Vector3(0.19, -0.07, -0.015));
  const holster = addMesh(pelvis, ownGeo(roundedExtrusion(0.09, 0.13, 0.065, 0.025)), polymer, new THREE.Vector3(-0.2, -0.06, -0.02));
  lodDetails.push(belt, beltBuckle, dropPouch, holster);

  const shoulderPadGeo = ownGeo(new THREE.SphereGeometry(1, 10, 8));
  const weapons: THREE.Group[] = [];
  const joints: TacticalEnemyJoints = {
    root, pelvis, spine, chest, neck, head,
    leftShoulder: new THREE.Group(), leftElbow: new THREE.Group(), leftWrist: new THREE.Group(),
    rightShoulder: new THREE.Group(), rightElbow: new THREE.Group(), rightWrist: new THREE.Group(),
    leftHip: new THREE.Group(), leftKnee: new THREE.Group(), leftAnkle: new THREE.Group(),
    rightHip: new THREE.Group(), rightKnee: new THREE.Group(), rightAnkle: new THREE.Group(),
    rightHandWeaponMount: new THREE.Group(),
  };

  const addArm = (side: "left" | "right", sign: number) => {
    const shoulder = joints[`${side}Shoulder` as "leftShoulder" | "rightShoulder"];
    const elbow = joints[`${side}Elbow` as "leftElbow" | "rightElbow"];
    const wrist = joints[`${side}Wrist` as "leftWrist" | "rightWrist"];
    shoulder.name = `${side}Shoulder`;
    shoulder.position.set(sign * 0.196, 0.12, 0.015);
    shoulder.rotation.x = -1.03;
    chest.add(shoulder);
    addMesh(shoulder, shoulderPadGeo, polymer, new THREE.Vector3(0, -0.015, 0), new THREE.Vector3(0.125, 0.1, 0.13));
    const upperLength = 0.275;
    const upper = addMesh(shoulder, ownGeo(taperedSegment(upperLength, 0.075, 1.12)), fabric, new THREE.Vector3(0, 0, 0));
    upper.userData.hitZone = "limbs";
    elbow.name = `${side}Elbow`;
    elbow.position.set(0, -0.245, 0);
    elbow.rotation.x = -0.56;
    shoulder.add(elbow);
    addMesh(elbow, ownGeo(new THREE.SphereGeometry(0.065, 10, 8)), plate, new THREE.Vector3(0, -0.008, 0.012), new THREE.Vector3(1, 0.68, 0.75));
    const foreLength = 0.255;
    const fore = addMesh(elbow, ownGeo(taperedSegment(foreLength, 0.061, 1.08)), fabric, new THREE.Vector3(0, 0, 0));
    fore.userData.hitZone = "limbs";
    wrist.name = `${side}Wrist`;
    wrist.position.set(side === "right" ? -0.1 : 0, -0.228, 0);
    elbow.add(wrist);
    addMesh(wrist, ownGeo(new THREE.SphereGeometry(0.056, 10, 8)), rubber, new THREE.Vector3(0, -0.015, 0.025), new THREE.Vector3(1, 0.68, 1.12));
    const fingers = new THREE.InstancedMesh(ownGeo(new THREE.CapsuleGeometry(0.012, 0.053, 2, 5)), rubber, 4);
    fingers.castShadow = true;
    for (let i = 0; i < 4; i++) {
      const m = new THREE.Matrix4().compose(
        new THREE.Vector3((i - 1.5) * 0.021, -0.057, 0.047),
        new THREE.Quaternion().setFromEuler(new THREE.Euler(Math.PI / 2, 0, 0)),
        new THREE.Vector3(0.82, 1, 0.82),
      );
      fingers.setMatrixAt(i, m);
    }
    fingers.instanceMatrix.needsUpdate = true;
    wrist.add(fingers);
    addMesh(wrist, ownGeo(new THREE.CapsuleGeometry(0.012, 0.05, 2, 5)), rubber, new THREE.Vector3(sign * -0.055, -0.035, 0.02), new THREE.Vector3(1, 1, 1));

    if (side === "right") {
      const mount = joints.rightHandWeaponMount;
      mount.name = "rightHandWeaponMount";
      mount.position.set(0, -0.01, 0.03);
      wrist.add(mount);
      weapons.push(buildRifle(mount, ownGeo, addMesh, polymer, metal, darkMetal));
      weapons.push(buildPistol(mount, ownGeo, addMesh, polymer, metal, darkMetal, 1));
      weapons.push(buildPistol(mount, ownGeo, addMesh, polymer, metal, darkMetal, 2));
    }
  };

  const addLeg = (side: "left" | "right", sign: number) => {
    const hip = joints[`${side}Hip` as "leftHip" | "rightHip"];
    const knee = joints[`${side}Knee` as "leftKnee" | "rightKnee"];
    const ankle = joints[`${side}Ankle` as "leftAnkle" | "rightAnkle"];
    hip.name = `${side}Hip`;
    hip.position.set(sign * 0.115, -0.065, 0);
    pelvis.add(hip);
    const thighLength = 0.425;
    const thigh = addMesh(hip, ownGeo(taperedSegment(thighLength, 0.092, 1.14)), fabric, new THREE.Vector3(0, 0, 0));
    thigh.userData.hitZone = "limbs";
    knee.name = `${side}Knee`;
    knee.position.y = -0.405;
    hip.add(knee);
    addMesh(knee, ownGeo(new THREE.SphereGeometry(0.07, 10, 8)), polymer, new THREE.Vector3(0, -0.012, 0.045), new THREE.Vector3(1.08, 0.76, 0.72));
    const shinLength = 0.395;
    const shin = addMesh(knee, ownGeo(taperedSegment(shinLength, 0.068, 1.12)), fabric, new THREE.Vector3(0, 0, 0));
    shin.userData.hitZone = "limbs";
    ankle.name = `${side}Ankle`;
    ankle.position.y = -0.375;
    knee.add(ankle);
    // Cuffed boot, thick sole, toe cap, and three raised lace bars.
    addMesh(ankle, ownGeo(new THREE.SphereGeometry(1, 10, 7)), polymer, new THREE.Vector3(0, -0.035, 0.035), new THREE.Vector3(0.076, 0.09, 0.12));
    addMesh(ankle, ownGeo(new THREE.CylinderGeometry(0.073, 0.078, 0.043, 10)), rubber, new THREE.Vector3(0, -0.108, 0.055));
    addMesh(ankle, ownGeo(new THREE.SphereGeometry(1, 10, 7)), rubber, new THREE.Vector3(0, -0.04, 0.105), new THREE.Vector3(0.072, 0.058, 0.095));
    const laceGeo = ownGeo(new THREE.CylinderGeometry(0.004, 0.004, 0.054, 5));
    const laces = new THREE.InstancedMesh(laceGeo, metal, 3);
    const laceMatrix = new THREE.Matrix4();
    const laceRotation = new THREE.Quaternion().setFromEuler(new THREE.Euler(0, 0, Math.PI / 2));
    for (let i = 0; i < 3; i++) {
      laceMatrix.compose(new THREE.Vector3(0, -0.025 - i * 0.019, 0.075), laceRotation, new THREE.Vector3(1, 1, 1));
      laces.setMatrixAt(i, laceMatrix);
    }
    laces.instanceMatrix.needsUpdate = true;
    ankle.add(laces);
    lodDetails.push(laces);
  };

  addLeg("left", -1);
  addLeg("right", 1);
  addArm("left", -1);
  addArm("right", 1);
  addHead(head, ownGeo, addMesh, fabric, polymer, rubber, goggleLens, lensGlint, metal);
  const shield = new THREE.Group();
  shield.name = "riot-shield";
  shield.position.set(0.06, 0.82, 0.55);
  root.add(shield);
  const shieldMat = ownMat(new THREE.MeshPhysicalMaterial({ color: 0x1b2626, roughness: 0.3, metalness: 0.16, transparent: true, opacity: 0.92, clearcoat: 0.3 }));
  addMesh(shield, ownGeo(roundedExtrusion(0.56, 1.02, 0.045, 0.12)), shieldMat, new THREE.Vector3());
  addMesh(shield, ownGeo(roundedExtrusion(0.53, 0.025, 0.05, 0.01)), metal, new THREE.Vector3(0, 0.48, 0.008));
  shield.visible = false;

  const hitMaterial = ownMat(new THREE.MeshBasicMaterial({ color: 0xffffff, colorWrite: false, depthWrite: false, transparent: true, opacity: 0 }));
  const hitboxes: TacticalHitbox[] = [];
  const addHitbox = (
    parent: THREE.Object3D,
    zone: TacticalHitbox["userData"]["hitZone"],
    multiplier: number,
    joint: number,
    position: THREE.Vector3,
    scale: THREE.Vector3,
    bodyPart?: "arms" | "legs",
  ) => {
    const hitbox = addMesh(parent, ownGeo(new THREE.SphereGeometry(1, 8, 6)), hitMaterial, position, scale, false) as unknown as TacticalHitbox;
    hitbox.userData.hitZone = zone;
    hitbox.userData.damageMultiplier = multiplier;
    hitbox.userData.hitJoint = joint;
    hitbox.layers.set(2);
    hitbox.visible = false;
    if (bodyPart) hitbox.userData.bodyPart = bodyPart;
    hitbox.name = `hitbox-${zone}-${hitboxes.length}`;
    hitboxes.push(hitbox);
  };
  addHitbox(head, "head", 3.5, 12, new THREE.Vector3(0, 0, 0.025), new THREE.Vector3(0.105, 0.135, 0.1));
  addHitbox(chest, "torso", 1, 6, new THREE.Vector3(0, -0.015, 0.015), new THREE.Vector3(0.2, 0.255, 0.15));
  addHitbox(joints.leftShoulder, "limbs", 0.8, 8, new THREE.Vector3(0, -0.135, 0.08), new THREE.Vector3(0.078, 0.17, 0.072), "arms");
  addHitbox(joints.leftElbow, "limbs", 0.8, 10, new THREE.Vector3(0, -0.13, 0.09), new THREE.Vector3(0.063, 0.15, 0.065), "arms");
  addHitbox(joints.rightShoulder, "limbs", 0.8, 9, new THREE.Vector3(0, -0.135, 0.08), new THREE.Vector3(0.078, 0.17, 0.072), "arms");
  addHitbox(joints.rightElbow, "limbs", 0.8, 11, new THREE.Vector3(0, -0.13, 0.09), new THREE.Vector3(0.063, 0.15, 0.065), "arms");
  addHitbox(joints.leftHip, "limbs", 0.75, 2, new THREE.Vector3(0, -0.22, 0), new THREE.Vector3(0.086, 0.23, 0.08), "legs");
  addHitbox(joints.leftKnee, "limbs", 0.75, 4, new THREE.Vector3(0, -0.19, 0), new THREE.Vector3(0.067, 0.21, 0.068), "legs");
  addHitbox(joints.rightHip, "limbs", 0.75, 3, new THREE.Vector3(0, -0.22, 0), new THREE.Vector3(0.086, 0.23, 0.08), "legs");
  addHitbox(joints.rightKnee, "limbs", 0.75, 5, new THREE.Vector3(0, -0.19, 0), new THREE.Vector3(0.067, 0.21, 0.068), "legs");

  mergeRigidParts(root, geometries, new Set(lodDetails));

  const weaponParentRotation = new THREE.Quaternion();
  const desiredWeaponRotation = new THREE.Quaternion();
  const weaponAimEuler = new THREE.Euler();
  let phase = Math.random() * TAU;
  let hitTimer = 0;
  let weaponAimBlend = 0;
  let deadBlend = 0;
  let downBlend = 0;
  let breathing = 0;
  const smoothJoint = (joint: THREE.Group, x: number, y: number, z: number, dt: number, rate = 11) => {
    const t = 1 - Math.exp(-rate * Math.max(0, dt));
    joint.rotation.x = THREE.MathUtils.lerp(joint.rotation.x, x, t);
    joint.rotation.y = THREE.MathUtils.lerp(joint.rotation.y, y, t);
    joint.rotation.z = THREE.MathUtils.lerp(joint.rotation.z, z, t);
  };

  const dispose = () => {
    root.removeFromParent();
    for (const geometry of geometries) geometry.dispose();
    for (const material of materials) material.dispose();
    for (const texture of textures) texture.dispose();
    geometries.clear(); materials.clear(); textures.clear();
  };

  const setWeapon = (slot: 0 | 1 | 2) => weapons.forEach((weapon, i) => { weapon.visible = i === slot; });
  const setShield = (on: boolean) => { shield.visible = on; };
  const setDetail = (distance: number) => lodDetails.forEach((object) => { object.visible = distance <= 17; });
  const getMuzzlePosition = (target: THREE.Vector3) => {
    root.updateWorldMatrix(true, true);
    const slot = weapons.findIndex((weapon) => weapon.visible);
    if (slot < 0) return joints.rightHandWeaponMount.getWorldPosition(target);
    const scale = slot === 2 ? 1.16 : 1;
    target.set(0, slot === 0 ? 0.005 : 0.01, slot === 0 ? 0.5175 : 0.1975 * scale);
    return weapons[slot].localToWorld(target);
  };
  const releaseWeapon = () => weapons.forEach((weapon) => { weapon.visible = false; });
  setWeapon(0);

  return {
    group: root,
    joints,
    hitboxes,
    setWeapon,
    setShield,
    setDetail,
    getMuzzlePosition,
    releaseWeapon,
    updateAnimation(dt, state) {
      const elapsed = Math.max(0, dt);
      phase += elapsed * (state.mode === "run" ? 10.5 : state.mode === "walk" ? 7.1 : 1.8);
      breathing += elapsed * 1.7;
      if (state.mode === "hit") hitTimer = Math.max(hitTimer, 0.24);
      else hitTimer = Math.max(0, hitTimer - elapsed);
      const hit = hitTimer > 0 ? Math.sin((hitTimer / 0.24) * Math.PI) : 0;
      const moving = state.mode === "walk" || state.mode === "run";
      const stride = moving ? Math.sin(phase) * (state.mode === "run" ? 0.72 : 0.42) : 0;
      const aim = state.mode === "aim" || !!state.aiming ? 1 : 0;
      const crouch = Math.max(state.downed ? 1 : 0, THREE.MathUtils.clamp(state.crouch ?? 0, 0, 1));
      const targetDead = state.dead ? 1 : 0;
      const targetDown = state.downed ? 1 : 0;
      const blend = 1 - Math.exp(-8 * elapsed);
      weaponAimBlend = THREE.MathUtils.lerp(weaponAimBlend, aim, blend);
      deadBlend = THREE.MathUtils.lerp(deadBlend, targetDead, blend);
      downBlend = THREE.MathUtils.lerp(downBlend, targetDown, blend);

      smoothJoint(pelvis, deadBlend * 1.1 + downBlend * 0.08, 0, stride * 0.035, elapsed);
      pelvis.position.y = THREE.MathUtils.lerp(pelvis.position.y, 0.94 - crouch * 0.3 - downBlend * 0.28, blend);
      const pitch = THREE.MathUtils.clamp(state.pitch ?? 0, -0.7, 0.7);
      smoothJoint(spine, -0.035 - aim * 0.1 - pitch * 0.24 + Math.sin(breathing) * 0.012 + hit * 0.18, 0, -stride * 0.03, elapsed);
      smoothJoint(chest, -aim * 0.06 - pitch * 0.2 + Math.sin(breathing) * 0.014 + hit * 0.13, 0, hit * 0.035, elapsed);
      smoothJoint(neck, hit * -0.12, 0, 0, elapsed);
      smoothJoint(head, -aim * 0.05 - pitch * 0.35 + hit * 0.12, 0, hit * 0.1, elapsed);

      smoothJoint(joints.leftHip, stride - crouch * 0.38 - downBlend * 0.82 + deadBlend * 0.18, 0, 0, elapsed);
      smoothJoint(joints.rightHip, -stride - crouch * 0.38 - downBlend * 0.82 + deadBlend * 0.2, 0, 0, elapsed);
      smoothJoint(joints.leftKnee, Math.max(0, -stride) * 0.8 + crouch * 0.72 + downBlend * 1.4 + deadBlend * 0.5, 0, 0, elapsed);
      smoothJoint(joints.rightKnee, Math.max(0, stride) * 0.8 + crouch * 0.72 + downBlend * 1.4 + deadBlend * 0.65, 0, 0, elapsed);
      smoothJoint(joints.leftAnkle, -stride * 0.28, 0, 0, elapsed);
      smoothJoint(joints.rightAnkle, stride * 0.28, 0, 0, elapsed);

      const armBase = -1.03 - aim * 0.22 + hit * 0.18;
      // Left hand supports the forward handguard while the right hand stays on the grip.
      const supportArm = THREE.MathUtils.lerp(-1.4, armBase + 0.45, downBlend) - stride * 0.12;
      smoothJoint(joints.leftShoulder, supportArm, 0, THREE.MathUtils.lerp(0.65, 0.15, downBlend) - hit * 0.14, elapsed);
      smoothJoint(joints.rightShoulder, armBase + stride * 0.12, 0, 0.05 + hit * 0.14, elapsed);
      smoothJoint(joints.leftElbow, THREE.MathUtils.lerp(-0.04, -0.7, downBlend), 0, 0, elapsed);
      smoothJoint(joints.rightElbow, -0.3 - aim * 0.06 - downBlend * 0.2, 0, 0, elapsed);
      smoothJoint(joints.leftWrist, -0.14, 0, -0.05, elapsed);
      smoothJoint(joints.rightWrist, -0.1, 0, 0.03, elapsed);
      weaponParentRotation.copy(pelvis.quaternion).multiply(spine.quaternion).multiply(chest.quaternion)
        .multiply(joints.rightShoulder.quaternion).multiply(joints.rightElbow.quaternion).multiply(joints.rightWrist.quaternion);
      weaponAimEuler.set(THREE.MathUtils.lerp(0.12, -pitch, weaponAimBlend) + hit * 0.08, 0, 0);
      desiredWeaponRotation.setFromEuler(weaponAimEuler);
      joints.rightHandWeaponMount.quaternion.copy(weaponParentRotation.invert().multiply(desiredWeaponRotation));
      chest.scale.y = 1 + Math.sin(breathing) * 0.008;

      // Seated last-stand and dead states fold the torso/legs but preserve the root's world yaw.
      root.rotation.x = THREE.MathUtils.lerp(root.rotation.x, deadBlend * 1.48 + downBlend * 0.18, blend);
      root.rotation.z = THREE.MathUtils.lerp(root.rotation.z, deadBlend * (0.1 + (state.fallRoll ?? 0)), blend);
    },
    dispose,
  };
}

function addHead(
  head: THREE.Group,
  ownGeo: <T extends THREE.BufferGeometry>(geometry: T) => T,
  add: typeof addMesh,
  fabric: THREE.Material,
  polymer: THREE.Material,
  rubber: THREE.Material,
  lens: THREE.Material,
  glint: THREE.Material,
  metal: THREE.Material,
) {
  const skull = add(head, ownGeo(new THREE.SphereGeometry(1, 14, 10)), fabric, new THREE.Vector3(0, 0, 0), new THREE.Vector3(0.092, 0.132, 0.086));
  skull.name = "balaclava-head";
  // Nose bridge and cheek contours are covered by a sculpted dark mask; goggles carry the face read.
  add(head, ownGeo(new THREE.SphereGeometry(1, 10, 8)), rubber, new THREE.Vector3(0, -0.052, 0.074), new THREE.Vector3(0.055, 0.07, 0.035));
  add(head, ownGeo(new THREE.SphereGeometry(1, 8, 6)), rubber, new THREE.Vector3(0, -0.105, 0.067), new THREE.Vector3(0.038, 0.018, 0.026));
  for (const side of [-1, 1]) {
    add(head, ownGeo(new THREE.SphereGeometry(1, 8, 6)), polymer, new THREE.Vector3(side * 0.092, -0.005, 0), new THREE.Vector3(0.026, 0.043, 0.028));
    add(head, ownGeo(new THREE.SphereGeometry(1, 8, 6)), lens, new THREE.Vector3(side * 0.041, 0.025, 0.082), new THREE.Vector3(0.038, 0.025, 0.018));
    add(head, ownGeo(new THREE.SphereGeometry(1, 6, 4)), glint, new THREE.Vector3(side * 0.041 - 0.008, 0.034, 0.098), new THREE.Vector3(0.009, 0.004, 0.003), false);
  }
  const goggleFrame = add(head, ownGeo(roundedExtrusion(0.17, 0.055, 0.02, 0.022)), rubber, new THREE.Vector3(0, 0.026, 0.065));
  goggleFrame.name = "ballistic-goggle-frame";
  // High-cut FAST-style shell, rim, ARC rails, front NVG shoe, and chin strap.
  const shellGeo = ownGeo(new THREE.SphereGeometry(1, 16, 10, 0, TAU, 0, Math.PI / 2));
  const helmet = add(head, shellGeo, polymer, new THREE.Vector3(0, 0.105, -0.004), new THREE.Vector3(0.124, 0.093, 0.132));
  helmet.name = "high-cut-ballistic-helmet";
  const rimGeo = ownGeo(new THREE.TorusGeometry(0.112, 0.008, 5, 16));
  const rim = add(head, rimGeo, rubber, new THREE.Vector3(0, 0.102, -0.004), new THREE.Vector3(1, 0.68, 1));
  rim.rotation.x = Math.PI / 2;
  for (const side of [-1, 1]) {
    const rail = add(head, ownGeo(new THREE.CapsuleGeometry(0.009, 0.12, 2, 6)), metal, new THREE.Vector3(side * 0.12, 0.07, 0));
    rail.rotation.z = Math.PI / 2;
    const strap = add(head, ownGeo(new THREE.CapsuleGeometry(0.006, 0.12, 1, 4)), webbingMaterial(rubber), new THREE.Vector3(side * 0.065, -0.11, 0.015));
    strap.rotation.z = side * 0.22;
  }
  add(head, ownGeo(roundedExtrusion(0.055, 0.042, 0.026, 0.01)), metal, new THREE.Vector3(0, 0.09, 0.13));
  add(head, ownGeo(new THREE.CylinderGeometry(0.012, 0.012, 0.055, 6)), metal, new THREE.Vector3(0, 0.14, 0.145));
}

function webbingMaterial(material: THREE.Material) {
  return material;
}

function buildRifle(
  mount: THREE.Group,
  ownGeo: <T extends THREE.BufferGeometry>(geometry: T) => T,
  add: typeof addMesh,
  polymer: THREE.Material,
  metal: THREE.Material,
  darkMetal: THREE.Material,
) {
  const rifle = new THREE.Group();
  rifle.name = "procedural-low-ready-rifle";
  rifle.position.set(0, -0.032, -0.15);
  mount.add(rifle);
  add(rifle, ownGeo(roundedExtrusion(0.075, 0.092, 0.34, 0.018)), polymer, new THREE.Vector3(0, 0, 0));
  add(rifle, ownGeo(roundedExtrusion(0.062, 0.075, 0.18, 0.018)), polymer, new THREE.Vector3(0, -0.006, -0.21));
  const barrel = add(rifle, ownGeo(new THREE.CylinderGeometry(0.014, 0.018, 0.31, 8)), metal, new THREE.Vector3(0, 0.015, 0.295));
  barrel.rotation.x = Math.PI / 2;
  const handguard = add(rifle, ownGeo(roundedExtrusion(0.064, 0.066, 0.19, 0.015)), polymer, new THREE.Vector3(0, -0.002, 0.08));
  handguard.userData.component = "free-float-handguard";
  const muzzle = add(rifle, ownGeo(new THREE.CylinderGeometry(0.02, 0.02, 0.075, 8)), darkMetal, new THREE.Vector3(0, 0.015, 0.48));
  muzzle.rotation.x = Math.PI / 2;
  const magazine = add(rifle, ownGeo(roundedExtrusion(0.058, 0.14, 0.07, 0.015)), darkMetal, new THREE.Vector3(0, -0.105, 0.15));
  magazine.rotation.x = 0.12;
  add(rifle, ownGeo(roundedExtrusion(0.037, 0.085, 0.04, 0.01)), polymer, new THREE.Vector3(0, -0.095, 0.15));
  add(rifle, ownGeo(roundedExtrusion(0.052, 0.055, 0.05, 0.01)), darkMetal, new THREE.Vector3(0, 0.075, 0.02));
  const optic = add(rifle, ownGeo(new THREE.CylinderGeometry(0.026, 0.026, 0.075, 8)), metal, new THREE.Vector3(0, 0.104, 0.01));
  optic.rotation.x = Math.PI / 2;
  return rifle;
}

function buildPistol(
  mount: THREE.Group,
  ownGeo: <T extends THREE.BufferGeometry>(geometry: T) => T,
  add: typeof addMesh,
  polymer: THREE.Material,
  metal: THREE.Material,
  darkMetal: THREE.Material,
  slot: 1 | 2,
) {
  const pistol = new THREE.Group();
  pistol.name = slot === 1 ? "procedural-service-pistol" : "procedural-heavy-pistol";
  pistol.position.set(-0.035, -0.005, -0.035);
  mount.add(pistol);
  const scale = slot === 2 ? 1.16 : 1;
  add(pistol, ownGeo(roundedExtrusion(0.052 * scale, 0.07 * scale, 0.18 * scale, 0.014)), polymer, new THREE.Vector3(0, 0.005, 0.015));
  const barrel = add(pistol, ownGeo(new THREE.CylinderGeometry(0.012 * scale, 0.014 * scale, 0.105 * scale, 8)), metal, new THREE.Vector3(0, 0.015, 0.145 * scale));
  barrel.rotation.x = Math.PI / 2;
  add(pistol, ownGeo(roundedExtrusion(0.042 * scale, 0.105 * scale, 0.055 * scale, 0.012)), darkMetal, new THREE.Vector3(0, -0.075 * scale, -0.035));
  add(pistol, ownGeo(new THREE.BoxGeometry(0.042 * scale, 0.018 * scale, 0.025 * scale)), darkMetal, new THREE.Vector3(0, 0.052 * scale, -0.02));
  return pistol;
}

export function raycastTacticalEnemy(
  model: TacticalEnemyModel,
  origin: THREE.Vector3,
  direction: THREE.Vector3,
  maxDistance: number,
) {
  model.group.updateWorldMatrix(true, true);
  const raycaster = new THREE.Raycaster(origin, direction, 0, maxDistance);
  raycaster.layers.enable(2);
  const intersection = raycaster.intersectObjects(model.hitboxes, false)[0];
  if (!intersection) return null;
  const hitbox = intersection.object as TacticalHitbox;
  return {
    t: intersection.distance,
    zone: hitbox.userData.hitZone,
    multiplier: hitbox.userData.damageMultiplier,
    joint: hitbox.userData.hitJoint,
    bodyPart: hitbox.userData.bodyPart,
  };
}
