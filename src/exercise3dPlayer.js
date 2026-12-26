// ============================================================
// exercise3dPlayer.js - WebGL player for TalktoFit 3D Exercises
// Ported from https://github.com/cihataykas/talktofit-3d-exercises (v2.0.0)
//
// TalktoFit 3D Exercises: MIT License, Copyright (c) 2026 Mustafa Cihat Aykas
// Gym equipment meshes (gym-*): gym3d, MIT License, Copyright (c) 2026 devteamdrew
//
// Flat in src/ so tests/how-to.test.mjs can scan src/ without hitting folders.
// Pure ES module so Node unit tests can import readClip/fetch3d/paint* directly.
// Skin textures are fetched as Blobs and passed via object URLs so Vercel CSP
// (img-src 'self' data: blob:; connect-src 'self' https:;) stays strict.
// ============================================================
import * as THREE from 'three';
import { OrbitControls } from 'three/addons/controls/OrbitControls.js';

export const DATA_BASES = [
  'https://cihataykas.github.io/talktofit-3d-exercises',
  'https://cdn.jsdelivr.net/gh/cihataykas/talktofit-3d-exercises@v2.0.0/data',
];
export const CACHE_3D = 'recomp-os-3d-v1';

const FOV = 6;
const ACCENT = 0x34d0de; // matches --cyan in styles.css
const GOOD = 0x03d173;
const BAD = 0xff2417;
const STEEL = [0xd4dcde, 0xbac1c2];

const ease = (t) => t * t * (3 - 2 * t);
const still = () => typeof matchMedia === 'function' && matchMedia('(prefers-reduced-motion: reduce)').matches;
const isHtml = (response) => (response.headers.get('content-type') || '').includes('text/html');

// ---- caching + failover loader ----
export async function fetch3d(subpath, {
  signal,
  fetchFn = globalThis.fetch,
  cachesObj = globalThis.caches,
  bases = DATA_BASES,
} = {}) {
  const key = `${bases[0].replace(/\/$/, '')}/${subpath}`;
  let cache = null;
  if (cachesObj && typeof cachesObj.open === 'function') {
    try {
      cache = await cachesObj.open(CACHE_3D);
      const cached = await cache.match(key);
      if (cached && !isHtml(cached)) return cached.clone();
    } catch {
      cache = null;
    }
  }

  let lastError = null;
  for (const base of bases) {
    const url = `${base.replace(/\/$/, '')}/${subpath}`;
    try {
      const response = await fetchFn(url, { signal, mode: 'cors' });
      if (!response.ok) {
        lastError = new Error(`${response.status} for ${url}`);
        continue;
      }
      if (isHtml(response)) {
        lastError = new Error(`Unexpected HTML response for ${url}`);
        continue;
      }
      if (cache) {
        // Clone synchronously before the caller reads the body.
        const copy = response.clone();
        cache.put(key, copy).catch(() => {});
      }
      return response;
    } catch (error) {
      if (signal?.aborted || error?.name === 'AbortError') throw error;
      lastError = error;
    }
  }
  throw lastError || new Error(`Failed to fetch ${subpath}`);
}

let catalogPromise = null;

export function loadCatalog(opts) {
  const useMemo = !opts;
  if (useMemo && catalogPromise) return catalogPromise;
  const p = fetch3d('catalog.json', opts)
    .then((r) => r.json())
    .then((items) => {
      const map = new Map(items.map((item) => [item.id, item]));
      for (const [id, entry] of Object.entries(CUSTOM_EXERCISES)) map.set(id, entry);
      return map;
    });
  if (useMemo) {
    catalogPromise = p;
    p.catch(() => { if (catalogPromise === p) catalogPromise = null; });
  }
  return p;
}

