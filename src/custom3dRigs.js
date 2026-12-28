// ============================================================
// custom3dRigs.js - procedural Three.js machines & pose rigs
// for exercises not faithfully covered by upstream TalktoFit 3D.
//
// Flat in src/ so tests/how-to.test.mjs can scan src/ without hitting folders.
// Pure ES module so Node unit tests can import CUSTOM_EXERCISES and
// transformJoints directly.
//
// Every build* function allocates fresh Three.js materials (no module-level
// singletons) because ExercisePlayer.clear() disposes every mesh's geometry
// and material when switching exercises.
// ============================================================
import * as THREE from 'three';

const _up = new THREE.Vector3(0, 1, 0);
const _va = new THREE.Vector3();
const _vb = new THREE.Vector3();
const _dir = new THREE.Vector3();
const _mat4 = new THREE.Matrix4();
const _qTmp = new THREE.Quaternion();
const _qTmp2 = new THREE.Quaternion();
const _xAxis = new THREE.Vector3(1, 0, 0);
const _yAxis = new THREE.Vector3(0, 1, 0);

function makePalette() {
  return {
    frame: new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.42, metalness: 0.35 }),
    charcoal: new THREE.MeshStandardMaterial({ color: 0x3b424c, roughness: 0.48, metalness: 0.32 }),
    dark: new THREE.MeshStandardMaterial({ color: 0x242a32, roughness: 0.68, metalness: 0.15 }),
    chrome: new THREE.MeshStandardMaterial({ color: 0xd8e0e6, roughness: 0.28, metalness: 0.6 }),
    pad: new THREE.MeshStandardMaterial({ color: 0x1c2026, roughness: 0.78, metalness: 0.05 }),
    accent: new THREE.MeshStandardMaterial({ color: 0x34d0de, roughness: 0.35, metalness: 0.2 }),
    plate: new THREE.MeshStandardMaterial({ color: 0x2b313a, roughness: 0.55, metalness: 0.25 }),
    cable: new THREE.MeshStandardMaterial({ color: 0x1a1e24, roughness: 0.55, metalness: 0.2 }),
    mat: new THREE.MeshStandardMaterial({ color: 0x26313d, roughness: 0.88, metalness: 0.02 }),
    court: new THREE.MeshStandardMaterial({ color: 0x1e6b4f, roughness: 0.85, metalness: 0.02 }),
    line: new THREE.MeshStandardMaterial({ color: 0xf1f5f9, roughness: 0.7, metalness: 0.0 }),
    strings: new THREE.MeshStandardMaterial({
      color: 0xe2e8f0,
      roughness: 0.6,
      transparent: true,
      opacity: 0.38,
      side: THREE.DoubleSide,
    }),
  };
}

function addBox(parent, w, h, d, mat, x = 0, y = 0, z = 0) {
  const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addCyl(parent, r, h, mat, x = 0, y = 0, z = 0, rx = 0, rz = 0, segs = 20) {
  const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, segs), mat);
  mesh.position.set(x, y, z);
  if (rx) mesh.rotation.x = rx;
  if (rz) mesh.rotation.z = rz;
  parent.add(mesh);
  return mesh;
}

function addRoundedPad(parent, w, h, d, radius, mat, x = 0, y = 0, z = 0, bevel = 0.014) {
  const b = Math.min(bevel, d * 0.35, radius * 0.5);
  const hw = Math.max(0.005, w / 2 - b);
  const hh = Math.max(0.005, h / 2 - b);
  const r = Math.min(radius, hw, hh);
  const s = new THREE.Shape();
  s.moveTo(-hw + r, -hh);
  s.lineTo(hw - r, -hh);
  s.quadraticCurveTo(hw, -hh, hw, -hh + r);
  s.lineTo(hw, hh - r);
  s.quadraticCurveTo(hw, hh, hw - r, hh);
  s.lineTo(-hw + r, hh);
  s.quadraticCurveTo(-hw, hh, -hw, hh - r);
  s.lineTo(-hw, -hh + r);
  s.quadraticCurveTo(-hw, -hh, -hw + r, -hh);
  const geo = new THREE.ExtrudeGeometry(s, {
    depth: Math.max(0.006, d - 2 * b),
    bevelEnabled: b > 0,
    bevelThickness: b,
    bevelSize: b,
    bevelSegments: 3,
    curveSegments: 8,
  });
  geo.center();
  const mesh = new THREE.Mesh(geo, mat);
  mesh.position.set(x, y, z);
  parent.add(mesh);
  return mesh;
}

function addPlate(parent, radius, thickness, mat, ringMat, x = 0, y = 0, z = 0, axis = 'x') {
  const plateGroup = new THREE.Group();
  plateGroup.position.set(x, y, z);
  const disc = new THREE.Mesh(new THREE.CylinderGeometry(radius, radius, thickness, 28), mat);
  const rim = new THREE.Mesh(new THREE.TorusGeometry(radius - 0.008, 0.009, 10, 28), mat);
  const ring = new THREE.Mesh(new THREE.CylinderGeometry(radius * 0.24, radius * 0.24, thickness + 0.008, 16), ringMat);
  if (axis === 'x') {
    disc.rotation.z = Math.PI / 2;
    rim.rotation.y = Math.PI / 2;
    ring.rotation.z = Math.PI / 2;
  } else if (axis === 'z') {
    disc.rotation.x = Math.PI / 2;
    ring.rotation.x = Math.PI / 2;
  } else {
    rim.rotation.x = Math.PI / 2;
  }
  plateGroup.add(disc, rim, ring);
  parent.add(plateGroup);
  return plateGroup;
}

function stretchMesh(mesh, a, b) {
  _dir.subVectors(b, a);
  const length = _dir.length();
  mesh.visible = length > 0.0001;
  if (!mesh.visible) return;
  mesh.position.lerpVectors(a, b, 0.5);
  mesh.scale.y = length;
  mesh.quaternion.setFromUnitVectors(_up, _dir.divideScalar(length));
}

function jointIndex(skin, name, fallback = -1) {
  if (!skin?.joints) return fallback;
  const idx = skin.joints.findIndex((j) => j.name === name);
  return idx >= 0 ? idx : fallback;
}

function gripJoints(skin) {
  if (skin?.propJoints?.length >= 2) return [skin.propJoints[0], skin.propJoints[1]];
  return [jointIndex(skin, 'gripL', -1), jointIndex(skin, 'gripR', -1)];
}

function boneVertices(skin, boneNames) {
  if (!skin?.spans?.length || !skin?.bones?.length || !skin?.bind?.length || !skin?.joints?.length) return [];
  const wanted = new Set(boneNames.map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0));
  if (!wanted.size) return [];
  const out = [];
  for (let i = 0, ci = 0; i < skin.spans.length; i++) {
    let bestB = skin.bones[ci];
    let bestW = -1;
    for (let j = 0; j < skin.spans[i]; j++, ci++) {
      const w = skin.bind[4 * ci + 3];
      if (w > bestW) {
        bestW = w;
        bestB = skin.bones[ci];
      }
    }
    if (wanted.has(bestB)) out.push(i);
  }
  return out;
}

function boneBounds(skin, indices, fallback = null) {
  if (!indices?.length || !skin?.points?.length) return fallback;
  let minX = Infinity;
  let maxX = -Infinity;
  let minY = Infinity;
  let maxY = -Infinity;
  let minZ = Infinity;
  let maxZ = -Infinity;
  const p = skin.points;
  for (let k = 0; k < indices.length; k++) {
    const i = 3 * indices[k];
    const x = p[i];
    const y = p[i + 1];
    const z = p[i + 2];
    if (x < minX) minX = x;
    if (x > maxX) maxX = x;
    if (y < minY) minY = y;
    if (y > maxY) maxY = y;
    if (z < minZ) minZ = z;
    if (z > maxZ) maxZ = z;
  }
  return Number.isFinite(minY) ? [minX, maxX, minY, maxY, minZ, maxZ] : fallback;
}

function findJointPivot(skin, boneA, boneB, fallback) {
  if (!skin?.spans?.length || !skin?.bones?.length || !skin?.bind?.length || !skin?.points?.length) {
    return fallback.clone();
  }
  const idxA = jointIndex(skin, boneA, -1);
  const idxB = jointIndex(skin, boneB, -1);
  if (idxA < 0 || idxB < 0) return fallback.clone();
  let sx = 0;
  let sy = 0;
  let sz = 0;
  let cnt = 0;
  const p = skin.points;
  for (let i = 0, ci = 0; i < skin.spans.length; i++) {
    let hasA = false;
    let hasB = false;
    for (let j = 0; j < skin.spans[i]; j++, ci++) {
      const w = skin.bind[4 * ci + 3];
      if (skin.bones[ci] === idxA && w > 0.2) hasA = true;
      if (skin.bones[ci] === idxB && w > 0.2) hasB = true;
    }
    if (hasA && hasB) {
      sx += p[3 * i];
      sy += p[3 * i + 1];
      sz += p[3 * i + 2];
      cnt++;
    }
  }
  return cnt ? new THREE.Vector3(sx / cnt, sy / cnt, sz / cnt) : fallback.clone();
}

// Rigid world-space left-multiply on skin.now row-major 3x4 joint matrices:
// A' = R * A, b' = R * (b - P) + P + D.
export function transformJoints(skin, indices, pivot, quat, offset = null) {
  const { now, joints } = skin;
  if (!now || !joints?.length) return;
  const e = _mat4.makeRotationFromQuaternion(quat).elements;
  // Column-major -> rows
  const r00 = e[0]; const r01 = e[4]; const r02 = e[8];
  const r10 = e[1]; const r11 = e[5]; const r12 = e[9];
  const r20 = e[2]; const r21 = e[6]; const r22 = e[10];
  const px = pivot.x; const py = pivot.y; const pz = pivot.z;
  const ox = offset ? offset.x : 0;
  const oy = offset ? offset.y : 0;
  const oz = offset ? offset.z : 0;

  const list = indices ?? Array.from({ length: joints.length }, (_, i) => i);
  for (const idx of list) {
    if (idx < 0 || idx >= joints.length) continue;
    const k = 12 * idx;
    const m0 = now[k]; const m1 = now[k + 1]; const m2 = now[k + 2]; const m3 = now[k + 3];
    const m4 = now[k + 4]; const m5 = now[k + 5]; const m6 = now[k + 6]; const m7 = now[k + 7];
    const m8 = now[k + 8]; const m9 = now[k + 9]; const m10 = now[k + 10]; const m11 = now[k + 11];

    now[k] = r00 * m0 + r01 * m4 + r02 * m8;
    now[k + 1] = r00 * m1 + r01 * m5 + r02 * m9;
    now[k + 2] = r00 * m2 + r01 * m6 + r02 * m10;

    now[k + 4] = r10 * m0 + r11 * m4 + r12 * m8;
    now[k + 5] = r10 * m1 + r11 * m5 + r12 * m9;
    now[k + 6] = r10 * m2 + r11 * m6 + r12 * m10;

    now[k + 8] = r20 * m0 + r21 * m4 + r22 * m8;
    now[k + 9] = r20 * m1 + r21 * m5 + r22 * m9;
    now[k + 10] = r20 * m2 + r21 * m6 + r22 * m10;

    const dx = m3 - px;
    const dy = m7 - py;
    const dz = m11 - pz;
    now[k + 3] = r00 * dx + r01 * dy + r02 * dz + px + ox;
    now[k + 7] = r10 * dx + r11 * dy + r12 * dz + py + oy;
    now[k + 11] = r20 * dx + r21 * dy + r22 * dz + pz + oz;
  }
}

