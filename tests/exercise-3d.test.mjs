import test from 'node:test';
import assert from 'node:assert/strict';

import * as THREE from 'three';

import {
  CACHE_3D,
  CUSTOM_EXERCISES,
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

test('every CUSTOM_EXERCISES rig builds and updates cleanly for male and female', () => {
  const jointNames = [
    'pelvis', 'chest', 'head',
    'thighL', 'shinL', 'footL', 'upperL', 'fore0L', 'fore1L', 'fore2L', 'gripL',
    'thighR', 'shinR', 'footR', 'upperR', 'fore0R', 'fore1R', 'fore2R', 'gripR',
  ];
  const slugs = Object.keys(CUSTOM_EXERCISES);
  assert.equal(slugs.length, 16, `expected 16 custom exercises, got ${slugs.length}: ${slugs.join(', ')}`);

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
