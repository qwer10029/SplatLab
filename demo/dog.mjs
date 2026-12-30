import * as THREE from 'three';

/*
 * Go2-style indoor navigation robot dog.
 *
 * Conventions
 *   - root is a THREE.Group whose origin sits on the ground between the feet.
 *   - +X is the nose, +Y is up, +Z is the dog's right-hand side.
 *   - Standing height is about 0.43 m; the upper shell is 0.55 m x 0.24 m.
 *   - update(distance, walking) drives a diagonal trot from cumulative metres.
 *     Stance feet are solved with two-bone IK so they stay planted in world
 *     space while the body passes over them; swing feet follow a lifted arc.
 *   - No textures, no external assets, only shared MeshStandardMaterials.
 */

const HIP_X = 0.195;
const HIP_Y = 0.300;
const HIP_Z = 0.132;
const L1 = 0.162; // hip pitch pivot -> knee
const L2 = 0.162; // knee -> ankle
const ANKLE_Y = 0.034; // ankle height while the sole is on the ground
const STANCE_OFFSET = 0.012; // front feet slightly ahead, hind feet slightly behind

const CYCLE_DISTANCE = 0.34; // metres travelled per complete trot cycle
const DUTY = 0.55; // fraction of the cycle each foot spends in stance
const SWEEP = (CYCLE_DISTANCE * DUTY) / 2; // half stance travel, keeps planted feet still
const SWING_HEIGHT = 0.058;
const TOE_PITCH = 0.32;
const HIP_ROLL = 0.035; // slightly narrows the track for a natural stance
const HIP_ROLL_SWING = 0.022;
const BOB_AMP = 0.006;
const TREAD_SPEED = 0.62; // in-place trot speed if walking=true without new distance
const TREAD_DELAY = 0.16;

// ---------------------------------------------------------------------------
// Small helpers
// ---------------------------------------------------------------------------

function clamp(value, min, max) {
  return value < min ? min : value > max ? max : value;
}

function addMesh(parent, geometry, material, name, x = 0, y = 0, z = 0) {
  const m = new THREE.Mesh(geometry, material);
  m.name = name;
  m.position.set(x, y, z);
  m.castShadow = true;
  m.receiveShadow = true;
  parent.add(m);
  return m;
}

// Extrude an XY shape symmetrically around Z. `widthZ` is the final thickness
// including both bevels; the outline is expanded by `bevel` on each side.
function extrudePlate(shape, widthZ, bevel, curveSegments = 10) {
  const core = Math.max(0.0005, widthZ - 2 * bevel);
  const geometry = new THREE.ExtrudeGeometry(shape, {
    depth: core,
    steps: 1,
    curveSegments,
    bevelEnabled: true,
    bevelThickness: bevel,
    bevelSize: bevel,
    bevelSegments: 2,
  });
  geometry.translate(0, 0, -core / 2);
  geometry.computeVertexNormals();
  return geometry;
}

function roundedRectShape(width, height, radius) {
  const shape = new THREE.Shape();
  const x = -width / 2;
  const y = -height / 2;
  const r = Math.min(radius, width / 2, height / 2);
  shape.moveTo(x + r, y);
  shape.lineTo(x + width - r, y);
  shape.quadraticCurveTo(x + width, y, x + width, y + r);
  shape.lineTo(x + width, y + height - r);
  shape.quadraticCurveTo(x + width, y + height, x + width - r, y + height);
  shape.lineTo(x + r, y + height);
  shape.quadraticCurveTo(x, y + height, x, y + height - r);
  shape.lineTo(x, y + r);
  shape.quadraticCurveTo(x, y, x + r, y);
  return shape;
}

function cylinder(radiusTop, radiusBottom, length, segments, axis) {
  const g = new THREE.CylinderGeometry(radiusTop, radiusBottom, length, segments);
  if (axis === 'x') g.rotateZ(-Math.PI / 2);
  else if (axis === 'z') g.rotateX(Math.PI / 2);
  return g;
}

