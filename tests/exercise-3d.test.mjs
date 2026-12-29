import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from 'three';

import {
  CACHE_3D,
  CUSTOM_EXERCISES,
  POSE_STABILIZERS,
  DATA_BASES,
  Library,
  buildArsenalLateralRaise,
  transformJoints,
  fetch3d,
  getCachedCatalog,
  loadCatalog,
  prefetchExercise3d,
  prewarm3d,
  readClip,
  paintMuscles,
  paintSpot,
} from '../src/exercise3dPlayer.js';

function makeClipBuffer(headerObj, payloadBytes) {
  const headerJson = JSON.stringify(headerObj);
  const enc = new TextEncoder().encode(headerJson);
  // Header starts at byte 8; payload offset must be multiple of 16.
  const start = Math.ceil((8 + enc.length) / 16) * 16;
  const buf = new ArrayBuffer(start + payloadBytes.byteLength);
  const view = new DataView(buf);
  view.setUint32(0, 0x54544631, false); // 'TTF1'
  view.setUint32(4, start, true);
  const out = new Uint8Array(buf);
  out.fill(0x20, 8, start);
  out.set(enc, 8);
  out.set(new Uint8Array(payloadBytes), start);
  return buf;
}

test('readClip parses valid TTF1 clip header and typed arrays', () => {
  const floats = new Float32Array([0, 0.5, 1]);
  const faces = new Uint16Array([0, 1, 2]);
  const payload = new Uint8Array(floats.byteLength + faces.byteLength);
  payload.set(new Uint8Array(floats.buffer), 0);
  payload.set(new Uint8Array(faces.buffer), floats.byteLength);
  const buf = makeClipBuffer({
    rig: 'body-male',
    rigHash: 'abc',
    fps: 30,
    steps: [[0]],
    paths: { good: 'good' },
    counts: [3],
    colors: [0xffffff],
    layout: {
      depth: [0, floats.byteLength],
      faces: [floats.byteLength, faces.byteLength],
    },
    camera: { center: [0, 1, 0], from: [0, 0, 1], height: 2, width: 1 },
  }, payload.buffer);

  const asset = readClip(buf);
  assert.equal(asset.header.rig, 'body-male');
  assert.equal(asset.header.fps, 30);
  assert.equal(asset.has('depth'), true);
  assert.equal(asset.has('missing'), false);
  assert.deepEqual([...asset.floats('depth')], [0, 0.5, 1]);
  assert.deepEqual([...asset.array('faces', Uint16Array)], [0, 1, 2]);
});

test('readClip rejects bad magic, unaligned offset, and out-of-bounds sections', () => {
  const badMagic = new ArrayBuffer(32);
  new DataView(badMagic).setUint32(0, 0x12345678, false);
  assert.throws(() => readClip(badMagic), /Not a TTF1 clip/);

  const unaligned = new ArrayBuffer(32);
  const uv = new DataView(unaligned);
  uv.setUint32(0, 0x54544631, false);
  uv.setUint32(4, 18, true);
  assert.throws(() => readClip(unaligned), /Damaged TTF1 clip/);

  const oob = makeClipBuffer({
    layout: { depth: [0, 64] },
    counts: [],
    colors: [],
  }, new Float32Array([1, 2]).buffer);
  const asset = readClip(oob);
  assert.throws(() => asset.floats('depth'), /Damaged section/);
});

function memoryCaches() {
  const buckets = new Map();
  return {
    buckets,
    open: async (name) => {
      if (!buckets.has(name)) buckets.set(name, new Map());
      const map = buckets.get(name);
      return {
        match: async (key) => map.get(key),
        put: async (key, res) => { map.set(key, res); },
      };
    },
  };
}

test('fetch3d caches responses in CACHE_3D and serves offline afterwards', async () => {
  const cachesObj = memoryCaches();
  let calls = 0;
  let online = true;
  const fetchFn = async (url) => {
    calls += 1;
    if (!online) throw new TypeError('offline');
    assert.equal(url, `${DATA_BASES[0]}/catalog.json`);
    return new Response('[{"id":"squat"}]', {
      status: 200,
      headers: { 'content-type': 'application/json' },
    });
  };

  const first = await fetch3d('catalog.json', { fetchFn, cachesObj });
  assert.equal(await first.text(), '[{"id":"squat"}]');
  assert.equal(calls, 1);
  assert.ok(cachesObj.buckets.has(CACHE_3D));

  online = false;
  const second = await fetch3d('catalog.json', { fetchFn, cachesObj });
  assert.equal(await second.text(), '[{"id":"squat"}]');
  assert.equal(calls, 1);
});

test('fetch3d rejects text/html responses and falls back to secondary mirror', async () => {
  const cachesObj = memoryCaches();
  const seen = [];
  const fetchFn = async (url) => {
    seen.push(url);
    if (url.startsWith(DATA_BASES[0])) {
      return new Response('<html>captive portal</html>', {
        status: 200,
        headers: { 'content-type': 'text/html; charset=utf-8' },
      });
    }
    return new Response(new Uint8Array([1, 2, 3, 4]), {
      status: 200,
      headers: { 'content-type': 'application/octet-stream' },
    });
  };

  const res = await fetch3d('clips/test-male.bin', { fetchFn, cachesObj });
  assert.deepEqual([...new Uint8Array(await res.arrayBuffer())], [1, 2, 3, 4]);
  assert.deepEqual(seen, [
    `${DATA_BASES[0]}/clips/test-male.bin`,
    `${DATA_BASES[1]}/clips/test-male.bin`,
  ]);
  const cached = await (await cachesObj.open(CACHE_3D)).match(`${DATA_BASES[0]}/clips/test-male.bin`);
  assert.equal(cached.headers.get('content-type'), 'application/octet-stream');
});

test('fetch3d respects abort signal without hitting secondary mirror', async () => {
  const controller = new AbortController();
  const seen = [];
  const fetchFn = async (url) => {
    seen.push(url);
    controller.abort();
    throw new DOMException('aborted', 'AbortError');
  };
  await assert.rejects(
    () => fetch3d('clips/abort-male.bin', { signal: controller.signal, fetchFn, cachesObj: memoryCaches() }),
    (err) => err.name === 'AbortError',
  );
  assert.equal(seen.length, 1);
});

test('paintMuscles and paintSpot produce bounded weights on synthetic skin', () => {
  const skin = {
    points: new Float32Array([
      0, 0, 0,
      0.05, 0, 0,
      0.10, 0, 0,
      0.50, 0, 0,
    ]),
    triangles: new Uint16Array([
      0, 1, 2, // group 0 (rest)
      1, 2, 3, // group 1 (muscle 1)
    ]),
    clip: {
      header: { counts: [3, 3] },
      has: (key) => key === 'elbowsL',
      array: (key) => (key === 'elbowsL' ? new Uint16Array([0]) : new Uint16Array()),
    },
  };

  const all = paintMuscles(skin, [0.8], 0);
  assert.equal(all.length, 4);
  assert.ok(all[3] > all[0], 'muscle vertex should carry stronger paint than distant rest vertex');
  const none = paintMuscles(skin, [0.8], 2);
  assert.ok([...none].every((w) => w === 0));

  const spot = paintSpot(skin, 'elbows', 0.12);
  assert.ok(spot);
  assert.equal(spot[0], 1);
  assert.ok(spot[1] > 0 && spot[1] < 1);
  assert.equal(spot[3], 0);
  assert.equal(paintSpot(skin, 'missing', 0.12), null);
});