// Locks each arm onto a constant X and/or Z world plane using a shortest-arc
// rotation around the shoulder pivot (preserves limb length, avoids humeral
// axial-rotation singularities). Uses dedicated scratch objects so transformJoints
// never aliases module-level temporaries.
function createArmPlaneLock(skin, {
  targetX = null,
  targetZ = null,
  sides = ['L', 'R'],
  fallbackShL,
  fallbackShR,
}) {
  const joints = gripJoints(skin);
  const armIdxL = ['upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL']
    .map((n) => jointIndex(skin, n, -1))
    .filter((i) => i >= 0);
  const armIdxR = ['upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR']
    .map((n) => jointIndex(skin, n, -1))
    .filter((i) => i >= 0);
  let shL = fallbackShL.clone();
  let shR = fallbackShR.clone();
  let pivotsReady = false;
  const planeRot = new THREE.Quaternion();
  const holdQuat = new THREE.Quaternion();
  const handPos = new THREE.Vector3();
  const vCur = new THREE.Vector3();
  const vTgt = new THREE.Vector3();
  const wantL = sides.includes('L');
  const wantR = sides.includes('R');

  const rotateTo = (curSkin, joint, armIdx, sh, axis, targetVal) => {
    curSkin.hold(joint, handPos, holdQuat);
    vCur.subVectors(handPos, sh);
    const len = vCur.length();
    if (len <= 0.05) return;
    if (axis === 'x') {
      const dx = Math.max(-len * 0.92, Math.min(len * 0.92, targetVal - sh.x));
      const yz = Math.hypot(vCur.y, vCur.z);
      if (yz <= 1e-4) return;
      const scaleYZ = Math.sqrt(Math.max(0, len * len - dx * dx)) / yz;
      vTgt.set(dx, vCur.y * scaleYZ, vCur.z * scaleYZ).divideScalar(len);
    } else {
      const dz = Math.max(-len * 0.92, Math.min(len * 0.92, targetVal - sh.z));
      const xy = Math.hypot(vCur.x, vCur.y);
      if (xy <= 1e-4) return;
      const scaleXY = Math.sqrt(Math.max(0, len * len - dz * dz)) / xy;
      vTgt.set(vCur.x * scaleXY, vCur.y * scaleXY, dz).divideScalar(len);
    }
    vCur.divideScalar(len);
    planeRot.setFromUnitVectors(vCur, vTgt);
    transformJoints(curSkin, armIdx, sh, planeRot);
  };

  return (curSkin) => {
    if (!pivotsReady && curSkin.spans?.length) {
      curSkin.bend();
      shL = findJointPivot(curSkin, 'chest', 'upperL', shL);
      shR = findJointPivot(curSkin, 'chest', 'upperR', shR);
      pivotsReady = true;
    }
    const active = [];
    if (wantL) active.push([-1, joints[0], armIdxL, shL]);
    if (wantR) active.push([1, joints[1], armIdxR, shR]);
    for (const [side, joint, armIdx, sh] of active) {
      if (joint < 0 || !armIdx.length) continue;
      if (targetX != null && targetZ != null) {
        for (let pass = 0; pass < 3; pass++) {
          rotateTo(curSkin, joint, armIdx, sh, 'z', targetZ);
          rotateTo(curSkin, joint, armIdx, sh, 'x', side * targetX);
        }
      } else {
        if (targetX != null) rotateTo(curSkin, joint, armIdx, sh, 'x', side * targetX);
        if (targetZ != null) rotateTo(curSkin, joint, armIdx, sh, 'z', targetZ);
      }
    }
  };
}

function mul3x4(A, aOff, B, bOff, out, oOff) {
  for (let r = 0; r < 3; r++) {
    const ar = aOff + r * 4;
    const or = oOff + r * 4;
    const a0 = A[ar]; const a1 = A[ar + 1]; const a2 = A[ar + 2]; const a3 = A[ar + 3];
    out[or] = a0 * B[bOff] + a1 * B[bOff + 4] + a2 * B[bOff + 8];
    out[or + 1] = a0 * B[bOff + 1] + a1 * B[bOff + 5] + a2 * B[bOff + 9];
    out[or + 2] = a0 * B[bOff + 2] + a1 * B[bOff + 6] + a2 * B[bOff + 10];
    out[or + 3] = a0 * B[bOff + 3] + a1 * B[bOff + 7] + a2 * B[bOff + 11] + a3;
  }
}

// Locks both arm chains rigidly to the chest transform captured at frame 0 (good: 1)
// so crunching torso animations never flare elbows/hands sideways like wings.
function createChestLockedArms(skin) {
  const chestIdx = jointIndex(skin, 'chest', -1);
  const armIndices = [
    'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
    'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
  ].map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);
  const invChest0 = new Float64Array(12);
  const relMats = new Float64Array(armIndices.length * 12);
  let relReady = false;
  let relValid = false;

  const isOrthonormal3x4 = (m, k) => {
    const det = m[k] * (m[k + 5] * m[k + 10] - m[k + 6] * m[k + 9])
      - m[k + 1] * (m[k + 4] * m[k + 10] - m[k + 6] * m[k + 8])
      + m[k + 2] * (m[k + 4] * m[k + 9] - m[k + 5] * m[k + 8]);
    return Number.isFinite(det) && Math.abs(det) > 0.5;
  };

  return (curSkin, frame, weights) => {
    if (!relReady) {
      relReady = true;
      if (chestIdx >= 0 && armIndices.length && curSkin.now) {
        curSkin.pose(0, { good: 1 }, true);
        const m = curSkin.now;
        const ck = chestIdx * 12;
        if (isOrthonormal3x4(m, ck)) {
          // Rigid inverse [R^T | -R^T * t]
          invChest0[0] = m[ck]; invChest0[1] = m[ck + 4]; invChest0[2] = m[ck + 8];
          invChest0[4] = m[ck + 1]; invChest0[5] = m[ck + 5]; invChest0[6] = m[ck + 9];
          invChest0[8] = m[ck + 2]; invChest0[9] = m[ck + 6]; invChest0[10] = m[ck + 10];
          const tx = m[ck + 3]; const ty = m[ck + 7]; const tz = m[ck + 11];
          invChest0[3] = -(invChest0[0] * tx + invChest0[1] * ty + invChest0[2] * tz);
          invChest0[7] = -(invChest0[4] * tx + invChest0[5] * ty + invChest0[6] * tz);
          invChest0[11] = -(invChest0[8] * tx + invChest0[9] * ty + invChest0[10] * tz);
          for (let i = 0; i < armIndices.length; i++) {
            mul3x4(invChest0, 0, m, armIndices[i] * 12, relMats, i * 12);
          }
          relValid = true;
        }
      }
    }
    curSkin.pose(frame, weights, true);
    if (!relValid || chestIdx < 0 || !curSkin.now) return;
    const ck = chestIdx * 12;
    if (!isOrthonormal3x4(curSkin.now, ck)) return;
    for (let i = 0; i < armIndices.length; i++) {
      mul3x4(curSkin.now, ck, relMats, i * 12, curSkin.now, armIndices[i] * 12);
    }
  };
}

function addWeightStack(group, pal, { x, z, height, baseY = 0.27, movingBaseY = 0.60, maxRise = 0.34, width = 0.22, depth = 0.12 }) {
  addBox(group, 0.04, height, depth + 0.14, pal.dark, x - (width / 2 + 0.05), height / 2, z);
  addBox(group, 0.04, height, depth + 0.14, pal.dark, x + (width / 2 + 0.05), height / 2, z);
  addBox(group, width + 0.14, 0.05, depth + 0.16, pal.dark, x, height, z);
  addBox(group, width + 0.02, Math.max(0.18, movingBaseY - 0.16), depth + 0.01, pal.dark, x, baseY, z);
  const rodOffset = width * 0.4;
  addCyl(group, 0.011, height - 0.08, pal.chrome, x - rodOffset, (height - 0.08) / 2 + 0.04, z, 0, 0, 12);
  addCyl(group, 0.011, height - 0.08, pal.chrome, x + rodOffset, (height - 0.08) / 2 + 0.04, z, 0, 0, 12);
  const block = addBox(group, width, 0.22, depth, pal.frame, x, movingBaseY, z);
  const pin = addCyl(group, 0.011, 0.09, pal.accent, x + width / 2 + 0.035, movingBaseY + 0.02, z, 0, Math.PI / 2, 12);
  const belt = addBox(group, 0.032, 1, 0.012, pal.dark, x, height * 0.7, z);
  return {
    setLevel(norm) {
      const n = Math.max(0, Math.min(1, norm));
      const y = movingBaseY + n * maxRise;
      block.position.y = y;
      pin.position.y = y + 0.02;
      const top = height - 0.03;
      const bot = y + 0.10;
      const len = Math.max(0.06, top - bot);
      belt.scale.y = len;
      belt.position.y = (top + bot) / 2;
    },
  };
}

function addFloorMat(group, pal, width = 1.95, depth = 0.75, thickness = 0.016, z = 0.12) {
  return addBox(group, width, thickness, depth, pal.mat, 0, thickness / 2, z);
}

// ---- 1. Arsenal Strength M1 Standing Lateral Raise (EOS #64) ----
export function buildArsenalLateralRaise(skin, sex = 'male') {
  const female = sex === 'female';
  // Exact Kasa circle centers from real TalktoFit dumbbell-lateral-raise (<= 2 mm radial error).
  const py = female ? 1.346 : 1.407;
  const px = female ? 0.123 : 0.178;
  const armL = female ? 0.557 : 0.594;
  const targetZ = female ? 0.025 : 0.040;
  const pz = -0.25;
  const baseY = female ? 0.80 : 0.82;
  const beamLen = armL * 0.78;
  const dropLen = armL * 0.28;
  const tipZ = targetZ + 0.08;
  const handleLen = Math.max(0.24, tipZ - pz);

  const group = new THREE.Group();
  const pal = makePalette();

  // Floor base H-frame + bolted foot pads.
  addBox(group, 0.56, 0.04, 0.12, pal.dark, 0, 0.02, -0.36);
  addBox(group, 0.56, 0.04, 0.12, pal.dark, 0, 0.02, -0.66);
  addBox(group, 0.14, 0.04, 0.42, pal.dark, 0, 0.02, -0.51);
  // Central vertical square column.
  addBox(group, 0.10, py + 0.04, 0.10, pal.frame, 0, (py + 0.04) / 2, -0.36);
  // Top horizontal crossbeam + dark ARSENAL STRENGTH nameplate recess.
  addBox(group, 0.60, 0.13, 0.11, pal.frame, 0, py, -0.30);
  addBox(group, 0.40, 0.075, 0.01, pal.dark, 0, py, -0.244);
  // Rear strut connecting top beam to the weight stack housing.
  addBox(group, 0.10, 0.09, 0.28, pal.frame, 0, py, -0.46);
  for (const side of [-1, 1]) {
    addCyl(group, 0.036, 0.15, pal.dark, side * px, py, -0.31, Math.PI / 2, 0, 20);
    const gusset = addBox(group, 0.03, 0.18, 0.06, pal.frame, side * (px * 0.48), py - 0.11, -0.34);
    gusset.rotation.z = side * 0.52;
  }

  // Rear shrouded selectorized weight stack housing + chrome guide rods.
  addBox(group, 0.04, py + 0.02, 0.26, pal.dark, -0.17, (py + 0.02) / 2, -0.58);
  addBox(group, 0.04, py + 0.02, 0.26, pal.dark, 0.17, (py + 0.02) / 2, -0.58);
  addBox(group, 0.38, 0.05, 0.28, pal.dark, 0, py + 0.02, -0.58);
  addBox(group, 0.24, 0.42, 0.13, pal.dark, 0, 0.27, -0.58);
  addCyl(group, 0.012, py - 0.08, pal.chrome, -0.09, (py - 0.08) / 2 + 0.04, -0.58, 0, 0, 12);
  addCyl(group, 0.012, py - 0.08, pal.chrome, 0.09, (py - 0.08) / 2 + 0.04, -0.58, 0, 0, 12);

  const stackBaseY = 0.62;
  const stackBlock = addBox(group, 0.22, 0.22, 0.12, pal.frame, 0, stackBaseY, -0.58);
  const stackPin = addCyl(group, 0.012, 0.09, pal.accent, 0.145, stackBaseY + 0.02, -0.58, 0, Math.PI / 2, 12);
  const belt = addBox(group, 0.036, 1, 0.012, pal.dark, 0, 1.0, -0.49);

  // Direct children of group with fixed rigid lengths so arms never telescope.
  const arms = [-1, 1].map((side) => {
    const cam = new THREE.Group();
    cam.position.set(side * px, py, -0.37);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.045, 28), pal.dark);
    wheel.rotation.x = Math.PI / 2;
    cam.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.056, 16), pal.chrome);
    hub.rotation.x = Math.PI / 2;
    cam.add(hub);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.09, 0.052), pal.frame);
    spoke.position.y = -0.045;
    cam.add(spoke);
    group.add(cam);

    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.055, beamLen, 0.045), pal.frame);
    beam.name = side < 0 ? 'armBeamL' : 'armBeamR';
    const teardrop = new THREE.Mesh(new THREE.BoxGeometry(0.068, dropLen, 0.052), pal.dark);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, handleLen, 16), pal.chrome);
    handle.rotation.x = Math.PI / 2;
    handle.name = side < 0 ? 'armHandleL' : 'armHandleR';
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.02, 16), pal.frame);
    cap.rotation.x = Math.PI / 2;
    group.add(beam, teardrop, handle, cap);

    return { side, cam, beam, teardrop, handle, cap };
  });

  const lockZ = createArmPlaneLock(skin, {
    targetZ,
    fallbackShL: new THREE.Vector3(-px, py, 0),
    fallbackShR: new THREE.Vector3(px, py, 0),
  });
  const handPos = new THREE.Vector3();
  const joints = gripJoints(skin);

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    lockZ(curSkin);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    let sumY = 0;
    let count = 0;
    arms.forEach((arm, idx) => {
      const joint = joints[idx];
      if (joint < 0) return;
      curSkin.hold(joint, handPos, _qTmp);
      sumY += handPos.y;
      count += 1;

      const pivX = arm.side * px;
      const dx = handPos.x - pivX;
      const dy = handPos.y - py;
      const angle = Math.atan2(dx, -dy);
      const ux = Math.sin(angle);
      const uy = -Math.cos(angle);
      arm.cam.rotation.z = angle;

      arm.beam.position.set(pivX + ux * (beamLen / 2), py + uy * (beamLen / 2), pz);
      arm.beam.rotation.z = angle;

      const dropCenter = armL - dropLen / 2;
      arm.teardrop.position.set(pivX + ux * dropCenter, py + uy * dropCenter, pz);
      arm.teardrop.rotation.z = angle;

      const hx = pivX + ux * armL;
      const hy = py + uy * armL;
      arm.handle.position.set(hx, hy, (pz + tipZ) / 2);
      arm.cap.position.set(hx, hy, tipZ);
    });

    if (count > 0) {
      const avgY = sumY / count;
      const norm = Math.max(0, Math.min(1, (avgY - baseY) / 0.58));
      const blockY = stackBaseY + norm * 0.34;
      stackBlock.position.y = blockY;
      stackPin.position.y = blockY + 0.02;
      const beltTop = py - 0.02;
      const beltBottom = blockY + 0.10;
      const beltLen = Math.max(0.08, beltTop - beltBottom);
      belt.scale.y = beltLen;
      belt.position.y = (beltTop + beltBottom) / 2;
    }
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.90, -0.18],
      from: [0.68, 0.18, 0.71],
      height: 2.35,
      width: 2.05,
    },
  };
}