function torus(radius, tube, radialSegments, tubularSegments, axis) {
  const g = new THREE.TorusGeometry(radius, tube, radialSegments, tubularSegments);
  if (axis === 'x') g.rotateY(Math.PI / 2);
  else if (axis === 'y') g.rotateX(Math.PI / 2);
  return g;
}

function capsule(radius, length, capSegments, radialSegments, axis) {
  const g = new THREE.CapsuleGeometry(radius, length, capSegments, radialSegments);
  if (axis === 'x') g.rotateZ(-Math.PI / 2);
  else if (axis === 'z') g.rotateX(Math.PI / 2);
  return g;
}

// ---------------------------------------------------------------------------
// Materials (shared, texture-free)
// ---------------------------------------------------------------------------

function createMaterials() {
  return {
    white: new THREE.MeshStandardMaterial({
      color: 0xeee9df,
      roughness: 0.44,
      metalness: 0.2,
    }),
    graphite: new THREE.MeshStandardMaterial({
      color: 0x2a2e35,
      roughness: 0.42,
      metalness: 0.6,
    }),
    dark: new THREE.MeshStandardMaterial({
      color: 0x15171b,
      roughness: 0.55,
      metalness: 0.4,
    }),
    glass: new THREE.MeshStandardMaterial({
      color: 0x07090c,
      roughness: 0.1,
      metalness: 0.7,
    }),
    orange: new THREE.MeshStandardMaterial({
      color: 0xff6a12,
      roughness: 0.36,
      metalness: 0.25,
      emissive: 0x3a1200,
      emissiveIntensity: 0.35,
    }),
    orangeGlow: new THREE.MeshStandardMaterial({
      color: 0xff7b22,
      roughness: 0.3,
      metalness: 0.15,
      emissive: 0xff5a08,
      emissiveIntensity: 1.5,
    }),
    amber: new THREE.MeshStandardMaterial({
      color: 0xffd9a6,
      roughness: 0.35,
      metalness: 0.1,
      emissive: 0xffa24a,
      emissiveIntensity: 1.6,
    }),
    rubber: new THREE.MeshStandardMaterial({
      color: 0x101114,
      roughness: 0.94,
      metalness: 0.02,
    }),
    metal: new THREE.MeshStandardMaterial({
      color: 0x7b838d,
      roughness: 0.32,
      metalness: 0.9,
    }),
  };
}

// ---------------------------------------------------------------------------
// Shared geometry
// ---------------------------------------------------------------------------