// ---- custom 3D machines not in upstream TalktoFit ----
// Arsenal Strength M1 Selectorized Standing Lateral Raise (EOS asset #64):
// fixed-height center column behind the user, top crossbeam with double cam
// wheels, belt-driven shrouded weight stack, swinging angled lever arms with
// dark teardrop lower links, and forward-pointing knurled chrome handles.
export function buildArsenalLateralRaise(skin, sex = 'male') {
  const female = sex === 'female';
  const py = female ? 1.42 : 1.48;
  const px = female ? 0.19 : 0.22;
  const pz = -0.25;
  const baseY = female ? 0.80 : 0.82;

  const group = new THREE.Group();
  const frameMat = new THREE.MeshStandardMaterial({ color: 0x9aa3ad, roughness: 0.42, metalness: 0.35 });
  const darkMat = new THREE.MeshStandardMaterial({ color: 0x242a32, roughness: 0.68, metalness: 0.15 });
  const chromeMat = new THREE.MeshStandardMaterial({ color: 0xd8e0e6, roughness: 0.28, metalness: 0.6 });
  const pinMat = new THREE.MeshStandardMaterial({ color: 0x34d0de, roughness: 0.35, metalness: 0.2 });

  const addBox = (w, h, d, mat, x, y, z) => {
    const mesh = new THREE.Mesh(new THREE.BoxGeometry(w, h, d), mat);
    mesh.position.set(x, y, z);
    group.add(mesh);
    return mesh;
  };
  const addCyl = (r, h, mat, x, y, z, rx = 0, segs = 20) => {
    const mesh = new THREE.Mesh(new THREE.CylinderGeometry(r, r, h, segs), mat);
    mesh.position.set(x, y, z);
    if (rx) mesh.rotation.x = rx;
    group.add(mesh);
    return mesh;
  };

  // Floor base H-frame + bolted foot pads.
  addBox(0.56, 0.04, 0.12, darkMat, 0, 0.02, -0.36);
  addBox(0.56, 0.04, 0.12, darkMat, 0, 0.02, -0.66);
  addBox(0.14, 0.04, 0.42, darkMat, 0, 0.02, -0.51);
  // Central vertical square column.
  addBox(0.10, py + 0.04, 0.10, frameMat, 0, (py + 0.04) / 2, -0.36);
  // Top horizontal crossbeam + dark ARSENAL STRENGTH nameplate recess.
  addBox(0.60, 0.13, 0.11, frameMat, 0, py, -0.30);
  addBox(0.40, 0.075, 0.01, darkMat, 0, py, -0.244);
  // Rear strut connecting top beam to the weight stack housing.
  addBox(0.10, 0.09, 0.28, frameMat, 0, py, -0.46);
  // Side bearing caps on the crossbeam.
  for (const side of [-1, 1]) {
    addCyl(0.036, 0.15, darkMat, side * px, py, -0.31, Math.PI / 2, 20);
    // Angled support bracket under crossbeam edge.
    const gusset = addBox(0.03, 0.18, 0.06, frameMat, side * (px * 0.48), py - 0.11, -0.34);
    gusset.rotation.z = side * 0.52;
  }

  // Rear shrouded selectorized weight stack housing + chrome guide rods.
  addBox(0.04, py + 0.02, 0.26, darkMat, -0.17, (py + 0.02) / 2, -0.58);
  addBox(0.04, py + 0.02, 0.26, darkMat, 0.17, (py + 0.02) / 2, -0.58);
  addBox(0.38, 0.05, 0.28, darkMat, 0, py + 0.02, -0.58);
  addBox(0.24, 0.42, 0.13, darkMat, 0, 0.27, -0.58); // static lower plates
  addCyl(0.012, py - 0.08, chromeMat, -0.09, (py - 0.08) / 2 + 0.04, -0.58, 0, 12);
  addCyl(0.012, py - 0.08, chromeMat, 0.09, (py - 0.08) / 2 + 0.04, -0.58, 0, 12);

  // Moving selectorized weight block + cyan pin + flat vertical kevlar belt.
  const stackBaseY = 0.62;
  const stackBlock = addBox(0.22, 0.22, 0.12, frameMat, 0, stackBaseY, -0.58);
  const stackPin = addCyl(0.012, 0.09, pinMat, 0.145, stackBaseY + 0.02, -0.58, 0, 12);
  stackPin.rotation.z = Math.PI / 2;
  const belt = addBox(0.036, 1, 0.012, darkMat, 0, 1.0, -0.49);

  // Articulated left (-1) and right (+1) cam, pendulum arm, teardrop link, and chrome handle.
  const arms = [-1, 1].map((side) => {
    const cam = new THREE.Group();
    cam.position.set(side * px, py, -0.37);
    const wheel = new THREE.Mesh(new THREE.CylinderGeometry(0.115, 0.115, 0.045, 28), darkMat);
    wheel.rotation.x = Math.PI / 2;
    cam.add(wheel);
    const hub = new THREE.Mesh(new THREE.CylinderGeometry(0.034, 0.034, 0.056, 16), chromeMat);
    hub.rotation.x = Math.PI / 2;
    cam.add(hub);
    const spoke = new THREE.Mesh(new THREE.BoxGeometry(0.016, 0.09, 0.052), frameMat);
    spoke.position.y = -0.045;
    cam.add(spoke);
    group.add(cam);

    const beam = new THREE.Mesh(new THREE.BoxGeometry(0.055, 1, 0.045), frameMat);
    const teardrop = new THREE.Mesh(new THREE.BoxGeometry(0.068, 1, 0.052), darkMat);
    const handle = new THREE.Mesh(new THREE.CylinderGeometry(0.016, 0.016, 1, 16), chromeMat);
    handle.rotation.x = Math.PI / 2;
    const cap = new THREE.Mesh(new THREE.CylinderGeometry(0.021, 0.021, 0.02, 16), frameMat);
    cap.rotation.x = Math.PI / 2;
    group.add(beam, teardrop, handle, cap);

    return { side, cam, beam, teardrop, handle, cap };
  });

  const handPos = new THREE.Vector3();
  const dummyQuat = new THREE.Quaternion();
  const joints = skin.propJoints || [];

  const update = (curSkin) => {
    let sumY = 0;
    let count = 0;

    arms.forEach((arm, idx) => {
      const joint = joints[idx];
      if (joint == null) return;
      curSkin.hold(joint, handPos, dummyQuat);
      sumY += handPos.y;
      count += 1;

      const pivX = arm.side * px;
      const dx = handPos.x - pivX;
      const dy = handPos.y - py;
      const len = Math.max(0.18, Math.hypot(dx, dy));
      // Angle from straight down (-Y) toward +X.
      const angle = Math.atan2(dx, -dy);
      arm.cam.rotation.z = angle;

      // Upper 75% silver lever arm.
      const beamLen = len * 0.78;
      const ux = dx / len;
      const uy = dy / len;
      arm.beam.scale.y = beamLen;
      arm.beam.position.set(pivX + ux * (beamLen / 2), py + uy * (beamLen / 2), pz);
      arm.beam.rotation.z = angle;

      // Lower 25% matte-black teardrop link connecting beam to handle mount.
      const dropLen = len * 0.28;
      const dropCenter = len - dropLen / 2;
      arm.teardrop.scale.y = dropLen;
      arm.teardrop.position.set(pivX + ux * dropCenter, py + uy * dropCenter, pz);
      arm.teardrop.rotation.z = angle;

      // Forward-pointing knurled chrome handle spanning from lever plane through hand grip.
      const tipZ = handPos.z + 0.08;
      const handleLen = Math.max(0.24, tipZ - pz);
      arm.handle.scale.y = handleLen;
      arm.handle.position.set(handPos.x, handPos.y, (pz + tipZ) / 2);
      arm.cap.position.set(handPos.x, handPos.y, tipZ);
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
    update,
    camera: {
      center: [0, 0.90, -0.18],
      from: [0.68, 0.18, 0.71],
      height: 2.35,
      width: 2.05,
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
};

// ---- TTF1 binary asset reader ----
export class Asset {
  constructor(header, bytes, start = 0) {
    this.header = header;
    this.bytes = bytes;
    this.start = start;
  }

  has(key) {
    return key in this.header.layout;
  }

  array(key, Type) {
    const span = this.header.layout[key];
    if (!span) throw new Error(`Missing section "${key}"`);
    const [offset, size] = span;
    const from = this.start + offset;
    if (offset < 0 || from + size > this.bytes.byteLength || size % Type.BYTES_PER_ELEMENT) {
      throw new Error(`Damaged section "${key}"`);
    }
    return new Type(this.bytes, from, size / Type.BYTES_PER_ELEMENT);
  }

  floats(key) {
    return this.array(key, Float32Array);
  }
}

export function readClip(bytes) {
  const view = new DataView(bytes);
  if (bytes.byteLength < 16 || view.getUint32(0) !== 0x54544631) throw new Error('Not a TTF1 clip');
  const start = view.getUint32(4, true);
  if (start < 16 || start % 16 || start >= bytes.byteLength) throw new Error('Damaged TTF1 clip');
  const header = JSON.parse(new TextDecoder().decode(new Uint8Array(bytes, 8, start - 8)));
  return new Asset(header, bytes, start);
}

export class Library {
  constructor(bases = DATA_BASES) {
    this.bases = Array.isArray(bases) ? bases : [bases];
    this.shared = new Map();
  }

  async clip(id, sex, signal) {
    const res = await fetch3d(`clips/${id}-${sex}.bin`, { signal, bases: this.bases });
    return readClip(await res.arrayBuffer());
  }

  rig(name) {
    return this.pair('rigs', name);
  }

  equipment(name) {
    return this.pair('equipment', name);
  }

  async skinBlob(sex) {
    const res = await fetch3d(`skins/${sex}.jpg`, { bases: this.bases });
    return res.blob();
  }

  pair(folder, name) {
    const path = `${folder}/${name}`;
    let asset = this.shared.get(path);
    if (!asset) {
      asset = Promise.all([
        fetch3d(`${path}.json`, { bases: this.bases }).then((r) => r.json()),
        fetch3d(`${path}.bin`, { bases: this.bases }).then((r) => r.arrayBuffer()),
      ]).then(([header, bytes]) => new Asset(header, bytes));
      asset.catch(() => this.shared.delete(path));
      this.shared.set(path, asset);
    }
    return asset;
  }
}

// ---- muscle & mistake vertex painting ----
export function paintMuscles(skin, opacity, selected = 0) {
  const { triangles } = skin;
  const count = skin.points.length / 3;
  const weights = new Float32Array(count);
  const share = new Float32Array(count);
  let start = 0;
  skin.clip.header.counts.forEach((size, group) => {
    const visible = group > 0 && (selected === 0 || selected === group);
    const t = Math.min(1, Math.max(0, (visible ? (opacity[group - 1] ?? 0) : 0) / 0.8));
    // Inverse of shader smoothstep fade.
    const level = t === 0 ? 0 : 0.5 - Math.sin(Math.asin(1 - 2 * t) / 3);
    for (let i = start; i < start + size; i++) {
      weights[triangles[i]] += level;
      share[triangles[i]]++;
    }
    start += size;
  });
  for (let i = 0; i < count; i++) {
    share[i] = 1 / Math.max(1, share[i]);
    weights[i] *= share[i];
  }
  // Spread along skin triangles only so adjacent body parts don't pick up colour.
  const next = new Float32Array(count);
  for (let pass = 0; pass < 6; pass++) {
    for (let i = 0; i < triangles.length; i += 3) {
      const sum = (weights[triangles[i]] + weights[triangles[i + 1]] + weights[triangles[i + 2]]) / 3;
      for (let j = 0; j < 3; j++) next[triangles[i + j]] += sum;
    }
    for (let i = 0; i < count; i++) weights[i] = next[i] * share[i];
    next.fill(0);
  }
  return weights;
}

export function paintSpot(skin, region, radius) {
  const { points: p, triangles, clip } = skin;
  const count = p.length / 3;
  const distance = new Float32Array(count).fill(Infinity);
  let frontier = [];
  for (const side of ['L', 'R']) {
    if (clip.has(region + side)) frontier.push(...clip.array(region + side, Uint16Array));
  }
  if (!frontier.length) return null;
  for (const i of frontier) distance[i] = 0;
  const edges = Array.from({ length: count }, () => []);
  for (let i = 0; i < triangles.length; i += 3) {
    const [a, b, c] = triangles.subarray(i, i + 3);
    edges[a].push(b);
    edges[b].push(c);
    edges[c].push(a);
  }
  while (frontier.length) {
    const next = [];
    for (const a of frontier) {
      for (const b of edges[a]) {
        const d = distance[a] + Math.hypot(p[3 * a] - p[3 * b], p[3 * a + 1] - p[3 * b + 1], p[3 * a + 2] - p[3 * b + 2]);
        if (d < radius && d < distance[b]) {
          distance[b] = d;
          next.push(b);
        }
      }
    }
    frontier = next;
  }
  return distance.map((d) => Math.max(0, 1 - d / radius));
}

// ---- dual-quaternion skinning ----
const matrix = new THREE.Matrix4();
const qa = new THREE.Quaternion();
const qb = new THREE.Quaternion();
const va = new THREE.Vector3();
const vb = new THREE.Vector3();
const scratch = new Float64Array(12);

function rotation(m, k, out) {
  matrix.set(m[k], m[k + 1], m[k + 2], 0, m[k + 4], m[k + 5], m[k + 6], 0, m[k + 8], m[k + 9], m[k + 10], 0, 0, 0, 0, 1);
  return out.setFromRotationMatrix(matrix).normalize();
}

function apply(m, k, p, out) {
  return out.set(
    m[k] * p.x + m[k + 1] * p.y + m[k + 2] * p.z + m[k + 3],
    m[k + 4] * p.x + m[k + 5] * p.y + m[k + 6] * p.z + m[k + 7],
    m[k + 8] * p.x + m[k + 9] * p.y + m[k + 10] * p.z + m[k + 11],
  );
}

function blend(a, i, b, j, t, pivot, out, k) {
  if (t <= 0 || t >= 1) {
    const [from, at] = t <= 0 ? [a, i] : [b, j];
    for (let c = 0; c < 12; c++) out[k + c] = from[at + c];
    return;
  }
  rotation(a, i, qa);
  rotation(b, j, qb);
  apply(a, i, pivot, va);
  apply(b, j, pivot, vb);
  qa.slerp(qb, t);
  va.lerp(vb, t).sub(vb.copy(pivot).applyQuaternion(qa));
  const e = matrix.makeRotationFromQuaternion(qa).elements;
  for (let r = 0; r < 3; r++) {
    out[k + 4 * r] = e[r];
    out[k + 4 * r + 1] = e[4 + r];
    out[k + 4 * r + 2] = e[8 + r];
    out[k + 4 * r + 3] = va.getComponent(r);
  }
}

function makeJoint(name, rig, torso) {
  const female = rig.endsWith('-female');
  const open = rig.includes('-palm-');
  const height = female ? 1.71 : 1.82;
  const s = name.endsWith('L') ? -1 : 1;
  const at = (x, y, z) => new THREE.Vector3(s * x, y, z).multiplyScalar(height);
  const joint = { name, pivot: null, rest: new THREE.Quaternion(), origin: new THREE.Vector3() };
  if (name.startsWith('upper')) joint.pivot = female ? at(0.081, 0.795, -0.039) : at(0.106, 0.782, -0.029);
  if (name.startsWith('fore')) joint.pivot = female ? at(0.132, 0.646, -0.035) : at(0.162, 0.641, -0.032);
  if (name.startsWith('grip')) {
    const along = new THREE.Vector3(s * (open ? 0.38 : female ? 0.43 : 0.35), -1, open ? 0.12 : 0.1).normalize();
    const side = new THREE.Vector3().crossVectors(along, new THREE.Vector3(0, 0, open ? -1 : 1)).normalize();
    joint.rest.setFromRotationMatrix(new THREE.Matrix4().makeBasis(side, along, new THREE.Vector3().crossVectors(side, along)));
    joint.origin
      .copy(female ? at(0.184, 0.541, 0) : at(0.212, 0.52, -0.004))
      .add(new THREE.Vector3(0, 0.09, open ? 0 : 0.015).applyQuaternion(joint.rest));
    joint.pivot = new THREE.Vector3();
  }
  if (torso && (name === 'spine' || name === 'pelvis')) joint.origin.y = 0.6 * height;
  return joint;
}

export class Skin {
  constructor(clip, rig) {
    this.clip = clip;
    this.bar = new THREE.Vector3();
    this.timings = new Map();
    this.paths = new Map();
    this.ramps = new Map();

    const h = clip.header;
    const names = rig.header.joints;
    const n = names.length;
    this.joints = names.map((name) => makeJoint(name, h.rig, names.includes('spine')));
    this.propJoints = (h.propJoints ?? []).map((name) => {
      const index = names.indexOf(name);
      if (index < 0) throw new Error(`Unknown joint "${name}"`);
      this.joints[index].pivot ??= new THREE.Vector3();
      return index;
    });
    this.now = new Float64Array(n * 12);
    this.real = new Float64Array(n * 4);
    this.dual = new Float64Array(n * 4);

    this.depth = clip.floats('depth');
    this.frames = this.depth.length;
    for (const [mode, key] of Object.entries(h.timings ?? {})) this.timings.set(mode, clip.floats(key));
    const moving = (h.parts ?? []).filter((p) => p.length === 4).length;
    this.ends = new Float32Array(moving * 6);
    this.places = new Float32Array((h.rigid ?? []).length * 7);
    for (const [mode, key] of Object.entries(h.paths)) {
      const samples = clip.floats(key);
      const keys = samples.length / (12 * n);
      if (!Number.isInteger(keys) || keys < 2) throw new Error(`Damaged path "${key}"`);
      this.paths.set(mode, {
        samples,
        keys,
        bar: h.prop && !h.propJoints ? clip.floats(`${key}Bar`) : null,
        parts: moving ? clip.floats(`${key}Parts`) : null,
        rigid: h.rigid ? clip.floats(`${key}Rigid`) : null,
      });
    }
    for (const mode of h.offsets ?? []) {
      const middle = clip.has(`${mode}Ramp`) ? clip.floats(`${mode}Ramp`) : new Float32Array();
      const end = clip.floats(mode);
      const ramp = new Float32Array(end.length + middle.length + end.length);
      ramp.set(middle, end.length);
      ramp.set(end, end.length + middle.length);
      this.ramps.set(mode, ramp);
    }

    this.spans = rig.array('spans', Uint8Array);
    this.bones = rig.array('bones', Uint8Array);
    this.bind = rig.floats('bind');
    this.weld = rig.array('weld', Uint16Array);
    this.points = new Float32Array(this.spans.length * 3);
    this.normals = new Float32Array(this.spans.length * 3);
    this.arm = new Uint8Array(this.spans.length);
    this.rest = new Float32Array(this.spans.length * 3);
    for (let i = 0, c = 0; i < this.spans.length; i++) {
      va.set(0, 0, 0);
      for (let j = 0; j < this.spans[i]; j++, c++) {
        const joint = this.joints[this.bones[c]];
        const w = this.bind[4 * c + 3];
        va.add(vb.fromArray(this.bind, 4 * c).applyQuaternion(joint.rest)).addScaledVector(joint.origin, w);
        if (this.spans[i] > 1 && w > 0 && /^(upper|fore)/.test(joint.name)) this.arm[i] = 1;
      }
      va.toArray(this.rest, 3 * i);
    }

    const source = rig.array('indices', Uint16Array);
    const faces = clip.array('faces', Uint16Array);
    const used = new Set(faces);
    const order = [];
    for (let f = 0; f < source.length / 3; f++) if (!used.has(f)) order.push(f);
    order.push(...faces);
    this.indices = new Uint16Array(source.length);
    order.forEach((f, i) => this.indices.set(source.subarray(3 * f, 3 * f + 3), 3 * i));
    this.triangles = this.indices.map((i) => this.weld[i]);
  }

  get modes() {
    const { paths, offsets, timings } = this.clip.header;
    return [...new Set([...Object.keys(paths), ...(offsets ?? []), ...Object.keys(timings ?? {})])].filter((m) => m !== 'good');
  }

  get rushes() {
    return this.paths.has('tempo') && !this.timings.has('tempo');
  }

  pose(frame, weights = { good: 1 }) {
    const { joints, now, ends, places } = this;
    const n = joints.length;
    now.fill(0);
    ends.fill(0);
    places.fill(0);
    this.bar.set(0, 0, 0);
    let total = 0;
    for (const [mode, weight] of Object.entries(weights)) {
      if (!(weight > 0)) continue;
      const path = this.paths.get(mode) ?? this.paths.get('good');
      const x = this.depthAt(mode, frame, weights) * (path.keys - 1);
      const key = Math.min(Math.floor(x), path.keys - 2);
      const t = x - key;
      for (let i = 0; i < n; i++) {
        const a = 12 * (n * key + i);
        const b = a + 12 * n;
        const k = 12 * i;
        const pivot = joints[i].pivot;
        if (pivot && total === 0) {
          blend(path.samples, a, path.samples, b, t, pivot, now, k);
        } else if (pivot) {
          blend(path.samples, a, path.samples, b, t, pivot, scratch, 0);
          blend(now, k, scratch, 0, weight / (total + weight), pivot, now, k);
        } else {
          for (let c = 0; c < 12; c++) {
            now[k + c] += weight * (path.samples[a + c] + t * (path.samples[b + c] - path.samples[a + c]));
          }
        }
      }
      total += weight;
      if (path.bar) {
        va.fromArray(path.bar, 3 * key).lerp(vb.fromArray(path.bar, 3 * key + 3), t);
        this.bar.addScaledVector(va, weight);
      }
      if (path.parts) {
        const start = ends.length * key;
        for (let c = 0; c < ends.length; c++) {
          const a = path.parts[start + c];
          ends[c] += weight * (a + t * (path.parts[start + ends.length + c] - a));
        }
      }
      if (path.rigid) {
        const start = places.length * key;
        for (let c = 0; c < places.length; c++) {
          const a = path.rigid[start + c];
          places[c] += weight * (a + t * (path.rigid[start + places.length + c] - a));
        }
      }
      const ramp = this.ramps.get(mode);
      if (ramp) {
        const size = 12 * n;
        const progress = weight * (ramp.length / size - 1);
        const step = Math.min(Math.floor(progress), ramp.length / size - 2);
        for (let c = 0; c < size; c++) {
          const a = ramp[step * size + c];
          now[c] += a + (progress - step) * (ramp[(step + 1) * size + c] - a);
        }
      }
    }
    this.bend();
    this.shade();
  }

  hold(joint, position, turn) {
    const k = 12 * joint;
    position.set(this.now[k + 3], this.now[k + 7], this.now[k + 11]);
    rotation(this.now, k, turn);
  }

  depthAt(mode, frame, weights) {
    const value = (this.timings.get(mode) ?? this.depth)[frame];
    const amount = weights[this.clip.header.overheadSwitch ?? ''] ?? 0;
    if (amount <= 0 || amount >= 1) return value;
    const t = Math.min(1, Math.min(amount, 1 - amount) / 0.29);
    return value * (1 - t * t * (3 - 2 * t));
  }

  bend() {
    const { joints, now, real, dual, spans, bones, bind, arm, rest, points } = this;
    for (let i = 0; i < joints.length; i++) {
      const k = 12 * i;
      rotation(now, k, qa).multiply(qb.copy(joints[i].rest).conjugate());
      va.set(now[k + 3], now[k + 7], now[k + 11]).sub(vb.copy(joints[i].origin).applyQuaternion(qa));
      qa.toArray(real, 4 * i);
      qb.set(va.x / 2, va.y / 2, va.z / 2, 0).multiply(qa).toArray(dual, 4 * i);
    }
    for (let i = 0, c = 0; i < spans.length; i++) {
      const end = c + spans[i];
      let x = 0; let y = 0; let z = 0;
      if (arm[i]) {
        let rx = 0; let ry = 0; let rz = 0; let rw = 0;
        let dx = 0; let dy = 0; let dz = 0; let dw = 0;
        for (; c < end; c++) {
          const b = 4 * bones[c];
          let w = bind[4 * c + 3];
          if (rx * real[b] + ry * real[b + 1] + rz * real[b + 2] + rw * real[b + 3] < 0) w = -w;
          rx += w * real[b]; ry += w * real[b + 1]; rz += w * real[b + 2]; rw += w * real[b + 3];
          dx += w * dual[b]; dy += w * dual[b + 1]; dz += w * dual[b + 2]; dw += w * dual[b + 3];
        }
        const length = Math.hypot(rx, ry, rz, rw) || 1;
        qa.set(rx / length, ry / length, rz / length, rw / length);
        va.fromArray(rest, 3 * i).applyQuaternion(qa);
        qb.set(dx / length, dy / length, dz / length, dw / length).multiply(qa.conjugate());
        x = va.x + 2 * qb.x;
        y = va.y + 2 * qb.y;
        z = va.z + 2 * qb.z;
      } else {
        for (; c < end; c++) {
          const k = 12 * bones[c];
          const bx = bind[4 * c]; const by = bind[4 * c + 1]; const bz = bind[4 * c + 2];
          const w = bind[4 * c + 3];
          x += now[k] * bx + now[k + 1] * by + now[k + 2] * bz + now[k + 3] * w;
          y += now[k + 4] * bx + now[k + 5] * by + now[k + 6] * bz + now[k + 7] * w;
          z += now[k + 8] * bx + now[k + 9] * by + now[k + 10] * bz + now[k + 11] * w;
        }
      }
      points[3 * i] = x;
      points[3 * i + 1] = y;
      points[3 * i + 2] = z;
    }
  }

  shade() {
    const { points: p, normals: n, triangles } = this;
    n.fill(0);
    for (let i = 0; i < triangles.length; i += 3) {
      const a = 3 * triangles[i];
      const b = 3 * triangles[i + 1];
      const c = 3 * triangles[i + 2];
      const ux = p[b] - p[a]; const uy = p[b + 1] - p[a + 1]; const uz = p[b + 2] - p[a + 2];
      const vx = p[c] - p[a]; const vy = p[c + 1] - p[a + 1]; const vz = p[c + 2] - p[a + 2];
      const x = uy * vz - uz * vy;
      const y = uz * vx - ux * vz;
      const z = ux * vy - uy * vx;
      for (const k of [a, b, c]) {
        n[k] += x; n[k + 1] += y; n[k + 2] += z;
      }
    }
    for (let i = 0; i < n.length; i += 3) {
      const length = Math.hypot(n[i], n[i + 1], n[i + 2]) || 1;
      n[i] /= length; n[i + 1] /= length; n[i + 2] /= length;
    }
  }
}

// ---- Three.js player ----
export class ExercisePlayer {
  constructor(canvas, options = {}) {
    this.canvas = canvas;
    this.options = options;
    this.library = new Library(options.bases ?? DATA_BASES);
    this.renderer = new THREE.WebGLRenderer({ canvas, antialias: true, alpha: true });
    this.renderer.setPixelRatio(Math.min(2, globalThis.devicePixelRatio || 1));
    this.scene = new THREE.Scene();
    this.camera = new THREE.PerspectiveCamera(FOV, 1, 0.1, 200);
    this.paint = {
      tint: { value: new THREE.Color() },
      bias: { value: 0 },
      gain: { value: 0 },
      most: { value: 0 },
    };
    this.accent = new THREE.Color();
    this.skins = new Map();
    this.loaded = null;
    this.request = null;
    this.raf = 0;
    this.last = 0;
    this.clock = 0;
    this.running = true;
    this.weights = { good: 1 };
    this.change = null;
    this.move = null;
    this.home = null;
    this.opacity = [];
    this.muscle = 0;
    this.mistake = null;
    this.wrong = false;
    this.speed = 1;

    this.setColors(options.accent ?? ACCENT, options.background ?? null);
    this.scene.add(new THREE.HemisphereLight(0xffffff, 0xb9c3cf, 1.5));
    for (const [strength, x, y, z] of [[2.1, -2.5, 5, 3.5], [0.9, 2, 2, -3], [0.5, 1, 0, 2]]) {
      const light = new THREE.DirectionalLight(0xffffff, strength);
      light.position.set(x, y, z);
      this.scene.add(light);
    }
    this.controls = new OrbitControls(this.camera, canvas);
    this.controls.enablePan = false;
    this.controls.autoRotateSpeed = 1;
    this.controls.addEventListener('start', () => {
      this.move = null;
      this.controls.autoRotate = false;
    });
    this.controls.addEventListener('change', () => this.wake());
    this.size = typeof ResizeObserver === 'function' ? new ResizeObserver(() => this.resize()) : null;
    this.size?.observe(canvas);

    let down = [0, 0];
    this.onPointerDown = (e) => { down = [e.clientX, e.clientY]; };
    this.onPointerUp = (e) => {
      if (Math.hypot(e.clientX - down[0], e.clientY - down[1]) < 5) this.pick(e);
    };
    canvas.addEventListener('pointerdown', this.onPointerDown);
    canvas.addEventListener('pointerup', this.onPointerUp);
  }

  get playing() { return this.running; }
  get frame() { return Math.floor(this.clock); }
  get frames() { return this.loaded?.skin.frames ?? 0; }
  get fps() { return this.loaded?.skin.clip.header.fps ?? 30; }

  async load(id, sex, opacity = []) {
    this.request?.abort();
    const request = (this.request = new AbortController());
    const custom = Object.hasOwn(CUSTOM_EXERCISES, id) ? CUSTOM_EXERCISES[id] : null;
    const clip = await this.library.clip(custom ? custom.baseId : id, sex, request.signal);
    const { rig, prop, stationary, pieces = [], rigid = [] } = clip.header;
    const loadProp = prop && !custom?.skipProp;
    const [bones, moving, fixed, texture, ...machine] = await Promise.all([
      this.library.rig(rig),
      loadProp ? this.library.equipment(prop) : null,
      stationary ? this.library.equipment(stationary) : null,
      this.texture(sex),
      ...[...pieces.map(([name]) => name), ...rigid].map((name) => this.library.equipment(name)),
    ]);
    if (request.signal.aborted) return false;

    const skin = new Skin(clip, bones);
    this.clear();

    const group = new THREE.Group();
    const body = new THREE.BufferGeometry();
    const count = skin.weld.length;
    for (const [name, size] of [['position', 3], ['normal', 3], ['paint', 1]]) {
      body.setAttribute(name, new THREE.BufferAttribute(new Float32Array(count * size), size));
    }
    body.setAttribute('uv', new THREE.BufferAttribute(bones.array('uv', Uint16Array), 2, true));
    body.setIndex(new THREE.BufferAttribute(skin.indices, 1));
    const figure = new THREE.Mesh(body, this.skinMaterial(texture));
    figure.frustumCulled = false;
    group.add(figure);

    if (fixed) group.add(equipment(fixed));
    const props = [];
    if (moving) {
      const mesh = equipment(moving);
      const joints = skin.propJoints.length ? skin.propJoints : [null];
      joints.forEach((joint, i) => props.push([joint, i ? mesh.clone() : mesh]));
      group.add(...props.map(([, object]) => object));
    }
    const parts = [];
    for (const part of clip.header.parts ?? []) {
      const mesh = primitive(part);
      group.add(mesh);
      if (part.length === 4) parts.push(mesh);
      else stretch(mesh, part, 4);
    }
    machine.forEach((asset, i) => {
      const mesh = equipment(asset);
      if (i < pieces.length) place(mesh, pieces[i].slice(1), 0);
      group.add(mesh);
    });
    const turning = rigid.length ? group.children.slice(-rigid.length) : [];
    const customRig = custom?.buildRig ? custom.buildRig(skin, sex) : null;
    if (customRig) group.add(customRig.group);
    if (clip.header.water) group.add(surface(clip.header.water));
    if (clip.header.shadows && !clip.header.water) group.add(floor(clip.header.shadows));
    this.scene.add(group);
    this.loaded = { skin, group, body, props, parts, rigid: turning, customRig };

    this.clock = 0;
    this.last = 0;
    this.weights = { good: 1 };
    this.change = null;
    this.move = null;
    this.mistake = null;
    this.wrong = false;
    this.muscle = 0;
    this.opacity = opacity.map((o) => 0.8 * o);
    this.resize();
    this.home = this.view(customRig?.camera ?? clip.header.camera);
    this.controls.autoRotate = !still();
    this.look(this.home);
    this.draw();
    this.repaint();
    this.wake();
    return true;
  }

  play() { this.running = true; this.wake(); }
  pause() { this.running = false; this.wake(); }

  seek(frame) {
    if (!this.frames) return;
    this.clock = ((Math.round(frame) % this.frames) + this.frames) % this.frames;
    this.draw();
    this.wake();
  }

  select(muscle) {
    this.muscle = muscle;
    this.repaint();
    this.wake();
  }

  compare(mistake, wrong = true) {
    if (!this.loaded) return;
    const placeChanged = mistake?.id !== this.mistake?.id;
    this.mistake = mistake;
    this.wrong = Boolean(mistake) && wrong;
    const to = this.wrong ? mistake.id : 'good';
    if (still()) {
      this.change = null;
      this.weights = { [to]: 1 };
      this.draw();
    } else if (this.weights[to] !== 1) {
      this.change = { from: { ...this.weights }, to, time: 0 };
    } else {
      this.change = null;
    }
    if (placeChanged) {
      const guide = mistake && this.loaded.skin.clip.header.guides?.[mistake.id];
      const view = guide ? this.view(guide) : this.home;
      if (view) this.go(view);
    }
    this.repaint();
    this.wake();
  }

  setColors(accent, background) {
    this.accent.set(accent);
    this.scene.background = background === null ? null : new THREE.Color(background);
    this.repaint();
    this.wake();
  }

  dispose() {
    this.request?.abort();
    cancelAnimationFrame(this.raf);
    this.canvas.removeEventListener('pointerdown', this.onPointerDown);
    this.canvas.removeEventListener('pointerup', this.onPointerUp);
    this.size?.disconnect();
    this.controls.dispose();
    this.clear();
    for (const skin of this.skins.values()) void skin.then((t) => t.dispose()).catch(() => {});
    this.skins.clear();
    this.renderer.dispose();
  }

  clear() {
    if (!this.loaded) return;
    this.scene.remove(this.loaded.group);
    this.loaded.group.traverse((object) => {
      if (!(object instanceof THREE.Mesh)) return;
      object.geometry.dispose();
      for (const material of [object.material].flat()) {
        if (material instanceof THREE.MeshBasicMaterial) material.map?.dispose();
        material.dispose();
      }
    });
    this.loaded = null;
  }

  texture(sex) {
    let skin = this.skins.get(sex);
    if (!skin) {
      skin = this.library.skinBlob(sex).then(async (blob) => {
        const blobUrl = URL.createObjectURL(blob);
        try {
          const texture = await new THREE.TextureLoader().loadAsync(blobUrl);
          texture.colorSpace = THREE.SRGBColorSpace;
          texture.flipY = false;
          texture.needsUpdate = true;
          texture.anisotropy = 4;
          return texture;
        } finally {
          URL.revokeObjectURL(blobUrl);
        }
      });
      skin.catch(() => this.skins.delete(sex));
      this.skins.set(sex, skin);
    }
    return skin;
  }

  skinMaterial(map) {
    const material = new THREE.MeshStandardMaterial({ map, color: 0xcad5e1, roughness: 0.6, side: THREE.DoubleSide });
    material.onBeforeCompile = (shader) => {
      for (const [name, uniform] of Object.entries(this.paint)) shader.uniforms[`paint_${name}`] = uniform;
      shader.vertexShader = shader.vertexShader
        .replace('#include <common>', '#include <common>\nattribute float paint;\nvarying float vPaint;')
        .replace('#include <begin_vertex>', '#include <begin_vertex>\nvPaint = paint;');
      shader.fragmentShader = shader.fragmentShader
        .replace(
          '#include <common>',
          '#include <common>\nvarying float vPaint;\nuniform vec3 paint_tint;\nuniform float paint_bias, paint_gain, paint_most;',
        )
        .replace(
          '#include <map_fragment>',
          `#include <map_fragment>
          float mark = smoothstep(0.0, 1.0, clamp(paint_bias + vPaint * paint_gain, 0.0, 1.0));
          diffuseColor.rgb = mix(diffuseColor.rgb, paint_tint, paint_most * mark);`,
        );
    };
    return material;
  }

  repaint() {
    if (!this.loaded) return;
    const { skin, body } = this.loaded;
    const radius = this.mistake && skin.clip.header.guides?.[this.mistake.id]?.radius;
    const spot = this.mistake && radius ? paintSpot(skin, this.mistake.region, radius) : null;
    const weights = spot ?? paintMuscles(skin, this.opacity, this.muscle);
    const { tint, bias, gain, most } = this.paint;
    if (spot) {
      tint.value.set(this.wrong ? BAD : GOOD);
      most.value = 0.9;
      bias.value = 0;
      gain.value = 1.2;
    } else {
      tint.value.copy(this.accent);
      most.value = 0.8;
      bias.value = 0;
      gain.value = 1;
    }
    const paint = body.getAttribute('paint');
    skin.weld.forEach((id, i) => paint.setX(i, weights[id]));
    paint.needsUpdate = true;
  }

  draw() {
    if (!this.loaded) return;
    const { skin, body, props, parts, rigid } = this.loaded;
    skin.pose(this.frame, this.weights);
    const position = body.getAttribute('position').array;
    const normal = body.getAttribute('normal').array;
    for (let i = 0; i < skin.weld.length; i++) {
      const k = 3 * skin.weld[i];
      for (let c = 0; c < 3; c++) {
        position[3 * i + c] = skin.points[k + c];
        normal[3 * i + c] = skin.normals[k + c];
      }
    }
    body.getAttribute('position').needsUpdate = true;
    body.getAttribute('normal').needsUpdate = true;
    for (const [joint, object] of props) {
      if (joint === null) object.position.copy(skin.bar);
      else skin.hold(joint, object.position, object.quaternion);
    }
    parts.forEach((part, i) => stretch(part, skin.ends, 6 * i));
    rigid.forEach((part, i) => place(part, skin.places, 7 * i));
    this.loaded.customRig?.update(skin);
    this.options.onFrame?.(this.frame);
  }

  wake() {
    if (typeof requestAnimationFrame !== 'function') return;
    this.raf ||= requestAnimationFrame((time) => this.tick(time));
  }

  tick(time) {
    this.raf = 0;
    const dt = Math.min(1 / 12, this.last ? (time - this.last) / 1000 : 0);
    this.last = time;
    let stale = false;
    if (this.loaded) {
      if (this.change) {
        const change = this.change;
        change.time += dt;
        const t = Math.min(1, change.time / 0.6);
        this.weights = Object.fromEntries(Object.entries(change.from).map(([k, w]) => [k, w * (1 - ease(t))]));
        this.weights[change.to] = (this.weights[change.to] ?? 0) + ease(t);
        if (t === 1) {
          this.weights = { [change.to]: 1 };
          this.change = null;
        }
        stale = true;
      }
      if (this.move) {
        const move = this.move;
        move.time += dt;
        const t = ease(Math.min(1, move.time / 0.44));
        this.look({
          target: move.from.target.clone().lerp(move.to.target, t),
          from: move.from.from.clone().lerp(move.to.from, t).normalize(),
          distance: move.from.distance + (move.to.distance - move.from.distance) * t,
        });
        if (t === 1) this.move = null;
      }
      if (this.running) {
        const before = this.frame;
        const rush = this.loaded.skin.rushes ? (this.weights.tempo ?? 0) : 0;
        this.clock = (this.clock + dt * this.fps * this.speed * (1 + rush)) % this.frames;
        stale ||= before !== this.frame;
      }
      if (stale) this.draw();
      if (this.running && !this.mistake && !this.move) this.controls.update(dt);
    }
    this.renderer.render(this.scene, this.camera);
    if (this.loaded && (this.running || this.change || this.move)) this.wake();
    else this.last = 0;
  }

  view({ center, from, height, width }) {
    const tall = Math.max(height, width / this.camera.aspect);
    return {
      target: new THREE.Vector3(...center),
      from: new THREE.Vector3(...from).normalize(),
      distance: tall / (2 * Math.tan(THREE.MathUtils.degToRad(FOV / 2))),
    };
  }

  look({ target, from, distance }) {
    this.controls.target.copy(target);
    this.camera.position.copy(target).addScaledVector(from, distance);
    this.camera.lookAt(target);
  }

  go(to) {
    if (still()) return this.look(to);
    const from = this.camera.position.clone().sub(this.controls.target);
    const distance = from.length();
    this.move = { from: { target: this.controls.target.clone(), from: from.normalize(), distance }, to, time: 0 };
  }

  resize() {
    const { clientWidth, clientHeight } = this.canvas;
    if (!clientWidth || !clientHeight) return;
    this.renderer.setSize(clientWidth, clientHeight, false);
    this.camera.aspect = clientWidth / clientHeight;
    this.camera.updateProjectionMatrix();
    const header = this.loaded?.skin.clip.header;
    if (header) {
      this.home = this.view(this.loaded.customRig?.camera ?? header.camera);
      const guide = this.mistake && header.guides?.[this.mistake.id];
      this.move = null;
      this.look(guide ? this.view(guide) : this.home);
    }
    this.wake();
  }

  pick(event) {
    if (!this.loaded || !this.options.onMuscle) return;
    const box = this.canvas.getBoundingClientRect();
    const ray = new THREE.Raycaster();
    ray.setFromCamera(
      new THREE.Vector2(((event.clientX - box.left) / box.width) * 2 - 1, 1 - ((event.clientY - box.top) / box.height) * 2),
      this.camera,
    );
    const { points, triangles, clip } = this.loaded.skin;
    const [a, b, c, hit] = [0, 0, 0, 0].map(() => new THREE.Vector3());
    let nearest = Infinity;
    let muscle = 0;
    let start = 0;
    clip.header.counts.forEach((size, group) => {
      for (let i = start; i < start + size; i += 3) {
        a.fromArray(points, 3 * triangles[i]);
        b.fromArray(points, 3 * triangles[i + 1]);
        c.fromArray(points, 3 * triangles[i + 2]);
        if (!ray.ray.intersectTriangle(a, b, c, false, hit)) continue;
        const distance = hit.distanceTo(ray.ray.origin);
        if (distance < nearest) {
          nearest = distance;
          muscle = group;
        }
      }
      start += size;
    });
    this.options.onMuscle(muscle);
  }
}

function equipment(asset) {
  const geometry = new THREE.BufferGeometry();
  geometry.setAttribute('position', new THREE.BufferAttribute(asset.floats('positions'), 3));
  geometry.setAttribute('normal', new THREE.BufferAttribute(asset.floats('normals'), 3));
  geometry.setIndex(new THREE.BufferAttribute(asset.array('indices', Uint16Array), 1));
  let start = 0;
  const materials = asset.header.colors.map((color, i) => {
    geometry.addGroup(start, asset.header.counts[i], i);
    start += asset.header.counts[i];
    return new THREE.MeshStandardMaterial({ color, roughness: 0.6, side: THREE.DoubleSide });
  });
  return new THREE.Mesh(geometry, materials);
}

function primitive([shape, width, depth, color]) {
  const geometry =
    shape === 0 ? new THREE.CylinderGeometry(0.5, 0.5, 1, 24) : shape === 1 ? new THREE.BoxGeometry() : new THREE.SphereGeometry(0.5, 24, 16);
  const roughness = STEEL.includes(color) ? 0.35 : 0.72;
  const mesh = new THREE.Mesh(geometry, new THREE.MeshStandardMaterial({ color, roughness }));
  mesh.scale.set(width, 1, depth);
  return mesh;
}

const up = new THREE.Vector3(0, 1, 0);
const head = new THREE.Vector3();
const tail = new THREE.Vector3();

function stretch(mesh, ends, at) {
  tail.set(ends[at], ends[at + 1], ends[at + 2]);
  head.set(ends[at + 3], ends[at + 4], ends[at + 5]);
  const length = tail.distanceTo(head);
  mesh.visible = length > 0.0001;
  if (!mesh.visible) return;
  mesh.position.lerpVectors(tail, head, 0.5);
  mesh.scale.y = length;
  mesh.quaternion.setFromUnitVectors(up, head.sub(tail).divideScalar(length));
}

function place(mesh, at, i) {
  mesh.position.set(at[i], at[i + 1], at[i + 2]);
  mesh.quaternion.set(at[i + 3], at[i + 4], at[i + 5], at[i + 6]).normalize();
}

function surface(height) {
  const water = new THREE.MeshStandardMaterial({ color: 0x4aa3d8, roughness: 0.15, transparent: true, opacity: 0.32, depthWrite: false, side: THREE.DoubleSide });
  const mesh = new THREE.Mesh(new THREE.PlaneGeometry(1.6, 3.3), water);
  mesh.rotation.x = -Math.PI / 2;
  mesh.position.y = height;
  mesh.renderOrder = 5;
  return mesh;
}

function floor(spots) {
  const canvas = document.createElement('canvas');
  canvas.width = canvas.height = 512;
  const ctx = canvas.getContext('2d');
  for (const [x, z, radius, opacity] of spots) {
    const [cx, cy, r] = [(x + 1.25) * 204.8, (z + 1.25) * 204.8, radius * 204.8];
    const fade = ctx.createRadialGradient(cx, cy, 0, cx, cy, r);
    fade.addColorStop(0, `rgba(0, 0, 0, ${opacity})`);
    fade.addColorStop(1, 'rgba(0, 0, 0, 0)');
    ctx.fillStyle = fade;
    ctx.fillRect(0, 0, 512, 512);
  }
  const map = new THREE.CanvasTexture(canvas);
  const mesh = new THREE.Mesh(
    new THREE.PlaneGeometry(2.5, 2.5),
    new THREE.MeshBasicMaterial({ map, transparent: true, depthWrite: false }),
  );
  mesh.rotation.x = -Math.PI / 2;
  return mesh;
}