// ---- 2. Dual Low Pulley Curl (EOS dual low pulley station) ----
function buildDualLowPulleyCurl(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const colX = 0.88;
  const colZ = -0.16;
  const height = 2.12;
  const baseY = female ? 0.79 : 0.82;

  const towers = [-1, 1].map((side) => {
    const cx = side * colX;
    // Heavy base plate & twin feet
    addBox(group, 0.36, 0.04, 0.42, pal.dark, cx, 0.02, colZ);
    // Main column post
    addBox(group, 0.08, height, 0.08, pal.charcoal, cx, height / 2, colZ);
    addBox(group, 0.22, 0.05, 0.26, pal.dark, cx, height, colZ);
    // Selectorized weight stack on outer side of each column
    const stack = addWeightStack(group, pal, {
      x: cx + side * 0.14,
      z: colZ - 0.04,
      height: 1.68,
      baseY: 0.26,
      movingBaseY: 0.56,
      maxRise: 0.52,
      width: 0.18,
      depth: 0.11,
    });
    // Low swivel pulley bracket + sheave facing user
    const pulleyPos = new THREE.Vector3(side * 0.74, 0.16, colZ + 0.02);
    addBox(group, 0.16, 0.05, 0.08, pal.frame, side * 0.81, 0.16, colZ);
    addCyl(group, 0.05, 0.028, pal.dark, pulleyPos.x, pulleyPos.y, pulleyPos.z, 0, Math.PI / 2, 20);
    addCyl(group, 0.016, 0.04, pal.chrome, pulleyPos.x, pulleyPos.y, pulleyPos.z, 0, Math.PI / 2, 12);

    // Chrome stirrup D-handle + grip
    const handle = new THREE.Group();
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.015, 0.015, 0.11, 14), pal.dark);
    grip.rotation.z = Math.PI / 2;
    const strapL = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.10, 0.018), pal.chrome);
    strapL.position.set(-0.055, -0.045, 0);
    strapL.rotation.z = -0.35;
    const strapR = new THREE.Mesh(new THREE.BoxGeometry(0.01, 0.10, 0.018), pal.chrome);
    strapR.position.set(0.055, -0.045, 0);
    strapR.rotation.z = 0.35;
    handle.add(grip, strapL, strapR);
    group.add(handle);

    const cable = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 1, 8), pal.cable);
    group.add(cable);

    return { pulleyPos, stack, handle, cable };
  });

  // Low floor tie bar connecting the two towers behind the lifter
  addBox(group, colX * 2, 0.035, 0.06, pal.dark, 0, 0.018, colZ - 0.16);

  const lockX = createArmPlaneLock(skin, {
    targetX: female ? 0.235 : 0.275,
    fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 1.32 : 1.40, -0.10),
    fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 1.32 : 1.40, -0.10),
  });
  const joints = gripJoints(skin);
  const handPos = new THREE.Vector3();

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    lockX(curSkin);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    towers.forEach((tower, idx) => {
      const j = joints[idx];
      if (j < 0) return;
      curSkin.hold(j, handPos, _qTmp);
      tower.handle.position.copy(handPos);
      tower.handle.quaternion.copy(_qTmp);
      _va.set(handPos.x, handPos.y - 0.05, handPos.z);
      stretchMesh(tower.cable, tower.pulleyPos, _va);
      tower.stack.setLevel((handPos.y - baseY) / 0.56);
    });
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.96, -0.08],
      from: [1.55, 0.50, 2.35],
      height: 2.35,
      width: 2.25,
    },
  };
}

// ---- 3. Assisted Dip Machine (selectorized knee-pad counterweight) ----
function buildAssistedDipMachine(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const handleX = female ? 0.27 : 0.28;
  const handleY = female ? 1.13 : 1.20;
  const handleZ = female ? 0.25 : 0.28;

  // Floor base rails + twin step-up treads
  for (const side of [-1, 1]) {
    addBox(group, 0.08, 0.05, 1.48, pal.dark, side * 0.42, 0.025, -0.22);
    // Front upright column supporting dip handle
    addBox(group, 0.08, handleY + 0.06, 0.08, pal.charcoal, side * 0.40, (handleY + 0.06) / 2, 0.44);
    // Tall outer frame post for overhead pull-up arch
    addBox(group, 0.07, 2.30, 0.07, pal.frame, side * 0.42, 1.15, -0.78);
    // Side step-up tread
    addBox(group, 0.16, 0.035, 0.28, pal.dark, side * 0.34, 0.24, -0.08);
    // Dip handle bar bracket + angled rubber grip straight through gripL/R
    addBox(group, 0.16, 0.04, 0.05, pal.frame, side * 0.34, handleY, 0.44);
    addCyl(group, 0.02, 0.34, pal.pad, side * handleX, handleY, handleZ + 0.03, Math.PI / 2, 0, 16);
    addCyl(group, 0.023, 0.02, pal.chrome, side * handleX, handleY, handleZ - 0.14, Math.PI / 2, 0, 14);
  }
  // Base crossmembers
  addBox(group, 0.92, 0.05, 0.10, pal.dark, 0, 0.025, -0.92);
  addBox(group, 0.92, 0.05, 0.10, pal.dark, 0, 0.025, 0.44);
  // Overhead chin-bar arch
  addBox(group, 0.92, 0.07, 0.08, pal.frame, 0, 2.28, -0.78);
  addCyl(group, 0.018, 0.88, pal.chrome, 0, 2.20, -0.60, 0, Math.PI / 2, 16);

  // Rear selectorized counterweight tower at Z = -0.82 (safely behind feet reaching -0.69)
  const stack = addWeightStack(group, pal, {
    x: 0,
    z: -0.82,
    height: 1.92,
    baseY: 0.28,
    movingBaseY: 0.56,
    maxRise: 0.48,
    width: 0.28,
    depth: 0.14,
  });

  // Twin vertical chrome guide rods for the kneeling assist pad carriage (outside shin sweep path)
  const padZ = -0.08;
  const rodX = 0.32;
  const rodZ = -0.34;
  addCyl(group, 0.016, 1.38, pal.chrome, -rodX, 0.72, rodZ, 0, 0, 12);
  addCyl(group, 0.016, 1.38, pal.chrome, rodX, 0.72, rodZ, 0, 0, 12);
  addBox(group, 0.74, 0.05, 0.06, pal.dark, 0, 0.05, rodZ);
  addBox(group, 0.74, 0.05, 0.06, pal.dark, 0, 1.40, rodZ);

  // Moving horizontal cushioned knee-assist pad + bracket
  const kneeCarriage = new THREE.Group();
  const padThick = 0.06;
  addBox(kneeCarriage, 0.44, padThick, 0.54, pal.pad, 0, -padThick / 2, padZ);
  addBox(kneeCarriage, 0.42, 0.03, 0.36, pal.charcoal, 0, -padThick - 0.015, padZ - 0.06);
  addBox(kneeCarriage, 0.68, 0.05, 0.06, pal.frame, 0, -0.06, rodZ);
  addBox(kneeCarriage, 0.06, 0.14, 0.06, pal.frame, -rodX, -0.06, rodZ);
  addBox(kneeCarriage, 0.06, 0.14, 0.06, pal.frame, rodX, -0.06, rodZ);
  group.add(kneeCarriage);

  const kneeVerts = boneVertices(skin, ['thighL', 'thighR', 'shinL', 'shinR']);
  const initTopY = female ? 0.61 : 0.64;

  const update = (curSkin) => {
    const b = boneBounds(curSkin, kneeVerts);
    const kneeMinY = b ? Math.max(0.28, Math.min(1.05, b[2])) : initTopY;
    kneeCarriage.position.y = kneeMinY;
    // Counterweight rises as knees dip down.
    const norm = (initTopY - kneeMinY) / 0.28;
    stack.setLevel(Math.max(0, Math.min(1, norm)));
  };

  return {
    group,
    update,
    camera: {
      center: [0, 1.15, -0.05],
      from: [2.10, 0.55, 1.95],
      height: 2.55,
      width: 1.95,
    },
  };
}

// ---- 4. Weighted Decline Crunch (25 lb Olympic plate on decline bench) ----
function buildWeightedDeclineCrunch(skin) {
  const group = new THREE.Group();
  const pal = makePalette();
  // 25 lb Olympic plate slightly enlarged with cyan accent ring so it reads clearly behind the head.
  const plate = addPlate(group, 0.175, 0.032, pal.plate, pal.accent, 0, 0.6, -0.7, 'z');
  const joints = gripJoints(skin);
  const posL = new THREE.Vector3();
  const posR = new THREE.Vector3();

  const update = (curSkin) => {
    if (joints[0] < 0 || joints[1] < 0) return;
    curSkin.hold(joints[0], posL, _qTmp);
    curSkin.hold(joints[1], posR, _qTmp2);
    plate.position.lerpVectors(posL, posR, 0.5);
    // Offset slightly back/down behind the hands so the plate stays visible outside the skull silhouette.
    plate.position.y -= 0.025;
    plate.position.z -= 0.055;
    const dy = plate.position.y - 0.55;
    const dz = plate.position.z + 0.35;
    plate.rotation.set(Math.atan2(dz, Math.max(0.15, dy)) * 0.45 - 0.65, 0, 0);
  };

  return {
    group,
    update,
    camera: {
      center: [0, 0.72, -0.05],
      from: [1.95, 0.45, 0.75],
      height: 1.65,
      width: 1.85,
    },
  };
}

// ---- 5. Ab Wheel Rollout (kneeling rollout tilted onto floor wheel) ----
function buildAbWheelRollout(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const wheelR = 0.105;
  const matThick = 0.02;
  const wheelCenterY = matThick + wheelR; // 0.125m
  const kneeZ = female ? -0.31 : -0.33;
  const kneeY = 0.075;
  const liftY = 0.08;
  const liftOffset = new THREE.Vector3(0, liftY, 0);
  const kneePivot = new THREE.Vector3(0, kneeY, kneeZ);

  addFloorMat(group, pal, 0.78, 1.98, matThick, 0.25);
  // Thick knee pad right under the knees (top at Y = 0.08)
  addBox(group, 0.48, 0.06, 0.30, pal.pad, 0, matThick + 0.03, kneeZ);

  // Ab wheel assembly (tire + cyan hub + steel axle + dual foam grips)
  const wheelRoot = new THREE.Group();
  const spinner = new THREE.Group();
  const tire = new THREE.Mesh(new THREE.CylinderGeometry(wheelR, wheelR, 0.055, 28), pal.dark);
  tire.rotation.z = Math.PI / 2;
  const rim = new THREE.Mesh(new THREE.CylinderGeometry(wheelR * 0.62, wheelR * 0.62, 0.06, 20), pal.accent);
  rim.rotation.z = Math.PI / 2;
  const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.064, wheelR * 1.15, 0.022), pal.dark);
  spinner.add(tire, rim, spoke);
  wheelRoot.add(spinner);

  const axle = new THREE.Mesh(new THREE.CylinderGeometry(0.011, 0.011, 0.36, 12), pal.chrome);
  axle.rotation.z = Math.PI / 2;
  wheelRoot.add(axle);
  for (const side of [-1, 1]) {
    const grip = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.13, 14), pal.pad);
    grip.rotation.z = Math.PI / 2;
    grip.position.x = side * 0.135;
    wheelRoot.add(grip);
  }
  group.add(wheelRoot);

  const joints = gripJoints(skin);
  const posL = new THREE.Vector3();
  const posR = new THREE.Vector3();
  const handMid = new THREE.Vector3();
  let startZ = null;

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    if (joints[0] >= 0 && joints[1] >= 0) {
      curSkin.hold(joints[0], posL, _qTmp);
      curSkin.hold(joints[1], posR, _qTmp2);
      handMid.lerpVectors(posL, posR, 0.5);
      const dy = handMid.y - kneeY;
      const dz = handMid.z - kneeZ;
      const dist = Math.max(0.25, Math.hypot(dy, dz));
      const curAng = Math.atan2(dy, dz);
      const targetY = wheelCenterY - liftY;
      const clamped = Math.max(-0.95, Math.min(0.95, (targetY - kneeY) / dist));
      const rotX = curAng - Math.asin(clamped);
      _qTmp.setFromAxisAngle(_xAxis, rotX);
      transformJoints(curSkin, null, kneePivot, _qTmp, liftOffset);
    }
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    if (joints[0] < 0 || joints[1] < 0) return;
    curSkin.hold(joints[0], posL, _qTmp);
    curSkin.hold(joints[1], posR, _qTmp2);
    handMid.lerpVectors(posL, posR, 0.5);
    if (startZ === null) startZ = handMid.z;
    wheelRoot.position.set(handMid.x, Math.max(wheelCenterY, handMid.y), handMid.z);
    spinner.rotation.x = (handMid.z - startZ) / wheelR;
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.42, 0.25],
      from: [2.15, 0.65, 0.85],
      height: 1.35,
      width: 2.15,
    },
  };
}