function createTorsoGeometries() {
  // Upper warm-white shell: 0.55 m long, 0.24 m wide, softly bevelled.
  const shellShape = new THREE.Shape();
  shellShape.moveTo(-0.236, 0.294);
  shellShape.bezierCurveTo(-0.259, 0.302, -0.268, 0.325, -0.262, 0.352);
  shellShape.bezierCurveTo(-0.257, 0.378, -0.236, 0.393, -0.205, 0.396);
  shellShape.bezierCurveTo(-0.1, 0.401, 0.1, 0.401, 0.205, 0.396);
  shellShape.bezierCurveTo(0.236, 0.393, 0.256, 0.378, 0.264, 0.35);
  shellShape.bezierCurveTo(0.268, 0.332, 0.258, 0.309, 0.236, 0.294);
  shellShape.bezierCurveTo(0.14, 0.283, -0.14, 0.283, -0.236, 0.294);
  shellShape.closePath();

  // Graphite belly / undercarriage tucked under the shell.
  const bellyShape = new THREE.Shape();
  bellyShape.moveTo(-0.210, 0.249);
  bellyShape.bezierCurveTo(-0.238, 0.251, -0.252, 0.262, -0.244, 0.276);
  bellyShape.bezierCurveTo(-0.16, 0.296, 0.16, 0.296, 0.244, 0.276);
  bellyShape.bezierCurveTo(0.252, 0.262, 0.238, 0.251, 0.210, 0.249);
  bellyShape.bezierCurveTo(0.10, 0.240, -0.10, 0.240, -0.210, 0.249);
  bellyShape.closePath();

  return {
    shell: extrudePlate(shellShape, 0.24, 0.006, 14),
    belly: extrudePlate(bellyShape, 0.19, 0.005, 10),
    skid: new THREE.BoxGeometry(0.32, 0.01, 0.11),
    ventPanel: extrudePlate(roundedRectShape(0.14, 0.032, 0.01), 0.01, 0.003, 6),
    ventSlat: new THREE.BoxGeometry(0.112, 0.0035, 0.004),
    sideTrim: new THREE.BoxGeometry(0.118, 0.008, 0.006),

    // Top LiDAR puck.
    domeBase: cylinder(0.054, 0.056, 0.013, 28, 'y'),
    domeRing: torus(0.049, 0.0032, 8, 36, 'y'),
    domeGlass: new THREE.SphereGeometry(0.043, 24, 14),

    // Carry handle.
    handleRail: capsule(0.0075, 0.135, 5, 10, 'x'),
    handlePost: cylinder(0.0075, 0.0085, 0.022, 10, 'y'),
    handleGrip: cylinder(0.0092, 0.0092, 0.052, 12, 'x'),

    // Front face.
    visor: capsule(0.0255, 0.12, 8, 18, 'z'),
    eyeRing: torus(0.0145, 0.003, 8, 24, 'x'),
    eyeLens: cylinder(0.0122, 0.0122, 0.004, 20, 'x'),
    eyeDot: cylinder(0.0042, 0.0042, 0.0026, 10, 'x'),
    chinLidarHousing: cylinder(0.03, 0.03, 0.034, 22, 'x'),
    chinLidarLens: cylinder(0.022, 0.022, 0.006, 20, 'x'),
    chinLidarRing: torus(0.0265, 0.0028, 8, 28, 'x'),

    // Rear light pod.
    rearHousing: capsule(0.015, 0.1, 5, 12, 'z'),
    rearLight: capsule(0.0048, 0.088, 4, 8, 'z'),
  };
}