test('DATA_BASES puts GitHub Pages first so 3D clips avoid jsDelivr 403 limits', () => {
  assert.ok(DATA_BASES[0].startsWith('https://cihataykas.github.io/talktofit-3d-exercises'));
});

test('CUSTOM_EXERCISES defines Arsenal Standing Lateral Raise and loadCatalog merges it', async () => {
  const arsenal = CUSTOM_EXERCISES['arsenal-standing-lateral-raise'];
  assert.ok(arsenal);
  assert.equal(arsenal.baseId, 'dumbbell-lateral-raise');
  assert.equal(arsenal.skipProp, true);
  assert.deepEqual(arsenal.muscles.map((m) => m.name), ['Side Delts', 'Front Delts', 'Traps']);
  assert.deepEqual(arsenal.mistakes.map((m) => m.id), ['swing', 'high', 'bent']);
  assert.equal(typeof arsenal.buildRig, 'function');

  const fetchFn = async () => new Response(JSON.stringify([{ id: 'barbell-bench-press', name: 'Barbell Bench Press' }]), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  const catalog = await loadCatalog({ fetchFn, cachesObj: memoryCaches() });
  assert.equal(catalog.get('barbell-bench-press').name, 'Barbell Bench Press');
  assert.equal(catalog.get('arsenal-standing-lateral-raise').name, 'Arsenal Standing Lateral Raise');
});

test('buildArsenalLateralRaise articulates arms, handles, cams, and weight stack cleanly', () => {
  for (const sex of ['male', 'female']) {
    let handY = sex === 'female' ? 0.80 : 0.82;
    let handX = sex === 'female' ? 0.24 : 0.28;
    const skinStub = {
      propJoints: [10, 18],
      hold(joint, pos, quat) {
        pos.set(joint === 10 ? -handX : handX, handY, 0.02);
        quat.set(0, 0, 0, 1);
      },
    };
    const rig = buildArsenalLateralRaise(skinStub, sex);
    assert.ok(rig.group && rig.group.isGroup);
    assert.ok(rig.camera && Array.isArray(rig.camera.center));
    assert.equal(typeof rig.update, 'function');

    const snapshot = () => {
      const out = [];
      rig.group.traverse((obj) => {
        if (obj.isMesh) out.push([obj.position.x, obj.position.y, obj.position.z, obj.rotation.z, obj.scale.y]);
      });
      return out;
    };

    rig.update(skinStub);
    const low = snapshot();
    assert.ok(low.length >= 12, `expected machine meshes, got ${low.length}`);
    for (const vals of low) for (const v of vals) assert.ok(Number.isFinite(v), `NaN/Inf in low pose: ${vals}`);

    handX = sex === 'female' ? 0.68 : 0.77;
    handY = sex === 'female' ? 1.34 : 1.40;
    rig.update(skinStub);
    const high = snapshot();
    for (const vals of high) for (const v of vals) assert.ok(Number.isFinite(v), `NaN/Inf in high pose: ${vals}`);

    const changed = high.filter((vals, i) => vals.some((v, j) => Math.abs(v - low[i][j]) > 1e-3)).length;
    assert.ok(changed >= 6, `expected arms/handles/cams/stack to move, only ${changed} meshes changed`);
  }
});

test('transformJoints applies rigid world-space rotation around pivot plus offset', () => {
  const skin = {
    joints: [{ name: 'pelvis' }],
    now: new Float64Array([
      1, 0, 0, 0,
      0, 1, 0, 0,
      0, 0, 1, 0,
    ]),
  };
  const pivot = new THREE.Vector3(0, 1, 0);
  const quat = new THREE.Quaternion().setFromAxisAngle(new THREE.Vector3(0, 0, 1), Math.PI / 2);
  const offset = new THREE.Vector3(2, 0, -1);

  transformJoints(skin, [0], pivot, quat, offset);

  // Transform a local point p = (1, 1, 0): around pivot (0, 1, 0), +90° Z gives (0, 2, 0); + offset -> (2, 2, -1).
  const px = 1, py = 1, pz = 0;
  const m = skin.now;
  const rx = m[0] * px + m[1] * py + m[2] * pz + m[3];
  const ry = m[4] * px + m[5] * py + m[6] * pz + m[7];
  const rz = m[8] * px + m[9] * py + m[10] * pz + m[11];
  assert.ok(Math.abs(rx - 2) < 1e-6, `expected x=2, got ${rx}`);
  assert.ok(Math.abs(ry - 2) < 1e-6, `expected y=2, got ${ry}`);
  assert.ok(Math.abs(rz - -1) < 1e-6, `expected z=-1, got ${rz}`);
});

test('loadCatalog inherits muscles from baseId when omitted and preserves explicit overrides', async () => {
  const items = [
    { id: 'dumbbell-curl', name: 'Dumbbell Curl', muscles: [{ name: 'Biceps', share: 1.0 }], mistakes: [{ id: 'swing', label: 'Swing', region: 'back' }] },
    { id: 'dumbbell-lateral-raise', name: 'Dumbbell Lateral Raise', muscles: [{ name: 'Shoulders', share: 0.9 }], mistakes: [{ id: 'shrug', label: 'Shrug', region: 'traps' }] },
  ];
  const fetchFn = async () => new Response(JSON.stringify(items), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  const catalog = await loadCatalog({ fetchFn, cachesObj: memoryCaches() });

  const dualCurl = catalog.get('dual-low-pulley-curl');
  assert.ok(dualCurl);
  assert.deepEqual(dualCurl.muscles, [{ name: 'Biceps', share: 1.0 }]);
  assert.deepEqual(dualCurl.mistakes, [{ id: 'swing', label: 'Swing', region: 'back' }]);

  const arsenal = catalog.get('arsenal-standing-lateral-raise');
  assert.deepEqual(arsenal.muscles.map((m) => m.name), ['Side Delts', 'Front Delts', 'Traps']);
});

test('life-fitness-bicep-curl strips bench/dumbbell, locks hands to a sagittal plane, lifts stack, keeps links compact, and allocates fresh materials', () => {
  const entry = CUSTOM_EXERCISES['life-fitness-bicep-curl'];
  assert.ok(entry);
  assert.equal(entry.baseId, 'seated-dumbbell-curl');
  assert.equal(entry.skipProp, true);
  assert.equal(entry.skipPieces, true);
  assert.equal(entry.skipShadows, true);

  const posesBySex = {
    male: [
      { x: 0.28, y: 0.42, z: -0.02 }, // bottom
      { x: 0.36, y: 0.71, z: 0.29 },  // mid-up (raw dumbbell flare outward)
      { x: 0.21, y: 0.99, z: 0.20 },  // top (raw dumbbell pull inward)
      { x: 0.37, y: 0.55, z: 0.22 },  // mid-down (raw flare outward)
    ],
    female: [
      { x: 0.23, y: 0.46, z: -0.03 }, // bottom
      { x: 0.31, y: 0.71, z: 0.25 },  // mid-up (raw dumbbell flare outward)
      { x: 0.22, y: 0.97, z: 0.17 },  // top (raw dumbbell pull inward)
      { x: 0.34, y: 0.57, z: 0.18 },  // mid-down (raw flare outward)
    ],
  };

  const makeSkin = (poses) => {
    const names = [
      'pelvis', 'chest', 'head',
      'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
      'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
    ];
    const idx = (n) => names.indexOf(n);
    const now = new Float64Array(names.length * 12);
    const setPos = (i, x, y, z) => {
      const k = i * 12;
      now[k] = 1; now[k + 5] = 1; now[k + 10] = 1;
      now[k + 3] = x; now[k + 7] = y; now[k + 11] = z;
    };
    return {
      joints: names.map((name) => ({ name })),
      propJoints: [idx('gripL'), idx('gripR')],
      now,
      pose(frame, _weights, skipBend) {
        now.fill(0);
        const p = poses[frame % poses.length];
        for (const side of [-1, 1]) {
          const s = side < 0 ? 'L' : 'R';
          setPos(idx(`upper${s}`), side * 0.20, 0.88, -0.07);
          setPos(idx(`fore0${s}`), side * 0.23, 0.75, -0.05);
          setPos(idx(`fore1${s}`), side * ((0.23 + p.x) / 2), (0.75 + p.y) / 2, (-0.05 + p.z) / 2);
          setPos(idx(`fore2${s}`), side * p.x, p.y, p.z);
          setPos(idx(`grip${s}`), side * p.x, p.y, p.z);
        }
        if (!skipBend) { this.bend(); this.shade(); }
      },
      bend() {},
      shade() {},
      hold(j, pos, quat) {
        const k = j * 12;
        pos.set(now[k + 3], now[k + 7], now[k + 11]);
        quat.identity();
      },
    };
  };

  for (const sex of ['male', 'female']) {
    const poses = posesBySex[sex];
    const skin = makeSkin(poses);
    const rigA = entry.buildRig(skin, sex);
    const rigB = entry.buildRig(skin, sex);
    assert.equal(typeof rigA.pose, 'function', `${sex}: rig must expose pose() for plane lock`);
    const armL = rigA.group.getObjectByName('armPivotL');
    const armR = rigA.group.getObjectByName('armPivotR');
    const block = rigA.group.getObjectByName('weightStackBlock');
    const tower = rigA.group.getObjectByName('weightStackTower');
    const gripL = rigA.group.getObjectByName('gripHandleL');
    const gripR = rigA.group.getObjectByName('gripHandleR');
    const linkL = rigA.group.getObjectByName('linkTubeL');
    const linkR = rigA.group.getObjectByName('linkTubeR');
    assert.ok(armL && armR && block && tower && gripL && gripR && linkL && linkR, `${sex}: missing key machine parts`);
    assert.ok(tower.position.x < 0, `${sex}: weight stack tower must sit on viewer left (-X)`);

    const xsL = [];
    const xsR = [];
    const ys = [];
    const angs = [];
    const stacks = [];
    for (let f = 0; f < poses.length; f++) {
      rigA.pose(skin, f, { good: 1 });
      rigA.update(skin);
      xsL.push(gripL.position.x);
      xsR.push(gripR.position.x);
      ys.push(gripL.position.y);
      angs.push(armL.rotation.x);
      stacks.push(block.position.y);
      assert.ok(Math.abs(armL.rotation.x - armR.rotation.x) < 1e-6, `${sex}: symmetric hands must produce symmetric arm angles`);
      assert.ok(linkL.scale.y < 0.06 && linkR.scale.y < 0.06, `${sex} f${f}: linkTube should stay compact (got ${linkL.scale.y.toFixed(4)}/${linkR.scale.y.toFixed(4)})`);
    }

    const spanL = Math.max(...xsL) - Math.min(...xsL);
    const spanR = Math.max(...xsR) - Math.min(...xsR);
    assert.ok(spanL < 0.005, `${sex}: gripL lateral X wobble must be locked (${spanL.toFixed(4)}m)`);
    assert.ok(spanR < 0.005, `${sex}: gripR lateral X wobble must be locked (${spanR.toFixed(4)}m)`);
    assert.ok(ys[1] > ys[0] && ys[2] > ys[1] && ys[3] < ys[2], `${sex}: curl vertical arc must be preserved`);
    assert.ok(angs[0] > angs[1] && angs[1] > angs[2], `${sex}: lever arm must swing forward/up (${angs[0]} > ${angs[1]} > ${angs[2]})`);
    assert.ok(stacks[1] > stacks[0] && stacks[2] > stacks[1], `${sex}: weight stack must rise monotonically (${stacks[0]} < ${stacks[1]} < ${stacks[2]})`);

    // Fresh material allocation per build (safe for ExercisePlayer.clear disposal)
    const matsA = new Set();
    rigA.group.traverse((obj) => { if (obj.isMesh && obj.material) matsA.add(obj.material); });
    const matsB = new Set();
    rigB.group.traverse((obj) => { if (obj.isMesh && obj.material) matsB.add(obj.material); });
    for (const m of matsA) {
      assert.equal(matsB.has(m), false, `${sex}: material reused across builds`);
    }
  }
});

test('every CUSTOM_EXERCISES rig builds and updates cleanly for male and female', () => {
  const jointNames = [
    'pelvis', 'chest', 'head',
    'thighL', 'shinL', 'footL', 'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
    'thighR', 'shinR', 'footR', 'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
  ];
  const slugs = Object.keys(CUSTOM_EXERCISES);
  assert.equal(slugs.length, 17, `expected 17 custom exercises, got ${slugs.length}: ${slugs.join(', ')}`);

  for (const id of slugs) {
    const entry = CUSTOM_EXERCISES[id];
    for (const sex of ['male', 'female']) {
      const now = new Float64Array(jointNames.length * 12);
      const resetIdentity = () => {
        now.fill(0);
        for (let i = 0; i < jointNames.length; i++) {
          const k = i * 12;
          now[k] = 1; now[k + 5] = 1; now[k + 10] = 1;
          const name = jointNames[i];
          if (name === 'gripL') { now[k + 3] = -0.26; now[k + 7] = 0.90; now[k + 11] = 0.12; }
          else if (name === 'gripR') { now[k + 3] = 0.26; now[k + 7] = 0.90; now[k + 11] = 0.12; }
          else if (name === 'pelvis') { now[k + 7] = 0.65; }
          else if (name === 'thighL' || name === 'thighR') { now[k + 3] = name === 'thighL' ? -0.1 : 0.1; now[k + 7] = 0.55; }
          else if (name === 'shinL' || name === 'shinR') { now[k + 3] = name === 'shinL' ? -0.1 : 0.1; now[k + 7] = 0.30; }
          else if (name === 'footL' || name === 'footR') { now[k + 3] = name === 'footL' ? -0.1 : 0.1; now[k + 7] = 0.05; }
        }
      };
      resetIdentity();
      const skinStub = {
        joints: jointNames.map((name) => ({ name })),
        propJoints: [10, 18],
        spans: new Uint8Array(0),
        bones: new Uint8Array(0),
        bind: new Float32Array(0),
        points: new Float32Array(0),
        now,
        frames: 60,
        pose(frame, _weights, skipBend) {
          resetIdentity();
          const t = frame / 60;
          const lift = 0.4 * Math.sin(t * Math.PI);
          now[10 * 12 + 7] += lift;
          now[18 * 12 + 7] += lift;
          if (!skipBend) { this.bend(); this.shade(); }
        },
        bend() {},
        shade() {},
        hold(joint, pos, quat) {
          const k = 12 * joint;
          pos.set(now[k + 3], now[k + 7], now[k + 11]);
          quat.set(0, 0, 0, 1);
        },
      };

      const rig = entry.buildRig(skinStub, sex);
      assert.ok(rig.group && rig.group.isGroup, `${id}/${sex}: missing THREE.Group`);
      assert.ok(rig.camera && Array.isArray(rig.camera.center), `${id}/${sex}: missing camera`);
      assert.equal(typeof rig.update, 'function', `${id}/${sex}: missing update()`);

      let meshCount = 0;
      for (const frame of [0, 30]) {
        if (rig.pose) rig.pose(skinStub, frame, { good: 1 });
        else skinStub.pose(frame, { good: 1 });
        rig.update(skinStub);
        meshCount = 0;
        rig.group.traverse((obj) => {
          if (!obj.isMesh) return;
          meshCount++;
          assert.ok(obj.geometry, `${id}/${sex}: mesh missing geometry`);
          assert.ok(obj.material, `${id}/${sex}: mesh missing material`);
          for (const v of [
            obj.position.x, obj.position.y, obj.position.z,
            obj.rotation.x, obj.rotation.y, obj.rotation.z,
            obj.scale.x, obj.scale.y, obj.scale.z,
          ]) {
            assert.ok(Number.isFinite(v), `${id}/${sex} frame ${frame}: non-finite transform ${v}`);
          }
        });
      }
      assert.ok(meshCount >= 1, `${id}/${sex}: expected at least 1 mesh`);
    }
  }
});

test('Library caches clips in RAM with LRU cap and prefetchExercise swallows offline errors', async () => {
  const clipBuf = makeClipBuffer({
    rig: 'body-male',
    rigHash: 'abc',
    fps: 30,
    steps: [[0]],
    paths: { good: 'good' },
    counts: [3],
    colors: [0xffffff],
    layout: { depth: [0, 4] },
    camera: { center: [0, 1, 0], from: [0, 0, 1], height: 2, width: 1 },
  }, new Uint8Array(4).buffer);

  const calls = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    calls.push(String(url));
    if (String(url).includes('offline-ex')) return new Response('nope', { status: 503 });
    if (String(url).endsWith('.json')) {
      return new Response(JSON.stringify({ layout: {} }), { status: 200, headers: { 'content-type': 'application/json' } });
    }
    return new Response(clipBuf, { status: 200, headers: { 'content-type': 'application/octet-stream' } });
  };
  try {
    const lib = new Library(['https://test.local/3d']);
    const first = await lib.clip('barbell-bench-press', 'male');
    const second = await lib.clip('barbell-bench-press', 'male');
    assert.equal(first, second);
    assert.equal(calls.filter((u) => u.includes('barbell-bench-press')).length, 1);

    // LRU cap: inserting 30 distinct clips evicts the oldest so size stays <= 28.
    for (let i = 0; i < 30; i++) {
      await lib.clip(`ex-${i}`, 'male');
    }
    assert.ok(lib.clips.size <= 28, `expected LRU cap <= 28, got ${lib.clips.size}`);

    // Aborted signal rejects immediately without issuing a fetch.
    const ac = new AbortController();
    ac.abort();
    const before = calls.length;
    await assert.rejects(() => lib.clip('never-fetched', 'male', ac.signal), { name: 'AbortError' });
    assert.equal(calls.length, before);

    // Offline prefetchExercise resolves silently without throwing.
    await lib.prefetchExercise('offline-ex', 'male');
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('prewarm3d deduplicates slugs, respects saveData, and warms without throwing', async () => {
  const seen = [];
  const origFetch = globalThis.fetch;
  globalThis.fetch = async (url) => {
    seen.push(String(url));
    return new Response('err', { status: 503 });
  };
  try {
    const lib = new Library(['https://test.local/3d']);
    await prewarm3d({
      slugs: ['barbell-bench-press', 'barbell-bench-press', ''],
      sex: 'male',
      warmWebGL: false,
      library: lib,
      connection: { saveData: true },
    });
    assert.equal(seen.length, 0, 'saveData should skip prewarming');

    prefetchExercise3d('barbell-bench-press', 'male', lib, { saveData: true });
    assert.equal(seen.length, 0, 'saveData should skip hover prefetch');

    await prewarm3d({
      slugs: ['barbell-bench-press', 'barbell-bench-press', null, ''],
      sex: 'male',
      warmWebGL: false,
      library: lib,
      connection: { saveData: false },
    });
    const benchFetches = seen.filter((u) => u.includes('barbell-bench-press'));
    assert.equal(benchFetches.length, 1, `expected deduplicated fetch, got ${benchFetches.length}`);
  } finally {
    globalThis.fetch = origFetch;
  }
});

test('getCachedCatalog returns null or Map cleanly and caches default loadCatalog result', async () => {
  const current = getCachedCatalog();
  assert.ok(current === null || current instanceof Map);
  const fetchFn = async () => new Response(JSON.stringify([{ id: 'pull-ups', name: 'Pull Ups' }]), {
    status: 200,
    headers: { 'content-type': 'application/json' },
  });
  const map = await loadCatalog({ fetchFn, cachesObj: memoryCaches() });
  assert.equal(map.get('pull-ups').name, 'Pull Ups');
});

function makeJointSkinStub(positions = {}, { frames = 60, onPose = null } = {}) {
  const jointNames = [
    'pelvis', 'chest', 'head',
    'thighL', 'shinL', 'footL', 'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
    'thighR', 'shinR', 'footR', 'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
  ];
  const now = new Float64Array(jointNames.length * 12);
  const reset = () => {
    now.fill(0);
    for (let i = 0; i < jointNames.length; i++) {
      const k = i * 12;
      now[k] = 1; now[k + 5] = 1; now[k + 10] = 1;
      const p = positions[jointNames[i]];
      if (p) {
        now[k + 3] = p[0];
        now[k + 7] = p[1];
        now[k + 11] = p[2];
      }
    }
  };
  reset();
  const idx = (name) => jointNames.indexOf(name);
  return {
    joints: jointNames.map((name) => ({ name })),
    propJoints: [idx('gripL'), idx('gripR')],
    spans: new Uint8Array(0),
    bones: new Uint8Array(0),
    bind: new Float32Array(0),
    points: new Float32Array(0),
    now,
    frames,
    pose(frame, _weights, skipBend) {
      reset();
      if (onPose) onPose(this, frame);
      if (!skipBend) { this.bend(); this.shade(); }
    },
    bend() {},
    shade() {},
    hold(joint, pos, quat) {
      const k = 12 * joint;
      pos.set(now[k + 3], now[k + 7], now[k + 11]);
      quat.set(0, 0, 0, 1);
    },
    pos(name) {
      const k = 12 * idx(name);
      return [now[k + 3], now[k + 7], now[k + 11]];
    },
  };
}

test('toe-touches keeps pelvis and legs locked while hands reach higher and forward at peak', () => {
  const skin = makeJointSkinStub({
    pelvis: [0, 0.16, 0.15],
    chest: [0, 0.16, -0.10],
    head: [0, 0.16, -0.45],
    thighL: [-0.08, 0.16, 0.25],
    shinL: [-0.08, 0.16, 0.60],
    footL: [-0.08, 0.16, 0.95],
    thighR: [0.08, 0.16, 0.25],
    shinR: [0.08, 0.16, 0.60],
    footR: [0.08, 0.16, 0.95],
    upperL: [-0.18, 0.17, -0.32],
    gripL: [-0.18, 0.17, -0.90],
    upperR: [0.18, 0.17, -0.32],
    gripR: [0.18, 0.17, -0.90],
  });
  const rig = CUSTOM_EXERCISES['toe-touches'].buildRig(skin, 'male');

  rig.pose(skin, 0, { good: 1 });
  const pelvis0 = skin.pos('pelvis');
  const footL0 = skin.pos('footL');
  const gripL0 = skin.pos('gripL');

  rig.pose(skin, 30, { good: 1 });
  const pelvisPeak = skin.pos('pelvis');
  const footLPeak = skin.pos('footL');
  const gripLPeak = skin.pos('gripL');

  // Pelvis stays fixed (only +0.022 mat lift, zero drift between frames).
  assert.ok(Math.abs(pelvis0[1] - 0.182) < 1e-6);
  assert.deepEqual(pelvisPeak, pelvis0);
  // Legs remain locked stationary & vertical across frames.
  for (let i = 0; i < 3; i++) {
    assert.ok(Math.abs(footLPeak[i] - footL0[i]) < 1e-6, `footL axis ${i} drifted`);
  }
  assert.ok(footLPeak[1] > 0.85, `expected vertical foot Y > 0.85, got ${footLPeak[1]}`);
  // Hands crunch higher and forward toward toes at peak vs rest.
  assert.ok(gripLPeak[1] > gripL0[1] + 0.10, `expected gripL higher at peak: ${gripLPeak[1]} vs ${gripL0[1]}`);
  assert.ok(gripLPeak[2] > gripL0[2] + 0.25, `expected gripL forward at peak: ${gripLPeak[2]} vs ${gripL0[2]}`);
});

test('scissor-kicks spreads legs apart when level and separates vertically at peaks', () => {
  const skin = makeJointSkinStub({
    pelvis: [0, 0.18, 0.15],
    thighL: [-0.075, 0.18, 0.25],
    shinL: [-0.075, 0.18, 0.60],
    footL: [-0.075, 0.18, 0.95],
    thighR: [0.075, 0.18, 0.25],
    shinR: [0.075, 0.18, 0.60],
    footR: [0.075, 0.18, 0.95],
  });
  const rig = CUSTOM_EXERCISES['scissor-kicks'].buildRig(skin, 'male');

  // At frame = frames / 4 (phase = pi/2), both legs are at equal pitch -> yaw must spread them outward.
  rig.pose(skin, 15, { good: 1 });
  const footL15 = skin.pos('footL');
  const footR15 = skin.pos('footR');
  assert.ok(Math.abs(footL15[1] - footR15[1]) < 1e-5, 'expected legs level at quarter cycle');
  assert.ok(footL15[0] < -0.10, `expected left foot spread outward (X < -0.10), got ${footL15[0]}`);
  assert.ok(footR15[0] > 0.10, `expected right foot spread outward (X > 0.10), got ${footR15[0]}`);

  // At frame = 0 and 30, legs have clear vertical separation.
  rig.pose(skin, 0, { good: 1 });
  assert.ok(skin.pos('footL')[1] - skin.pos('footR')[1] > 0.20, 'expected vertical separation at frame 0');
  rig.pose(skin, 30, { good: 1 });
  assert.ok(skin.pos('footR')[1] - skin.pos('footL')[1] > 0.20, 'expected vertical separation at frame 30');
});

test('arsenal-inverted-leg-press sled tracks footMaxY and grab handles move with support posts', () => {
  const footJointIdx = 5; // footL
  const skin = makeJointSkinStub({
    gripL: [-0.28, 0.34, -0.64],
    gripR: [0.28, 0.34, -0.64],
  });
  // Inject two footL vertices: ankle at y=0.90, sole at y=1.20 (after -45deg rot + 0.28 lift we just read after pose).
  skin.spans = new Uint8Array([1, 1]);
  skin.bones = new Uint8Array([footJointIdx, footJointIdx]);
  skin.bind = new Float32Array([0, 0, 0, 1, 0, 0, 0, 1]);
  skin.points = new Float32Array([0, 0.90, -0.53, 0, 1.20, -0.53]);

  const rig = CUSTOM_EXERCISES['arsenal-inverted-leg-press'].buildRig(skin, 'male');
  rig.update(skin);

  // Sled is the Group with >= 10 child meshes (plate horns + footplates + bumpers).
  const sled = rig.group.children.find((c) => c.isGroup && c.children.length >= 6);
  assert.ok(sled, 'expected sled group');
  assert.ok(Math.abs(sled.position.y - (1.20 - 0.015)) < 1e-6, `expected sled tracking footMaxY-0.015, got ${sled.position.y}`);

  // Grab handles are the two Groups with 2 children (chrome grip + dark support post) and track grip joints.
  const handleGroups = rig.group.children.filter((c) => c.isGroup && c.children.length === 2);
  assert.equal(handleGroups.length, 2, 'expected 2 grouped grab handles with support posts');
  const kL = 12 * skin.propJoints[0];
  const kR = 12 * skin.propJoints[1];
  skin.now[kL + 3] = -0.32; skin.now[kL + 7] = 0.40; skin.now[kL + 11] = -0.58;
  skin.now[kR + 3] = 0.32; skin.now[kR + 7] = 0.20; skin.now[kR + 11] = -0.58;
  rig.update(skin);
  assert.ok(Math.abs(handleGroups[0].position.x - -0.32) < 1e-6);
  assert.ok(Math.abs(handleGroups[0].position.y - 0.40) < 1e-6);
  assert.ok(Math.abs(handleGroups[0].position.z - -0.58) < 1e-6);
  assert.ok(Math.abs(handleGroups[1].position.y - 0.26) < 1e-6, 'expected handle Y clamped >= 0.26');
});

test('hoist-rotating-crunch raises weight stack when hands crunch upward', () => {
  let handY = 0.79;
  const skin = makeJointSkinStub({}, {
    onPose(s) {
      const kL = 12 * s.propJoints[0];
      const kR = 12 * s.propJoints[1];
      s.now[kL + 3] = -0.18; s.now[kL + 7] = handY; s.now[kL + 11] = -0.74;
      s.now[kR + 3] = 0.18; s.now[kR + 7] = handY; s.now[kR + 11] = -0.74;
    },
  });
  const rig = CUSTOM_EXERCISES['hoist-rotating-crunch'].buildRig(skin, 'male');
  const getBlockY = () => {
    const block = rig.group.children.find((c) => c.isMesh && Math.abs(c.geometry.parameters?.width - 0.24) < 1e-4 && Math.abs(c.geometry.parameters?.height - 0.22) < 1e-4);
    assert.ok(block, 'expected weight stack moving block');
    return block.position.y;
  };

  handY = 0.79;
  rig.pose(skin, 0, { good: 1 });
  rig.update(skin);
  const restY = getBlockY();

  handY = 1.09;
  rig.pose(skin, 30, { good: 1 });
  rig.update(skin);
  const crunchY = getBlockY();

  assert.ok(crunchY > restY + 0.20, `expected stack to rise on crunch: rest=${restY}, crunch=${crunchY}`);
});

test('ab-wheel-rollout aligns handMid.y to wheelCenterY and lifts body', () => {
  const skin = makeJointSkinStub({
    gripL: [-0.15, 0.30, 0.50],
    gripR: [0.15, 0.30, 0.50],
    shinL: [-0.10, 0.075, -0.33], // right at kneePivot (0, 0.075, -0.33)
  });
  const rig = CUSTOM_EXERCISES['ab-wheel-rollout'].buildRig(skin, 'male');
  rig.pose(skin, 0, { good: 1 });
  const handMidY = (skin.pos('gripL')[1] + skin.pos('gripR')[1]) / 2;
  assert.ok(Math.abs(handMidY - 0.125) < 1e-3, `expected handMid.y ~= 0.125, got ${handMidY}`);
  // Knee pivot itself must be elevated by liftY (+0.08: 0.075 -> 0.155).
  assert.ok(Math.abs(skin.pos('shinL')[1] - 0.155) < 1e-4, `expected lifted knee pivot y=0.155, got ${skin.pos('shinL')[1]}`);
});

test('ab-coaster keeps carriage on curved rail and assisted-dip-machine clears shin sweep', () => {
  const shinJointIdx = 4; // shinL
  const skin = makeJointSkinStub({
    shinL: [-0.10, 0.35, 0.50],
    shinR: [0.10, 0.35, 0.50],
  });
  skin.spans = new Uint8Array([1]);
  skin.bones = new Uint8Array([shinJointIdx]);
  skin.bind = new Float32Array([0, 0, 0, 1]);
  skin.points = new Float32Array([-0.10, 0.30, 0.20]);

  const coaster = CUSTOM_EXERCISES['ab-coaster'].buildRig(skin, 'male');
  const carriage = coaster.group.children.find((c) => c.isGroup && c.children.length >= 4);
  assert.ok(carriage, 'expected knee carriage group');

  // Override bend() to keep our synthetic shin vertex fixed at each tested Z.
  skin.points[2] = 0.20;
  coaster.update(skin);
  const zLow = carriage.position.z;
  const rotLow = carriage.rotation.x;

  skin.points[2] = 0.80;
  coaster.update(skin);
  const zHigh = carriage.position.z;
  const yHigh = carriage.position.y;
  const rotHigh = carriage.rotation.x;

  assert.ok(zHigh > zLow + 0.40, `expected carriage to advance along rail: ${zLow} -> ${zHigh}`);
  assert.ok(yHigh > 0.40, `expected carriage to rise near front of rail, got ${yHigh}`);
  assert.ok(rotLow > 0 && rotHigh < 0, `expected tangent pitch sign flip across rail: low=${rotLow}, high=${rotHigh}`);

  const dip = CUSTOM_EXERCISES['assisted-dip-machine'].buildRig(skin, 'male');
  const guideRods = dip.group.children.filter(
    (c) => c.isMesh && Math.abs(c.geometry.parameters?.radiusTop - 0.016) < 1e-4 && Math.abs(c.geometry.parameters?.height - 1.38) < 1e-4,
  );
  assert.equal(guideRods.length, 2, 'expected 2 chrome guide rods');
  for (const rod of guideRods) {
    assert.ok(Math.abs(rod.position.x) >= 0.30, `expected guide rod outside |x| >= 0.30, got ${rod.position.x}`);
  }
});

test('all refactored custom rigs lock planes and keep machine arms rigid without stretching', () => {
  const makeFullArmSkin = (poses) => {
    const names = [
      'pelvis', 'chest', 'head',
      'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
      'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
    ];
    const idx = (n) => names.indexOf(n);
    const now = new Float64Array(names.length * 12);
    const setPos = (i, x, y, z) => {
      const k = i * 12;
      now[k] = 1; now[k + 5] = 1; now[k + 10] = 1;
      now[k + 3] = x; now[k + 7] = y; now[k + 11] = z;
    };
    return {
      joints: names.map((name) => ({ name })),
      propJoints: [idx('gripL'), idx('gripR')],
      now,
      frames: poses.length,
      pose(frame, _weights, skipBend) {
        now.fill(0);
        setPos(idx('chest'), 0, 1.1, 0);
        const p = poses[frame % poses.length];
        for (const side of [-1, 1]) {
          const s = side < 0 ? 'L' : 'R';
          setPos(idx(`upper${s}`), side * 0.18, p.shY ?? 1.38, p.shZ ?? -0.05);
          setPos(idx(`fore0${s}`), side * (p.x * 0.8), (p.y + (p.shY ?? 1.38)) / 2, p.z);
          setPos(idx(`fore1${s}`), side * (p.x * 0.9), (p.y + (p.shY ?? 1.38)) / 2, p.z);
          setPos(idx(`fore2${s}`), side * p.x, p.y, p.z);
          setPos(idx(`grip${s}`), side * p.x, p.y, p.z);
        }
        if (!skipBend) { this.bend(); this.shade(); }
      },
      bend() {},
      shade() {},
      hold(j, pos, quat) {
        const k = j * 12;
        pos.set(now[k + 3], now[k + 7], now[k + 11]);
        quat.identity();
      },
      pos(name) {
        const k = idx(name) * 12;
        return [now[k + 3], now[k + 7], now[k + 11]];
      },
    };
  };

  // 1) standing-machine-shoulder-press: locks X & Z, carriage moves vertically with zero stretch
  for (const sex of ['male', 'female']) {
    const f = sex === 'female';
    const skin = makeFullArmSkin([
      { x: f ? 0.27 : 0.34, y: f ? 1.45 : 1.52, z: 0.01, shY: f ? 1.35 : 1.44, shZ: -0.06 },
      { x: f ? 0.18 : 0.24, y: f ? 1.72 : 1.80, z: -0.02, shY: f ? 1.35 : 1.44, shZ: -0.06 },
      { x: f ? 0.11 : 0.16, y: f ? 1.97 : 2.07, z: -0.05, shY: f ? 1.35 : 1.44, shZ: -0.06 },
    ]);
    const rig = CUSTOM_EXERCISES['standing-machine-shoulder-press'].buildRig(skin, sex);
    const carriage = rig.group.getObjectByName('pressCarriage');
    assert.ok(carriage);
    const xs = [], zs = [], ys = [];
    for (let i = 0; i < skin.frames; i++) {
      rig.pose(skin, i, { good: 1 });
      rig.update(skin);
      const gl = skin.pos('gripL');
      xs.push(gl[0]); zs.push(gl[2]); ys.push(carriage.position.y);
    }
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.005, `${sex} press X span too large`);
    assert.ok(Math.max(...zs) - Math.min(...zs) < 0.005, `${sex} press Z span too large`);
    assert.ok(ys[2] > ys[0] + 0.40, `${sex} press carriage must rise cleanly`);
  }

  // 2) arsenal-laying-pec-fly: locks Z, rotates rigid armPivot (zero radial beam scaling)
  for (const sex of ['male', 'female']) {
    const f = sex === 'female';
    const skin = makeFullArmSkin([
      { x: f ? 0.08 : 0.12, y: f ? 1.10 : 1.17, z: -0.42, shY: f ? 0.55 : 0.58, shZ: -0.39 },
      { x: f ? 0.41 : 0.48, y: f ? 0.96 : 1.01, z: -0.38, shY: f ? 0.55 : 0.58, shZ: -0.39 },
      { x: f ? 0.67 : 0.75, y: f ? 0.66 : 0.72, z: -0.36, shY: f ? 0.55 : 0.58, shZ: -0.39 },
    ]);
    const rig = CUSTOM_EXERCISES['arsenal-laying-pec-fly'].buildRig(skin, sex);
    const beam = rig.group.getObjectByName('radialBeamL');
    const pivot = rig.group.getObjectByName('armPivotL');
    assert.ok(beam && pivot);
    const zs = [], scales = [], rots = [];
    for (let i = 0; i < skin.frames; i++) {
      rig.pose(skin, i, { good: 1 });
      rig.update(skin);
      zs.push(skin.pos('gripL')[2]);
      scales.push(beam.scale.y);
      rots.push(pivot.rotation.z);
    }
    assert.ok(Math.max(...zs) - Math.min(...zs) < 0.005, `${sex} pec fly Z span too large`);
    assert.ok(Math.max(...scales) - Math.min(...scales) < 1e-6, `${sex} pec fly beam must never stretch`);
    assert.ok(Math.abs(rots[2] - rots[0]) > 0.8, `${sex} pec fly arm must swing`);
  }

  // 3) arsenal-standing-lateral-raise: locks Z, keeps armBeam & armHandle at constant length
  for (const sex of ['male', 'female']) {
    const f = sex === 'female';
    const skin = makeFullArmSkin([
      { x: f ? 0.24 : 0.28, y: f ? 0.80 : 0.82, z: 0.06, shY: f ? 1.35 : 1.41, shZ: 0.0 },
      { x: f ? 0.58 : 0.66, y: f ? 1.05 : 1.12, z: 0.01, shY: f ? 1.35 : 1.41, shZ: 0.0 },
      { x: f ? 0.68 : 0.77, y: f ? 1.34 : 1.40, z: -0.02, shY: f ? 1.35 : 1.41, shZ: 0.0 },
    ]);
    const rig = CUSTOM_EXERCISES['arsenal-standing-lateral-raise'].buildRig(skin, sex);
    const beam = rig.group.getObjectByName('armBeamL');
    const handle = rig.group.getObjectByName('armHandleL');
    assert.ok(beam && handle);
    const zs = [], bScales = [], hScales = [];
    for (let i = 0; i < skin.frames; i++) {
      rig.pose(skin, i, { good: 1 });
      rig.update(skin);
      zs.push(skin.pos('gripL')[2]);
      bScales.push(beam.scale.y);
      hScales.push(handle.scale.y);
    }
    assert.ok(Math.max(...zs) - Math.min(...zs) < 0.005, `${sex} lat raise Z span too large`);
    assert.ok(Math.max(...bScales) - Math.min(...bScales) < 1e-6, `${sex} lat raise beam must never stretch`);
    assert.ok(Math.max(...hScales) - Math.min(...hScales) < 1e-6, `${sex} lat raise handle must never stretch`);
  }

  // 4) hoist-rotating-crunch / oblique: rigid rotating armPivot (zero beam scaling)
  for (const id of ['hoist-rotating-crunch', 'hoist-oblique-crunch']) {
    const skin = makeFullArmSkin([
      { x: 0.184, y: 0.788, z: -0.742 },
      { x: 0.184, y: 1.015, z: -0.573 },
      { x: 0.184, y: 1.094, z: -0.389 },
    ]);
    const rig = CUSTOM_EXERCISES[id].buildRig(skin, 'male');
    const beam = rig.group.getObjectByName('crunchBeamL');
    const pivot = rig.group.getObjectByName('armPivotL');
    assert.ok(beam && pivot);
    const scales = [], rots = [];
    for (let i = 0; i < skin.frames; i++) {
      rig.pose(skin, i, { good: 1 });
      rig.update(skin);
      scales.push(beam.scale.y);
      rots.push(pivot.rotation.x);
    }
    assert.ok(Math.max(...scales) - Math.min(...scales) < 1e-6, `${id} beam must never stretch`);
    assert.ok(rots[2] - rots[0] > 0.8, `${id} armPivot must rotate forward on crunch`);
  }

  // 5) dual-low-pulley-curl: locks lateral X wobble
  for (const sex of ['male', 'female']) {
    const skin = makeFullArmSkin([
      { x: 0.30, y: 0.82, z: -0.10, shY: 1.38, shZ: -0.10 },
      { x: 0.33, y: 0.95, z: 0.08, shY: 1.38, shZ: -0.10 },
      { x: 0.22, y: 1.38, z: 0.10, shY: 1.38, shZ: -0.10 },
    ]);
    const rig = CUSTOM_EXERCISES['dual-low-pulley-curl'].buildRig(skin, sex);
    const xs = [];
    for (let i = 0; i < skin.frames; i++) {
      rig.pose(skin, i, { good: 1 });
      rig.update(skin);
      xs.push(skin.pos('gripL')[0]);
    }
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.005, `${sex} dual pulley curl X span too large`);
  }
});

test('POSE_STABILIZERS eliminates lateral wobble and updates skin.ends safely on all 6 upstream clips', () => {
  const expectedKeys = [
    'kneeling-cable-crunch',
    'band-shoulder-dislocates',
    'dumbbell-curl',
    'dumbbell-hammer-curl',
    'dumbbell-incline-curl',
    'bayesian-curl',
  ];
  assert.deepEqual(Object.keys(POSE_STABILIZERS).sort(), expectedKeys.sort());

  const makeStabSkin = (poses, endsLen = 0) => {
    const names = [
      'pelvis', 'chest', 'head',
      'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
      'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
    ];
    const idx = (n) => names.indexOf(n);
    const now = new Float64Array(names.length * 12);
    const setPos = (i, x, y, z) => {
      const k = i * 12;
      now[k] = 1; now[k + 5] = 1; now[k + 10] = 1;
      now[k + 3] = x; now[k + 7] = y; now[k + 11] = z;
    };
    const ends = new Float32Array(endsLen);
    return {
      joints: names.map((name) => ({ name })),
      propJoints: [idx('gripL'), idx('gripR')],
      now,
      ends,
      frames: poses.length,
      pose(frame, _weights, skipBend) {
        now.fill(0);
        const p = poses[frame % poses.length];
        setPos(idx('chest'), 0, p.cY ?? 1.1, p.cZ ?? 0);
        if (endsLen >= 36) {
          ends[0] = 0; ends[1] = 1.3; ends[2] = -0.1;
          ends[3] = -p.x; ends[4] = p.y; ends[5] = p.z;
          ends[18] = 0; ends[19] = 1.3; ends[20] = -0.1;
          ends[21] = p.x; ends[22] = p.y; ends[23] = p.z;
        } else if (endsLen >= 18) {
          ends[0] = -p.x; ends[1] = p.y; ends[2] = p.z;
          ends[3] = p.x; ends[4] = p.y; ends[5] = p.z;
        }
        for (const side of [-1, 1]) {
          const s = side < 0 ? 'L' : 'R';
          setPos(idx(`upper${s}`), side * 0.18, p.shY ?? 1.38, p.shZ ?? -0.05);
          setPos(idx(`fore0${s}`), side * (p.x * 0.8), (p.y + (p.shY ?? 1.38)) / 2, p.z);
          setPos(idx(`fore1${s}`), side * (p.x * 0.9), (p.y + (p.shY ?? 1.38)) / 2, p.z);
          setPos(idx(`fore2${s}`), side * p.x, p.y, p.z);
          setPos(idx(`grip${s}`), side * p.x, p.y, p.z);
        }
        if (!skipBend) { this.bend(); this.shade(); }
      },
      bend() {},
      shade() {},
      hold(j, pos, quat) {
        const k = j * 12;
        pos.set(now[k + 3], now[k + 7], now[k + 11]);
        quat.identity();
      },
      pos(name) {
        const k = idx(name) * 12;
        return [now[k + 3], now[k + 7], now[k + 11]];
      },
    };
  };

  // Chest-locked cable crunch keeps rope width constant across 48 cm raw flap
  {
    const skin = makeStabSkin([
      { x: 0.16, y: 1.11, z: -0.28, cY: 1.0, cZ: -0.35 },
      { x: 0.40, y: 0.78, z: 0.04, cY: 0.78, cZ: -0.15 },
      { x: 0.17, y: 0.55, z: 0.07, cY: 0.62, cZ: -0.08 },
    ], 42);
    const stab = POSE_STABILIZERS['kneeling-cable-crunch'](skin, 'male');
    const widths = [];
    for (let i = 0; i < skin.frames; i++) {
      stab.pose(skin, i, { good: 1 });
      widths.push(Math.abs(skin.ends[21] - skin.ends[3]));
      for (const v of skin.ends) assert.ok(Number.isFinite(v), 'NaN in cable crunch ends');
    }
    assert.ok(Math.max(...widths) - Math.min(...widths) < 0.005, `cable crunch rope width fluctuated: ${widths}`);
  }

  // Band shoulder dislocates locks X and updates band endpoints
  {
    const skin = makeStabSkin([
      { x: 0.40, y: 0.86, z: 0.12, shY: 1.44, shZ: 0 },
      { x: 0.57, y: 1.67, z: -0.40, shY: 1.44, shZ: 0 },
      { x: 0.45, y: 0.89, z: -0.17, shY: 1.44, shZ: 0 },
    ], 18);
    const stab = POSE_STABILIZERS['band-shoulder-dislocates'](skin, 'male');
    const xs = [];
    for (let i = 0; i < skin.frames; i++) {
      stab.pose(skin, i, { good: 1 });
      xs.push(skin.ends[0]);
      for (const v of skin.ends) assert.ok(Number.isFinite(v), 'NaN in band dislocates ends');
    }
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.005, `band dislocates X wobbled: ${xs}`);
  }

  // Standing/incline/bayesian curls lock X (and bayesian shifts stirrup ends)
  for (const id of ['dumbbell-curl', 'dumbbell-hammer-curl', 'dumbbell-incline-curl', 'bayesian-curl']) {
    const isBayes = id === 'bayesian-curl';
    const skin = makeStabSkin([
      { x: 0.30, y: 0.82, z: -0.10, shY: id === 'dumbbell-incline-curl' ? 0.88 : 1.38, shZ: id === 'bayesian-curl' ? 0.44 : -0.10 },
      { x: 0.34, y: 1.05, z: 0.18, shY: id === 'dumbbell-incline-curl' ? 0.88 : 1.38, shZ: id === 'bayesian-curl' ? 0.44 : -0.10 },
      { x: 0.21, y: 1.36, z: 0.10, shY: id === 'dumbbell-incline-curl' ? 0.88 : 1.38, shZ: id === 'bayesian-curl' ? 0.44 : -0.10 },
    ], isBayes ? 24 : 0);
    const stab = POSE_STABILIZERS[id](skin, 'male');
    const xs = [];
    for (let i = 0; i < skin.frames; i++) {
      stab.pose(skin, i, { good: 1 });
      xs.push(skin.pos('gripL')[0]);
      if (isBayes) for (const v of skin.ends) assert.ok(Number.isFinite(v), 'NaN in bayesian ends');
    }
    assert.ok(Math.max(...xs) - Math.min(...xs) < 0.005, `${id} X wobbled: ${xs}`);
  }
});

test('Library.skinImage extracts RGBA pixels before revoking blobUrl and rejects all-black decode', async () => {
  const origFetch = globalThis.fetch;
  const origDoc = globalThis.document;
  const origImage = globalThis.Image;
  const origCreate = URL.createObjectURL;
  const origRevoke = URL.revokeObjectURL;

  const events = [];
  let pixelFill = 210;
  let blackLeftEdge = false;
  let imgW = 4;
  let imgH = 4;
  let canvasCount = 0;

  globalThis.fetch = async () => new Response(new Uint8Array([1, 2, 3]), {
    status: 200,
    headers: { 'content-type': 'image/jpeg' },
  });
  URL.createObjectURL = () => 'blob:test-skin';
  URL.revokeObjectURL = (u) => events.push(`revoke:${u}`);
  globalThis.Image = class FakeImage {
    constructor() {
      this.naturalWidth = imgW;
      this.naturalHeight = imgH;
      this.decoding = '';
    }
    set src(v) {
      this._src = v;
      events.push(`src:${v}`);
      queueMicrotask(() => this.onload?.());
    }
    async decode() {
      events.push('decode');
    }
  };
  globalThis.document = {
    createElement(tag) {
      assert.equal(tag, 'canvas');
      canvasCount += 1;
      return {
        width: 0,
        height: 0,
        getContext(kind) {
          assert.equal(kind, '2d');
          return {
            drawImage() { events.push('drawImage'); },
            getImageData(_x, _y, w, h) {
              events.push('getImageData');
              const data = new Uint8ClampedArray(w * h * 4);
              for (let y = 0; y < h; y++) {
                for (let x = 0; x < w; x++) {
                  const i = (y * w + x) * 4;
                  const val = blackLeftEdge && x === 0 ? 0 : pixelFill;
                  data[i] = val;
                  data[i + 1] = val;
                  data[i + 2] = val;
                  data[i + 3] = 255;
                }
              }
              return { data };
            },
          };
        },
      };
    },
  };

  try {
    const lib = new Library(['https://test.local/3d']);
    const asset = await lib.skinImage('male');
    assert.equal(asset.width, 4);
    assert.equal(asset.height, 4);
    assert.ok(asset.data instanceof Uint8Array);
    assert.equal(asset.data[0], 210);
    const drawIdx = events.indexOf('drawImage');
    const getIdx = events.indexOf('getImageData');
    const revIdx = events.indexOf('revoke:blob:test-skin');
    assert.ok(drawIdx >= 0 && getIdx > drawIdx && revIdx > getIdx, `expected drawImage -> getImageData -> revoke, got ${events.join(', ')}`);

    // Power-of-two image with black x=0 border and bright interior must pass 2D grid check.
    imgW = 16;
    imgH = 16;
    blackLeftEdge = true;
    const bordered = await lib.skinImage('bordered');
    assert.equal(bordered.width, 16);
    assert.equal(bordered.data[0], 0);
    blackLeftEdge = false;

    // Zero-dimension image must reject before allocating any canvas.
    imgW = 0;
    imgH = 0;
    const beforeZeroCanvas = canvasCount;
    await assert.rejects(() => lib.skinImage('zero'), /zero dimensions/);
    assert.equal(canvasCount, beforeZeroCanvas, '0x0 image must throw before canvas allocation');
    assert.equal(lib.skinImages.has('zero'), false);

    // All-black decode must reject instead of caching a black texture.
    imgW = 4;
    imgH = 4;
    pixelFill = 0;
    await assert.rejects(() => lib.skinImage('female'), /empty black pixels/);
    assert.equal(lib.skinImages.has('female'), false, 'failed black decode should be evicted from cache');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDoc;
    globalThis.Image = origImage;
    URL.createObjectURL = origCreate;
    URL.revokeObjectURL = origRevoke;
  }
});

test('prewarm3d never creates detached WebGL canvases even when warmWebGL is true', async () => {
  const origFetch = globalThis.fetch;
  const origDoc = globalThis.document;
  let glProbes = 0;
  globalThis.fetch = async () => new Response('err', { status: 503 });
  globalThis.document = {
    createElement(tag) {
      glProbes += 1;
      throw new Error(`unexpected detached element creation: ${tag}`);
    },
  };
  try {
    const lib = new Library(['https://test.local/3d']);
    await prewarm3d({
      slugs: ['dual-low-pulley-curl'],
      sex: 'male',
      warmWebGL: true,
      library: lib,
      connection: { saveData: false },
    });
    assert.equal(glProbes, 0, 'prewarm3d must not create detached WebGL canvases');
  } finally {
    globalThis.fetch = origFetch;
    globalThis.document = origDoc;
  }
});