// ---- 6. Arsenal Laying Pec Fly (plate-loaded supine fly machine) ----
function buildArsenalLayingPecFly(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  // Exact Kasa circle centers from real TalktoFit dumbbell-chest-fly (<= 5 mm radial error).
  // Pivots sit cleanly behind the head (minZ = -0.786) with fixed forward handle booms.
  const pivX = female ? 0.126 : 0.179;
  const pivY = female ? 0.551 : 0.584;
  const pivZ = -0.84;
  const armL = female ? 0.552 : 0.590;
  const targetZ = -0.39;
  const boomLen = targetZ - pivZ;

  // Floor base crossmember & upright rear pivot pedestals
  addBox(group, (pivX + 0.12) * 2, 0.04, 0.14, pal.dark, 0, 0.02, pivZ);
  for (const side of [-1, 1]) {
    addBox(group, 0.14, 0.04, 0.44, pal.dark, side * pivX, 0.02, pivZ);
  }

  const arms = [-1, 1].map((side) => {
    addBox(group, 0.085, pivY, 0.095, pal.charcoal, side * pivX, pivY / 2, pivZ);
    addCyl(group, 0.036, 0.12, pal.dark, side * pivX, pivY, pivZ, Math.PI / 2, 0, 18);

    const armPivot = new THREE.Group();
    armPivot.name = side < 0 ? 'armPivotL' : 'armPivotR';
    armPivot.position.set(side * pivX, pivY, pivZ);

    // Fixed-length rigid radial lever arm + forward handle boom + grip right inside handPos
    const radial = addBox(armPivot, 0.052, armL, 0.046, pal.charcoal, 0, armL / 2, 0);
    radial.name = side < 0 ? 'radialBeamL' : 'radialBeamR';
    addBox(armPivot, 0.046, 0.046, boomLen, pal.frame, 0, armL, boomLen / 2);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 0.14, 14), pal.chrome);
    handle.rotation.x = Math.PI / 2;
    handle.position.set(0, armL, boomLen);
    handle.name = side < 0 ? 'flyHandleL' : 'flyHandleR';
    armPivot.add(handle);

    // Outward weight horn + bumper plate rotating with the lever arm (behind pedestal)
    const horn = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 0.24, 14), pal.chrome);
    horn.rotation.z = Math.PI / 2;
    horn.position.set(side * 0.15, 0.08, -0.06);
    armPivot.add(horn);
    addPlate(armPivot, 0.145, 0.034, pal.plate, pal.chrome, side * 0.20, 0.08, -0.06, 'x');
    group.add(armPivot);

    return { side, armPivot };
  });

  const lockZ = createArmPlaneLock(skin, {
    targetZ,
    fallbackShL: new THREE.Vector3(-pivX, pivY, targetZ),
    fallbackShR: new THREE.Vector3(pivX, pivY, targetZ),
  });
  const joints = gripJoints(skin);
  const handPos = new THREE.Vector3();

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    lockZ(curSkin);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    arms.forEach((arm, idx) => {
      const j = joints[idx];
      if (j < 0) return;
      curSkin.hold(j, handPos, _qTmp);
      arm.armPivot.rotation.z = -Math.atan2(handPos.x - arm.side * pivX, handPos.y - pivY);
    });
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.62, -0.30],
      from: [1.65, 0.85, 1.95],
      height: 1.75,
      width: 2.05,
    },
  };
}

// ---- 7. Arsenal Inverted Leg Press (vertical sled press) ----
function buildArsenalInvertedLegPress(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const shiftY = female ? 0.25 : 0.28;
  const rotQuat = new THREE.Quaternion().setFromAxisAngle(_xAxis, -Math.PI / 4);
  const offset = new THREE.Vector3(0, shiftY, 0);
  const origin = new THREE.Vector3(0, 0, 0);

  const sledZ = female ? -0.50 : -0.53;
  const colX = 0.50;
  const colH = 2.08;

  // Heavy base frame + supine back pad (top at Y = 0.24) + extended head pad
  addBox(group, 1.12, 0.05, 1.56, pal.dark, 0, 0.025, -0.78);
  addBox(group, 0.48, 0.14, 0.96, pal.charcoal, 0, 0.10, -0.82);
  addBox(group, 0.50, 0.07, 0.72, pal.pad, 0, 0.205, -0.74); // top at 0.24
  addBox(group, 0.28, 0.07, 0.30, pal.pad, 0, 0.205, -1.24);

  // Twin vertical chrome guide columns + top crossbeam
  for (const side of [-1, 1]) {
    addBox(group, 0.08, colH, 0.08, pal.charcoal, side * (colX + 0.06), colH / 2, sledZ);
    addCyl(group, 0.022, colH - 0.06, pal.chrome, side * colX, colH / 2, sledZ, 0, 0, 14);
  }
  addBox(group, (colX + 0.10) * 2, 0.09, 0.12, pal.charcoal, 0, colH, sledZ);

  // Side grab handles (grip + support post grouped so they move together)
  const handles = [-1, 1].map((side) => {
    const g = new THREE.Group();
    g.position.set(side * 0.28, 0.34, -0.64);
    addCyl(g, 0.017, 0.22, pal.chrome, 0, 0, 0, Math.PI / 2, 0, 14);
    addBox(g, 0.04, 0.32, 0.04, pal.dark, 0, -0.16, 0);
    group.add(g);
    return g;
  });

  // Vertically sliding steel footplate sled + twin upper weight horns & stacked bumper plates
  const sled = new THREE.Group();
  addBox(sled, 0.84, 0.05, 0.56, pal.charcoal, 0, 0.025, sledZ);
  addBox(sled, 0.80, 0.015, 0.52, pal.dark, 0, 0.002, sledZ);
  addBox(sled, 1.04, 0.07, 0.08, pal.frame, 0, 0.09, sledZ);
  for (const side of [-1, 1]) {
    addCyl(sled, 0.022, 0.26, pal.chrome, side * 0.44, 0.16, sledZ, 0, Math.PI / 2, 14);
    addPlate(sled, 0.175, 0.042, pal.plate, pal.chrome, side * 0.50, 0.16, sledZ, 'x');
    addPlate(sled, 0.175, 0.042, pal.plate, pal.chrome, side * 0.55, 0.16, sledZ, 'x');
    addBox(sled, 0.07, 0.22, 0.09, pal.dark, side * colX, 0.11, sledZ);
  }
  group.add(sled);

  const footVerts = boneVertices(skin, ['footL', 'footR']);
  const joints = gripJoints(skin);
  const handPos = new THREE.Vector3();

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    transformJoints(curSkin, null, origin, rotQuat, offset);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    const b = boneBounds(curSkin, footVerts);
    const footTopY = b ? Math.max(0.75, Math.min(1.85, b[3] - 0.015)) : 1.15;
    sled.position.y = footTopY;
    handles.forEach((h, idx) => {
      if (joints[idx] < 0) return;
      curSkin.hold(joints[idx], handPos, _qTmp);
      h.position.set(handPos.x, Math.max(0.26, handPos.y), handPos.z);
    });
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.98, -0.72],
      from: [2.25, 0.72, 1.45],
      height: 2.55,
      width: 2.35,
    },
  };
}

// ---- 8. Ab Coaster CTL (curved track knee-lift machine) ----
function buildAbCoaster(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const rotQuat = new THREE.Quaternion().setFromAxisAngle(_xAxis, 0.58);
  const liftOffset = new THREE.Vector3(0, 0.06, 0);
  const origin = new THREE.Vector3(0, 0, 0);

  const railX = 0.22;
  const railStartZ = 0.10;
  const railMidZ = female ? 0.52 : 0.56;
  const railEndZ = female ? 0.78 : 0.85;
  const railStartY = female ? 0.27 : 0.28;
  const railEndY = female ? 0.49 : 0.52;
  const railCurve = new THREE.QuadraticBezierCurve3(
    new THREE.Vector3(0, railStartY, railStartZ),
    new THREE.Vector3(0, 0.08, railMidZ),
    new THREE.Vector3(0, railEndY, railEndZ),
  );

  // Base floor frame
  addBox(group, 0.68, 0.045, 1.16, pal.dark, 0, 0.022, 0.52);

  // Twin curved rail tubes
  for (const side of [-1, 1]) {
    const tubeGeo = new THREE.TubeGeometry(railCurve, 28, 0.026, 12, false);
    const tube = new THREE.Mesh(tubeGeo, pal.chrome);
    tube.position.x = side * railX;
    group.add(tube);
  }
  // Support struts under curved rails (rear & middle)
  addBox(group, 0.54, railStartY - 0.02, 0.06, pal.charcoal, 0, (railStartY + 0.02) / 2, railStartZ);
  addBox(group, 0.54, 0.18, 0.06, pal.charcoal, 0, 0.11, railMidZ);

  // Front upright console with padded elbow rests & grab handles
  const consoleZ = female ? 0.90 : 0.98;
  const elbowY = female ? 1.11 : 1.15;
  const padZ = female ? 0.70 : 0.76;
  const armX = female ? 0.20 : 0.25;
  const handX = female ? 0.19 : 0.235;
  const handY = female ? 1.06 : 1.09;
  const handZ = female ? 0.82 : 0.90;
  // Tie front rail tips solidly into the console upright (no floating rail ends)
  addBox(group, 0.54, 0.06, 0.06, pal.charcoal, 0, railEndY, railEndZ);
  addBox(group, 0.10, 0.06, consoleZ - railEndZ + 0.06, pal.charcoal, 0, railEndY, (railEndZ + consoleZ) / 2);
  addBox(group, 0.10, elbowY + 0.04, 0.10, pal.charcoal, 0, (elbowY + 0.04) / 2, consoleZ);
  addBox(group, 0.58, 0.06, 0.10, pal.charcoal, 0, elbowY - 0.04, consoleZ - 0.04);
  for (const side of [-1, 1]) {
    // Arm bracket from console back under elbow pad
    addBox(group, 0.05, 0.05, consoleZ - padZ + 0.08, pal.charcoal, side * armX, elbowY - 0.04, (consoleZ + padZ) / 2);
    const pad = addBox(group, 0.11, 0.05, 0.34, pal.pad, side * armX, elbowY, padZ);
    pad.rotation.x = 0.60;
    addCyl(group, 0.016, 0.16, pal.chrome, side * handX, handY, handZ, Math.PI / 2, 0, 14);
  }

  // Sliding knee carriage with side plate-loading horns & small plates
  const carriage = new THREE.Group();
  addBox(carriage, 0.48, 0.055, 0.34, pal.pad, 0, 0.028, 0);
  addBox(carriage, 0.46, 0.04, 0.24, pal.charcoal, 0, -0.02, 0);
  for (const side of [-1, 1]) {
    addCyl(carriage, 0.014, 0.16, pal.chrome, side * 0.30, -0.01, 0, 0, Math.PI / 2, 12);
    addPlate(carriage, 0.095, 0.028, pal.plate, pal.chrome, side * 0.34, -0.01, 0, 'x');
  }
  group.add(carriage);

  const shinVerts = boneVertices(skin, ['shinL', 'shinR']);

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    transformJoints(curSkin, null, origin, rotQuat, liftOffset);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    const b = boneBounds(curSkin, shinVerts);
    const t = b
      ? Math.max(0.02, Math.min(0.98, ((b[4] + b[5]) / 2 - railStartZ) / (railEndZ - railStartZ)))
      : 0.35;
    railCurve.getPoint(t, _va);
    railCurve.getTangent(t, _vb);
    carriage.position.copy(_va);
    carriage.rotation.x = Math.max(-0.42, Math.min(0.25, -Math.atan2(_vb.y, Math.max(0.15, _vb.z))));
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.88, 0.35],
      from: [2.25, 0.65, 0.95],
      height: 2.25,
      width: 2.15,
    },
  };
}