function createLegGeometries() {
  // Thigh side profile (XY, hip pivot at the origin, knee at y = -L1).
  const thighShape = new THREE.Shape();
  thighShape.moveTo(-0.034, -0.006);
  thighShape.bezierCurveTo(-0.043, -0.04, -0.043, -0.07, -0.04, -0.098);
  thighShape.bezierCurveTo(-0.037, -0.128, -0.03, -0.146, -0.026, -0.156);
  thighShape.quadraticCurveTo(-0.022, -0.166, 0, -0.166);
  thighShape.quadraticCurveTo(0.022, -0.166, 0.026, -0.156);
  thighShape.bezierCurveTo(0.03, -0.146, 0.037, -0.128, 0.04, -0.098);
  thighShape.bezierCurveTo(0.043, -0.07, 0.043, -0.04, 0.034, -0.006);
  thighShape.quadraticCurveTo(0.02, 0.014, 0, 0.014);
  thighShape.quadraticCurveTo(-0.02, 0.014, -0.034, -0.006);
  thighShape.closePath();

  // Lower leg side profile (XY, knee pivot at the origin, ankle at y = -L2).
  const shinShape = new THREE.Shape();
  shinShape.moveTo(-0.021, 0.01);
  shinShape.quadraticCurveTo(-0.029, 0.002, -0.027, -0.014);
  shinShape.bezierCurveTo(-0.025, -0.05, -0.021, -0.09, -0.015, -0.132);
  shinShape.quadraticCurveTo(-0.013, -0.16, 0, -0.166);
  shinShape.quadraticCurveTo(0.013, -0.16, 0.015, -0.132);
  shinShape.bezierCurveTo(0.021, -0.09, 0.025, -0.05, 0.027, -0.014);
  shinShape.quadraticCurveTo(0.029, 0.002, 0.021, 0.01);
  shinShape.quadraticCurveTo(0, 0.022, -0.021, 0.01);
  shinShape.closePath();

  const thighPlate = capsule(0.0205, 0.05, 6, 12, 'y');
  thighPlate.scale(1, 1, 0.3);
  const shinPlate = capsule(0.01, 0.066, 5, 10, 'y');
  shinPlate.scale(1, 1, 0.28);

  // Rounded rubber foot pad. The lowest point is at y = -0.034 so that an
  // ankle at ANKLE_Y rests exactly on the ground plane.
  const footPad = new THREE.SphereGeometry(0.038, 18, 12);
  footPad.scale(1.0, 0.62, 0.95);
  footPad.translate(0, -0.01044, 0);

  return {
    hipDrum: cylinder(0.047, 0.047, 0.058, 24, 'z'),
    hipRing: torus(0.0335, 0.0038, 8, 28, 'z'),
    hipCap: cylinder(0.025, 0.025, 0.006, 20, 'z'),

    thigh: extrudePlate(thighShape, 0.058, 0.005, 10),
    thighPlate,
    thighSlash: new THREE.BoxGeometry(0.008, 0.04, 0.006),

    kneeHub: cylinder(0.036, 0.036, 0.064, 24, 'z'),
    kneeRing: torus(0.0245, 0.0038, 8, 24, 'z'),
    kneeCap: cylinder(0.0185, 0.0185, 0.006, 18, 'z'),

    shin: extrudePlate(shinShape, 0.038, 0.004, 10),
    shinPlate,

    footPad,
    ankleBall: new THREE.SphereGeometry(0.025, 14, 10),
    footRing: torus(0.0285, 0.0042, 8, 26, 'y'),
    footTread: torus(0.0325, 0.0045, 6, 24, 'y'),
    footSensorRing: torus(0.007, 0.002, 6, 16, 'z'),
    footSensorLens: new THREE.SphereGeometry(0.0052, 10, 8),
  };
}

// ---------------------------------------------------------------------------
// Torso
// ---------------------------------------------------------------------------

function buildTorso(body, M, T) {
  addMesh(body, T.shell, M.white, 'Torso_UpperShell');
  addMesh(body, T.belly, M.graphite, 'Torso_Undercarriage');
  addMesh(body, T.skid, M.dark, 'Torso_SkidPlate', 0, 0.2325, 0);

  // Side vents and orange trim strips (left / right).
  for (const side of [-1, 1]) {
    const tag = side > 0 ? 'R' : 'L';
    addMesh(body, T.ventPanel, M.dark, `Vent_${tag}_Recess`, 0, 0.348, side * 0.121);
    addMesh(body, T.ventSlat, M.metal, `Vent_${tag}_SlatTop`, 0, 0.357, side * 0.1258);
    addMesh(body, T.ventSlat, M.metal, `Vent_${tag}_SlatMid`, 0, 0.348, side * 0.1258);
    addMesh(body, T.ventSlat, M.metal, `Vent_${tag}_SlatLow`, 0, 0.339, side * 0.1258);
    addMesh(body, T.sideTrim, M.orange, `Trim_${tag}_Orange`, 0, 0.318, side * 0.1215);
  }

  // Top-front LiDAR puck with orange ring.
  addMesh(body, T.domeBase, M.graphite, 'Lidar_Base', 0.155, 0.4065, 0);
  addMesh(body, T.domeRing, M.orange, 'Lidar_OrangeRing', 0.155, 0.4115, 0);
  const dome = addMesh(body, T.domeGlass, M.glass, 'Lidar_Dome', 0.155, 0.412, 0);
  dome.scale.set(1, 0.42, 1);

  // Top carry handle.
  addMesh(body, T.handleRail, M.graphite, 'Handle_Rail', -0.095, 0.4175, 0);
  addMesh(body, T.handlePost, M.graphite, 'Handle_PostFront', -0.035, 0.407, 0);
  addMesh(body, T.handlePost, M.graphite, 'Handle_PostRear', -0.155, 0.407, 0);
  addMesh(body, T.handleGrip, M.orange, 'Handle_OrangeGrip', -0.095, 0.4175, 0);

  // Front visor with ring-lit eyes.
  addMesh(body, T.visor, M.glass, 'Face_Visor', 0.252, 0.358, 0);
  for (const side of [-1, 1]) {
    const tag = side > 0 ? 'R' : 'L';
    const z = side * 0.0455;
    addMesh(body, T.eyeRing, M.orangeGlow, `Eye_${tag}_Ring`, 0.2782, 0.3595, z);
    addMesh(body, T.eyeLens, M.glass, `Eye_${tag}_Lens`, 0.2778, 0.3595, z);
    addMesh(body, T.eyeDot, M.amber, `Eye_${tag}_GlowDot`, 0.28, 0.3595, z);
  }

  // Chin LiDAR / depth sensor.
  addMesh(body, T.chinLidarHousing, M.graphite, 'ChinLidar_Housing', 0.258, 0.302, 0);
  addMesh(body, T.chinLidarLens, M.glass, 'ChinLidar_Lens', 0.276, 0.302, 0);
  addMesh(body, T.chinLidarRing, M.orange, 'ChinLidar_OrangeRing', 0.2762, 0.302, 0);

  // Rear light pod.
  addMesh(body, T.rearHousing, M.graphite, 'Rear_LightHousing', -0.262, 0.35, 0);
  addMesh(body, T.rearLight, M.orangeGlow, 'Rear_OrangeLightBar', -0.2755, 0.35, 0);
}

