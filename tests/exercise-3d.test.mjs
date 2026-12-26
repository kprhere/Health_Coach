import test from 'node:test';
import assert from 'node:assert/strict';

import {
  CACHE_3D,
  CUSTOM_EXERCISES,
  DATA_BASES,
  buildArsenalLateralRaise,
  fetch3d,
  loadCatalog,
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