// ---- 9. Hoist Rotating Crunch & Hoist Oblique Crunch ----
function buildHoistCrunch(skin, sex = 'male', mode = 'rotating') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const pivot = new THREE.Vector3(0, 0.58, 0.04);
  const legNames = ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR'];
  const legIdx = legNames.map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);

  // Hoist curved floor base + rear selectorized weight stack
  addBox(group, 0.72, 0.045, 1.32, pal.dark, 0, 0.022, -0.14);
  const stack = addWeightStack(group, pal, {
    x: 0,
    z: -0.78,
    height: 1.48,
    baseY: 0.26,
    movingBaseY: 0.50,
    maxRise: 0.36,
    width: 0.24,
    depth: 0.13,
  });

  // Backrest upright + pad angled behind the reclined torso so the spine never clips through
  const backPivot = new THREE.Group();
  backPivot.position.set(0, 0.48, -0.58);
  backPivot.rotation.x = -0.42;
  addBox(backPivot, 0.08, 0.56, 0.08, pal.charcoal, 0, 0.28, -0.06);
  addBox(backPivot, 0.36, 0.50, 0.07, pal.pad, 0, 0.29, 0.02);
  group.add(backPivot);

  // Swiveling lower carriage (seat pad + shin roller pad rotating around Y by yaw)
  const swivel = new THREE.Group();
  swivel.position.set(0, 0.44, 0.04);
  addBox(swivel, 0.08, 0.42, 0.08, pal.charcoal, 0, -0.21, 0);
  addBox(swivel, 0.40, 0.065, 0.36, pal.pad, 0, 0.01, 0.04);
  addBox(swivel, 0.06, 0.32, 0.06, pal.frame, 0, -0.10, 0.40);
  addCyl(swivel, 0.055, 0.44, pal.pad, 0, -0.06, 0.52, 0, Math.PI / 2, 18);
  group.add(swivel);

  // Fixed-length rigid crunch handle arms pivoted at exact Kasa YZ arc centers (<= 1 mm error).
  const pivX = 0.25;
  const pivY = 0.640;
  const pivZ = female ? -0.297 : -0.306;
  const armL = 0.461;
  const strutLen = pivZ - (-0.78);
  addBox(group, 0.56, 0.06, 0.06, pal.frame, 0, pivY, -0.78);
  const arms = [-1, 1].map((side) => {
    addBox(group, 0.05, 0.05, strutLen, pal.frame, side * pivX, pivY, (-0.78 + pivZ) / 2);
    addCyl(group, 0.032, 0.07, pal.dark, side * pivX, pivY, pivZ, 0, Math.PI / 2, 16);
    const armPivot = new THREE.Group();
    armPivot.name = side < 0 ? 'armPivotL' : 'armPivotR';
    armPivot.position.set(side * pivX, pivY, pivZ);
    const beam = addBox(armPivot, 0.042, armL, 0.042, pal.charcoal, 0, armL / 2, 0);
    beam.name = side < 0 ? 'crunchBeamL' : 'crunchBeamR';
    const grip = addCyl(armPivot, 0.016, 0.14, pal.chrome, -side * 0.066, armL, 0, 0, Math.PI / 2, 14);
    grip.name = side < 0 ? 'crunchGripL' : 'crunchGripR';
    group.add(armPivot);
    return { side, armPivot };
  });

  const joints = gripJoints(skin);
  const handPos = new THREE.Vector3();
  let curYaw = mode === 'oblique' ? 0.46 : 0;

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    curYaw = mode === 'oblique'
      ? 0.46
      : 0.46 * Math.sin((2 * Math.PI * frame) / Math.max(1, curSkin.frames || 1));
    _qTmp.setFromAxisAngle(_yAxis, curYaw);
    transformJoints(curSkin, legIdx, pivot, _qTmp);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    swivel.rotation.y = curYaw;
    let sumY = 0;
    let cnt = 0;
    arms.forEach((arm, idx) => {
      if (joints[idx] < 0) return;
      curSkin.hold(joints[idx], handPos, _qTmp);
      sumY += handPos.y;
      cnt++;
      arm.armPivot.rotation.x = Math.atan2(handPos.z - pivZ, handPos.y - pivY);
    });
    if (cnt > 0) {
      const avgY = sumY / cnt;
      // Crunch up/forward (avgY: ~0.79 -> ~1.09) lifts weight stack.
      stack.setLevel(Math.max(0, Math.min(1, (avgY - 0.78) / 0.32)));
    }
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 0.72, 0.05],
      from: [1.95, 0.65, 1.75],
      height: 1.85,
      width: 1.85,
    },
  };
}

// ---- 10. Scissor Kicks (flat back, alternating crossover flutter) ----
function buildScissorKicks(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  addFloorMat(group, pal, 0.75, 1.98, 0.015, 0.16);

  const leftLeg = ['thighL', 'shinL', 'footL'].map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);
  const rightLeg = ['thighR', 'shinR', 'footR'].map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);
  let hipL = new THREE.Vector3(-0.075, female ? 0.13 : 0.18, 0.15);
  let hipR = new THREE.Vector3(0.075, female ? 0.13 : 0.18, 0.15);
  let pivotsReady = false;

  const pose = (curSkin, frame) => {
    curSkin.pose(0, { good: 1 }, true);
    if (!pivotsReady && curSkin.spans?.length) {
      curSkin.bend();
      hipL = findJointPivot(curSkin, 'pelvis', 'thighL', hipL);
      hipR = findJointPivot(curSkin, 'pelvis', 'thighR', hipR);
      pivotsReady = true;
    }
    const phase = (2 * Math.PI * frame) / Math.max(1, curSkin.frames || 1);
    const pitchL = -0.25 - 0.15 * Math.cos(phase);
    const pitchR = -0.25 + 0.15 * Math.cos(phase);
    const yawCross = 0.04 + 0.10 * Math.cos(2 * phase);

    _qTmp.setFromAxisAngle(_yAxis, yawCross);
    _qTmp2.setFromAxisAngle(_xAxis, pitchL);
    _qTmp.multiply(_qTmp2);
    transformJoints(curSkin, leftLeg, hipL, _qTmp);

    _qTmp.setFromAxisAngle(_yAxis, -yawCross);
    _qTmp2.setFromAxisAngle(_xAxis, pitchR);
    _qTmp.multiply(_qTmp2);
    transformJoints(curSkin, rightLeg, hipR, _qTmp);

    curSkin.bend();
    curSkin.shade();
  };

  return {
    group,
    pose,
    update: () => {},
    camera: {
      center: [0, 0.28, 0.15],
      from: [1.55, 0.85, 1.65],
      height: 1.15,
      width: 2.05,
    },
  };
}

// ---- 11. Toe Touches (straight legs vertical, crunching hands toward toes) ----
function buildToeTouches(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  addFloorMat(group, pal, 0.75, 1.98, 0.015, 0.15);

  const legIdx = ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']
    .map((n) => jointIndex(skin, n, -1))
    .filter((i) => i >= 0);
  const armNames = [
    'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
    'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
  ];
  const armIdx = armNames.map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);
  const upperIdx = ['chest', 'head', ...armNames]
    .map((n) => jointIndex(skin, n, -1))
    .filter((i) => i >= 0);

  const hipMid = new THREE.Vector3(0, female ? 0.13 : 0.16, 0.15);
  let waist = new THREE.Vector3(0, female ? 0.13 : 0.16, 0.02);
  const shMid = new THREE.Vector3(0, female ? 0.14 : 0.17, -0.32);
  const matLift = new THREE.Vector3(0, 0.022, 0);
  const identityQ = new THREE.Quaternion();
  const origin = new THREE.Vector3(0, 0, 0);
  let pivotsReady = false;

  const pose = (curSkin, frame) => {
    curSkin.pose(0, { good: 1 }, true);
    if (!pivotsReady && curSkin.spans?.length) {
      curSkin.bend();
      const hipL = findJointPivot(curSkin, 'pelvis', 'thighL', hipMid);
      const hipR = findJointPivot(curSkin, 'pelvis', 'thighR', hipMid);
      hipMid.lerpVectors(hipL, hipR, 0.5);
      waist = findJointPivot(curSkin, 'pelvis', 'chest', waist);
      const shL = findJointPivot(curSkin, 'chest', 'upperL', shMid);
      const shR = findJointPivot(curSkin, 'chest', 'upperR', shMid);
      shMid.lerpVectors(shL, shR, 0.5);
      pivotsReady = true;
    }

    const s = 0.5 - 0.5 * Math.cos((2 * Math.PI * frame) / Math.max(1, curSkin.frames || 1));
    // 1. Lock legs straight up (~87 deg) around the real hip pivot (zero hip detachment).
    _qTmp.setFromAxisAngle(_xAxis, -1.52);
    transformJoints(curSkin, legIdx, hipMid, _qTmp);

    // 2. Raise arms from behind-head rest straight up toward ceiling/toes without clipping shins.
    _qTmp.setFromAxisAngle(_xAxis, 1.62 - 0.36 * s);
    transformJoints(curSkin, armIdx, shMid, _qTmp);

    // 3. Smoothly crunch shoulders, head, and arms up toward toes from flat on the mat.
    _qTmp.setFromAxisAngle(_xAxis, 0.84 * s);
    transformJoints(curSkin, upperIdx, waist, _qTmp);

    // 4. Seat body cleanly on top of the 1.5 cm floor mat.
    transformJoints(curSkin, null, origin, identityQ, matLift);

    curSkin.bend();
    curSkin.shade();
  };

  return {
    group,
    pose,
    update: () => {},
    camera: {
      center: [0, 0.54, 0.08],
      from: [1.95, 0.72, 1.15],
      height: 1.55,
      width: 1.95,
    },
  };
}

// ---- 12. Knee Tucks (seated V-sit pulling knees in & extending legs) ----
function buildKneeTucks(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  addFloorMat(group, pal, 0.75, 1.95, 0.015, 0.15);

  const legIdx = ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']
    .map((n) => jointIndex(skin, n, -1))
    .filter((i) => i >= 0);
  const shinFootL = ['shinL', 'footL'].map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);
  const shinFootR = ['shinR', 'footR'].map((n) => jointIndex(skin, n, -1)).filter((i) => i >= 0);
  let hipMid = new THREE.Vector3(0, female ? 0.09 : 0.11, -0.04);
  let kneeL = new THREE.Vector3(-0.08, 0.34, 0.24);
  let kneeR = new THREE.Vector3(0.08, 0.34, 0.24);
  let pivotsReady = false;

  const pose = (curSkin, frame) => {
    const fCenter = Math.floor(Math.max(0, curSkin.frames - 1) * 0.25);
    curSkin.pose(fCenter, { good: 1 }, true);
    if (!pivotsReady && curSkin.spans?.length) {
      curSkin.bend();
      const hipL = findJointPivot(curSkin, 'pelvis', 'thighL', hipMid);
      const hipR = findJointPivot(curSkin, 'pelvis', 'thighR', hipMid);
      hipMid.lerpVectors(hipL, hipR, 0.5);
      kneeL = findJointPivot(curSkin, 'thighL', 'shinL', kneeL);
      kneeR = findJointPivot(curSkin, 'thighR', 'shinR', kneeR);
      pivotsReady = true;
    }
    const tuck = 0.5 - 0.5 * Math.cos((2 * Math.PI * frame) / Math.max(1, curSkin.frames));
    const hipPitch = -0.42 * tuck + 0.22 * (1 - tuck);
    const kneePitch = 0.58 * tuck - 0.34 * (1 - tuck);

    _qTmp.setFromAxisAngle(_xAxis, hipPitch);
    transformJoints(curSkin, legIdx, hipMid, _qTmp);

    _va.copy(kneeL).sub(hipMid).applyQuaternion(_qTmp).add(hipMid);
    _vb.copy(kneeR).sub(hipMid).applyQuaternion(_qTmp).add(hipMid);
    _qTmp2.setFromAxisAngle(_xAxis, kneePitch);
    transformJoints(curSkin, shinFootL, _va, _qTmp2);
    transformJoints(curSkin, shinFootR, _vb, _qTmp2);

    curSkin.bend();
    curSkin.shade();
  };

  return {
    group,
    pose,
    update: () => {},
    camera: {
      center: [0, 0.42, 0.15],
      from: [1.95, 0.65, 1.05],
      height: 1.25,
      width: 1.85,
    },
  };
}

// ---- 13. Rainbows (seated V-sit arcing legs side to side) ----
function buildRainbows(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  addFloorMat(group, pal, 0.95, 1.95, 0.015, 0.18);

  const legIdx = ['thighL', 'shinL', 'footL', 'thighR', 'shinR', 'footR']
    .map((n) => jointIndex(skin, n, -1))
    .filter((i) => i >= 0);
  let hipMid = new THREE.Vector3(0, female ? 0.09 : 0.11, -0.04);
  let pivotsReady = false;

  const pose = (curSkin, frame) => {
    const fCenter = Math.floor(Math.max(0, curSkin.frames - 1) * 0.25);
    curSkin.pose(fCenter, { good: 1 }, true);
    if (!pivotsReady && curSkin.spans?.length) {
      curSkin.bend();
      const hipL = findJointPivot(curSkin, 'pelvis', 'thighL', hipMid);
      const hipR = findJointPivot(curSkin, 'pelvis', 'thighR', hipMid);
      hipMid.lerpVectors(hipL, hipR, 0.5);
      pivotsReady = true;
    }
    const phase = (2 * Math.PI * frame) / Math.max(1, curSkin.frames || 1);
    const yaw = 0.52 * Math.sin(phase);
    const pitch = -0.22 * Math.cos(phase) * Math.cos(phase);

    _qTmp.setFromAxisAngle(_yAxis, yaw);
    _qTmp2.setFromAxisAngle(_xAxis, pitch);
    _qTmp.multiply(_qTmp2);
    transformJoints(curSkin, legIdx, hipMid, _qTmp);
    curSkin.bend();
    curSkin.shade();
  };

  return {
    group,
    pose,
    update: () => {},
    camera: {
      center: [0, 0.42, 0.18],
      from: [1.35, 0.95, 1.75],
      height: 1.25,
      width: 1.85,
    },
  };
}