// ---------------------------------------------------------------------------
// Leg
// ---------------------------------------------------------------------------

function buildLeg(body, def, M, G) {
  const s = def.side;
  const hipX = def.front ? HIP_X : -HIP_X;
  const prefix = `Leg_${def.name}`;

  const hipRoll = new THREE.Group();
  hipRoll.name = `${prefix}_HipAbduct`;
  hipRoll.position.set(hipX, HIP_Y, s * HIP_Z);
  body.add(hipRoll);

  // Hip abduction motor drum with an orange outer accent ring.
  addMesh(hipRoll, G.hipDrum, M.graphite, `${prefix}_HipMotor`);
  addMesh(hipRoll, G.hipRing, M.orange, `${prefix}_HipOrangeRing`, 0, 0, s * 0.0318);
  addMesh(hipRoll, G.hipCap, M.dark, `${prefix}_HipCap`, 0, 0, s * 0.0318);

  const hipPitch = new THREE.Group();
  hipPitch.name = `${prefix}_HipPitch`;
  hipRoll.add(hipPitch);

  // Thigh housing, warm-white side plate and orange slash.
  addMesh(hipPitch, G.thigh, M.graphite, `${prefix}_Thigh`);
  addMesh(hipPitch, G.thighPlate, M.white, `${prefix}_ThighWhitePlate`, 0.004, -0.094, s * 0.033);
  const slash = addMesh(hipPitch, G.thighSlash, M.orange, `${prefix}_ThighOrangeSlash`, 0.004, -0.094, s * 0.0375);
  slash.rotation.z = 0.32;

  const knee = new THREE.Group();
  knee.name = `${prefix}_Knee`;
  knee.position.set(0, -L1, 0);
  hipPitch.add(knee);

  // Knee hub with orange ring.
  addMesh(knee, G.kneeHub, M.graphite, `${prefix}_KneeMotor`);
  addMesh(knee, G.kneeRing, M.orange, `${prefix}_KneeOrangeRing`, 0, 0, s * 0.033);
  addMesh(knee, G.kneeCap, M.dark, `${prefix}_KneeCap`, 0, 0, s * 0.0335);

  // Lower leg and warm-white insert.
  addMesh(knee, G.shin, M.graphite, `${prefix}_Shin`);
  addMesh(knee, G.shinPlate, M.white, `${prefix}_ShinWhitePlate`, 0, -0.086, s * 0.0185);

  const foot = new THREE.Group();
  foot.name = `${prefix}_Foot`;
  foot.position.set(0, -L2, 0);
  foot.rotation.order = 'ZYX'; // cancels roll first, then pitch, keeping the sole flat
  knee.add(foot);

  addMesh(foot, G.footPad, M.rubber, `${prefix}_FootPad`);
  addMesh(foot, G.ankleBall, M.graphite, `${prefix}_AnkleBall`);
  addMesh(foot, G.footRing, M.orange, `${prefix}_AnkleOrangeRing`, 0, 0.0045, 0);
  addMesh(foot, G.footTread, M.dark, `${prefix}_FootTreadRing`, 0, -0.019, 0);

  // Small outward-facing ankle / foot sensor.
  addMesh(foot, G.footSensorRing, M.orange, `${prefix}_FootSensorRing`, 0, 0.0055, s * 0.0328);
  addMesh(foot, G.footSensorLens, M.glass, `${prefix}_FootSensorLens`, 0, 0.0055, s * 0.0325);

  return {
    name: def.name,
    front: def.front,
    side: s,
    bend: def.front ? -1 : 1, // front legs bend the knee back, hind legs bend it forward
    phaseOffset: def.phaseOffset,
    neutralDx: (def.front ? STANCE_OFFSET : -STANCE_OFFSET),
    hipX,
    hipRoll,
    hipPitch,
    knee,
    foot,
  };
}