// ---- 14. Standing Machine Shoulder Press (Body Builder Standing Press) ----
function buildStandingMachineShoulderPress(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();
  const targetX = female ? 0.25 : 0.30;
  const targetZ = -0.015;
  const colX = targetX + 0.14;
  const colZ = -0.34;
  const colH = 2.28;
  const boomLen = targetZ - colZ;

  // Floor base H-frame, twin dark outer uprights, chrome vertical linear guide columns, top crossbeam
  addBox(group, (colX + 0.14) * 2, 0.045, 0.56, pal.dark, 0, 0.022, colZ - 0.06);
  for (const side of [-1, 1]) {
    addBox(group, 0.08, colH, 0.08, pal.charcoal, side * (colX + 0.06), colH / 2, colZ);
    addCyl(group, 0.020, colH - 0.06, pal.chrome, side * colX, colH / 2, colZ, 0, 0, 14);
  }
  addBox(group, (colX + 0.10) * 2, 0.08, 0.10, pal.frame, 0, colH, colZ);

  // Vertically sliding rigid carriage: crossbeam + guide bushings + outer plate horns + fixed handle booms
  const carriage = new THREE.Group();
  carriage.name = 'pressCarriage';
  addBox(carriage, colX * 2 + 0.14, 0.075, 0.08, pal.frame, 0, 0, colZ);
  for (const side of [-1, 1]) {
    addBox(carriage, 0.065, 0.16, 0.095, pal.dark, side * colX, 0, colZ);
    // Outer chrome plate-loading horn & bumper plate
    addCyl(carriage, 0.02, 0.24, pal.chrome, side * (colX + 0.16), 0, colZ, 0, Math.PI / 2, 14);
    addPlate(carriage, 0.155, 0.036, pal.plate, pal.chrome, side * (colX + 0.22), 0, colZ, 'x');
    // Rigid fixed-length forward handle boom + horizontal chrome grip
    addBox(carriage, 0.048, 0.048, boomLen, pal.charcoal, side * targetX, 0, (colZ + targetZ) / 2);
    const grip = addCyl(carriage, 0.017, 0.16, pal.chrome, side * targetX, 0, targetZ, 0, Math.PI / 2, 14);
    grip.name = side < 0 ? 'pressGripL' : 'pressGripR';
  }
  group.add(carriage);

  const lockXZ = createArmPlaneLock(skin, {
    targetX,
    targetZ,
    fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 1.35 : 1.44, -0.06),
    fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 1.35 : 1.44, -0.06),
  });
  const joints = gripJoints(skin);
  const handPos = new THREE.Vector3();

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    lockXZ(curSkin);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    let sumY = 0;
    let cnt = 0;
    for (const j of joints) {
      if (j < 0) continue;
      curSkin.hold(j, handPos, _qTmp);
      sumY += handPos.y;
      cnt++;
    }
    const avgY = cnt > 0 ? sumY / cnt : 1.55;
    carriage.position.y = Math.max(1.30, Math.min(2.20, avgY));
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [0, 1.22, -0.10],
      from: [1.80, 0.58, 2.30],
      height: 2.75,
      width: 2.10,
    },
  };
}

// ---- 15. Life Fitness Biceps Curl (Insignia upright seated selectorized curl) ----
function buildLifeFitnessBicepCurl(skin, sex = 'male') {
  const female = sex === 'female';
  const group = new THREE.Group();
  const pal = makePalette();

  // Fresh Life Fitness Signature/Insignia materials per build so ExercisePlayer.clear() disposes cleanly.
  const padSlate = new THREE.MeshStandardMaterial({ color: 0x596672, roughness: 0.72, metalness: 0.06 });
  const seamDark = new THREE.MeshStandardMaterial({ color: 0x363e47, roughness: 0.78, metalness: 0.05 });
  const silver = new THREE.MeshStandardMaterial({ color: 0xaeb5bc, roughness: 0.34, metalness: 0.42 });
  const shroud = new THREE.MeshStandardMaterial({ color: 0x2d3136, roughness: 0.56, metalness: 0.16 });
  const yellow = new THREE.MeshStandardMaterial({ color: 0xf2b31a, roughness: 0.36, metalness: 0.12 });
  const handleCap = new THREE.MeshStandardMaterial({ color: 0xe6eaee, roughness: 0.42, metalness: 0.10 });
  const rubber = new THREE.MeshStandardMaterial({ color: 0x1b1e23, roughness: 0.85, metalness: 0.04 });
  const amber = new THREE.MeshStandardMaterial({ color: 0xd97724, roughness: 0.52, metalness: 0.12 });
  const bronze = new THREE.MeshStandardMaterial({ color: 0x9c8868, roughness: 0.38, metalness: 0.55 });

  // Measured from real TalktoFit seated-dumbbell-curl (96 frames, facing +Z).
  // Hands are locked onto a constant sagittal curl plane (targetGripX) so the
  // machine moves as a rigid 1-DOF hinge with zero lateral wobble.
  // Viewer left (-X) = seated user's right side (weight stack tower position in photo).
  const targetGripX = female ? 0.288 : 0.320;
  const pivX = female ? 0.375 : 0.405;
  const pivY = female ? 0.768 : 0.752;
  const pivZ = female ? -0.058 : -0.050;
  const armL = female ? 0.308 : 0.340;
  const towerX = female ? -0.76 : -0.79;
  const towerZ = -0.18;
  const towerW = 0.48;
  const towerD = 0.42;
  const towerH = female ? 1.44 : 1.48;

  // Floor base plates + connecting bridge beam to the weight stack tower
  addRoundedPad(group, 0.38, 0.032, 0.44, 0.08, shroud, 0, 0.016, 0.01, 0.008);
  addBox(group, Math.abs(towerX) - 0.16, 0.048, 0.12, silver, towerX / 2, 0.032, -0.22);
  addBox(group, 0.10, 0.048, 0.34, silver, 0, 0.032, -0.10);

  // Seat pedestal, twin numbered height drums & bright yellow height-adjustment lever
  const seatPost = addBox(group, 0.088, 0.42, 0.095, shroud, 0, 0.21, -0.03);
  seatPost.rotation.x = 0.14;
  for (const side of [-1, 1]) {
    addCyl(group, 0.044, 0.064, rubber, side * 0.062, 0.352, 0.145, 0, Math.PI / 2, 20);
    addCyl(group, 0.046, 0.010, pal.chrome, side * 0.062, 0.352, 0.145, 0, Math.PI / 2, 20);
  }
  const lever = addRoundedPad(group, 0.092, 0.024, 0.072, 0.014, yellow, 0, 0.392, 0.172, 0.006);
  lever.rotation.x = 0.28;

  // Contoured grey-blue saddle seat (front lip stops cleanly behind shins at Z ~ 0.23)
  const seatShape = new THREE.Shape();
  seatShape.moveTo(-0.14, -0.17);
  seatShape.quadraticCurveTo(0, -0.19, 0.14, -0.17);
  seatShape.quadraticCurveTo(0.20, -0.12, 0.19, -0.02);
  seatShape.quadraticCurveTo(0.18, 0.10, 0.09, 0.16);
  seatShape.quadraticCurveTo(0, 0.19, -0.09, 0.16);
  seatShape.quadraticCurveTo(-0.18, 0.10, -0.19, -0.02);
  seatShape.quadraticCurveTo(-0.20, -0.12, -0.14, -0.17);
  const seatGeo = new THREE.ExtrudeGeometry(seatShape, {
    depth: 0.046,
    bevelEnabled: true,
    bevelThickness: 0.018,
    bevelSize: 0.016,
    bevelSegments: 3,
    curveSegments: 10,
  });
  seatGeo.rotateX(Math.PI / 2);
  seatGeo.center();
  const seatPad = new THREE.Mesh(seatGeo, padSlate);
  seatPad.position.set(0, 0.405, 0.025);
  seatPad.rotation.x = -0.05;
  group.add(seatPad);
  addBox(group, 0.22, 0.024, 0.20, shroud, 0, 0.372, 0.015);

  // Rear vertical spine supporting backrest & headrest
  const spine = addBox(group, 0.072, 0.86, 0.076, silver, 0, 0.45, -0.255);
  spine.rotation.x = female ? -0.03 : -0.06;

  // Tapered grey-blue backrest (sits cleanly behind torso minZ across all 96 frames)
  const backGroup = new THREE.Group();
  backGroup.position.set(0, 0.55, female ? -0.164 : -0.168);
  backGroup.rotation.x = female ? -0.03 : -0.07;
  const backH = female ? 0.52 : 0.55;
  const backShape = new THREE.Shape();
  backShape.moveTo(-0.145, 0);
  backShape.lineTo(0.145, 0);
  backShape.quadraticCurveTo(0.175, 0.05, 0.168, 0.18);
  backShape.quadraticCurveTo(0.155, 0.34, 0.115, 0.41);
  backShape.lineTo(0.105, backH - 0.04);
  backShape.quadraticCurveTo(0.10, backH, 0.055, backH);
  backShape.lineTo(-0.055, backH);
  backShape.quadraticCurveTo(-0.10, backH, -0.105, backH - 0.04);
  backShape.lineTo(-0.115, 0.41);
  backShape.quadraticCurveTo(-0.155, 0.34, -0.168, 0.18);
  backShape.quadraticCurveTo(-0.175, 0.05, -0.145, 0);
  const backGeo = new THREE.ExtrudeGeometry(backShape, {
    depth: 0.042,
    bevelEnabled: true,
    bevelThickness: 0.014,
    bevelSize: 0.014,
    bevelSegments: 3,
    curveSegments: 10,
  });
  backGeo.computeBoundingBox();
  // Shift so front face sits at local z = -0.004 behind back surface.
  backGeo.translate(0, 0, -backGeo.boundingBox.max.z - 0.004);
  backGroup.add(new THREE.Mesh(backGeo, padSlate));
  addBox(backGroup, 0.20, backH - 0.08, 0.022, seamDark, 0, backH / 2, -0.080);
  group.add(backGroup);

  // Separate rectangular rounded-corner headrest cushion
  const headPadH = female ? 0.20 : 0.22;
  const headPadW = female ? 0.23 : 0.25;
  const headPadD = 0.066;
  const headPadY = female ? 1.205 : 1.24;
  const headFrontZ = female ? -0.146 : -0.156;
  addRoundedPad(group, headPadW, headPadH, headPadD, 0.04, padSlate, 0, headPadY, headFrontZ - headPadD / 2, 0.014);
  addBox(group, 0.052, 0.18, 0.036, silver, 0, headPadY - 0.12, headFrontZ - headPadD - 0.018);

  // Compact angled side elbow/triceps pads flanking the mid-backrest
  const elbowPadZ = female ? -0.172 : -0.208;
  const elbowPadY = female ? 0.785 : 0.775;
  const elbowPadX = female ? 0.242 : 0.268;
  for (const side of [-1, 1]) {
    const ep = new THREE.Group();
    ep.position.set(side * elbowPadX, elbowPadY, elbowPadZ);
    ep.rotation.y = side * -0.16;
    ep.rotation.x = -0.06;
    addRoundedPad(ep, 0.132, 0.165, 0.072, 0.035, padSlate, 0, 0, 0, 0.014);
    addBox(ep, 0.09, 0.11, 0.024, seamDark, 0, 0, -0.042);
    group.add(ep);
    // Mounting bracket from pad back to overhead yoke
    const bStart = new THREE.Vector3(side * elbowPadX, elbowPadY, elbowPadZ - 0.045);
    const bEnd = new THREE.Vector3(side * (elbowPadX + 0.06), pivY + 0.015, -0.265);
    const br = new THREE.Mesh(new THREE.CylinderGeometry(0.018, 0.018, 1, 12), silver);
    stretchMesh(br, bStart, bEnd);
    group.add(br);
  }

  // Curved brushed-silver overhead rear yoke/arch connecting left & right pivot housings
  // Pulled slightly inward at z=-0.23 so black counterweight discs clear the yoke across full curl arc.
  const yokeCurve = new THREE.CatmullRomCurve3([
    new THREE.Vector3(-pivX + 0.02, pivY, pivZ),
    new THREE.Vector3(-pivX + 0.08, pivY + 0.015, -0.23),
    new THREE.Vector3(-0.18, pivY + 0.035, -0.305),
    new THREE.Vector3(0.18, pivY + 0.035, -0.305),
    new THREE.Vector3(pivX - 0.08, pivY + 0.015, -0.23),
    new THREE.Vector3(pivX - 0.02, pivY, pivZ),
  ]);
  const yokeGeo = new THREE.TubeGeometry(yokeCurve, 32, 0.034, 14, false);
  group.add(new THREE.Mesh(yokeGeo, silver));
  // Short central cross-brace tying spine to yoke
  addBox(group, 0.10, 0.075, 0.085, silver, 0, pivY + 0.032, -0.285);
  // Structural bridge from yoke (-X) to inner edge of the weight stack tower
  const towerInnerX = towerX + towerW / 2;
  const bridge = new THREE.Mesh(new THREE.CylinderGeometry(0.028, 0.028, 1, 14), silver);
  stretchMesh(
    bridge,
    new THREE.Vector3(-pivX + 0.03, pivY + 0.015, -0.22),
    new THREE.Vector3(towerInnerX + 0.02, pivY + 0.02, towerZ),
  );
  group.add(bridge);
  // Hidden-profile cable running from tower cam to pivot cam
  const cableLink = new THREE.Mesh(new THREE.CylinderGeometry(0.0055, 0.0055, 1, 8), pal.cable);
  stretchMesh(
    cableLink,
    new THREE.Vector3(-pivX + 0.01, pivY + 0.04, -0.10),
    new THREE.Vector3(towerInnerX + 0.01, pivY + 0.06, towerZ + 0.04),
  );
  group.add(cableLink);

  // Dark-charcoal shrouded selectorized weight stack tower on viewer's left (-X)
  const tower = new THREE.Group();
  tower.name = 'weightStackTower';
  tower.position.set(towerX, 0, towerZ);

  // Base plinth & curved overhanging dark top cap
  addRoundedPad(tower, towerW + 0.03, 0.06, towerD + 0.03, 0.06, rubber, 0, 0.03, 0, 0.010);
  addRoundedPad(tower, towerW + 0.04, 0.078, towerD + 0.04, 0.08, shroud, 0, towerH + 0.02, 0, 0.016);

  // Outer brushed-silver arched side pillars framing the dark shroud
  for (const side of [-1, 1]) {
    addRoundedPad(tower, 0.056, towerH, towerD + 0.01, 0.03, silver, side * (towerW / 2 - 0.022), towerH / 2 + 0.01, 0, 0.010);
  }
  // Rear shroud wall + inner recessed backing behind the front slot
  addBox(tower, towerW - 0.06, towerH - 0.04, 0.04, shroud, 0, towerH / 2 + 0.01, -towerD / 2 + 0.03);
  addBox(tower, towerW - 0.08, towerH - 0.08, towerD - 0.14, rubber, 0, towerH / 2, -0.04);

  // Front matte charcoal shroud split around the center vertical recessed slot
  const slotW = 0.078;
  const frontPanelW = (towerW - 0.10 - slotW) / 2;
  const frontPanelZ = towerD / 2 - 0.018;
  for (const side of [-1, 1]) {
    addRoundedPad(
      tower,
      frontPanelW,
      towerH - 0.06,
      0.044,
      0.018,
      shroud,
      side * (slotW / 2 + frontPanelW / 2),
      towerH / 2 + 0.01,
      frontPanelZ,
      0.008,
    );
  }

  // Slot inner chrome guide rods (recessed behind resting plate faces) + bottom resting weight plates
  const slotZ = frontPanelZ - 0.048;
  for (const rx of [-0.022, 0.022]) {
    addCyl(tower, 0.007, towerH - 0.14, pal.chrome, rx, towerH / 2, slotZ - 0.022, 0, 0, 12);
  }
  addBox(tower, 0.068, 0.44, 0.068, pal.dark, 0, 0.28, slotZ);
  for (let py = 0.12; py <= 0.48; py += 0.055) {
    addBox(tower, 0.070, 0.006, 0.070, seamDark, 0, py, slotZ);
  }

  // Moving weight stack block + yellow increment dial + yellow selector pin
  const stackBaseY = 0.62;
  const stackMaxRise = 0.30;
  const stackBlock = new THREE.Group();
  stackBlock.name = 'weightStackBlock';
  stackBlock.position.set(0, stackBaseY, slotZ);
  addBox(stackBlock, 0.068, 0.22, 0.072, pal.charcoal, 0, -0.01, 0);
  for (const py of [-0.09, -0.045, 0, 0.045]) {
    addBox(stackBlock, 0.070, 0.006, 0.074, seamDark, 0, py, 0);
  }
  addBox(stackBlock, 0.070, 0.012, 0.076, pal.chrome, 0, 0.10, 0);
  // Signature yellow round increment dial & yellow selector pin protruding cleanly past the front shroud slot
  addCyl(stackBlock, 0.025, 0.026, yellow, 0, 0.058, 0.072, Math.PI / 2, 0, 18);
  addCyl(stackBlock, 0.007, 0.030, rubber, 0, 0.058, 0.075, Math.PI / 2, 0, 12);
  addBox(stackBlock, 0.020, 0.020, 0.028, rubber, 0, -0.024, 0.048);
  addCyl(stackBlock, 0.012, 0.048, yellow, 0, -0.024, 0.078, Math.PI / 2, 0, 14);
  tower.add(stackBlock);

  const belt = addBox(tower, 0.024, 1, 0.008, rubber, 0, towerH * 0.72, slotZ + 0.006);

  // Upper front placard area: LF center badge + left anatomy placard + right instruction card + lower warning sticker
  const placardY = towerH - 0.16;
  const badgeZ = frontPanelZ + 0.026;
  addCyl(tower, 0.036, 0.012, pal.chrome, 0, placardY + 0.03, badgeZ, Math.PI / 2, 0, 22);
  addCyl(tower, 0.030, 0.014, rubber, 0, placardY + 0.03, badgeZ + 0.001, Math.PI / 2, 0, 22);
  addBox(tower, 0.032, 0.008, 0.016, pal.chrome, 0, placardY + 0.03, badgeZ + 0.002);
  // Left BICEPS CURL placard with subtle amber biceps cue
  addBox(tower, 0.128, 0.175, 0.008, rubber, -(slotW / 2 + frontPanelW / 2), placardY, badgeZ);
  addBox(tower, 0.105, 0.012, 0.010, pal.chrome, -(slotW / 2 + frontPanelW / 2), placardY - 0.062, badgeZ + 0.002);
  addCyl(tower, 0.024, 0.010, amber, -(slotW / 2 + frontPanelW / 2) - 0.026, placardY + 0.015, badgeZ + 0.002, Math.PI / 2, 0, 14);
  addCyl(tower, 0.024, 0.010, amber, -(slotW / 2 + frontPanelW / 2) + 0.026, placardY + 0.015, badgeZ + 0.002, Math.PI / 2, 0, 14);
  addBox(tower, 0.044, 0.072, 0.010, pal.charcoal, -(slotW / 2 + frontPanelW / 2), placardY + 0.008, badgeZ + 0.002);
  // Right diagram card
  addBox(tower, 0.128, 0.175, 0.008, rubber, slotW / 2 + frontPanelW / 2, placardY, badgeZ);
  addBox(tower, 0.095, 0.012, 0.010, pal.chrome, slotW / 2 + frontPanelW / 2, placardY + 0.058, badgeZ + 0.002);
  addBox(tower, 0.085, 0.080, 0.010, pal.charcoal, slotW / 2 + frontPanelW / 2, placardY - 0.012, badgeZ + 0.002);
  // Subtle lower-left safety sticker bar on outer silver edge
  addBox(tower, 0.036, 0.090, 0.006, amber, -towerW / 2 + 0.022, 0.19, towerD / 2 + 0.012);
  group.add(tower);

  // Two independent swinging brushed-silver lever arms, black counterweight discs & pivoting grips
  const arms = [-1, 1].map((side) => {
    const px = side * pivX;
    // Stationary outer pivot bearing housing + inner black cam wheel
    addCyl(group, 0.052, 0.092, silver, px, pivY, pivZ, 0, Math.PI / 2, 22);
    addCyl(group, 0.030, 0.104, bronze, px, pivY, pivZ, 0, Math.PI / 2, 18);
    addCyl(group, 0.056, 0.018, rubber, px - side * 0.042, pivY, pivZ, 0, Math.PI / 2, 20);

    const armPivot = new THREE.Group();
    armPivot.name = side < 0 ? 'armPivotL' : 'armPivotR';
    armPivot.position.set(px, pivY, pivZ);

    // Black flat stalk + circular counterweight disc rising above the pivot (swings back naturally on curl)
    const stalk = addBox(armPivot, 0.018, 0.185, 0.042, rubber, 0, 0.092, 0.022);
    stalk.rotation.x = 0.22;
    addCyl(armPivot, 0.068, 0.022, rubber, 0, 0.192, 0.046, 0, Math.PI / 2, 24);
    addCyl(armPivot, 0.018, 0.026, pal.chrome, 0, 0.192, 0.046, 0, Math.PI / 2, 14);

    // Brushed-silver main swinging lever arm + lower bearing collar
    addCyl(armPivot, 0.022, armL, silver, 0, -armL / 2, 0, 0, 0, 16);
    addCyl(armPivot, 0.028, 0.056, silver, 0, -armL, 0, 0, Math.PI / 2, 16);
    addCyl(armPivot, 0.017, 0.064, bronze, 0, -armL, 0, 0, Math.PI / 2, 14);
    group.add(armPivot);

    // Heavy-gauge brushed-silver link tube connecting lower bearing hub to outer end of pivoting grip
    const linkTube = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 14), silver);
    linkTube.name = side < 0 ? 'linkTubeL' : 'linkTubeR';
    const linkJoint = new THREE.Mesh(new THREE.SphereGeometry(0.022, 12, 10), silver);
    group.add(linkTube, linkJoint);

    // Pivoting horizontal black rubber grip with signature white inner end cap
    const gripGroup = new THREE.Group();
    gripGroup.name = side < 0 ? 'gripHandleL' : 'gripHandleR';
    addCyl(gripGroup, 0.019, 0.104, rubber, 0, 0, 0, 0, Math.PI / 2, 16);
    // White/light-grey cap on inner end pointing toward center (x = 0)
    addCyl(gripGroup, 0.020, 0.016, handleCap, -side * 0.057, 0, 0, 0, Math.PI / 2, 16);
    // Outer chrome collar connecting to the curved silver link tube
    addCyl(gripGroup, 0.017, 0.020, pal.chrome, side * 0.056, 0, 0, 0, Math.PI / 2, 14);
    group.add(gripGroup);

    return { side, px, armPivot, linkTube, linkJoint, gripGroup };
  });

  const joints = gripJoints(skin);
  const lockX = createArmPlaneLock(skin, {
    targetX: targetGripX,
    fallbackShL: new THREE.Vector3(female ? -0.135 : -0.182, female ? 0.984 : 0.976, female ? -0.082 : -0.090),
    fallbackShR: new THREE.Vector3(female ? 0.135 : 0.182, female ? 0.984 : 0.976, female ? -0.082 : -0.090),
  });
  const handPos = new THREE.Vector3();
  const outerEnd = new THREE.Vector3();
  const hubPos = new THREE.Vector3();
  const minGripY = female ? 0.455 : 0.420;
  const maxGripY = female ? 0.966 : 0.995;

  const setStackLevel = (norm) => {
    const n = Math.max(0, Math.min(1, norm));
    const y = stackBaseY + n * stackMaxRise;
    stackBlock.position.y = y;
    const top = towerH - 0.05;
    const bot = y + 0.09;
    const len = Math.max(0.04, top - bot);
    belt.scale.y = len;
    belt.position.y = (top + bot) / 2;
  };
  setStackLevel(0);

  const pose = (curSkin, frame, weights) => {
    curSkin.pose(frame, weights, true);
    lockX(curSkin);
    curSkin.bend();
    curSkin.shade();
  };

  const update = (curSkin) => {
    let sumY = 0;
    let cnt = 0;
    arms.forEach((arm, idx) => {
      if (joints[idx] < 0) return;
      curSkin.hold(joints[idx], handPos, _qTmp);
      sumY += handPos.y;
      cnt++;
      const ang = Math.atan2(handPos.z - pivZ, pivY - handPos.y);
      arm.armPivot.rotation.x = -ang;
      hubPos.set(arm.px, pivY - armL * Math.cos(ang), pivZ + armL * Math.sin(ang));
      arm.gripGroup.position.copy(handPos);
      // Outer end of grip connects smoothly back to the swinging silver hub
      outerEnd.set(handPos.x + arm.side * 0.058, handPos.y, handPos.z);
      arm.linkJoint.position.copy(outerEnd);
      stretchMesh(arm.linkTube, hubPos, outerEnd);
    });
    if (cnt > 0) {
      const avgY = sumY / cnt;
      setStackLevel((avgY - minGripY) / Math.max(0.05, maxGripY - minGripY));
    }
  };

  return {
    group,
    pose,
    update,
    camera: {
      center: [-0.17, 0.78, 0.04],
      from: [0.44, 0.44, 2.38],
      height: 1.95,
      width: 2.25,
    },
  };
}