// ---------------------------------------------------------------------------
// Public factory
// ---------------------------------------------------------------------------

/**
 * Create the robot dog.
 *
 * @returns {{ root: THREE.Group, update: (distance: number, walking: boolean) => void }}
 *   root: group with its origin on the ground between the feet, nose along +X.
 *   update: pass cumulative metres walked and whether the dog is walking.
 */
export function createDog() {
  const M = createMaterials();
  const T = createTorsoGeometries();
  const G = createLegGeometries();

  const root = new THREE.Group();
  root.name = 'Go2StyleRobotDog';

  const body = new THREE.Group();
  body.name = 'Body';
  root.add(body);

  buildTorso(body, M, T);

  // Diagonal trot pairs: front-left + rear-right, then front-right + rear-left.
  const legDefs = [
    { name: 'FL', front: true, side: -1, phaseOffset: 0.0 },
    { name: 'FR', front: true, side: 1, phaseOffset: 0.5 },
    { name: 'RL', front: false, side: -1, phaseOffset: 0.5 },
    { name: 'RR', front: false, side: 1, phaseOffset: 0.0 },
  ];
  const legs = legDefs.map((def) => buildLeg(body, def, M, G));

  const L1SQ = L1 * L1;
  const L2SQ = L2 * L2;
  const D_MAX = (L1 + L2) * 0.995;

  let phase = 0; // gait cycle in [0, 1)
  let lastDistance = 0;
  let lastTime = nowMs();
  let idleSeconds = TREAD_DELAY; // time since distance last increased

  function nowMs() {
    if (typeof performance !== 'undefined' && typeof performance.now === 'function') {
      return performance.now();
    }
    return Date.now();
  }

  // Pose every joint for the current gait phase. Pure function of phase and
  // walking flag, so repeated calls without new input are deterministic.
  function applyPose(walking) {
    let bob = 0;
    if (walking) {
      // Two gentle vertical oscillations per trot cycle: highest over each
      // diagonal stance pair, lowest during the brief double-support overlap.
      bob = BOB_AMP * Math.cos(4 * Math.PI * phase - 2 * Math.PI * DUTY);
    }
    body.position.y = bob;

    for (let i = 0; i < legs.length; i++) {
      const leg = legs[i];
      let xRel = 0;
      let lift = 0;
      let toePitch = 0;
      let swingBell = 0;

      if (walking) {
        let p = phase + leg.phaseOffset;
        p -= Math.floor(p);

        if (p < DUTY) {
          // Stance: the foot travels linearly backwards at exactly the body
          // speed, so in world space it stays planted (no foot sliding).
          const u = p / DUTY;
          xRel = SWEEP * (1 - 2 * u);
        } else {
          // Swing: smootherstep carries the foot forward, a sine arc lifts it.
          const u = (p - DUTY) / (1 - DUTY);
          const eased = u * u * u * (u * (u * 6 - 15) + 10);
          xRel = -SWEEP + 2 * SWEEP * eased;
          swingBell = Math.sin(Math.PI * u);
          lift = SWING_HEIGHT * Math.pow(swingBell, 1.25);
          toePitch = TOE_PITCH * Math.sin(2 * Math.PI * u) * swingBell;
        }
      }

      const roll = leg.side * (HIP_ROLL - HIP_ROLL_SWING * swingBell);

      // Target expressed in body-local space. Subtracting the bob makes the
      // stance sole stay exactly on the world ground plane while the body moves.
      const dx = leg.neutralDx + xRel;
      const dy = ANKLE_Y + lift - bob - HIP_Y;

      // The leg plane is rolled around X by `roll`; divide by cos(roll) so the
      // foot keeps its requested height after the abduction rotation.
      let dyLocal = dy / Math.cos(roll);
      let reach = Math.sqrt(dx * dx + dyLocal * dyLocal);
      let ex = dx;
      if (reach > D_MAX) {
        const k = D_MAX / reach;
        ex *= k;
        dyLocal *= k;
        reach = D_MAX;
      }
      if (reach < 1e-5) reach = 1e-5;

      // Two-bone sagittal IK (law of cosines). phi is measured from straight
      // down towards +X; knee bend direction depends on front/hind leg.
      const phi = Math.atan2(ex, -dyLocal);
      const cosBeta = clamp((L1SQ + reach * reach - L2SQ) / (2 * L1 * reach), -1, 1);
      const cosGamma = clamp((L2SQ + reach * reach - L1SQ) / (2 * L2 * reach), -1, 1);
      const beta = Math.acos(cosBeta);
      const gamma = Math.acos(cosGamma);
      const hipAngle = phi + leg.bend * beta;
      const shinAngle = phi - leg.bend * gamma;

      leg.hipRoll.rotation.x = roll;
      leg.hipPitch.rotation.z = hipAngle;
      leg.knee.rotation.z = shinAngle - hipAngle;
      leg.foot.rotation.x = -roll;
      leg.foot.rotation.z = -shinAngle + toePitch;
    }
  }

  /**
   * Advance the trot.
   * @param {number} distance cumulative metres walked.
   * @param {boolean} walking true to trot, false to stand.
   */
  function update(distance, walking) {
    const isWalking = Boolean(walking);
    const d = typeof distance === 'number' && Number.isFinite(distance)
      ? Math.max(0, distance)
      : lastDistance;

    const t = nowMs();
    let dt = (t - lastTime) / 1000;
    if (!Number.isFinite(dt) || dt < 0) dt = 0;
    if (dt > 0.1) dt = 0.1;
    lastTime = t;

    if (isWalking) {
      const dd = d - lastDistance;
      let advance = 0;
      if (dd > 1e-6) {
        advance = dd;
        idleSeconds = 0;
      } else {
        // If the caller turns walking on without moving the odometer, trot in
        // place after a short grace period so intermittent odometry updates do
        // not double-drive the gait phase.
        idleSeconds += dt;
        if (idleSeconds > TREAD_DELAY) advance = TREAD_SPEED * dt;
      }
      if (advance > 0) {
        phase = (phase + advance / CYCLE_DISTANCE) % 1;
      }
    } else {
      idleSeconds = TREAD_DELAY;
    }
    lastDistance = d;

    applyPose(isWalking);
  }

  // Initial neutral standing pose.
  applyPose(false);

  return { root, update };
}