// ---- 16. Badminton Footwork (green court lines + racket) ----
function buildBadmintonFootwork(skin) {
  const group = new THREE.Group();
  const pal = makePalette();

  // Green court surface + white center & service T-lines
  addBox(group, 2.4, 0.012, 1.8, pal.court, 0, 0.006, 0);
  addBox(group, 0.035, 0.014, 1.72, pal.line, 0, 0.007, 0);
  addBox(group, 2.32, 0.014, 0.035, pal.line, 0, 0.007, 0.58);
  addBox(group, 2.32, 0.014, 0.035, pal.line, 0, 0.007, -0.58);

  // Lightweight 3D badminton racket attached to gripR
  const racket = new THREE.Group();
  racket.scale.setScalar(1.18);
  addCyl(racket, 0.014, 0.14, pal.dark, 0, 0.04, 0, 0, 0, 12); // grip handle
  addCyl(racket, 0.0045, 0.24, pal.accent, 0, 0.22, 0, 0, 0, 10); // carbon shaft
  const head = new THREE.Group();
  head.position.set(0, 0.44, 0);
  const frame = new THREE.Mesh(new THREE.TorusGeometry(0.105, 0.008, 10, 28), pal.frame);
  frame.scale.set(0.86, 1.12, 1);
  const strings = new THREE.Mesh(new THREE.CircleGeometry(0.102, 24), pal.strings);
  strings.scale.set(0.86, 1.12, 1);
  head.add(frame, strings);
  racket.add(head);
  group.add(racket);

  const gripR = gripJoints(skin)[1];
  const handPos = new THREE.Vector3();
  const tilt = new THREE.Quaternion().setFromAxisAngle(_xAxis, 0.65);

  const update = (curSkin) => {
    if (gripR < 0) return;
    curSkin.hold(gripR, handPos, _qTmp);
    racket.position.copy(handPos);
    racket.quaternion.copy(_qTmp).multiply(tilt);
  };

  return {
    group,
    update,
    camera: {
      center: [0, 0.92, -0.05],
      from: [0.35, 0.85, 2.75],
      height: 2.35,
      width: 2.35,
    },
  };
}

export const CUSTOM_EXERCISES = {
  'arsenal-standing-lateral-raise': {
    id: 'arsenal-standing-lateral-raise',
    name: 'Arsenal Standing Lateral Raise',
    baseId: 'dumbbell-lateral-raise',
    skipProp: true,
    muscles: [
      { name: 'Side Delts', share: 1.0 },
      { name: 'Front Delts', share: 0.4 },
      { name: 'Traps', share: 0.4 },
    ],
    mistakes: [
      { id: 'swing', label: 'Body swings to help', region: 'back' },
      { id: 'high', label: 'Arms go too high', region: 'shoulders' },
      { id: 'bent', label: 'Elbows bend too much', region: 'elbows' },
    ],
    frames: 96,
    fps: 30,
    buildRig: buildArsenalLateralRaise,
  },
  'dual-low-pulley-curl': {
    id: 'dual-low-pulley-curl',
    name: 'Dual Low Pulley Curl',
    baseId: 'dumbbell-curl',
    skipProp: true,
    buildRig: buildDualLowPulleyCurl,
  },
  'assisted-dip-machine': {
    id: 'assisted-dip-machine',
    name: 'Assisted Dip Machine',
    baseId: 'parallel-bar-dips',
    skipStationary: true,
    skipShadows: true,
    buildRig: buildAssistedDipMachine,
  },
  'weighted-decline-crunch': {
    id: 'weighted-decline-crunch',
    name: 'Weighted Decline Crunch',
    baseId: 'dumbbell-decline-crunch-behind-head',
    skipProp: true,
    buildRig: buildWeightedDeclineCrunch,
  },
  'ab-wheel-rollout': {
    id: 'ab-wheel-rollout',
    name: 'Ab Wheel Rollout',
    baseId: 'suspension-kneeling-rollout',
    skipStationary: true,
    skipParts: true,
    skipShadows: true,
    buildRig: buildAbWheelRollout,
  },
  'arsenal-laying-pec-fly': {
    id: 'arsenal-laying-pec-fly',
    name: 'Arsenal Laying Pec Fly',
    baseId: 'dumbbell-chest-fly',
    skipProp: true,
    buildRig: buildArsenalLayingPecFly,
  },
  'arsenal-inverted-leg-press': {
    id: 'arsenal-inverted-leg-press',
    name: 'Arsenal Inverted Leg Press',
    baseId: 'machine-leg-press',
    skipPieces: true,
    skipStationary: true,
    skipShadows: true,
    buildRig: buildArsenalInvertedLegPress,
  },
  'ab-coaster': {
    id: 'ab-coaster',
    name: 'Ab Coaster',
    baseId: 'captains-chair-knee-raise',
    skipStationary: true,
    skipShadows: true,
    buildRig: buildAbCoaster,
  },
  'hoist-rotating-crunch': {
    id: 'hoist-rotating-crunch',
    name: 'Hoist Rotating Crunch',
    baseId: 'machine-crunch',
    skipPieces: true,
    skipStationary: true,
    skipParts: true,
    skipShadows: true,
    mistakes: [],
    buildRig: (skin, sex) => buildHoistCrunch(skin, sex, 'rotating'),
  },
  'hoist-oblique-crunch': {
    id: 'hoist-oblique-crunch',
    name: 'Hoist Oblique Crunch',
    baseId: 'machine-crunch',
    skipPieces: true,
    skipStationary: true,
    skipParts: true,
    skipShadows: true,
    mistakes: [],
    buildRig: (skin, sex) => buildHoistCrunch(skin, sex, 'oblique'),
  },
  'scissor-kicks': {
    id: 'scissor-kicks',
    name: 'Scissor Kicks',
    baseId: 'lying-straight-leg-raise',
    skipStationary: true,
    mistakes: [],
    buildRig: buildScissorKicks,
  },
  'toe-touches': {
    id: 'toe-touches',
    name: 'Toe Touches',
    baseId: 'v-up',
    skipStationary: true,
    mistakes: [],
    buildRig: buildToeTouches,
  },
  'knee-tucks': {
    id: 'knee-tucks',
    name: 'Knee Tucks',
    baseId: 'bodyweight-russian-twist',
    skipStationary: true,
    mistakes: [],
    buildRig: buildKneeTucks,
  },
  rainbows: {
    id: 'rainbows',
    name: 'Rainbows',
    baseId: 'bodyweight-russian-twist',
    skipStationary: true,
    mistakes: [],
    buildRig: buildRainbows,
  },
  'standing-machine-shoulder-press': {
    id: 'standing-machine-shoulder-press',
    name: 'Body Builder Standing Press',
    baseId: 'standing-dumbbell-overhead-press',
    skipProp: true,
    buildRig: buildStandingMachineShoulderPress,
  },
  'life-fitness-bicep-curl': {
    id: 'life-fitness-bicep-curl',
    name: 'Life Fitness Bicep Curl',
    baseId: 'seated-dumbbell-curl',
    skipProp: true,
    skipPieces: true,
    skipShadows: true,
    buildRig: buildLifeFitnessBicepCurl,
  },
  'badminton-footwork': {
    id: 'badminton-footwork',
    name: 'Badminton Footwork Drill',
    baseId: 'bodyweight-alternating-lateral-lunge',
    buildRig: buildBadmintonFootwork,
  },
};

// Pose-only stabilizers for upstream TalktoFit clips with lateral wobble or
// flapping arms. Preserves upstream camera, equipment, muscles, and mistakes.
function makePlaneStabilizer(cfgForSex) {
  return (skin, sex = 'male') => {
    const lock = createArmPlaneLock(skin, cfgForSex(sex === 'female'));
    return {
      pose(curSkin, frame, weights) {
        curSkin.pose(frame, weights, true);
        lock(curSkin);
        curSkin.bend();
        curSkin.shade();
      },
      update: () => {},
    };
  };
}

export const POSE_STABILIZERS = {
  'kneeling-cable-crunch': (skin) => {
    const lockArms = createChestLockedArms(skin);
    const [gL, gR] = gripJoints(skin);
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    const dir = new THREE.Vector3();
    const qTmp = new THREE.Quaternion();
    const updateRopeSide = (ends, ropeOff, tailOff, stopOff, jx, jy, jz, gp) => {
      ends[ropeOff] = jx; ends[ropeOff + 1] = jy; ends[ropeOff + 2] = jz;
      ends[ropeOff + 3] = gp.x; ends[ropeOff + 4] = gp.y; ends[ropeOff + 5] = gp.z;
      dir.set(gp.x - jx, gp.y - jy, gp.z - jz);
      if (dir.lengthSq() > 1e-6) dir.normalize();
      else dir.set(0, -1, 0);
      const sx = gp.x + 0.065 * dir.x;
      const sy = gp.y + 0.065 * dir.y;
      const sz = gp.z + 0.065 * dir.z;
      ends[tailOff] = gp.x; ends[tailOff + 1] = gp.y; ends[tailOff + 2] = gp.z;
      ends[tailOff + 3] = sx; ends[tailOff + 4] = sy; ends[tailOff + 5] = sz;
      ends[stopOff] = sx; ends[stopOff + 1] = sy - 0.025; ends[stopOff + 2] = sz;
      ends[stopOff + 3] = sx; ends[stopOff + 4] = sy + 0.025; ends[stopOff + 5] = sz;
    };
    return {
      pose(curSkin, frame, weights) {
        lockArms(curSkin, frame, weights);
        if (gL >= 0 && gR >= 0 && curSkin.ends?.length >= 36) {
          curSkin.hold(gL, pL, qTmp);
          curSkin.hold(gR, pR, qTmp);
          const e = curSkin.ends;
          const jx = e[0]; const jy = e[1]; const jz = e[2];
          updateRopeSide(e, 0, 6, 12, jx, jy, jz, pL);
          updateRopeSide(e, 18, 24, 30, jx, jy, jz, pR);
        }
        curSkin.bend();
        curSkin.shade();
      },
      update: () => {},
    };
  },
  'band-shoulder-dislocates': (skin, sex = 'male') => {
    const female = sex === 'female';
    const lock = createArmPlaneLock(skin, {
      targetX: female ? 0.43 : 0.49,
      fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 1.35 : 1.44, 0),
      fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 1.35 : 1.44, 0),
    });
    const [gL, gR] = gripJoints(skin);
    const pL = new THREE.Vector3();
    const pR = new THREE.Vector3();
    const qTmp = new THREE.Quaternion();
    return {
      pose(curSkin, frame, weights) {
        curSkin.pose(frame, weights, true);
        lock(curSkin);
        if (gL >= 0 && gR >= 0 && curSkin.ends?.length >= 18) {
          curSkin.hold(gL, pL, qTmp);
          curSkin.hold(gR, pR, qTmp);
          const e = curSkin.ends;
          e[0] = pL.x; e[1] = pL.y; e[2] = pL.z;
          e[3] = pR.x; e[4] = pR.y; e[5] = pR.z;
          e[6] = pL.x - 0.045; e[7] = pL.y; e[8] = pL.z;
          e[9] = pL.x + 0.045; e[10] = pL.y; e[11] = pL.z;
          e[12] = pR.x - 0.045; e[13] = pR.y; e[14] = pR.z;
          e[15] = pR.x + 0.045; e[16] = pR.y; e[17] = pR.z;
        }
        curSkin.bend();
        curSkin.shade();
      },
      update: () => {},
    };
  },
  'dumbbell-curl': makePlaneStabilizer((female) => ({
    targetX: female ? 0.235 : 0.275,
    fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 1.32 : 1.40, -0.10),
    fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 1.32 : 1.40, -0.10),
  })),
  'dumbbell-hammer-curl': makePlaneStabilizer((female) => ({
    targetX: female ? 0.225 : 0.265,
    fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 1.32 : 1.40, -0.10),
    fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 1.32 : 1.40, -0.10),
  })),
  'dumbbell-incline-curl': makePlaneStabilizer((female) => ({
    targetX: female ? 0.240 : 0.280,
    fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 0.84 : 0.88, -0.24),
    fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 0.84 : 0.88, -0.24),
  })),
  'bayesian-curl': (skin, sex = 'male') => {
    const female = sex === 'female';
    const lock = createArmPlaneLock(skin, {
      sides: ['L'],
      targetX: female ? 0.225 : 0.255,
      fallbackShL: new THREE.Vector3(female ? -0.14 : -0.18, female ? 1.28 : 1.36, 0.44),
      fallbackShR: new THREE.Vector3(female ? 0.14 : 0.18, female ? 1.28 : 1.36, 0.44),
    });
    const gL = gripJoints(skin)[0];
    const origL = new THREE.Vector3();
    const newL = new THREE.Vector3();
    const qTmp = new THREE.Quaternion();
    return {
      pose(curSkin, frame, weights) {
        curSkin.pose(frame, weights, true);
        if (gL >= 0) curSkin.hold(gL, origL, qTmp);
        lock(curSkin);
        if (gL >= 0 && curSkin.ends?.length >= 24) {
          curSkin.hold(gL, newL, qTmp);
          const dx = newL.x - origL.x;
          const dy = newL.y - origL.y;
          const dz = newL.z - origL.z;
          const e = curSkin.ends;
          // Shift stirrup handle (p0, p1, p2) and moving end of cable (p3) by delta.
          for (const idx of [0, 3, 6, 9, 12, 15, 21]) {
            e[idx] += dx;
            e[idx + 1] += dy;
            e[idx + 2] += dz;
          }
        }
        curSkin.bend();
        curSkin.shade();
      },
      update: () => {},
    };
  },
};
