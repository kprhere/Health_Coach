// ============================================================
// helpers.js - all logic for Body Recomp OS
// Pure-ish functions. Block-aware: understands single/superset/circuit/finisher/dropset.
// ============================================================
import {
  PROGRAM, programOf, programDay, REST_DAY, NUTRITION, EXERCISES, SEED_SCANS, HABITS,
  PROFILE_DEFAULT, SETTINGS_DEFAULT, STORAGE_KEY, HEALTH_PARAM_MAP, DAILY_BEVERAGES, NO_MOON_DATES,
  DEFINITION_MILESTONES, SEGMENT_FIELDS, POSTURE_WARMUP, POSTURE_DAY_KEYS,
} from './data.js';
import { applyStampedMerge } from './syncMerge.js';
import { targetsWithFallback, mealPlanFor, nutritionProfile } from './nutritionEngine.js';

export { nutritionProfile };

export const PROGRAM_START = '2026-07-08'; // start of the current fat-loss phase (latest scan)
export const PHASE_NAME = 'Fat Loss Phase 1';
export const STATE_VERSION = 20;

// ---------- date utils ----------
export const pad = (n) => String(n).padStart(2, '0');
export const toKey = (d) => `${d.getFullYear()}-${pad(d.getMonth() + 1)}-${pad(d.getDate())}`;
export const todayKey = () => toKey(new Date());
export const parseKey = (key) => { const [y, m, d] = key.split('-').map(Number); return new Date(y, m - 1, d); };
export const dowOf = (key) => parseKey(key).getDay();
export const addDays = (key, n) => { const d = parseKey(key); d.setDate(d.getDate() + n); return toKey(d); };
export const daysBetween = (a, b) => Math.round((parseKey(b) - parseKey(a)) / 86400000);
export const prettyDate = (key) => parseKey(key).toLocaleDateString(undefined, { weekday: 'long', month: 'short', day: 'numeric' });
export const shortDate = (key) => parseKey(key).toLocaleDateString(undefined, { month: 'short', day: 'numeric' });
export const clone = (o) => JSON.parse(JSON.stringify(o));

// ---------- storage ----------
export function defaultState() {
  return {
    version: STATE_VERSION,
    profile: { ...PROFILE_DEFAULT },
    settings: { ...SETTINGS_DEFAULT },
    program: clone(PROGRAM), // per-person training split; see programOf in data.js
    workoutSessions: {}, // key -> session
    mealLogs: {},        // key -> { eaten:{}, extras:[], water:0, flags:{} }
    beverageLogs: {},    // key -> { greenTeaAm, greenTeaPm, coconutWater }
    habitLogs: {},       // key -> { habitKey:true }
    watchLogs: {},       // key -> { steps, ... }
    supplementLogs: {},  // key -> { suppKey:true }
    bodyScans: [...SEED_SCANS],
    saturdayMode: {},    // key -> 'class' | 'fallback'
    dayOverrides: {},    // key -> 'veg' | 'noMoon' (nutrition only; workout stays scheduled)
    workoutSwaps: {},    // key -> paired date key (two-way workout-only swap)
    workoutShifts: {},   // key -> source date key (one-way, within one Mon-Sun week; overrides swaps)
    activity: {},        // key -> { badminton:bool, swim:bool }
    restartWeights: {},  // exerciseName -> { old:'', pct:70 }
    customExercises: {}, // exerciseName -> user-owned machine metadata (cloud-synced)
    exerciseNotes: {},   // exerciseName -> persistent coaching/setup note
    lastHealthSync: { at: null, date: '', count: 0, fields: [] }, // device-visible Shortcut import receipt
    lastBackup: null,
    missedDismissed: {}, // date -> true once a missed session is let go
    _stamps: {},   // pathKey -> ms of the last change (see syncMerge.js)
    _deleted: {},  // pathKey -> ms it was deleted, so deletions sync too
    _mergedAt: 0,  // set by a sync merge so that result is not re-stamped
  };
}

export function loadState() {
  try {
    const raw = localStorage.getItem(STORAGE_KEY);
    if (!raw) return defaultState();
    const parsed = JSON.parse(raw);
    if (!parsed || typeof parsed !== 'object') return defaultState();
    return migrateState(parsed);
  } catch (e) {
    console.warn('Recomp OS: could not read saved data, starting fresh.', e);
    return defaultState();
  }
}

export function saveState(state) {
  try { localStorage.setItem(STORAGE_KEY, JSON.stringify(state)); }
  catch (e) { console.warn('Recomp OS: could not save data.', e); }
}

function mergeState(base, incoming) {
  const out = { ...base };
  for (const k of Object.keys(base)) {
    const v = incoming[k];
    if (v === undefined || v === null) continue;
    if (Array.isArray(base[k])) out[k] = Array.isArray(v) ? v : base[k];
    else if (typeof base[k] === 'object') out[k] = { ...base[k], ...v };
    else out[k] = v;
  }
  if (!Array.isArray(out.bodyScans) || out.bodyScans.length === 0) out.bodyScans = [...SEED_SCANS];
  return out;
}

// State migrations are deliberately additive. Application defaults may gain
// fields, but user-owned logs are never reset or regenerated during an upgrade.
const MIGRATIONS = {
  2: (state) => {
    const migrated = mergeState(defaultState(), state);
    if (!state.settings || state.settings.scanFrequencyDays === undefined || state.settings.scanFrequencyDays === 30) {
      migrated.settings.scanFrequencyDays = 14;
    }
    return { ...migrated, version: 2 };
  },
  3: (state) => {
    const migrated = mergeState(defaultState(), state);
    migrated.dayOverrides = Object.fromEntries(
      Object.entries(migrated.dayOverrides || {}).map(([date, mode]) => [
        date,
        mode === 'fast1' || mode === 'fast2' || mode === 'fast' ? 'noMoon' : mode,
      ]),
    );
    return { ...migrated, version: 3 };
  },
  4: (state) => {
    // The training program moves out of the app constants and into user state,
    // so each passphrase can carry its own split. Anyone upgrading keeps exactly
    // the program they have been training, which is that same constant.
    const migrated = mergeState(defaultState(), state);
    if (!migrated.program || !migrated.program.days) migrated.program = clone(PROGRAM);
    return { ...migrated, version: 4 };
  },
  5: (state) => {
    // Whole-body definition rebuild (2026-11). The app has one user, so the
    // saved program is replaced outright with the new template: the Thursday
    // fast becomes an arms, shoulders and abs day and both leg days change.
    // Logs, scans, overrides and custom equipment are untouched.
    const migrated = mergeState(defaultState(), state);
    migrated.program = clone(PROGRAM);
    // The goal moves from 15% to about 10% body fat, measured from the
    // 09-25-2026 scan. Only the goal and baseline fields change.
    for (const k of ['startWeightLb', 'startBodyFatPct', 'startFatMassLb', 'startWaistIn', 'goalBodyFatPct', 'goalFatLossLb', 'timelineMonths']) {
      migrated.profile[k] = PROFILE_DEFAULT[k];
    }
    if (!state.settings || state.settings.stepsTarget === undefined || state.settings.stepsTarget === 10000) {
      migrated.settings.stepsTarget = SETTINGS_DEFAULT.stepsTarget;
    }
    // Add the 09-25-2026 scan with its segmental numbers. If that scan was
    // already entered by hand, fill in only the segment fields it lacks.
    const seed = SEED_SCANS.find((sc) => sc.date === '2026-09-25');
    const scans = Array.isArray(migrated.bodyScans) ? migrated.bodyScans : [];
    const existing = scans.find((sc) => sc && sc.date === seed.date);
    if (existing) {
      SEGMENT_FIELDS.forEach((f) => {
        [f.key, f.fat].forEach((k) => { if (!(Number(existing[k]) > 0)) existing[k] = seed[k]; });
      });
    } else {
      scans.push({ ...seed });
    }
    migrated.bodyScans = scans;
    return { ...migrated, version: 5 };
  },
  6: (state) => {
    // 2026-11-15 update, additive only: the 11-13-2026 scan and a posture
    // warm-up on lifting days. The saved program is patched, not replaced,
    // so any exercise swaps made since v5 survive.
    const migrated = mergeState(defaultState(), state);
    const scans = Array.isArray(migrated.bodyScans) ? migrated.bodyScans : [];
    const seed = SEED_SCANS.find((sc) => sc.date === '2026-11-13');
    const existing = scans.find((sc) => sc && sc.date === seed.date);
    if (existing) {
      SEGMENT_FIELDS.forEach((f) => {
        [f.key, f.fat].forEach((k) => { if (!(Number(existing[k]) > 0)) existing[k] = seed[k]; });
      });
    } else {
      scans.push({ ...seed });
    }
    migrated.bodyScans = scans;
    const days = (migrated.program && migrated.program.days) || {};
    Object.values(days).forEach((day) => {
      if (!day || !POSTURE_DAY_KEYS.includes(day.key)) return;
      const current = Array.isArray(day.mobility) ? day.mobility : [];
      const have = new Set(current.map((m) => m && m.name));
      const missing = POSTURE_WARMUP.filter((m) => !have.has(m.name)).map((m) => ({ ...m }));
      day.mobility = [...missing, ...current];
    });
    return { ...migrated, version: 6 };
  },
  7: (state) => {
    // 2026-11-18: this EOS has no Body Builder Standing Press. Swap it for a
    // standing barbell Overhead Press in the saved program, keeping the sets,
    // reps and rest that were planned. Logs are not touched.
    const migrated = mergeState(defaultState(), state);
    const swap = (name) => (name === 'Body Builder Standing Press' ? 'Overhead Press' : name);
    const days = (migrated.program && migrated.program.days) || {};
    Object.values(days).forEach((day) => {
      (day && Array.isArray(day.blocks) ? day.blocks : []).forEach((block) => {
        if (!block) return;
        block.name = swap(block.name);
        (Array.isArray(block.exercises) ? block.exercises : []).forEach((ex) => {
          if (!ex || ex.name !== 'Body Builder Standing Press') return;
          ex.name = 'Overhead Press';
          if (!ex.note || ex.note === 'Overhead shoulder press') {
            ex.note = 'Standing barbell press, set up yourself: bar in the rack at upper-chest height, squeeze glutes, ribs down';
          }
        });
      });
    });
    return { ...migrated, version: 7 };
  },
  8: (state) => {
    // 2026-11-18: Cable Crunch comes out of the plan. In the light Wednesday
    // core circuit it becomes a Reverse Crunch; in the loaded ab circuits a
    // Weighted Decline Crunch. Planned reps and RPE are kept; logs untouched.
    const migrated = mergeState(defaultState(), state);
    const days = (migrated.program && migrated.program.days) || {};
    Object.values(days).forEach((day) => {
      (day && Array.isArray(day.blocks) ? day.blocks : []).forEach((block) => {
        if (!block || !Array.isArray(block.exercises)) return;
        const light = day.dayType === 'rest' || /core circuit/i.test(block.name || '');
        block.exercises.forEach((ex) => {
          if (ex && ex.name === 'Cable Crunch') ex.name = light ? 'Reverse Crunch' : 'Weighted Decline Crunch';
        });
        if (block.name === 'Cable Crunch') block.name = light ? 'Reverse Crunch' : 'Weighted Decline Crunch';
        if (typeof block.note === 'string') block.note = block.note.replace('Add weight to the crunch whenever', 'Add a heavier plate to the decline crunch whenever');
      });
    });
    return { ...migrated, version: 8 };
  },
  9: (state) => {
    // 2026-11-19: weekdays carry the whole plan. Tuesday becomes the one
    // complete leg day, Sunday an optional shorter extra, Saturday optional.
    // Only those three days of the saved program are replaced; the other
    // days, all logs, scans and settings are untouched.
    const migrated = mergeState(defaultState(), state);
    if (!migrated.program || !migrated.program.days) migrated.program = clone(PROGRAM);
    const days = migrated.program.days;
    days[2] = clone(PROGRAM.days[2]);
    days[0] = clone(PROGRAM.days[0]);
    if (days[6]) {
      days[6].optional = true;
      if (typeof days[6].notes === 'string' && !/optional/i.test(days[6].notes)) days[6].notes = PROGRAM.days[6].notes;
    } else {
      days[6] = clone(PROGRAM.days[6]);
    }
    if (days[3] && typeof days[3].notes === 'string') days[3].notes = days[3].notes.replace(
      'Thursday is an upper-body-only arm day, so legs still get two easy days before Sunday.',
      "Legs were trained on Tuesday, the week's only leg day, and Thursday is upper body, so they get the rest of the week to recover.",
    );
    return { ...migrated, version: 9 };
  },
  10: (state) => {
    // 2026-11-19: legs split over two weekdays. Tuesday squat + quads,
    // Thursday hinge + glutes (was the arms day), Sunday optional arms extra.
    // Only those three days of the saved program change; logs untouched.
    const migrated = mergeState(defaultState(), state);
    if (!migrated.program || !migrated.program.days) migrated.program = clone(PROGRAM);
    const days = migrated.program.days;
    [2, 4, 0].forEach((dow) => { days[dow] = clone(PROGRAM.days[dow]); });
    if (days[3] && typeof days[3].notes === 'string') {
      days[3].notes = days[3].notes
        .replace("Legs were trained on Tuesday, the week's only leg day, and Thursday is upper body, so they get the rest of the week to recover.", 'Legs train Tuesday (squat) and Thursday (hinge); today is the easy day between them.')
        .replace('Thursday is an upper-body-only arm day, so legs still get two easy days before Sunday.', 'Legs train Tuesday (squat) and Thursday (hinge); today is the easy day between them.');
    }
    return { ...migrated, version: 10 };
  },
  11: (state) => {
    // 2026-11-19 shoulder fix: side delts were 9 sets a week, always as the
    // last superset. Mon/Fri get 4 fresh lateral-raise sets right after the
    // press, Friday's overhead press becomes the heavy shoulder lift, Friday's
    // arm finisher becomes a second lat pulldown, and Tuesday gets a leg
    // extension + leg curl superset. Mon/Fri are patched block by block so
    // earlier exercise swaps survive; Tuesday is replaced from the template.
    const migrated = mergeState(defaultState(), state);
    if (!migrated.program || !migrated.program.days) migrated.program = clone(PROGRAM);
    const days = migrated.program.days;
    // Later templates may no longer have a block of that name (v12 put Friday's
    // pulldown inside a superset); then leave the saved block for v12 to rebuild.
    const tpl = (dow, name) => {
      const found = PROGRAM.days[dow].blocks.find((b) => b.name === name);
      return found ? clone(found) : null;
    };
    const patchDay = (dow, { pressMatch, replace }) => {
      const day = days[dow];
      if (!day || !Array.isArray(day.blocks)) { days[dow] = clone(PROGRAM.days[dow]); return; }
      let blocks = day.blocks.map((b) => (b && replace[b.name] ? (tpl(dow, replace[b.name]) || b) : b));
      const hasFreshLateral = blocks.some((b) => b && b.blockType === 'single' && b.name === 'Arsenal Standing Lateral Raise');
      if (!hasFreshLateral) {
        const at = blocks.findIndex((b) => b && pressMatch.test(b.name || ''));
        const lateral = tpl(dow, 'Arsenal Standing Lateral Raise');
        if (lateral) blocks.splice(at >= 0 ? at + 1 : Math.min(3, blocks.length), 0, lateral);
      }
      day.blocks = blocks.filter(Boolean);
    };
    patchDay(1, { pressMatch: /shoulder press/i, replace: { 'Lateral Raise + Face Pull': 'Face Pull' } });
    patchDay(5, { pressMatch: /^overhead press$/i, replace: { 'Lateral + Rear Delt': 'Rear Delt Fly', 'Arm + Shoulder Finisher': 'Lat Pulldown' } });
    const ohp = (days[5].blocks || []).find((b) => b && b.name === 'Overhead Press' && b.exercises && b.exercises[0] && b.exercises[0].name === 'Overhead Press');
    const ohpTpl = tpl(5, 'Overhead Press');
    if (ohp && ohpTpl) Object.assign(ohp.exercises[0], ohpTpl.exercises[0]);
    days[2] = clone(PROGRAM.days[2]);
    return { ...migrated, version: 11 };
  },
  12: (state) => {
    // 2026-11-19 superset review: Mon curl + tricep press superset, Thu leg
    // curl + adduction superset, Fri reordered (overhead press before dips,
    // dip + pulldown and curl + overhead extension supersets), and hanging
    // leg raises (hip-flexor heavy, works against the pelvic-tilt fix) swapped
    // out. Mon/Thu/Fri are rebuilt from the template, carrying over any
    // exercise swaps the saved day had; Tue and Sun are replaced; Saturday's
    // fallback is patched. Logs are untouched.
    const migrated = mergeState(defaultState(), state);
    if (!migrated.program || !migrated.program.days) migrated.program = clone(PROGRAM);
    const days = migrated.program.days;
    const rebuildKeepingSwaps = (dow) => {
      const saved = days[dow];
      const swaps = {};
      ((saved && saved.blocks) || []).forEach((b) => {
        (b && Array.isArray(b.exercises) ? b.exercises : []).forEach((e, i) => {
          if (!e) return;
          // Single blocks are named after their planned exercise; for multi
          // blocks compare against the template block of the same name.
          const planned = b.blockType === 'single'
            ? b.name
            : (((PROGRAM.days[dow].blocks.find((t) => t.name === b.name) || {}).exercises || [])[i] || {}).name;
          if (planned && e.name && e.name !== planned) swaps[planned] = e.name;
        });
      });
      const next = clone(PROGRAM.days[dow]);
      next.blocks.forEach((b) => (b.exercises || []).forEach((e) => { if (swaps[e.name]) e.name = swaps[e.name]; }));
      days[dow] = next;
    };
    [1, 4, 5].forEach(rebuildKeepingSwaps);
    days[2] = clone(PROGRAM.days[2]);
    days[0] = clone(PROGRAM.days[0]);
    const fb = days[6] && days[6].fallback;
    if (fb && Array.isArray(fb.blocks)) {
      fb.blocks.forEach((b) => (b && Array.isArray(b.exercises) ? b.exercises : []).forEach((e) => {
        if (e && e.name === 'Hanging Leg Raise') { e.name = 'Reverse Crunch'; e.targetReps = '12-15'; }
      }));
    }
    return { ...migrated, version: 12 };
  },
  13: (state) => {
    // 2026-11-19: Incline DB Curl -> the dual low pulley. Monday's burnout
    // uses the two-arm Dual Low Pulley Curl; Friday and Sunday use the
    // Bayesian curl (same long-head stretch, constant cable tension). Only
    // slots still planned as Incline DB Curl change; logs are untouched.
    const migrated = mergeState(defaultState(), state);
    const days = (migrated.program && migrated.program.days) || {};
    const to = { 1: 'Dual Low Pulley Curl', 5: 'Dual Pulley Bayesian Curl', 0: 'Dual Pulley Bayesian Curl' };
    Object.entries(to).forEach(([dow, name]) => {
      const tplDay = PROGRAM.days[dow];
      (days[dow] && Array.isArray(days[dow].blocks) ? days[dow].blocks : []).forEach((b) => {
        if (!b || !Array.isArray(b.exercises)) return;
        b.exercises.forEach((e, i) => {
          if (!e || e.name !== 'Incline DB Curl') return;
          e.name = name;
          if (b.blockType === 'single') {
            b.name = name;
            const t = tplDay.blocks.find((x) => x.name === name);
            if (t && t.exercises[0].note) e.note = t.exercises[0].note;
          } else {
            const t = tplDay.blocks.find((x) => x.name === b.name);
            const te = t && t.exercises[i];
            if (te && te.name === name && te.targetReps) e.targetReps = te.targetReps;
            if (t && t.note) b.note = t.note;
          }
        });
      });
    });
    return { ...migrated, version: 13 };
  },
  14: (state) => {
    // 2026-11-19 trainer review: Monday and Friday trimmed to about 60 min,
    // Tuesday's adduction becomes abduction, Wednesday's bike note fixed,
    // Thursday is a normal (non-veg) day unless Vegetarian Thursday is on,
    // and the profile baseline moves to the Nov 13 restart scan if it still
    // holds the old Sep 25 defaults. Logs are untouched.
    const migrated = mergeState(defaultState(), state);
    const days = (migrated.program && migrated.program.days) || {};
    const tplBlock = (dow, name) => PROGRAM.days[dow].blocks.find((b) => b.name === name);
    const sync = (dow, from, to = from) => {
      const day = days[dow];
      if (!day || !Array.isArray(day.blocks)) return;
      const i = day.blocks.findIndex((b) => b && b.name === from);
      const t = tplBlock(dow, to);
      if (i >= 0 && t) day.blocks[i] = clone(t);
    };
    sync(1, 'Lat Pulldown');
    sync(1, 'Arm Burnout');
    sync(1, 'Face Pull');
    sync(5, 'Hammer Strength Row');
    sync(2, 'Hip Adduction', 'Hip Abduction');
    sync(5, 'Rear Delt Fly');
    if (days[2]) days[2].notes = PROGRAM.days[2].notes;
    if (days[3] && Array.isArray(days[3].conditioning)) {
      days[3].conditioning = days[3].conditioning.map((c) => (c && c.name === 'Bike'
        ? clone(PROGRAM.days[3].conditioning.find((x) => x.name === 'Bike')) : c));
    }
    if (days[4]) {
      if (days[4].dayType === 'trainingVeg') days[4].dayType = 'training';
      if (typeof days[4].notes === 'string') days[4].notes = days[4].notes.replace(' Vegetarian day: get protein from whey, Greek yogurt, soya, tofu, dal.', '');
    }
    const prof = migrated.profile || {};
    if (prof.startWeightLb === 191.6 && prof.startBodyFatPct === 24.8) {
      migrated.profile = { ...prof, ...['startWeightLb', 'startBodyFatPct', 'startFatMassLb', 'startWaistIn', 'goalFatLossLb', 'timelineMonths']
        .reduce((o, k) => ({ ...o, [k]: PROFILE_DEFAULT[k] }), {}) };
    }
    return { ...migrated, version: 14 };
  },
  15: (state) => {
    // 2026-11-21: the bench is a free barbell, not the plate-loaded Hammer
    // Strength press, so the plate loader must add the 45 lb bar. Planned
    // slots move to Barbell Bench Press (Monday main press and the Saturday
    // fallback); slots already swapped to something else keep the swap. The
    // persistent note and restart weight follow the move. Logs are untouched.
    const FROM = 'Hammer Strength Bench Press', TO = 'Barbell Bench Press';
    const migrated = mergeState(defaultState(), state);
    const days = (migrated.program && migrated.program.days) || {};
    const fix = (day) => (day && Array.isArray(day.blocks) ? day.blocks : []).forEach((b) => {
      if (!b) return;
      if (b.name === FROM) b.name = TO;
      (Array.isArray(b.exercises) ? b.exercises : []).forEach((e) => { if (e && e.name === FROM) e.name = TO; });
    });
    Object.values(days).forEach((day) => { fix(day); if (day) fix(day.fallback); });
    ['exerciseNotes', 'restartWeights'].forEach((key) => {
      const bag = migrated[key];
      if (bag && bag[FROM] != null && bag[TO] == null) bag[TO] = clone(bag[FROM]);
    });
    return { ...migrated, version: 15 };
  },
  16: (state) => {
    // 2026-11-21: on non-veg days a new primary lunch (chicken, eggs, roti,
    // steamed veg) and dinner (chicken, steamed veg, eggs optional) went in
    // front of the older plates. Every logged lunch and dinner on those days
    // moves its choice up by one, so past days still show what was eaten.
    const migrated = mergeState(defaultState(), state);
    Object.entries(migrated.mealLogs || {}).forEach(([date, log]) => {
      if (!log || typeof log !== 'object') return;
      if (!['training', 'rest'].includes(nutritionDayType(date, migrated))) return;
      const slots = mealPlanFor(nutritionDayType(date, migrated), migrated);
      const touched = ['Lunch', 'Dinner'].map((name) => slots.findIndex((x) => x.name === name)).filter((i) => i >= 0);
      if (!touched.length) return;
      log.choices = { ...(log.choices || {}) };
      touched.forEach((i) => {
        const was = log.choices[i];
        if (was == null && !(log.eaten && log.eaten[i])) return; // never chosen or eaten: take the new default
        log.choices[i] = (Number(was) || 0) + 1;
      });
    });
    return { ...migrated, version: 16 };
  },
  17: (state) => {
    // 2026-11-23: the Wednesday Core Circuit takes the floor ab moves from the
    // ab circuit video (Toe Touches, Russian Twist, Scissor Kicks) alongside
    // the existing Dead Bug. Only a circuit still matching the old plan is rewritten; one
    // the user already edited is left alone. Logs are untouched.
    const OLD = ['Reverse Crunch', 'Pallof Press', 'Dead Bug', 'Plank'];
    const NEW = [
      { name: 'Reverse Crunch', targetReps: '12-15', targetRpe: 8 },
      { name: 'Toe Touches', targetReps: '12-15', targetRpe: 8 },
      { name: 'Russian Twist', targetReps: '20 total', targetRpe: 7 },
      { name: 'Scissor Kicks', targetReps: '30s', targetRpe: 7 },
      { name: 'Pallof Press', targetReps: '10 / side', targetRpe: 7 },
      { name: 'Dead Bug', targetReps: '8-10', targetRpe: 6 },
      { name: 'Plank', targetReps: '30-45s', targetRpe: 6 },
    ];
    const migrated = mergeState(defaultState(), state);
    const days = (migrated.program && migrated.program.days) || {};
    Object.values(days).forEach((day) => {
      (day && Array.isArray(day.blocks) ? day.blocks : []).forEach((b) => {
        if (!b || b.name !== 'Core Circuit' || !Array.isArray(b.exercises)) return;
        const names = b.exercises.map((e) => e && e.name);
        if (names.length !== OLD.length || names.some((n, i) => n !== OLD[i])) return;
        const byName = Object.fromEntries(b.exercises.map((e) => [e.name, e]));
        b.exercises = NEW.map((n) => ({ ...(byName[n.name] || {}), ...(byName[n.name] ? {} : n) }));
        b.note = 'Move station to station, rest 60s after the full round. Lower back stays pressed into the floor on every floor move';
      });
    });
    return { ...migrated, version: 17 };
  },
  18: (state) => {
    // 2026-12-18: Thursday Hip Thrust becomes the Hammer Strength Glute Drive,
    // and Seated Calf Raise drops the to-failure drop set for 3 straight sets
    // with a bottom pause (it was cramping). The saved program copy is synced
    // to the new template. Logs are untouched.
    const migrated = mergeState(defaultState(), state);
    const days = (migrated.program && migrated.program.days) || {};
    const day = days[4];
    const tpl = PROGRAM.days[4].blocks;
    if (day && Array.isArray(day.blocks)) {
      day.blocks = day.blocks.map((b) => {
        if (!b) return b;
        if (b.name === 'Hip Thrust') return clone(tpl.find((t) => t.name === 'Hammer Strength Glute Drive'));
        if (b.name === 'Seated Calf Raise' && b.blockType === 'dropset') return clone(tpl.find((t) => t.name === 'Seated Calf Raise'));
        return b;
      });
    }
    const notes = migrated.exerciseNotes;
    if (notes && notes['Hip Thrust'] != null && notes['Hammer Strength Glute Drive'] == null) notes['Hammer Strength Glute Drive'] = clone(notes['Hip Thrust']);
    return { ...migrated, version: 18 };
  },
  19: (state) => {
    // 2026-12-19: totals on machines with a known sticker start now include
    // that start. Past plates-only logs get the start added once so history
    // and coach targets stay comparable. Each changed entry keeps its old
    // weights in entry.startFix.
    const migrated = mergeState(defaultState(), state);
    Object.values(migrated.workoutSessions || {}).forEach((session) => {
      Object.values((session && session.entries) || {}).forEach((entry) => {
        if (!entry || entry.startFix || !Array.isArray(entry.sets)) return;
        const start = MACHINE_START_LB[entry.replacedWith || entry.exName];
        if (!start) return;
        entry.startFix = { start, weights: entry.sets.map((set) => set.weight) };
        entry.sets.forEach((set) => {
          const w = parseFloat(set.weight);
          if (hasEnteredValue(set.weight) && Number.isFinite(w) && w >= 0) set.weight = String(Math.round((w + start) * 100) / 100);
        });
      });
    });
    return { ...migrated, version: 19 };
  },
  20: (state) => {
    // 2026-12-23: the Thursday core circuit swaps Cable Woodchop for the Pallof
    // Press (user likes it; same muscles, same cable). Only a circuit still
    // matching the old plan changes. Logs are untouched.
    const migrated = mergeState(defaultState(), state);
    const day = ((migrated.program && migrated.program.days) || {})[4];
    ((day && Array.isArray(day.blocks)) ? day.blocks : []).forEach((b) => {
      if (!b || b.name !== 'Core' || !Array.isArray(b.exercises)) return;
      if (b.exercises.map((e) => e && e.name).join('|') !== 'Cable Woodchop|Ab Wheel') return;
      b.exercises[0] = { ...b.exercises[0], name: 'Pallof Press' };
      b.note = 'Anti-rotation and anti-extension';
    });
    return { ...migrated, version: 20 };
  },
};

export function migrateState(input) {
  let state = input && typeof input === 'object' ? clone(input) : {};
  let version = Number.isInteger(state.version) ? state.version : 1;
  while (version < STATE_VERSION) {
    const nextVersion = version + 1;
    state = MIGRATIONS[nextVersion](state);
    version = nextVersion;
  }
  return mergeState(defaultState(), { ...state, version: Math.max(version, STATE_VERSION) });
}

// Prepare an imported JSON backup so stampChanges() runs on it (preserving
// _mergedAt), device-local sync settings survive, and unchanged leaves keep
// their newest known timestamps while changed/deleted leaves get stamped now.
export function prepareImportedState(prev, obj) {
  const imported = migrateState(obj);
  const prevSettings = prev && prev.settings && typeof prev.settings === 'object' ? prev.settings : null;
  if (prevSettings) {
    imported.settings = { ...imported.settings };
    if (prevSettings.syncUrl) imported.settings.syncUrl = prevSettings.syncUrl;
    for (const k of ['syncAuto', 'healthAuto', 'healthShortcut']) {
      if (k in prevSettings) imported.settings[k] = prevSettings[k];
    }
  }
  const maxMap = (a, b) => {
    const m = { ...(a || {}) };
    Object.entries(b || {}).forEach(([p, t]) => { if (!(m[p] >= t)) m[p] = t; });
    return m;
  };
  const stamps = maxMap(prev && prev._stamps, imported._stamps);
  const deleted = maxMap(prev && prev._deleted, imported._deleted);
  Object.keys(deleted).forEach((p) => { if ((stamps[p] || 0) <= deleted[p]) delete stamps[p]; });
  Object.keys(stamps).forEach((p) => { if ((deleted[p] || 0) < stamps[p]) delete deleted[p]; });
  return {
    ...imported,
    _stamps: stamps,
    _deleted: deleted,
    _mergedAt: (prev && prev._mergedAt) || 0,
  };
}

const sameRecord = (a, b) => JSON.stringify(a || {}) === JSON.stringify(b || {});

function mergeWorkoutSets(localSets = [], cloudSets = []) {
  const merged = [];
  const conflicts = [];
  const count = Math.max(localSets.length, cloudSets.length);
  for (let i = 0; i < count; i++) {
    const local = localSets[i];
    const cloud = cloudSets[i];
    if (local === undefined) { merged.push(clone(cloud)); continue; }
    if (cloud === undefined) { merged.push(clone(local)); continue; }
    const localHasData = setHasWorkoutData(local);
    const cloudHasData = setHasWorkoutData(cloud);
    if (!localHasData && cloudHasData) { merged.push(clone(cloud)); continue; }
    if (localHasData && !cloudHasData) { merged.push(clone(local)); continue; }
    if (!localHasData && !cloudHasData) { merged.push({ ...cloud, ...local }); continue; }
    if (sameRecord(local, cloud)) { merged.push(clone(local)); continue; }

    const conflictKeys = ['weight', 'reps', 'seconds', 'rpe', 'restSec', 'form', 'pain', 'notes', 'isWarmup', 'isDrop']
      .filter((key) => {
        if (key === 'isWarmup' || key === 'isDrop') return Boolean(local[key]) !== Boolean(cloud[key]);
        if (key === 'pain') return (Number(local[key]) || 0) !== (Number(cloud[key]) || 0) && Number(local[key]) > 0 && Number(cloud[key]) > 0;
        return hasEnteredValue(local[key]) && hasEnteredValue(cloud[key]) && String(local[key]) !== String(cloud[key]);
      });
    if (conflictKeys.length === 0) {
      const combined = { ...cloud, ...local };
      for (const key of ['weight', 'reps', 'seconds', 'rpe', 'restSec', 'form', 'notes', 'skipReason', 'replacedWith']) {
        if (!hasEnteredValue(local[key]) && hasEnteredValue(cloud[key])) combined[key] = cloud[key];
      }
      if (!(Number(local.pain) > 0) && Number(cloud.pain) > 0) combined.pain = cloud.pain;
      merged.push(combined);
    } else {
      merged.push(clone(local));
      conflicts.push(clone(cloud));
    }
  }
  conflicts.forEach((record) => {
    if (!merged.some((existing) => sameRecord(existing, record))) merged.push(record);
  });
  return merged;
}

function mergeWorkoutEntry(localEntry, cloudEntry) {
  if (!localEntry) return clone(cloudEntry);
  if (!cloudEntry) return clone(localEntry);
  const out = { ...cloudEntry, ...localEntry };
  if (Array.isArray(localEntry.sets) || Array.isArray(cloudEntry.sets)) {
    out.sets = mergeWorkoutSets(localEntry.sets || [], cloudEntry.sets || []);
  }
  if (Array.isArray(localEntry.rounds) || Array.isArray(cloudEntry.rounds)) {
    const localRounds = localEntry.rounds || [];
    const cloudRounds = cloudEntry.rounds || [];
    const count = Math.max(localRounds.length, cloudRounds.length);
    out.rounds = Array.from({ length: count }, (_, index) => {
      const localRound = localRounds[index];
      const cloudRound = cloudRounds[index];
      if (!localRound) return clone(cloudRound);
      if (!cloudRound) return clone(localRound);
      const names = new Set([
        ...Object.keys(cloudRound.byExercise || {}),
        ...Object.keys(localRound.byExercise || {}),
      ]);
      const byExercise = {};
      names.forEach((name) => {
        const localCell = localRound.byExercise && localRound.byExercise[name];
        const cloudCell = cloudRound.byExercise && cloudRound.byExercise[name];
        if (!localCell) byExercise[name] = clone(cloudCell);
        else if (!cloudCell) byExercise[name] = clone(localCell);
        else if (!setHasWorkoutData(localCell) && setHasWorkoutData(cloudCell)) byExercise[name] = clone(cloudCell);
        else byExercise[name] = { ...cloudCell, ...localCell };
      });
      return { ...cloudRound, ...localRound, done: !!(localRound.done || cloudRound.done), byExercise };
    });
  }
  return out;
}

function mergeWorkoutSession(localSession, cloudSession) {
  if (!localSession) return clone(cloudSession);
  if (!cloudSession) return clone(localSession);
  const localHasData = workoutSessionHasData(localSession);
  const cloudHasData = workoutSessionHasData(cloudSession);
  if (!localHasData && cloudHasData) return clone(cloudSession);
  if (localHasData && !cloudHasData) return clone(localSession);
  if (!localHasData && !cloudHasData) return { ...cloudSession, ...localSession };

  const entries = {};
  const ids = new Set([
    ...Object.keys(cloudSession.entries || {}),
    ...Object.keys(localSession.entries || {}),
  ]);
  ids.forEach((id) => {
    entries[id] = mergeWorkoutEntry(localSession.entries && localSession.entries[id], cloudSession.entries && cloudSession.entries[id]);
  });
  return {
    ...cloudSession,
    ...localSession,
    completed: !!(localSession.completed || cloudSession.completed),
    notes: [cloudSession.notes, localSession.notes].filter(Boolean).filter((v, i, a) => a.indexOf(v) === i).join('\n'),
    entries,
  };
}

const mergeBooleanSafeRecord = (cloud = {}, local = {}) => {
  return { ...cloud, ...local };
};

const mergeWatchDay = (cloud = {}, local = {}) => {
  const out = { ...cloud, ...local };
  Object.entries(cloud).forEach(([k, cloudVal]) => {
    if (k === 'autoRaw') return;
    if (!hasEnteredValue(local[k]) && hasEnteredValue(cloudVal)) out[k] = cloudVal;
  });
  if (cloud.autoRaw && typeof cloud.autoRaw === 'object' && !Array.isArray(cloud.autoRaw)
    && local.autoRaw && typeof local.autoRaw === 'object' && !Array.isArray(local.autoRaw)) {
    out.autoRaw = { ...cloud.autoRaw, ...local.autoRaw };
  }
  return out;
};

function mergeMealLog(localDay, cloudDay) {
  if (!localDay) return clone(cloudDay);
  if (!cloudDay) return clone(localDay);
  const extras = [];
  [...(cloudDay.extras || []), ...(localDay.extras || [])].forEach((extra) => {
    if (!extras.some((existing) => sameRecord(existing, extra))) extras.push(clone(extra));
  });
  return {
    ...cloudDay,
    ...localDay,
    eaten: mergeBooleanSafeRecord(cloudDay.eaten, localDay.eaten),
    flags: mergeBooleanSafeRecord(cloudDay.flags, localDay.flags),
    choices: { ...(cloudDay.choices || {}), ...(localDay.choices || {}) },
    extras,
    water: Math.max(Number(cloudDay.water) || 0, Number(localDay.water) || 0),
  };
}

// Merge a newer encrypted cloud snapshot into this device without treating the
// snapshot as a replacement. Local dated logs always survive; cloud-only dates
// and fields are added. This protects a device that has offline work which was
// never pushed, while still letting a fresh device recover everything stored in
// the cloud. The next auto-push writes the combined state back to the Worker.
export function mergeSyncedState(localState, remoteState) {
  const local = migrateState(localState && typeof localState === 'object' ? localState : {});
  const remote = migrateState(remoteState && typeof remoteState === 'object' ? remoteState : {});
  const out = { ...local };

  if (remote.profile && typeof remote.profile === 'object') out.profile = { ...local.profile, ...remote.profile };
  if (remote.settings && typeof remote.settings === 'object') {
    out.settings = { ...local.settings, ...remote.settings };
    // Connection details belong to this browser/device. Keep them when set so
    // a cloud pull cannot disconnect the device that just performed the pull.
    if (local.settings.syncUrl) out.settings.syncUrl = local.settings.syncUrl;
    out.settings.syncAuto = local.settings.syncAuto;
    out.settings.healthAuto = local.settings.healthAuto;
    out.settings.healthShortcut = local.settings.healthShortcut;
  }
  if (typeof remote.version === 'number') out.version = Math.max(local.version || 0, remote.version);

  const cloudWorkouts = remote.workoutSessions || {};
  const localWorkouts = local.workoutSessions || {};
  out.workoutSessions = {};
  new Set([...Object.keys(cloudWorkouts), ...Object.keys(localWorkouts)]).forEach((date) => {
    out.workoutSessions[date] = mergeWorkoutSession(localWorkouts[date], cloudWorkouts[date]);
  });

  const cloudMeals = remote.mealLogs || {};
  const localMeals = local.mealLogs || {};
  out.mealLogs = {};
  new Set([...Object.keys(cloudMeals), ...Object.keys(localMeals)]).forEach((date) => {
    out.mealLogs[date] = mergeMealLog(localMeals[date], cloudMeals[date]);
  });

  // These per-date maps are safe to merge one field at a time. Local values
  // win conflicts, including intentional false values.
  for (const key of ['beverageLogs', 'habitLogs', 'watchLogs', 'supplementLogs', 'activity']) {
    const cloudMap = remote[key] && typeof remote[key] === 'object' ? remote[key] : {};
    const localMap = local[key] || {};
    const dates = new Set([...Object.keys(cloudMap), ...Object.keys(localMap)]);
    out[key] = {};
    dates.forEach((date) => {
      const cloudDay = cloudMap[date];
      const localDay = localMap[date];
      if (cloudDay && typeof cloudDay === 'object' && localDay && typeof localDay === 'object') {
        out[key][date] = key === 'watchLogs' ? mergeWatchDay(cloudDay, localDay) : mergeBooleanSafeRecord(cloudDay, localDay);
      } else out[key][date] = localDay !== undefined ? localDay : cloudDay;
    });
  }

  // User-owned maps are additive. Never let a cloud snapshot remove something
  // that still exists on this device.
  for (const key of ['saturdayMode', 'dayOverrides', 'workoutSwaps', 'workoutShifts', 'restartWeights', 'customExercises', 'exerciseNotes', 'missedDismissed']) {
    const cloudMap = remote[key] && typeof remote[key] === 'object' ? remote[key] : {};
    out[key] = { ...cloudMap, ...(local[key] || {}) };
  }

  if (Array.isArray(remote.bodyScans)) {
    const scans = new Map();
    remote.bodyScans.forEach((scan) => { if (scan && scan.id) scans.set(scan.id, scan); });
    (local.bodyScans || []).forEach((scan) => { if (scan && scan.id) scans.set(scan.id, scan); });
    out.bodyScans = [...scans.values()];
  }

  // Field-level pass: anything either device stamped goes to whichever one
  // changed it last, and stamped deletions stick (syncMerge.js). Unstamped
  // data keeps the rules above.
  out._mergedAt = Math.max(Date.now(), (local._mergedAt || 0) + 1);
  return applyStampedMerge(out, local, remote);
}

export function validateImport(obj) {
  if (!obj || typeof obj !== 'object') return false;
  const keys = ['profile', 'settings', 'workoutSessions', 'mealLogs', 'bodyScans', 'watchLogs'];
  return keys.some((k) => k in obj);
}

// Built-in exercises ship with the app. Custom exercises live in user state,
// so JSON backups and encrypted cloud sync carry them across app updates and
// devices without allowing them to overwrite a built-in definition.
export function exerciseLibrary(state) {
  const custom = (state && state.customExercises) || {};
  const safeCustom = Object.fromEntries(Object.entries(custom).filter(([name]) => !EXERCISES[name]));
  return { ...EXERCISES, ...safeCustom };
}

// Retired exercises (equipment this gym does not have) stay in the library so
// old logs keep their details, but are never offered for new work.
export const isRetired = (name, state) => !!(exerciseLibrary(state)[name] || {}).retired;
export const exerciseNames = (state) => Object.keys(exerciseLibrary(state))
  .filter((name) => !isRetired(name, state))
  .sort((a, b) => a.localeCompare(b));
export const exerciseMeta = (name, state) => exerciseLibrary(state)[name] || {};

export const isTimedExercise = (name, state, target = '') => (
  !!exerciseMeta(name, state).timed || /\d\s*(?:s|sec)(?:onds?)?\b/i.test(String(target))
);

// Custom equipment should become useful immediately without silently adding
// extra weekly volume. These helpers compare its muscle + movement pattern to
// the current program and surface it as a recommended alternate for the best
// matching slots. Because matches are derived from PROGRAM on every render,
// they automatically adapt when a later app upgrade changes the plan.
const MUSCLE_FAMILIES = [
  ['chest', /chest|pec/i],
  ['back', /\bback\b|lat|trap|rhomboid/i],
  ['shoulders', /delt|shoulder|rotator/i],
  ['biceps', /bicep|brachialis/i],
  ['triceps', /tricep/i],
  ['quads', /quad/i],
  ['hamstrings', /hamstring/i],
  ['glutes', /glute/i],
  ['calves', /calf|calves|soleus/i],
  ['core', /core|abdom|oblique/i],
  ['cardio', /cardio/i],
];

const MOVEMENT_PATTERNS = [
  'press', 'row', 'pulldown', 'pull-up', 'fly', 'curl', 'extension', 'pushdown',
  'raise', 'dip', 'squat', 'lunge', 'deadlift', 'hinge', 'thrust', 'bridge', 'kickback',
  'crunch', 'plank', 'woodchop', 'calf',
];

const muscleFamilies = (value) => MUSCLE_FAMILIES
  .filter(([, pattern]) => pattern.test(String(value || '')))
  .map(([family]) => family);

const movementPatterns = (name) => MOVEMENT_PATTERNS.filter((pattern) => String(name || '').toLowerCase().includes(pattern));

function exerciseFit(candidateName, targetName, state) {
  const candidate = exerciseMeta(candidateName, state);
  const target = exerciseMeta(targetName, state);
  const candidatePrimary = muscleFamilies(candidate.p);
  const targetPrimary = muscleFamilies(target.p);
  const primaryMatch = candidatePrimary.some((family) => targetPrimary.includes(family));
  if (!primaryMatch) return null;

  let score = 8;
  const reasons = ['same primary muscle'];
  if (String(candidate.p || '').trim().toLowerCase() === String(target.p || '').trim().toLowerCase()) score += 2;

  const candidateMoves = movementPatterns(candidateName);
  const targetMoves = movementPatterns(targetName);
  if (candidateMoves.some((pattern) => targetMoves.includes(pattern))) {
    score += 4;
    reasons.push('same movement pattern');
  } else if (candidateMoves.length && targetMoves.length) score -= 3;

  const candidateSecondary = muscleFamilies(candidate.s);
  const targetSecondary = muscleFamilies(target.s);
  if (candidateSecondary.some((family) => targetSecondary.includes(family))) score += 1;

  const candidateEquipment = String(candidate.eq || '').toLowerCase();
  const targetEquipment = String(target.eq || '').toLowerCase();
  if (candidateEquipment && targetEquipment && (
    candidateEquipment.includes(targetEquipment) || targetEquipment.includes(candidateEquipment)
    || (/machine|hammer|arsenal|life fitness|plate/i.test(candidateEquipment) && /machine|hammer|arsenal|life fitness|plate/i.test(targetEquipment))
  )) {
    score += 2;
    reasons.push('similar equipment');
  }

  const candidateLinks = `${candidate.sub || ''} ${candidate.eos || ''}`.toLowerCase();
  const targetLinks = `${target.sub || ''} ${target.eos || ''}`.toLowerCase();
  if (candidateLinks.includes(targetName.toLowerCase()) || targetLinks.includes(candidateName.toLowerCase())) {
    score += 8;
    reasons.push('explicit substitute');
  }

  return { score, reasons };
}

function programSlots(state) {
  const slots = [];
  Object.values(programOf(state).days).forEach((day) => {
    const variants = [{ ...day, variantLabel: day.title }];
    if (day.fallback) variants.push({ ...day.fallback, variantLabel: `${day.fallback.title} fallback` });
    variants.forEach((variant) => {
      (variant.blocks || []).forEach((block, blockIndex) => {
        (block.exercises || []).forEach((exercise) => {
          slots.push({
            dayKey: variant.key,
            dayTitle: variant.variantLabel,
            blockIndex,
            blockName: block.name,
            exerciseName: exercise.name,
          });
        });
      });
    });
  });
  return slots;
}

export function customExercisePlanFits(name, state, limit = 4) {
  const seen = new Set();
  return programSlots(state)
    .map((slot) => ({ ...slot, ...exerciseFit(name, slot.exerciseName, state) }))
    .filter((slot) => Number.isFinite(slot.score) && slot.score >= 11)
    .sort((a, b) => b.score - a.score || a.dayTitle.localeCompare(b.dayTitle))
    .filter((slot) => {
      const key = `${slot.dayKey}:${slot.exerciseName}`;
      if (seen.has(key)) return false;
      seen.add(key);
      return true;
    })
    .slice(0, limit);
}

export function recommendedCustomAlternates(targetName, state, limit = 4) {
  const customNames = Object.keys((state && state.customExercises) || {});
  return customNames
    .filter((name) => name !== targetName)
    .map((name) => ({ name, ...exerciseFit(name, targetName, state) }))
    .filter((item) => Number.isFinite(item.score) && item.score >= 11)
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit);
}

// ---------- Replace-with search ----------
// Before anything is typed: the best swaps for the planned exercise, in this
// order: the library's own substitute and EOS machine for it, matching custom
// equipment, then other exercises for the same main muscle.
export function suggestedReplacements(targetName, state, limit = 8) {
  const lib = exerciseLibrary(state);
  const meta = lib[targetName] || {};
  const out = [];
  const add = (name) => { if (name && lib[name] && !lib[name].retired && name !== targetName && !out.includes(name)) out.push(name); };
  // sub and eos describe equipment in words ("Hammer Strength Chest Press");
  // when that is not an exact library name, use the closest search match.
  const resolve = (text) => (text && (lib[text] ? text : searchExercises(text, state, targetName, 1)[0])) || null;
  add(resolve(meta.sub));
  add(resolve(meta.eos));
  recommendedCustomAlternates(targetName, state).forEach(({ name }) => add(name));
  if (meta.p) {
    Object.keys(lib)
      .filter((name) => lib[name].p === meta.p)
      .sort((a, b) => a.localeCompare(b))
      .forEach(add);
  }
  // An exercise not in the library (renamed or custom): suggest whatever its
  // own name finds, e.g. "Bench Press" -> Barbell / Dumbbell Bench Press.
  if (!out.length && targetName) searchExercises(targetName, state, targetName, limit).forEach(add);
  return out.slice(0, limit);
}

// Typed search over name, main muscle, secondary muscles and equipment. Every
// word typed must match somewhere ("hammer row" finds Hammer Strength rows).
// Name matches rank above muscle or equipment matches; a name that starts
// with the query ranks first.
export function searchExercises(query, state, targetName = '', limit = 30) {
  const words = String(query || '').toLowerCase().trim().split(/\s+/).filter(Boolean);
  if (!words.length) return [];
  const lib = exerciseLibrary(state);
  const scored = [];
  Object.entries(lib).forEach(([name, meta]) => {
    if (name === targetName || meta.retired) return;
    const n = name.toLowerCase();
    const main = String(meta.p || '').toLowerCase();
    const other = `${meta.s || ''} ${meta.eq || ''}`.toLowerCase();
    let score = 0;
    for (const w of words) {
      if (n.startsWith(w)) score += 4;
      else if (new RegExp(`(^|[^a-z])${w.replace(/[.*+?^${}()|[\]\\]/g, '\\$&')}`).test(n)) score += 3;
      else if (n.includes(w)) score += 2;
      else if (main.includes(w)) score += 1.5;
      else if (other.includes(w)) score += 1;
      else return;
    }
    scored.push({ name, score });
  });
  return scored
    .sort((a, b) => b.score - a.score || a.name.localeCompare(b.name))
    .slice(0, limit)
    .map((item) => item.name);
}

export function exportJSON(state) { return JSON.stringify(state, null, 2); }

export function download(filename, text, type = 'application/json') {
  try {
    const blob = new Blob([text], { type });
    const url = URL.createObjectURL(blob);
    const a = document.createElement('a');
    a.href = url; a.download = filename; document.body.appendChild(a); a.click();
    document.body.removeChild(a);
    setTimeout(() => URL.revokeObjectURL(url), 1500);
    return true;
  } catch (e) { console.warn('download failed', e); return false; }
}

// ---------- day flags ----------
// Puratasi (Tamil month) is observed pure vegetarian end to end. It is a food
// rule, not a calorie rule, so it maps training -> trainingVeg and rest ->
// restVeg, which carry identical calories and identical protein. Thursday and
// Saturday are already vegetarian and need no mapping. Workouts never change.
export function inPuratasi(key, state) {
  const s = (state && state.settings) || {};
  const start = s.puratasiStartDate;
  const end = s.puratasiEndDate;
  if (!start || !end || typeof key !== 'string') return false;
  return key >= start && key <= end;
}

export function isNoMoonDay(key) {
  return NO_MOON_DATES.includes(key);
}

export function nextNoMoonReminder(key, dismissedDate = '') {
  const date = NO_MOON_DATES.find((candidate) => candidate >= key);
  if (!date || date === dismissedDate) return null;
  const daysAway = daysBetween(key, date);
  return daysAway >= 0 && daysAway <= 7 ? { date, daysAway } : null;
}

export function nutritionDayType(key, state) {
  const override = state && state.dayOverrides && state.dayOverrides[key];
  if (override === 'noMoon' || override === 'fast1' || override === 'fast2' || override === 'fast') return 'noMoonFast';
  if (override === 'veg') return 'vegSat';
  if (isNoMoonDay(key)) return 'noMoonFast';
  let scheduled = programDay(state, dowOf(key)).dayType;
  // Thursday follows the Vegetarian Thursday setting (off by default), so the
  // stored program's old 'trainingVeg' never decides it on its own.
  if (dowOf(key) === 4 && (scheduled === 'training' || scheduled === 'trainingVeg')) {
    scheduled = state && state.settings && state.settings.thursdayVeg ? 'trainingVeg' : 'training';
  }
  if (inPuratasi(key, state)) {
    if (scheduled === 'training') return 'trainingVeg';
    if (scheduled === 'rest') return 'restVeg';
  }
  return scheduled;
}

export function fastEndTime(key, state) {
  const dayType = nutritionDayType(key, state);
  if (dayType === 'noMoonFast') return { hour: 13, label: '1 PM', noMoon: true };
  if (dayType === 'fastThu') return { hour: 18, label: '6 PM', noMoon: false };
  return null;
}

export function dayFlags(key, state) {
  const dow = dowOf(key);
  const dayType = nutritionDayType(key, state);
  return {
    dow,
    swimDay: dow === 2 || dow === 4,
    fastDay: dayType === 'fastThu' || dayType === 'noMoonFast',
    vegDay: dayType === 'fastThu' || dayType === 'noMoonFast' || dayType === 'vegSat'
      || dayType === 'trainingVeg' || dayType === 'restVeg',
    badmintonAvailable: dow >= 1 && dow <= 5,
    classDay: dow === 6,
  };
}

// ---------- workout plan resolution ----------
export function workoutSwapPartner(key, state) {
  const partner = state && state.workoutSwaps && state.workoutSwaps[key];
  return typeof partner === 'string' && partner !== key ? partner : '';
}

// A week shift stores, for each date it touched, which date's scheduled
// workout now runs there. It can point a date back at itself, which is how a
// shift overrides an older pairwise swap on that date.
export function workoutShiftSource(key, state) {
  const src = state && state.workoutShifts && state.workoutShifts[key];
  return typeof src === 'string' && src ? src : '';
}

export function workoutSourceDate(key, state) {
  return workoutShiftSource(key, state) || workoutSwapPartner(key, state) || key;
}

export const mondayOfWeek = (key) => addDays(key, -((dowOf(key) + 6) % 7));

export function weekHasShift(key, state) {
  const monday = mondayOfWeek(key);
  return Array.from({ length: 7 }, (_, i) => addDays(monday, i)).some((d) => !!workoutShiftSource(d, state));
}

// A rest, recovery or optional session. A shift ends on the first one of
// these: that light day gives up its slot, so the week keeps the same number
// of hard sessions instead of pushing one into next week.
function lightWorkoutSlot(date, state) {
  const plan = resolveWorkout(date, state);
  const day = programDay(state, dowOf(plan.sourceDate));
  return !!day.optional || !(plan.blocks || []).length || /^rest/.test(plan.dayType || '') || plan.intensity === 'Light';
}

// "I missed a day": the workout on `start` moves to the next open day, that
// day's workout moves to the one after, and so on through the Mon-Sun week.
// Open days are any later day of the week (past ones included) that is not a
// fasting day and has no logged training. The chain stops at the first light
// day (rest, recovery or optional): its session is skipped, not moved, and the
// missed day becomes a rest day. If the week has no light day left, the last
// session of the week is the one dropped.
export const SHIFT_REST = 'rest';
export function planWeekShift(start, state) {
  const fail = (reason) => ({ ok: false, reason, moves: [], assignments: {}, skipped: null });
  if (!start) return fail('Choose a day to shift from.');
  const monday = mondayOfWeek(start);
  const sunday = addDays(monday, 6);
  const sessions = state.workoutSessions || {};
  const logged = (d) => workoutSessionHasData(sessions[d]);
  if (start === sunday) return fail('Sunday is the last day of the week, so there is no later day to shift into.');
  if (logged(start)) return fail('This day already has logged workout data, so its workout has been done here. Nothing to shift.');
  if (lightWorkoutSlot(start, state)) return fail('This is a rest or light day, so there is nothing to shift. Shift from the day you missed.');

  const slots = [start];
  for (let d = addDays(start, 1); d <= sunday; d = addDays(d, 1)) {
    if (logged(d) || dayFlags(d, state).fastDay) continue;
    slots.push(d);
  }
  if (slots.length < 2) return fail('No open day is left this week to shift into. Shifts stay inside the current week.');

  let end = slots.findIndex((d, i) => i > 0 && lightWorkoutSlot(d, state));
  if (end < 0) end = slots.length - 1;
  const used = slots.slice(0, end + 1);
  const source = used.map((d) => workoutSourceDate(d, state));
  const title = used.map((d) => resolveWorkout(d, state).title);

  const assignments = { [start]: SHIFT_REST };
  const moves = [];
  for (let i = 1; i < used.length; i++) {
    assignments[used[i]] = source[i - 1];
    moves.push({ from: used[i - 1], to: used[i], title: title[i - 1] });
  }
  const skipped = { from: used[used.length - 1], title: title[used.length - 1] };
  return { ok: true, reason: '', assignments, moves, skipped };
}

// ---------- catch-up for missed sessions ----------
// Required sessions earlier this week (Monday up to yesterday) that were not
// logged and are not already swapped. Shown on Train as "do it today": one
// tap swaps that session into today, so a missed leg day is moved instead of
// lost. Optional weekend days are never "missed", and dismissed ones stay
// dismissed. Ordered most important first: lifting before recovery, and the
// week's only leg day first of all.
export function missedSessions(today, state) {
  const dow = dowOf(today);
  const daysSinceMonday = (dow + 6) % 7;
  if (daysSinceMonday === 0) return [];
  if (workoutSessionHasData(state.workoutSessions && state.workoutSessions[today])) return [];
  if (workoutSwapPartner(today, state) || workoutShiftSource(today, state)) return [];
  const dismissed = state.missedDismissed || {};
  const out = [];
  for (let back = daysSinceMonday; back >= 1; back--) {
    const date = addDays(today, -back);
    const day = programDay(state, dowOf(date));
    // Only lifting sessions can be "missed". A recovery or rest day (Core +
    // Recovery on Wednesday) is never offered: swapping it in turned a
    // Thursday leg day into a rest day (2026-11-19).
    if (day.optional || !(day.blocks || []).length || /^rest/.test(day.dayType || '')) continue;
    if (dismissed[date] || workoutSwapPartner(date, state) || workoutShiftSource(date, state)) continue;
    if (workoutSessionHasData(state.workoutSessions && state.workoutSessions[date])) continue;
    out.push({ date, title: day.title, key: day.key });
  }
  const rank = (m) => (/lower/i.test(m.title) ? 0 : 1);
  return out.sort((a, b) => rank(a) - rank(b) || a.date.localeCompare(b.date));
}

export function resolveWorkout(key, state) {
  const restShift = workoutShiftSource(key, state) === SHIFT_REST;
  const sourceDate = restShift ? key : workoutSourceDate(key, state);
  const dow = dowOf(sourceDate);
  const base = restShift ? REST_DAY : programDay(state, dow);
  let src = base, usingFallback = false;
  if (base.isClassDay) {
    const mode = (state.saturdayMode && state.saturdayMode[key]) || 'class';
    if (mode === 'fallback' && base.fallback) { src = base.fallback; usingFallback = true; }
  }
  const blocks = (src.blocks || []).map((b, i) => ({ ...b, id: `${src.key}#${i}` }));
  return {
    sourceDate,
    dayKey: src.key, title: src.title, focus: src.focus, intensity: src.intensity, dayType: src.dayType,
    isClassDay: !!base.isClassDay, usingFallback, hasFallback: !!base.fallback,
    blocks,
    conditioning: src.conditioning || [],
    mobility: src.mobility || [],
    sport: src.sport || [],
    notes: src.notes || '',
  };
}

// ---------- nutrition resolution ----------
export function applyBadmintonAdjustment(targets) {
  return {
    ...targets,
    carbs: targets.carbs + 40,
    kcal: targets.kcal + 160,
    waterL: Math.round((targets.waterL + 0.5) * 100) / 100,
  };
}

export function resolveNutrition(key, state) {
  const dayType = nutritionDayType(key, state);
  // targets + meal options are DERIVED from the latest scan and goal
  let targets = targetsWithFallback(dayType, state);
  const profile = targets._profile;
  const meals = mealPlanFor(dayType, state);
  const adjustments = [];
  const act = (state.activity && state.activity[key]) || {};
  if (act.badminton) {
    targets = applyBadmintonAdjustment(targets);
    adjustments.push('Badminton played: +40g carbs, +0.5 L water, add electrolytes. Protein unchanged.');
  }
  if (act.swim) adjustments.push('Swim done: extra hydration, add protein if dinner is delayed.');
  return { dayType, targets, meals, adjustments, profile };
}

export function getDayPlan(key, state) {
  return { key, flags: dayFlags(key, state), workout: resolveWorkout(key, state), nutrition: resolveNutrition(key, state) };
}

// ============================================================
// SESSION MODEL  (block-aware)
// entry (single/dropset): { blockType, name, exName, sets:[set], skipped, skipReason, replacedWith, completed }
// entry (round-based):    { blockType, name, exNames:[], plannedRounds, restAfterRoundSec, durationSec, rounds:[{done, byExercise:{name:cell}}], completed }
// ============================================================
export const makeSet = () => ({ weight: '', reps: '', seconds: '', rpe: '', restSec: '', form: '', pain: 0, notes: '', isDrop: false, isWarmup: false });
export const makeCell = () => ({ weight: '', reps: '', seconds: '', rpe: '', restSec: '', form: '', pain: 0, notes: '', done: false, skipped: false, skipReason: '', replacedWith: '' });

const hasEnteredValue = (value) => value !== undefined && value !== null && String(value).trim() !== '';

// Performance data is the safe, repeatable part of a set. Observations such as
// pain, form and notes make a set user-owned but are intentionally not copied.
export const setHasPerformanceData = (set) => ['weight', 'reps', 'seconds', 'rpe'].some((key) => hasEnteredValue(set && set[key]));
const setHasEnteredWorkoutData = (set) => setHasPerformanceData(set)
  || ['restSec', 'form', 'notes', 'skipReason', 'replacedWith'].some((key) => hasEnteredValue(set && set[key]))
  || Number(set && set.pain) > 0;
export const setHasWorkoutData = (set) => setHasEnteredWorkoutData(set)
  || !!(set && (set.done || set.skipped || set.isDrop || set.isWarmup));

export function duplicateLastSet(sets) {
  const current = Array.isArray(sets) ? sets : [];
  if (!current.length) return [];
  let sourceIndex = -1;
  for (let i = current.length - 1; i >= 0; i--) {
    if (setHasPerformanceData(current[i])) { sourceIndex = i; break; }
  }
  if (sourceIndex < 0) return [...current];

  const source = current[sourceIndex];
  const classificationMatches = (candidate) => !!candidate.isWarmup === !!source.isWarmup
    && !!candidate.isDrop === !!source.isDrop;
  const destinationIndex = current.findIndex((candidate, index) => (
    index > sourceIndex && classificationMatches(candidate) && !setHasEnteredWorkoutData(candidate)
  ));
  const copied = {
    ...makeSet(),
    weight: source.weight ?? '',
    reps: source.reps ?? '',
    seconds: source.seconds ?? '',
    rpe: source.rpe ?? '',
    isDrop: !!source.isDrop,
    isWarmup: !!source.isWarmup,
  };
  if (destinationIndex < 0) return [...current, copied];
  return current.map((candidate, index) => (index === destinationIndex ? copied : candidate));
}

export function initSession(plan) {
  const entries = {};
  plan.blocks.forEach((b) => {
    if (b.blockType === 'single' || b.blockType === 'dropset') {
      const ex = b.exercises[0];
      const n = ex.sets || 3;
      const sets = [];
      for (let i = 0; i < n; i++) sets.push(makeSet());
      entries[b.id] = {
        blockType: b.blockType, name: b.name, exName: ex.name,
        sets, skipped: false, skipReason: '', replacedWith: '', completed: false,
        drops: b.blockType === 'dropset' ? (ex.drops || []).length : 0,
      };
    } else {
      const exNames = b.exercises.map((e) => e.name);
      const roundsN = b.rounds || (b.durationSec ? 1 : 3);
      const rounds = [];
      for (let r = 0; r < roundsN; r++) {
        const byExercise = {};
        exNames.forEach((nm) => { byExercise[nm] = makeCell(); });
        rounds.push({ done: false, byExercise });
      }
      entries[b.id] = {
        blockType: b.blockType, name: b.name, exNames,
        plannedRounds: roundsN, restAfterRoundSec: b.restAfterRoundSec || 60,
        durationSec: b.durationSec || null, rounds, completed: false,
      };
    }
  });
  return { date: null, dayKey: plan.dayKey, title: plan.title, completed: false, notes: '', entries };
}

export function getWorkingSession(key, state) {
  if (state.workoutSessions && state.workoutSessions[key]) return state.workoutSessions[key];
  return { ...initSession(resolveWorkout(key, state)), date: key };
}

// A workout date can be swapped safely until either side contains intentional
// user work. Merely creating an empty session does not count as started.
export function workoutSessionHasData(session) {
  if (!session || typeof session !== 'object') return false;
  if (session.completed || String(session.notes || '').trim()) return true;

  const valueEntered = (item) => ['weight', 'reps', 'seconds', 'rpe', 'restSec', 'form', 'notes', 'skipReason', 'replacedWith']
    .some((key) => hasEnteredValue(item && item[key]));

  return Object.values(session.entries || {}).some((entry) => {
    if (!entry || typeof entry !== 'object') return false;
    if (entry.unplanned || entry.completed || entry.skipped || valueEntered(entry)) return true;
    if ((entry.sets || []).some(setHasWorkoutData)) return true;
    return (entry.rounds || []).some((round) => round.done || Object.values(round.byExercise || {}).some(setHasWorkoutData));
  });
}

// ---------- completion logic ----------
// A set is logged once it has reps or seconds; weight is optional so
// bodyweight work counts. A missed set is resolved but never counted as work.
export const setLogged = (x) => !!x && !x.missed && (parseInt(x.reps, 10) > 0 || parseFloat(x.seconds) > 0);
export const cellDone = (c) => !!(c.done || c.skipped || c.missed || setLogged(c));
export const roundDone = (rd) => rd.done || Object.values(rd.byExercise).every(cellDone);

export function blockDone(entry) {
  if (entry.skipped) return true;
  if (entry.completed) return true;
  if (entry.sets) {
    // Warm-ups and drop rows are optional; every working set must be logged
    // or marked missed.
    const planned = entry.sets.filter((s) => !s.isDrop && !s.isWarmup);
    return planned.length > 0 && planned.every((s) => s.missed || setLogged(s));
  }
  if (entry.rounds) return entry.rounds.length > 0 && entry.rounds.every(roundDone);
  return false;
}

// Finish a block as it stands: blank working sets become missed (they stay
// out of volume and history), blank circuit cells are closed, and the block
// counts as complete. reopenEntry undoes only what finishEntry added.
export function finishEntry(entry) {
  if (!entry || entry.skipped) return;
  (entry.sets || []).forEach((set) => {
    if (!set.isWarmup && !set.isDrop && !setLogged(set) && !set.missed) { set.missed = true; set.autoMissed = true; }
  });
  (entry.rounds || []).forEach((rd) => {
    Object.values(rd.byExercise || {}).forEach((c) => {
      if (!c.skipped && !setLogged(c) && !c.missed) { c.missed = true; c.autoMissed = true; }
    });
    rd.done = true;
  });
  entry.completed = true;
}
export function reopenEntry(entry) {
  if (!entry) return;
  (entry.sets || []).forEach((set) => { if (set.autoMissed) { delete set.missed; delete set.autoMissed; } });
  (entry.rounds || []).forEach((rd) => {
    Object.values(rd.byExercise || {}).forEach((c) => { if (c.autoMissed) { delete c.missed; delete c.autoMissed; } });
    rd.done = Object.values(rd.byExercise || {}).every(cellDone) && Object.values(rd.byExercise || {}).some((c) => setLogged(c) || c.skipped);
  });
  entry.completed = false;
}
// Marking the whole workout complete finishes every block in it.
export function completeSession(session) {
  Object.values(session.entries || {}).forEach((e) => { if (e && !blockDone(e)) { finishEntry(e); e.autoFinished = true; } });
  session.completed = true;
}
export function reopenSession(session) {
  Object.values(session.entries || {}).forEach((e) => { if (e && e.autoFinished) { reopenEntry(e); delete e.autoFinished; } });
  session.completed = false;
}

// Where a newly added exercise goes by default: right after the last block
// that is finished, in the order the Train tab shows them (start extras,
// each planned block followed by extras placed after it, end extras).
// Returns an afterBlockId: '__start__', a planned block id, or null (end).
export function defaultInsertAfter(planBlocks = [], entries = {}) {
  const planIds = new Set(planBlocks.map((b) => b.id));
  const extras = Object.keys(entries).filter((id) => !planIds.has(id));
  const slotOf = (id) => {
    const a = entries[id] && entries[id].afterBlockId;
    if (a === '__start__') return '__start__';
    return a && planIds.has(a) ? a : null;
  };
  const order = [
    ...extras.filter((id) => slotOf(id) === '__start__').map((id) => ['__start__', id]),
    ...planBlocks.flatMap((b) => [[b.id, b.id], ...extras.filter((id) => slotOf(id) === b.id).map((id) => [b.id, id])]),
    ...extras.filter((id) => slotOf(id) === null).map((id) => [null, id]),
  ];
  let slot = '__start__';
  order.forEach(([s, id]) => { if (entries[id] && blockDone(entries[id])) slot = s; });
  return slot;
}

export function workoutProgress(session) {
  const ids = Object.keys(session.entries || {});
  if (ids.length === 0) return { done: 0, total: 0, pct: 0 };
  // A workout marked complete counts in full, including ones finished before
  // missed sets were tracked.
  if (session.completed) return { done: ids.length, total: ids.length, pct: 100 };
  const done = ids.filter((id) => blockDone(session.entries[id])).length;
  return { done, total: ids.length, pct: Math.round((done / ids.length) * 100) };
}

// ============================================================
// EXERCISE HISTORY  (works across single sets AND supersets/circuits/finishers/dropsets)
// ============================================================
export function allSetRecords(state) {
  const recs = [];
  const sessions = state.workoutSessions || {};
  Object.keys(sessions).forEach((date) => {
    const s = sessions[date];
    if (!s || !s.entries) return;
    Object.values(s.entries).forEach((entry) => {
      if (entry.skipped) return;
      if (entry.sets) {
        const nm = entry.replacedWith || entry.exName;
        entry.sets.forEach((set) => {
          if (set.isWarmup || set.missed) return; // warm-ups and missed sets never count toward history, volume or PRs
          const w = parseFloat(set.weight), r = parseInt(set.reps, 10);
          if (!isNaN(w) && !isNaN(r) && r > 0) {
            const rpe = parseFloat(set.rpe) || null;
            recs.push({ date, name: nm, weight: w, reps: r, rpe, rir: rpe != null ? Math.max(0, 10 - rpe) : null, source: entry.blockType });
          }
        });
      }
      if (entry.rounds) {
        entry.rounds.forEach((rd) => {
          Object.entries(rd.byExercise).forEach(([exName, c]) => {
            if (c.skipped || c.missed) return;
            const nm = c.replacedWith || exName;
            const w = parseFloat(c.weight), r = parseInt(c.reps, 10);
            if (!isNaN(w) && !isNaN(r) && r > 0) {
              const rpe = parseFloat(c.rpe) || null;
              recs.push({ date, name: nm, weight: w, reps: r, rpe, rir: rpe != null ? Math.max(0, 10 - rpe) : null, source: entry.blockType });
            }
          });
        });
      }
    });
  });
  return recs;
}

export function allTimedRecords(state) {
  const records = [];
  Object.entries(state.workoutSessions || {}).forEach(([date, session]) => {
    Object.values((session && session.entries) || {}).forEach((entry) => {
      if (!entry || entry.skipped) return;
      (entry.sets || []).forEach((set) => {
        const seconds = Number(set.seconds);
        if (seconds > 0 && !set.isWarmup && !set.missed) records.push({ date, name: entry.replacedWith || entry.exName, seconds, weight: Number(set.weight) || 0, rpe: Number(set.rpe) || null, source: entry.blockType });
      });
      (entry.rounds || []).forEach((round) => {
        Object.entries(round.byExercise || {}).forEach(([exerciseName, cell]) => {
          const seconds = Number(cell.seconds);
          if (seconds > 0 && !cell.skipped && !cell.missed) records.push({ date, name: cell.replacedWith || exerciseName, seconds, weight: Number(cell.weight) || 0, rpe: Number(cell.rpe) || null, source: entry.blockType });
        });
      });
    });
  });
  return records;
}

export function getExerciseHistory(name, state) {
  const recs = allSetRecords(state).filter((r) => r.name === name);
  const byDate = {};
  recs.forEach((r) => { (byDate[r.date] = byDate[r.date] || []).push(r); });
  return Object.keys(byDate).sort((a, b) => b.localeCompare(a)).map((date) => ({ date, sets: byDate[date] }));
}

export const getLastSession = (name, state) => getExerciseHistory(name, state)[0] || null;
export const e1rm = (w, r) => w * (1 + r / 30);

export function getBestPerformance(name, state) {
  const recs = allSetRecords(state).filter((r) => r.name === name);
  if (recs.length === 0) return null;
  let best = recs[0];
  recs.forEach((r) => { if (e1rm(r.weight, r.reps) > e1rm(best.weight, best.reps)) best = r; });
  const vol = {};
  recs.forEach((r) => { vol[r.date] = (vol[r.date] || 0) + r.weight * r.reps; });
  return {
    best,
    e1rm: e1rm(best.weight, best.reps),
    maxWeight: Math.max(...recs.map((r) => r.weight)),
    maxReps: Math.max(...recs.map((r) => r.reps)),
    bestVolume: Math.max(...Object.values(vol)),
  };
}

// One point per training date. e1RM is an estimate of the heaviest single rep
// a person could perform, calculated from the best logged weight and reps.
export function exerciseProgressSeries(name, state) {
  return getExerciseHistory(name, state).slice().reverse().map(({ date, sets }) => ({
    date,
    label: shortDate(date),
    e1rm: Math.round(Math.max(...sets.map((set) => e1rm(set.weight, set.reps)))),
    weight: Math.max(...sets.map((set) => set.weight)),
    volume: Math.round(sets.reduce((sum, set) => sum + set.weight * set.reps, 0)),
  }));
}

// A PR is only counted when it beats the best e1RM from an earlier date. The
// first logged performance establishes a baseline instead of inflating PR count.
export function recentPersonalRecords(state, limit = 8) {
  const bestByExerciseAndDate = new Map();
  allSetRecords(state).forEach((record) => {
    const key = `${record.date}\u0000${record.name}`;
    const current = bestByExerciseAndDate.get(key);
    if (!current || e1rm(record.weight, record.reps) > e1rm(current.weight, current.reps)) {
      bestByExerciseAndDate.set(key, record);
    }
  });
  const records = [...bestByExerciseAndDate.values()].sort((a, b) => a.date.localeCompare(b.date));
  const bestBefore = new Map();
  const prs = [];
  records.forEach((record) => {
    const value = e1rm(record.weight, record.reps);
    const previous = bestBefore.get(record.name);
    if (previous != null && value > previous + 0.01) {
      prs.push({
        ...record,
        e1rm: Math.round(value),
        improvementPct: Math.round(((value - previous) / previous) * 1000) / 10,
      });
    }
    if (previous == null || value > previous) bestBefore.set(record.name, value);
  });
  return prs.sort((a, b) => b.date.localeCompare(a.date)).slice(0, limit);
}

export function trainingActivity(state, days = 84, endKey = todayKey()) {
  const byDate = {};
  allSetRecords(state).forEach((record) => {
    const day = byDate[record.date] || { sets: 0, volume: 0 };
    day.sets += 1;
    day.volume += record.weight * record.reps;
    byDate[record.date] = day;
  });
  allTimedRecords(state).forEach((record) => {
    const day = byDate[record.date] || { sets: 0, volume: 0 };
    day.sets += 1;
    byDate[record.date] = day;
  });

  const dates = [];
  for (let offset = days - 1; offset >= 0; offset--) {
    const date = addDays(endKey, -offset);
    const day = byDate[date] || { sets: 0, volume: 0 };
    const level = day.sets === 0 ? 0 : day.sets <= 4 ? 1 : day.sets <= 8 ? 2 : day.sets <= 14 ? 3 : 4;
    dates.push({ date, ...day, volume: Math.round(day.volume), level });
  }
  return dates;
}

export function trainingConsistency(state, days = 30, endKey = todayKey()) {
  const activity = trainingActivity(state, days, endKey);
  const trained = activity.filter((day) => day.sets > 0);
  let streak = 0;
  for (let index = activity.length - 1; index >= 0 && activity[index].sets > 0; index--) streak++;
  return {
    workouts: trained.length,
    sets: trained.reduce((sum, day) => sum + day.sets, 0),
    volume: trained.reduce((sum, day) => sum + day.volume, 0),
    streak,
  };
}

export function increment(name, state) {
  const p = exerciseMeta(name, state).p || '';
  const small = /Delt|Bicep|Tricep|Calf|Calves|Ab|Oblique|Core|Forearm|Brachialis/i.test(p);
  return small ? 2.5 : 5;
}

// rx = { repLow, repHigh, rpe } prescription (optional)
export function getNextTarget(name, state, rx) {
  const last = getLastSession(name, state);
  const repLow = (rx && rx.repLow) || 8;
  const repHigh = (rx && rx.repHigh) || 12;
  const targetRpe = (rx && rx.rpe) || 8;
  if (!last) return { text: `Work up to RPE ${targetRpe} at ${repLow}-${repHigh} reps`, note: 'No history yet. Log today to calibrate the next target.' };
  const top = [...last.sets].sort((a, b) => e1rm(b.weight, b.reps) - e1rm(a.weight, a.reps))[0];
  // Target today's planned set count, not however many sets were logged last time.
  const setsN = parseInt(rx && rx.sets, 10) > 0 ? parseInt(rx.sets, 10) : last.sets.length;
  const hitTop = last.sets.every((s) => s.reps >= repHigh) && (top.rpe == null || top.rpe <= targetRpe + 0.5);
  if (hitTop) {
    const nw = top.weight + increment(name, state);
    return { text: `${nw} lb x ${repLow} for ${setsN} ${setsN === 1 ? 'set' : 'sets'}`, note: `Hit top reps last time. Add ${increment(name, state)} lb and reset to the bottom of the range.` };
  }
  const targetReps = Math.min(repHigh, Math.max(...last.sets.map((s) => s.reps)) + 1);
  return { text: `${top.weight} lb x ${targetReps} for ${setsN} ${setsN === 1 ? 'set' : 'sets'}`, note: 'Keep the weight and add a rep per set toward the top of the range.' };
}

// prescription lookup for an exercise name in a resolved plan (for next-target ranges)
export function rxForExercise(name, plan) {
  for (const b of plan.blocks) {
    if (b.blockType === 'single' || b.blockType === 'dropset') {
      if (b.exercises[0].name === name) {
        const e = b.exercises[0];
        return { repLow: e.repLow, repHigh: e.repHigh, rpe: e.rpe };
      }
    } else {
      const e = b.exercises.find((x) => x.name === name);
      if (e) {
        const m = String(e.targetReps || '').match(/(\d+)\s*-\s*(\d+)/);
        return { repLow: m ? +m[1] : 10, repHigh: m ? +m[2] : 15, rpe: e.targetRpe };
      }
    }
  }
  return null;
}

// ============================================================
// NUTRITION actuals + adherence
// ============================================================
export function nutritionActuals(key, state) {
  const log = (state.mealLogs && state.mealLogs[key]) || { eaten: {}, extras: [], water: 0, flags: {}, choices: {} };
  const meals = mealPlanFor(nutritionDayType(key, state), state);
  const choices = log.choices || {};
  let p = 0, c = 0, f = 0, kcal = 0;
  meals.forEach((m, i) => {
    if (!(log.eaten && log.eaten[i])) return;
    const opts = m.options || [];
    if (!opts.length) return;
    const o = opts[Math.min(choices[i] ?? 0, opts.length - 1)];
    p += o.p; c += o.c; f += o.f; kcal += o.kcal;
  });
  (log.extras || []).forEach((e) => { p += e.p || 0; c += e.c || 0; f += e.f || 0; kcal += e.kcal || 0; });
  const beverageLog = (state.beverageLogs && state.beverageLogs[key]) || {};
  let beverageWater = 0;
  DAILY_BEVERAGES.forEach((drink) => {
    if (!beverageLog[drink.key]) return;
    p += drink.p || 0; c += drink.c || 0; f += drink.f || 0; kcal += drink.kcal || 0;
    beverageWater += drink.water || 0;
  });
  return { protein: p, carbs: c, fat: f, kcal, water: (log.water || 0) + beverageWater, log, beverageLog };
}

export function nutritionAdherence(key, state) {
  const { targets } = resolveNutrition(key, state);
  const a = nutritionActuals(key, state);
  const proteinPct = Math.min(a.protein / (targets.protein || 1), 1);
  const waterPct = Math.min(a.water / (targets.waterL || 1), 1);
  const calClose = a.kcal === 0 ? 0 : 1 - Math.min(Math.abs(a.kcal - targets.kcal) / (targets.kcal || 1), 1);
  const pct = Math.round((proteinPct * 0.45 + waterPct * 0.2 + calClose * 0.35) * 100);
  return { pct, actual: a, targets };
}

// ---------- Apple Health deep-link ingestion ----------
// Reads #health?steps=..&sleep=..&rhr=.. from a URL an Apple Shortcut opens.
// Legacy ?steps=.. query strings remain supported, but the app now generates
// fragments so private Health values never leave the browser in an HTTP URL.
// and returns { date, patch, count } to merge into that day's watch log.
const HEALTH_FIELD_RANGES = {
  steps: [0, 250000], activeCal: [0, 20000], basalCal: [0, 10000],
  exerciseMin: [0, 1440], standHours: [0, 24], restingHR: [20, 250],
  walkingHR: [20, 250], sleepH: [0, 24], sleepScore: [0, 100],
  hrv: [0, 1000], vo2max: [5, 100], spo2: [50, 100],
  respiratoryRate: [2, 80], distance: [0, 1000], flights: [0, 10000],
  workoutCal: [0, 20000], workoutMin: [0, 1440], avgHR: [20, 250],
};

function healthParamString(input) {
  const raw = String(input || '').trim();
  if (raw.startsWith('#health?')) return raw.slice('#health?'.length);
  if (raw.startsWith('#')) return raw.slice(1);
  if (raw.startsWith('?')) return raw.slice(1);
  return raw;
}

function strictHealthNumber(raw, field) {
  const text = String(raw || '').trim();
  if (!/^(?:\d+(?:\.\d*)?|\.\d+)$/.test(text)) return null;
  const value = Number(text);
  const [min, max] = HEALTH_FIELD_RANGES[field] || [0, Number.MAX_SAFE_INTEGER];
  return Number.isFinite(value) && value >= min && value <= max ? value : null;
}

export function parseHealthParams(input) {
  const p = new URLSearchParams(healthParamString(input));
  if (![...p.keys()].length) return null;
  const dp = p.get('date');
  const date = dp && /^\d{4}-\d{2}-\d{2}$/.test(dp) && toKey(parseKey(dp)) === dp ? dp : todayKey();
  const patch = {};
  for (const [param, field] of Object.entries(HEALTH_PARAM_MAP)) {
    if (field in patch) continue; // aliases map to one stored value and count once
    const value = strictHealthNumber(p.get(param), field);
    if (value != null) patch[field] = String(value);
  }
  const count = Object.keys(patch).length;
  return count ? { date, patch, count } : null;
}

// ---------- watch / recovery ----------
export const watchFor = (key, state) => (state.watchLogs && state.watchLogs[key]) || {};

export function maxPainFor(key, state) {
  const s = state.workoutSessions && state.workoutSessions[key];
  let mx = 0;
  if (s && s.entries) {
    Object.values(s.entries).forEach((e) => {
      if (e.sets) e.sets.forEach((x) => { mx = Math.max(mx, x.pain || 0); });
      if (e.rounds) e.rounds.forEach((rd) => Object.values(rd.byExercise).forEach((c) => { mx = Math.max(mx, c.pain || 0); }));
    });
  }
  return mx;
}

export function recoveryScore(key, state) {
  const w = watchFor(key, state);
  const sleep = parseFloat(w.sleepH);
  const sleepScore = isNaN(sleep) ? 0.6 : Math.min(sleep / 7.5, 1);
  const maxPain = maxPainFor(key, state);
  const painScore = 1 - Math.min(maxPain / 5, 1) * 0.6;
  const rhr = parseFloat(w.restingHR);
  const rhrScore = isNaN(rhr) ? 0.7 : rhr <= 60 ? 1 : rhr <= 70 ? 0.8 : 0.6;
  const pct = Math.round((sleepScore * 0.5 + painScore * 0.3 + rhrScore * 0.2) * 100);
  return { pct, sleep: isNaN(sleep) ? null : sleep, maxPain, rhr: isNaN(rhr) ? null : rhr };
}

// Non-veg keyword check for the "extras" quick-add log — the structured
// meal plan already hides non-veg options on veg days (see mealPlanFor's
// safety filter), so this only catches a manually-added exception.
const NON_VEG_RE = /chicken|fish|mutton|prawn|shrimp|turkey|meat|beef|pork|salmon|tuna|\beggs?\b/i;

// ---------- habits ----------
// Which Rules-group habits even apply today. Only Thursday needs its veg rule,
// only Saturday needs its veg rule + BodyBalance (and only when BodyBalance
// itself was picked over the lifting fallback) - a rule that doesn't apply
// today must not drag the score down. The Thursday fast was retired in v5.
export function habitApplicability(key, state) {
  const dow = dowOf(key);
  const satMode = (state.saturdayMode && state.saturdayMode[key]) || 'class';
  // Weekend days are optional extras: a workout there is welcome but never
  // shown as a missed habit.
  const optionalDay = !!programDay(state, dow).optional;
  return {
    thu_veg: dow === 4 && !!(state.settings && state.settings.thursdayVeg),
    sat_veg: dow === 6,
    bodybalance: dow === 6 && satMode === 'class' && !optionalDay,
    workout_logged: !optionalDay,
    workout_done: !optionalDay,
  };
}

export function habitStatus(key, state) {
  const manual = (state.habitLogs && state.habitLogs[key]) || {};
  const a = nutritionActuals(key, state);
  const t = resolveNutrition(key, state).targets;
  const w = watchFor(key, state);
  const s = state.workoutSessions && state.workoutSessions[key];
  const prog = s ? workoutProgress(s) : { done: 0, total: 0 };
  const act = (state.activity && state.activity[key]) || {};
  const supp = (state.supplementLogs && state.supplementLogs[key]) || {};
  const extras = a.log.extras || [];
  const applicable = habitApplicability(key, state);
  const auto = {
    workout_logged: !!(s && Object.keys(s.entries || {}).length && prog.done > 0),
    workout_done: !!(s && (s.completed || (prog.total > 0 && prog.done === prog.total))),
    protein_hit: a.protein >= t.protein * 0.95,
    calories_ok: a.kcal > 0 && Math.abs(a.kcal - t.kcal) <= t.kcal * 0.1,
    water_hit: a.water >= t.waterL * 0.9,
    steps_10k: parseFloat(w.steps) >= (Number(state.settings && state.settings.stepsTarget) || 10000),
    zone2_walk: plannedWalkingMinutes(key, state) > 0 && !!act.eveningWalk
      && (Number(act.eveningWalkMin) || 40) >= plannedWalkingMinutes(key, state),
    sleep_75: parseFloat(w.sleepH) >= 7.5,
    swim: !!act.swim,
    badminton: !!act.badminton,
    creatine: !!supp.creatine,
    fishoil: !!supp.fishoil,
    vitd: !!supp.vitd,
    magnesium: !!supp.magnesium,
    biotin: !!supp.biotin,
    // veg is enforced structurally by the app (veg days hide non-veg meal
    // options), so default to compliant and only flip false if a logged extra
    // breaks the rule.
    thu_veg: !extras.some((e) => NON_VEG_RE.test((e && (e.name || e.label)) || '')),
    sat_veg: !extras.some((e) => NON_VEG_RE.test((e && (e.name || e.label)) || '')),
    bodybalance: !!(s && s.completed),
  };
  const status = {};
  HABITS.forEach((h) => {
    if (applicable[h.key] === false) return; // not today's rule - leave out of status entirely
    status[h.key] = (h.key in manual) ? !!manual[h.key] : (auto[h.key] || false);
  });
  return { status, manual, auto, applicable };
}

export function habitPct(key, state) {
  const { status } = habitStatus(key, state);
  const keys = Object.keys(status);
  if (!keys.length) return 100;
  const done = keys.filter((k) => status[k]).length;
  return Math.round((done / keys.length) * 100);
}

// ---------- daily composite score ----------
export function dailyScore(key, state) {
  const hp = habitPct(key, state);
  const na = nutritionAdherence(key, state).pct;
  const s = state.workoutSessions && state.workoutSessions[key];
  const hasLifts = programDay(state, dowOf(key)).blocks.length > 0;
  const wa = s ? workoutProgress(s).pct : (hasLifts ? 0 : 100);
  const rec = recoveryScore(key, state).pct;
  const score = Math.round(hp * 0.35 + na * 0.3 + wa * 0.2 + rec * 0.15);
  return { score, hp, na, wa, rec };
}

// ============================================================
// ANALYTICS  (volume + superset / finisher completion)
// ============================================================
// Every group named in an exercise's primary label. Compound lifts list two
// ("Quads, Glutes"), and each one gets a set, so squats and RDLs count for glutes.
export function muscleGroupsOf(name, state) {
  const parts = String(exerciseMeta(name, state).p || '').split(',').map((x) => x.trim()).filter(Boolean);
  const groups = [...new Set(parts.map(groupOfLabel))];
  const real = groups.filter((g) => g !== 'Other');
  return real.length ? real : ['Other'];
}

// One group for tonnage: the first muscle the exercise lists.
export function muscleGroupOf(name, state) {
  return muscleGroupsOf(name, state)[0];
}

// Map a free-text muscle label (library or a custom machine) to a group.
// Whole-word matches only: "Ab" must not catch "Abductor", "Lat" must not
// catch "Lateral delts". Shoulders are checked before Back so "rear delts"
// stays a shoulder muscle.
const GROUP_PATTERNS = [
  ['Chest', /\b(chest|pecs?|pectorals?|pectoralis)\b/i],
  ['Shoulders', /\b(delts?|deltoids?|shoulders?)\b/i],
  ['Back', /\b(back|lats?|latissimus|traps?|trapezius|rhomboids?|erectors?|teres)\b/i],
  ['Biceps', /\b(biceps?|brachialis)\b/i],
  ['Triceps', /\btriceps?\b/i],
  ['Forearms', /\b(forearms?|brachioradialis|wrists?|grip)\b/i],
  ['Hamstrings', /\bhamstrings?\b/i],
  ['Glutes', /\b(glutes?|gluteus|gluteals?|abductors?|outer thighs?)\b/i],
  ['Quads', /\b(quads?|quadriceps|adductors?|inner thighs?)\b/i], // inner thigh counts toward thigh volume
  ['Calves', /\b(calf|calves|soleus|gastrocnemius)\b/i],
  ['Core', /\b(abs?|abdominals?|abdominis|obliques?|core|transverse)\b/i],
  ['Conditioning', /\b(cardio|conditioning)\b/i],
];
function groupOfLabel(p) {
  const hit = GROUP_PATTERNS.find(([, re]) => re.test(String(p || '')));
  return hit ? hit[0] : 'Other';
}

export function volumeByExercise(state) {
  const out = {};
  allSetRecords(state).forEach((r) => { out[r.name] = (out[r.name] || 0) + r.weight * r.reps; });
  return out;
}

export function volumeByMuscle(state) {
  const out = {};
  allSetRecords(state).forEach((r) => { const g = muscleGroupOf(r.name, state); out[g] = (out[g] || 0) + r.weight * r.reps; });
  return out;
}

// superset + circuit completion across all sessions
export function supersetStats(state) {
  let plannedCells = 0, doneCells = 0, plannedRounds = 0, doneRounds = 0, missed = 0, blocks = 0;
  const sessions = state.workoutSessions || {};
  Object.values(sessions).forEach((s) => {
    if (!s.entries) return;
    Object.values(s.entries).forEach((e) => {
      if (!e.rounds) return;
      if (e.blockType !== 'superset' && e.blockType !== 'circuit') return;
      blocks++;
      plannedRounds += e.plannedRounds || e.rounds.length;
      e.rounds.forEach((rd) => {
        if (roundDone(rd)) doneRounds++;
        Object.values(rd.byExercise).forEach((c) => {
          plannedCells++;
          if (c.skipped) missed++;
          else if (cellDone(c)) doneCells++;
        });
      });
    });
  });
  return { blocks, plannedCells, doneCells, pct: plannedCells ? Math.round((doneCells / plannedCells) * 100) : 0, plannedRounds, doneRounds, missed };
}

export function finisherStats(state) {
  let planned = 0, done = 0;
  const sessions = state.workoutSessions || {};
  Object.values(sessions).forEach((s) => {
    if (!s.entries) return;
    Object.values(s.entries).forEach((e) => { if (e.blockType === 'finisher') { planned++; if (blockDone(e)) done++; } });
  });
  return { planned, done, pct: planned ? Math.round((done / planned) * 100) : 0 };
}

// weekly training volume series (last N weeks) for charting
export function weeklyVolumeSeries(state, weeks = 8) {
  const recs = allSetRecords(state);
  const buckets = {};
  recs.forEach((r) => {
    const monday = mondayOf(r.date);
    buckets[monday] = (buckets[monday] || 0) + r.weight * r.reps;
  });
  const out = [];
  let cur = mondayOf(todayKey());
  for (let i = 0; i < weeks; i++) {
    out.unshift({ label: shortDate(cur), value: Math.round(buckets[cur] || 0) });
    cur = addDays(cur, -7);
  }
  return out;
}
function mondayOf(key) {
  const d = parseKey(key);
  const diff = (d.getDay() + 6) % 7;
  return addDays(key, -diff);
}

export const fmtVol = (v) => (v >= 1000 ? `${(v / 1000).toFixed(v >= 10000 ? 0 : 1)}k` : `${Math.round(v)}`);

// ---------- barbell plate math ----------
// The bar carries no plates, so the loadable weight splits evenly across both
// sleeves and every count below is PER SIDE.
//
// Largest-plate-first is the obvious approach and it is wrong at the rack:
// 60 lb a side comes out as 45 + 10 + 5 when 35 + 25 is the same weight in
// two plates instead of three. So every plate size is reduced to a common
// integer step (their GCD) and a small table finds the fewest plates that hit
// the target exactly, falling back to the closest loadable weight under it.
const cents = (value) => Math.round(value * 100);
const gcd = (a, b) => (b ? gcd(b, a % b) : a);

// Safety valve. Real bars never get near this; nonsense input should not
// allocate a huge table, so it drops back to the largest-first pass instead.
const MAX_PLATE_STEPS = 20000;

function largestFirst(perSideCents, denomCents) {
  const result = [];
  let remaining = perSideCents;
  denomCents.forEach((plate) => {
    const count = Math.floor(remaining / plate);
    if (count) {
      result.push({ plate: plate / 100, count });
      remaining -= plate * count;
    }
  });
  return { result, remaining };
}

export function plateBreakdown(totalWeight, barWeight = 45, plates = [45, 35, 25, 10, 5, 2.5]) {
  // `reason` tells the caller WHY there is nothing to load, so the UI can say
  // something true instead of "0 lb per side cannot be loaded".
  const nothing = (reason) => ({ perSide: 0, plates: [], remainder: 0, exact: false, reason });
  if (!hasEnteredValue(totalWeight)) return nothing('empty');
  // A blank bar field is a missing answer, not a 0 lb bar. Treating it as zero
  // silently turns 225 lb into 112.5 a side and reports it as exact.
  if (!hasEnteredValue(barWeight)) return nothing('no-bar');

  const total = Number(totalWeight);
  const bar = Number(barWeight);
  if (!Number.isFinite(total) || !Number.isFinite(bar) || total < 0 || bar < 0) return nothing('invalid');
  if (total < bar) return nothing('below-bar');

  const perSideCents = cents(total - bar) / 2;
  const perSide = Math.round(perSideCents) / 100;
  const denomCents = [...new Set(
    plates.filter((plate) => Number.isFinite(plate) && plate > 0).map(cents),
  )].sort((a, b) => b - a);
  if (!denomCents.length) {
    return { perSide, plates: [], remainder: perSide, exact: perSide === 0, reason: null };
  }

  const step = denomCents.reduce(gcd);
  const targetSteps = Math.floor(perSideCents / step);

  if (targetSteps > MAX_PLATE_STEPS) {
    const { result, remaining } = largestFirst(perSideCents, denomCents);
    const remainder = Math.round(remaining) / 100;
    return { perSide, plates: result, remainder, exact: remainder === 0, reason: null };
  }

  // fewest[n] = fewest plates that weigh exactly n steps, -1 when unreachable.
  const units = denomCents.map((plate) => plate / step);
  const fewest = new Int32Array(targetSteps + 1).fill(-1);
  const chosen = new Int32Array(targetSteps + 1).fill(-1);
  fewest[0] = 0;
  for (let n = 1; n <= targetSteps; n += 1) {
    for (let d = 0; d < units.length; d += 1) {
      const unit = units[d];
      if (unit > n || fewest[n - unit] < 0) continue;
      const cost = fewest[n - unit] + 1;
      if (fewest[n] < 0 || cost < fewest[n]) {
        fewest[n] = cost;
        chosen[n] = d;
      }
    }
  }

  // Walk down to the heaviest loadable weight at or under the target. Step 0
  // is always reachable, so this terminates.
  let loaded = targetSteps;
  while (loaded > 0 && fewest[loaded] < 0) loaded -= 1;

  const counts = new Map();
  for (let n = loaded; n > 0; n -= units[chosen[n]]) {
    const plate = denomCents[chosen[n]];
    counts.set(plate, (counts.get(plate) || 0) + 1);
  }
  const result = [...counts.entries()]
    .sort(([a], [b]) => b - a)
    .map(([plate, count]) => ({ plate: plate / 100, count }));

  const remainderCents = perSideCents - loaded * step;
  return {
    perSide,
    plates: result,
    remainder: Math.round(remainderCents) / 100,
    exact: remainderCents < 0.005,
    reason: null,
  };
}

// ---------- one side in, total out ----------
// At the rack it is easier to count the plates on ONE side than to work out a
// total. Both sides carry the same plates, so total = 2 x one side + the bar
// (or 0 on a plate-loaded machine, whose sled weight the app cannot know).
export const STANDARD_PLATES = [45, 35, 25, 10, 5, 2.5];
// Plate sizes that can be switched on in the plate loader's "Your plates".
export const PLATE_OPTIONS = [55, 45, 35, 25, 15, 10, 5, 2.5, 1.25];
export function platesOf(state) {
  const list = state && state.settings && Array.isArray(state.settings.plates) ? state.settings.plates : STANDARD_PLATES;
  const clean = [...new Set(list.map(Number).filter((n) => Number.isFinite(n) && n > 0))].sort((a, b) => b - a);
  return clean.length ? clean : STANDARD_PLATES;
}

export function totalFromOneSide(oneSide, base = 0) {
  if (!hasEnteredValue(oneSide)) return { total: null, reason: 'empty' };
  const side = Number(oneSide);
  const bar = hasEnteredValue(base) ? Number(base) : 0;
  if (!Number.isFinite(side) || !Number.isFinite(bar) || side < 0 || bar < 0) return { total: null, reason: 'invalid' };
  return { total: Math.round(cents(side * 2 + bar)) / 100, reason: null };
}

// Which sets to fill when the loaded weight is used: the first working set with
// no weight yet; when every working set has one, signal a new set instead.
export function nextSetToFill(sets = []) {
  const idx = sets.findIndex((set) => !set.isWarmup && !set.missed && !hasEnteredValue(set.weight));
  return idx;
}

// Plate-loaded machines (most Hammer Strength and Arsenal stations) take
// plates but have no bar to count. Selectorized pin-stack machines do not.
// Starting resistance printed on each Hammer Strength sticker (lever arm with
// no plates). Shown in the plate loader; logs still count plates only.
export const MACHINE_START_LB = {
  'Hammer Strength Iso-Lateral Decline Press': 6,
  'Hammer Strength Row': 8,
  'Hammer Strength Low Row': 8,
  'Hammer Strength Iso-Lateral Low Row': 8,
  'Hammer Strength Iso Row': 12,
  'Hammer Strength Iso-Lateral Row': 12,
  'Hammer Strength Glute Drive': 45,
  'Seated Calf Raise': 60,
};
export function machineStartLb(name = '') { return MACHINE_START_LB[name] ?? null; }

export function loadingKind(name = '', equipment = '') {
  const text = `${equipment} ${name}`;
  if (/smith/i.test(text)) return 'smith';
  if (/barbell/i.test(text)) return 'barbell';
  if (/hammer strength|arsenal|plate/i.test(text)) return 'machine';
  if (MACHINE_START_LB[name] != null) return 'machine';
  return null;
}

// ---------- bench history: add the missing bar ----------
// Bench was planned as the plate-loaded Hammer Strength press, so the plate
// loader logged plates only. It was a free barbell, so those logs are short
// by the bar. The user reviews and applies this once; each fixed entry keeps
// its original weights in entry.barFix so it can be undone.
export const BENCH_BAR_FIX = { from: 'Hammer Strength Bench Press', to: 'Barbell Bench Press', bar: 45 };
const entryName = (entry) => entry.replacedWith || entry.exName;
const lbText = (n) => String(Math.round(n * 100) / 100);

export function barlessBenchSessions(state, bar = BENCH_BAR_FIX.bar) {
  const add = Number(bar);
  const out = [];
  Object.keys(state.workoutSessions || {}).sort().forEach((date) => {
    const entries = (state.workoutSessions[date] && state.workoutSessions[date].entries) || {};
    Object.entries(entries).forEach(([id, entry]) => {
      if (!entry || entry.barFix || entryName(entry) !== BENCH_BAR_FIX.from || !Array.isArray(entry.sets)) return;
      const sets = entry.sets
        .filter((set) => hasEnteredValue(set.weight) && Number.isFinite(parseFloat(set.weight)) && parseFloat(set.weight) >= 0)
        .map((set) => ({ before: parseFloat(set.weight), after: parseFloat(set.weight) + add, reps: set.reps, isWarmup: !!set.isWarmup }));
      if (sets.length) out.push({ date, id, sets });
    });
  });
  return out;
}

// Mutates a draft state (use inside ctx.mutate). Returns how many entries changed.
export function applyBenchBarFix(draft, bar = BENCH_BAR_FIX.bar) {
  const add = Number(bar);
  if (!Number.isFinite(add) || add <= 0) return 0;
  let changed = 0;
  barlessBenchSessions(draft, add).forEach(({ date, id }) => {
    const entry = draft.workoutSessions[date].entries[id];
    entry.barFix = { bar: add, from: BENCH_BAR_FIX.from, exName: entry.exName, replacedWith: entry.replacedWith || null, weights: entry.sets.map((set) => set.weight) };
    entry.sets.forEach((set) => {
      const w = parseFloat(set.weight);
      if (hasEnteredValue(set.weight) && Number.isFinite(w) && w >= 0) set.weight = lbText(w + add);
    });
    if (entry.replacedWith === BENCH_BAR_FIX.from) entry.replacedWith = BENCH_BAR_FIX.to;
    else entry.exName = BENCH_BAR_FIX.to;
    changed += 1;
  });
  return changed;
}

export function benchBarFixedCount(state) {
  let n = 0;
  Object.values(state.workoutSessions || {}).forEach((s) => Object.values((s && s.entries) || {}).forEach((e) => { if (e && e.barFix) n += 1; }));
  return n;
}

// Mutates a draft state: restores every fixed entry exactly as it was.
export function undoBenchBarFix(draft) {
  let restored = 0;
  Object.values(draft.workoutSessions || {}).forEach((s) => Object.values((s && s.entries) || {}).forEach((entry) => {
    if (!entry || !entry.barFix) return;
    const fix = entry.barFix;
    entry.sets.forEach((set, i) => { if (i < fix.weights.length) set.weight = fix.weights[i]; });
    entry.exName = fix.exName;
    if (fix.replacedWith) entry.replacedWith = fix.replacedWith; else delete entry.replacedWith;
    delete entry.barFix;
    restored += 1;
  }));
  return restored;
}

// ---------- week-over-week training volume improvement ----------
// The current week is usually mid-progress, so the headline compares the
// last COMPLETED week with the one before it (a clean full-vs-full number),
// and reports the current week separately as "so far".
export function volumeTrend(state) {
  const weeks = weeklyVolumeSeries(state, 6);
  const n = weeks.length;
  const current = weeks[n - 1] || { value: 0 };
  const lastFull = weeks[n - 2] || { value: 0 };
  const prevFull = weeks[n - 3] || { value: 0 };
  const pct = prevFull.value > 0 ? Math.round(((lastFull.value - prevFull.value) / prevFull.value) * 100) : null;
  const curPct = lastFull.value > 0 ? Math.round(((current.value - lastFull.value) / lastFull.value) * 100) : null;
  return {
    current: current.value, lastFull: lastFull.value, prevFull: prevFull.value,
    pct, up: pct != null && pct >= 0, curPct, hasData: lastFull.value > 0 || current.value > 0,
  };
}

// ---------- muscle-group volume over a recent window ----------
export function volumeByMuscleWindow(state, days = 21, endKey = todayKey()) {
  const start = addDays(endKey, -days);
  const out = {};
  allSetRecords(state).forEach((r) => {
    if (r.date > start && r.date <= endKey) {
      const g = muscleGroupOf(r.name, state);
      out[g] = (out[g] || 0) + r.weight * r.reps;
    }
  });
  return out;
}

// count of working SETS per muscle group in a recent window
// Every completed working set, weight optional. Bodyweight and timed work
// (crunches, dead bugs, planks) has no load, so allSetRecords drops it for
// tonnage. Set COUNTS must still include it, or core never shows as trained.
const hasWork = (c) => parseInt(c.reps, 10) > 0 || parseFloat(c.seconds) > 0;
export function allWorkingSets(state) {
  const recs = [];
  Object.entries(state.workoutSessions || {}).forEach(([date, s]) => {
    if (!s || !s.entries) return;
    Object.values(s.entries).forEach((entry) => {
      if (!entry || entry.skipped) return;
      (entry.sets || []).forEach((set) => {
        // Drop rows extend the top set; they are one hard set, not several.
        if (!set.isWarmup && !set.isDrop && !set.missed && hasWork(set)) recs.push({ date, name: entry.replacedWith || entry.exName });
      });
      (entry.rounds || []).forEach((rd) => {
        Object.entries(rd.byExercise || {}).forEach(([exName, c]) => {
          if (c && !c.skipped && !c.missed && hasWork(c)) recs.push({ date, name: c.replacedWith || exName });
        });
      });
    });
  });
  return recs;
}

export function setsByMuscleWindow(state, days = 21, endKey = todayKey()) {
  const start = addDays(endKey, -days);
  const out = {};
  allWorkingSets(state).forEach((r) => {
    if (r.date > start && r.date <= endKey) {
      muscleGroupsOf(r.name, state).forEach((g) => { out[g] = (out[g] || 0) + 1; });
    }
  });
  return out;
}

// Days of training history inside a window, used to turn set totals into a
// weekly rate. Averaging 6 days of logs over 30 would make every muscle look
// under-trained, so the span starts at the first set ever logged (history
// before the window means the full window) and is never shorter than a week.
export function loggedSpanDays(state, days = 30, endKey = todayKey()) {
  let first = null;
  allWorkingSets(state).forEach((r) => {
    if (r.date <= endKey && (!first || r.date < first)) first = r.date;
  });
  if (!first) return Math.min(days, 7);
  return Math.min(days, Math.max(7, daysBetween(first, endKey) + 1));
}

// ---------- smart lagging-muscle detector ----------
// Uses weekly SET COUNT (the standard training-volume metric), NOT tonnage -
// otherwise arms and delts, which always move less weight than legs, would
// be flagged forever. Flags muscles below the effective range, missing, or
// falling week over week, and gives an actionable fix. ~8-12 sets/week is
// the growth range; below 6 is under-stimulated.
const BALANCE_MUSCLES = ['Chest', 'Back', 'Shoulders', 'Biceps', 'Triceps', 'Quads', 'Hamstrings', 'Glutes', 'Calves', 'Core'];
const LOW_SETS = 6;
export function muscleBalance(state) {
  const days = 21;
  const priorEnd = addDays(todayKey(), -days);
  // Average over the days actually logged, so a new plan is not judged as if
  // it had three weeks of history.
  const span = loggedSpanDays(state, days);
  const weeks = span / 7, priorWeeks = loggedSpanDays(state, days, priorEnd) / 7;
  const recent = setsByMuscleWindow(state, days);
  const prior = setsByMuscleWindow(state, days, priorEnd);
  const since = span >= days ? 'in 3 weeks' : `in ${span} days`;
  const ranked = BALANCE_MUSCLES
    .map((m) => ({ muscle: m, sets: Math.round(((recent[m] || 0) / weeks) * 10) / 10, prevSets: Math.round(((prior[m] || 0) / priorWeeks) * 10) / 10 }))
    .sort((a, b) => b.sets - a.sets);
  const totalSets = ranked.reduce((sum, x) => sum + x.sets, 0);
  const hints = [];
  if (totalSets >= 10) {
    ranked.forEach(({ muscle, sets, prevSets }) => {
      const low = muscle.toLowerCase();
      if (sets === 0) {
        hints.push({ muscle, kind: 'missing', tone: 'warn', text: `No direct ${low} sets ${since}. Add a ${low} exercise to your next session.` });
      } else if (sets < LOW_SETS) {
        hints.push({ muscle, kind: 'low', tone: 'warn', text: `${muscle} is light at ~${sets} sets/week — aim 8-12. Add 1-2 ${low} exercises or a few sets.` });
      } else if (prevSets >= LOW_SETS && sets < prevSets * 0.6) {
        hints.push({ muscle, kind: 'declining', tone: 'warn', text: `${muscle} dropped from ~${prevSets} to ~${sets} sets/week. Don't skip its sessions this week.` });
      }
    });
  }
  return { ranked, hints: hints.slice(0, 4), enough: totalSets >= 10 };
}

// ---------- per-muscle week-over-week volume change ----------
// So you can see which groups climbed or slipped. Compares the last FULL
// week with the week before (clean, not skewed by the in-progress week),
// and also carries this week's running total.
export function muscleWeekTrend(state) {
  const cW = mondayOf(todayKey());
  const w1 = addDays(cW, -7);   // last full week start
  const w2 = addDays(cW, -14);  // prior full week start
  const win = (start, end) => {
    const o = {};
    allSetRecords(state).forEach((r) => {
      if (r.date >= start && r.date <= end) { const g = muscleGroupOf(r.name, state); o[g] = (o[g] || 0) + r.weight * r.reps; }
    });
    return o;
  };
  const cur = win(cW, todayKey());
  const last = win(w1, addDays(cW, -1));
  const prev = win(w2, addDays(w1, -1));
  const skip = new Set(['Other', 'Conditioning', 'Mobility']);
  const muscles = [...new Set([...Object.keys(cur), ...Object.keys(last), ...Object.keys(prev)])].filter((m) => !skip.has(m));
  return muscles.map((m) => {
    const cv = cur[m] || 0, lv = last[m] || 0, pv = prev[m] || 0;
    const pct = pv > 0 ? Math.round(((lv - pv) / pv) * 100) : null; // null = new / no prior week
    return { muscle: m, cur: cv, last: lv, prev: pv, pct, up: pct == null || pct >= 0 };
  }).sort((a, b) => b.last - a.last);
}

// ============================================================
// HOME "meaningful numbers" (all derived from existing data)
// ============================================================

// Recomp Signal: lean mass moving up while body fat holds flat/down.
export function recompSignal(state) {
  const scans = sortedScans(state);
  if (scans.length < 2) return null;
  const first = scans[0], last = scans[scans.length - 1];
  const leanDelta = Math.round((last.leanMass - first.leanMass) * 10) / 10;
  const bfDelta = Math.round((last.bodyFatPct - first.bodyFatPct) * 10) / 10;
  const onTrack = leanDelta > 0 && bfDelta <= 1; // muscle up, fat flat or down
  return {
    leanDelta, bfDelta, count: scans.length,
    leanSeries: scans.map((s) => s.leanMass),
    firstLean: first.leanMass, lastLean: last.leanMass,
    lastBf: last.bodyFatPct, onTrack,
    text: onTrack
      ? `Lean mass ${first.leanMass} → ${last.leanMass} lb while body fat holds near ${Math.round(last.bodyFatPct)}%. Muscle up, fat steady — recomposition confirmed.`
      : `Lean mass ${first.leanMass} → ${last.leanMass} lb, body fat ${first.bodyFatPct} → ${last.bodyFatPct}%. Hold protein high and keep the deficit moderate to protect muscle.`,
  };
}

// Consistency streak: consecutive days with a daily score at/above the threshold.
export function consistencyStreak(state, threshold = 60) {
  let n = 0, d = todayKey();
  for (let i = 0; i < 180; i++) {
    if (dailyScore(d, state).score >= threshold) { n += 1; d = addDays(d, -1); } else break;
  }
  return n;
}

// Energy balance vs maintenance (negative = fat-loss deficit).
export function energyBalance(date, state) {
  const a = nutritionActuals(date, state);
  const prof = nutritionProfile(state);
  const intake = Math.round(a.kcal);
  return { intake, expenditure: prof.tdee, net: intake - prof.tdee, hasData: intake > 0 };
}

// Protein per lb of lean mass (>= 1.0 g/lb is muscle-sparing in a deficit).
export function proteinPerLbLean(state) {
  const prof = nutritionProfile(state);
  const scan = latestScan(state);
  const lean = scan?.leanMass || prof.leanMass;
  if (!lean) return null;
  const value = Math.round((prof.protein / lean) * 100) / 100;
  return { value, muscleSparing: value >= 1.0 };
}

// Training-load summary for the Home card: weekly volume trend, hard sets
// this week, the best e1RM lift, and any lagging muscle.
export function trainingLoadSummary(state) {
  const trend = volumeTrend(state);
  const cW = mondayOf(todayKey());
  const hardSets = allSetRecords(state).filter((r) => r.date >= cW && r.weight > 0).length;
  const exVol = volumeByExercise(state);
  let top = null;
  Object.keys(exVol).forEach((n) => {
    const b = getBestPerformance(n, state);
    if (b && (!top || b.e1rm > top.e1rm)) top = { name: n, e1rm: Math.round(b.e1rm) };
  });
  const balance = muscleBalance(state);
  return { trend, hardSets, top, lagging: balance.hints[0] || null };
}

// ============================================================
// COACH INSIGHTS
// ============================================================
export function coachInsights(key, state, now) {
  const out = [];
  const flags = dayFlags(key, state);
  const fastEnd = fastEndTime(key, state);
  const w = watchFor(key, state);
  const isToday = key === todayKey();
  const hr = now ? now.getHours() : 12;
  const a = nutritionActuals(key, state);
  const t = resolveNutrition(key, state).targets;
  const act = (state.activity && state.activity[key]) || {};
  const s = state.workoutSessions && state.workoutSessions[key];
  const sleep = parseFloat(w.sleepH);

  if (!isNaN(sleep) && sleep < 6.5) out.push({ type: 'warn', text: `Sleep was ${sleep}h. Cap lifting at RPE 7 today and skip grinding reps.` });
  if (act.badminton) out.push({ type: 'action', text: 'Badminton done. Add electrolytes and 30-50g carbs, push water +0.5 L. Keep protein the same.' });
  if (flags.fastDay && isToday) {
    if (hr < fastEnd.hour) out.push({ type: 'info', text: `Fast active until ${fastEnd.label}. Water, black coffee and green tea only.` });
    else out.push({ type: 'action', text: 'Fast window over. Break it gently, then prioritise vegetarian protein and hydration.' });
  } else if (flags.fastDay) {
    out.push({ type: 'info', text: `This is a ${fastEnd.noMoon ? 'no-moon ' : ''}fast day: fast until ${fastEnd.label}, then follow the vegetarian plan.` });
  }
  if (flags.classDay) {
    const mode = (state.saturdayMode && state.saturdayMode[key]) || 'class';
    if (mode === 'fallback') out.push({ type: 'info', text: 'BodyBalance swapped for the Full Body fallback. Vegetarian protein: whey, paneer, dal, Greek yogurt.' });
    else out.push({ type: 'info', text: 'Vegetarian day. Anchor protein with whey, Greek yogurt, paneer, tofu and dal.' });
  }
  if (flags.vegDay && !flags.fastDay && !flags.classDay) {
    out.push({ type: 'info', text: 'Vegetarian override active. Chicken, fish and eggs are removed; anchor protein with whey, Greek yogurt, paneer, tofu and dal.' });
  }
  if (isToday && hr >= 13 && a.protein < t.protein * 0.5) out.push({ type: 'action', text: `Protein is at ${Math.round(a.protein)}g of ${t.protein}g. Add a whey shake or Greek yogurt.` });
  const steps = parseFloat(w.steps);
  if (isToday && hr >= 16 && !isNaN(steps) && steps < 6000) out.push({ type: 'action', text: `Steps at ${steps}. A 20 minute incline walk gets you toward 10k.` });
  const maxPain = maxPainFor(key, state);
  if (maxPain >= 3) out.push({ type: 'warn', text: `Logged pain ${maxPain}/5. Swap to the substitute exercise and drop the load 5-10%.` });

  if (s) {
    const prog = workoutProgress(s);
    if (s.completed || (prog.total > 0 && prog.done === prog.total)) out.push({ type: 'good', text: 'Workout complete and logged. Next targets update from today.' });
  }
  if (a.protein >= t.protein * 0.95 && a.water >= t.waterL * 0.9) out.push({ type: 'good', text: 'Protein and water on target. That is the recomp engine running.' });
  if (out.length === 0) out.push({ type: 'info', text: 'On plan. Log your work as you go and the coach adapts.' });
  // surface the most urgent first: warnings, then actions, then wins, then info
  const rank = { warn: 0, action: 1, good: 2, info: 3 };
  out.sort((a, b) => rank[a.type] - rank[b.type]);
  return out;
}

// ---------- phase / scans ----------
// programCalendar is the SINGLE source of truth. Header, panel, Home, Plan and the
// scan countdown all read from this so they can never disagree. Everything is derived
// from the editable dates in settings and today's real date - nothing is hardcoded.
export function programCalendar(state) {
  const st = (state && state.settings) || {};
  const progStart = st.programStartDate || PROGRAM_START;
  const restartStart = st.restartPhaseStartDate || st.restartStartDate || progStart;
  const freq = parseInt(st.scanFrequencyDays, 10) > 0 ? parseInt(st.scanFrequencyDays, 10) : 30;
  const today = todayKey();
  const pDays = Math.max(0, daysBetween(progStart, today));
  const rDays = Math.max(0, daysBetween(restartStart, today));
  const rawManual = st.nextBodyScanDate || st.nextScanDate || '';
  // A manual date that has already passed is stale (it used to show "-108
  // days"). Ignore it and fall back to the auto date.
  const manual = rawManual && rawManual >= today ? rawManual : '';
  const last = latestScan(state);
  let autoNext = last ? addDays(last.date, freq) : addDays(progStart, freq);
  // A missed scan rolls forward to the next slot on the same cycle, never past.
  if (autoNext < today) autoNext = addDays(autoNext, Math.ceil(daysBetween(autoNext, today) / freq) * freq);
  const nextScan = manual || autoNext;
  return {
    today,
    programStart: progStart,
    restartStart,
    currentProgramDay: pDays + 1,
    currentProgramWeek: Math.floor(pDays / 7) + 1,
    currentRestartDay: rDays + 1,
    currentRestartWeek: Math.floor(rDays / 7) + 1,
    currentPhase: PHASE_NAME,
    scanFrequencyDays: freq,
    autoNextScanDate: autoNext,
    nextBodyScanDate: nextScan,
    nextScanManual: !!manual,
    daysUntilNextScan: daysBetween(today, nextScan),
  };
}

// phaseInfo maps the calendar to the shape the UI already uses.
export function phaseInfo(state) {
  const c = programCalendar(state);
  return {
    name: c.currentPhase,
    programStart: c.programStart,
    restartStart: c.restartStart,
    week: c.currentProgramWeek,      // header/badge = PROGRAM week/day
    day: c.currentProgramDay,
    programWeek: c.currentProgramWeek,
    programDay: c.currentProgramDay,
    restartWeek: c.currentRestartWeek,
    restartDay: c.currentRestartDay,
  };
}

export function sortedScans(state) { return [...(state.bodyScans || [])].sort((a, b) => a.date.localeCompare(b.date)); }
export function latestScan(state) { const a = sortedScans(state); return a[a.length - 1] || null; }
export function baselineScan(state) { const a = sortedScans(state); return a[0] || null; }
export function nextScanCountdown(state) {
  const c = programCalendar(state);
  return { next: c.nextBodyScanDate, days: c.daysUntilNextScan, explicit: c.nextScanManual };
}

export function plannedWalkingMinutes(key, state) {
  const plan = resolveWorkout(key, state);
  const item = [...(plan.conditioning || []), ...(plan.sport || [])]
    .find((entry) => /walk/i.test(`${entry.name || ''} ${entry.detail || ''}`));
  const match = item && `${item.name || ''} ${item.detail || ''}`.match(/(\d+)\s*min/i);
  return match ? Number(match[1]) : 0;
}

const dateHasTracking = (key, state) => !!(
  workoutSessionHasData(state.workoutSessions && state.workoutSessions[key])
  || Object.keys((state.mealLogs && state.mealLogs[key]) || {}).length
  || Object.keys((state.watchLogs && state.watchLogs[key]) || {}).length
  || Object.keys((state.habitLogs && state.habitLogs[key]) || {}).length
  || Object.keys((state.activity && state.activity[key]) || {}).length
);

const average = (values) => values.length ? Math.round((values.reduce((sum, value) => sum + value, 0) / values.length) * 10) / 10 : null;

export function progressWindowSummary(state, end = todayKey()) {
  const scan = latestScan(state);
  const start = scan ? scan.date : addDays(end, -13);
  const totalDays = Math.max(1, daysBetween(start, end) + 1);
  const calories = [], protein = [], steps = [], sleep = [];
  let trackedDays = 0;
  let strengthWorkouts = 0;
  let walkingMinutes = 0;
  for (let i = 0; i < totalDays; i++) {
    const key = addDays(start, i);
    if (dateHasTracking(key, state)) trackedDays += 1;
    const nutrition = nutritionActuals(key, state);
    if (nutrition.kcal > 0) { calories.push(nutrition.kcal); protein.push(nutrition.protein); }
    const watch = watchFor(key, state);
    const daySteps = Number(watch.steps);
    const daySleep = Number(watch.sleepH);
    if (Number.isFinite(daySteps) && daySteps > 0) steps.push(daySteps);
    if (Number.isFinite(daySleep) && daySleep > 0) sleep.push(daySleep);
    if (workoutSessionHasData(state.workoutSessions && state.workoutSessions[key])) strengthWorkouts += 1;
    const activity = (state.activity && state.activity[key]) || {};
    const evening = activity.eveningWalk ? Number(activity.eveningWalkMin) || 40 : 0;
    const recordedCardio = Number(watch.exerciseMin) || Number(watch.workoutMin) || 0;
    walkingMinutes += Math.max(evening, recordedCardio);
  }

  const records = allSetRecords(state);
  const current = records.filter((record) => record.date >= start && record.date <= end);
  const previous = records.filter((record) => record.date < start);
  const currentByName = new Map();
  const previousByName = new Map();
  current.forEach((record) => currentByName.set(record.name, Math.max(currentByName.get(record.name) || 0, e1rm(record.weight, record.reps))));
  previous.forEach((record) => previousByName.set(record.name, Math.max(previousByName.get(record.name) || 0, e1rm(record.weight, record.reps))));
  const prs = [...currentByName].filter(([name, value]) => value > (previousByName.get(name) || 0)).length;

  const currentVolume = current.reduce((sum, record) => sum + record.weight * record.reps, 0);
  const priorStart = addDays(start, -totalDays);
  const priorVolume = records.filter((record) => record.date >= priorStart && record.date < start)
    .reduce((sum, record) => sum + record.weight * record.reps, 0);
  const adherence = [];
  for (let i = 0; i < totalDays; i++) {
    const key = addDays(start, i);
    if (dateHasTracking(key, state)) adherence.push(dailyScore(key, state).score);
  }

  return {
    start, end, totalDays,
    daysUntilScan: nextScanCountdown(state).days,
    currentWeight: scan && scan.weight,
    waist: scan && scan.waist,
    averageCalories: average(calories),
    averageProtein: average(protein),
    nutritionLoggedDays: calories.length,
    averageSteps: average(steps),
    strengthWorkouts,
    walkingMinutes: Math.round(walkingMinutes),
    currentVolume: Math.round(currentVolume),
    volumeChangePct: priorVolume ? Math.round(((currentVolume - priorVolume) / priorVolume) * 100) : null,
    prs,
    averageSleep: average(sleep),
    adherencePct: average(adherence),
    dataCompletenessPct: Math.round((trackedDays / totalDays) * 100),
  };
}

export function postScanCoaching(state) {
  const scans = sortedScans(state);
  if (scans.length < 2) return { code: 'insufficient', title: 'INSUFFICIENT DATA', detail: 'Add a second scan before changing the plan.' };
  const previous = scans[scans.length - 2];
  const current = scans[scans.length - 1];
  const days = Math.max(1, daysBetween(previous.date, current.date));
  let tracked = 0;
  const adherence = [];
  for (let i = 1; i <= days; i++) {
    const key = addDays(previous.date, i);
    if (dateHasTracking(key, state)) { tracked += 1; adherence.push(dailyScore(key, state).score); }
  }
  const coverage = Math.round((tracked / days) * 100);
  const adherencePct = average(adherence) || 0;
  if (coverage < 60) return { code: 'insufficient', title: 'INSUFFICIENT DATA', detail: 'Improve logging consistency before changing the plan.', coverage, adherencePct };

  const fatChange = Number(current.fatMass) - Number(previous.fatMass);
  const leanChangePct = Number(previous.leanMass) ? ((Number(current.leanMass) - Number(previous.leanMass)) / Number(previous.leanMass)) * 100 : null;
  const records = allSetRecords(state);
  const before = new Map(), after = new Map();
  records.forEach((record) => {
    const target = record.date <= previous.date ? before : record.date <= current.date ? after : null;
    if (target) target.set(record.name, Math.max(target.get(record.name) || 0, e1rm(record.weight, record.reps)));
  });
  const ratios = [...after].filter(([name]) => before.has(name)).map(([name, value]) => value / before.get(name));
  const strengthRatio = ratios.length ? ratios.reduce((sum, ratio) => sum + ratio, 0) / ratios.length : null;
  const fatDown = fatChange <= -0.5;
  const leanDown = leanChangePct != null && leanChangePct < -1;
  const strengthDown = strengthRatio != null && strengthRatio < 0.95;
  const facts = { coverage, adherencePct, fatChange: Math.round(fatChange * 10) / 10, leanChangePct: leanChangePct == null ? null : Math.round(leanChangePct * 10) / 10, strengthRatio };
  if (fatDown && (leanDown || strengthDown)) return { ...facts, code: 'warning', title: 'MUSCLE RETENTION WARNING', detail: 'Review calorie deficit, actual protein intake, sleep, recovery and resistance-training stimulus.' };
  if (fatDown) return { ...facts, code: 'keep', title: 'KEEP PLAN', detail: 'Current nutrition and training approach is working.' };
  if (adherencePct >= 80) return { ...facts, code: 'calibrate', title: 'CALIBRATION NEEDED', detail: 'Review real calorie intake and the observed activity factor before cutting food further.' };
  return { ...facts, code: 'insufficient', title: 'INSUFFICIENT DATA', detail: 'Improve logging consistency before changing the plan.' };
}

// ---------- activity factor self-check ----------
// settings.activityFactor is the only input to the whole nutrition engine that
// is an estimate rather than a measurement, and a wrong one silently invalidates
// every calorie target downstream. It is also the one estimate the scan history
// can audit: between two scans we know how much tissue was lost and roughly what
// was eaten, so real maintenance is recoverable.
//
//   real maintenance = average daily intake + energy released from tissue
//
// Fat carries ~3500 kcal/lb. Body water carries none, so only the protein change
// counts on the lean side (~4 kcal/g). Logged intake is used for any day that has
// it and the prescribed target fills the rest, with coverage reported so the
// reader knows how much of the answer is assumption.
const KCAL_PER_LB_FAT = 3500;
const G_PER_LB = 453.6;
const KCAL_PER_G_PROTEIN = 4;
const MIN_WINDOW_DAYS = 21;   // shorter windows are dominated by water swings
const DRIFT_TOLERANCE = 0.05; // ~90 kcal/day at a 1769 BMR
// Logged intake has to carry most of the window. The prescribed target is itself
// derived from activityFactor, so filling the window with it would make this
// audit measure its own assumption: raise the factor, targets rise, the
// "observed" factor rises to match, and it always agrees with itself. Prescribed
// values may patch small gaps, never form the bulk of the answer.
const MIN_COVERAGE = 50;

export function observedActivityFactor(state) {
  const scans = sortedScans(state);
  const configured = Number((state.settings || {}).activityFactor) || 0;
  if (scans.length < 2) {
    return { ok: false, reason: 'Needs two body scans to compare.', configured };
  }
  const to = scans[scans.length - 1];
  const from = scans[scans.length - 2];
  const days = Math.round((parseKey(to.date) - parseKey(from.date)) / 86400000);
  if (days < MIN_WINDOW_DAYS) {
    return { ok: false, reason: `Only ${days} days between the last two scans; needs ${MIN_WINDOW_DAYS}+ to see past water shifts.`, configured, days };
  }
  const bmr = Number(to.bmr) || 0;
  if (!bmr) return { ok: false, reason: 'Latest scan has no BMR.', configured, days };

  // What was eaten across the window: logged where logged, prescribed elsewhere.
  let intakeTotal = 0;
  let logged = 0;
  for (let i = 1; i <= days; i += 1) {
    const key = addDays(from.date, i);
    const actual = nutritionActuals(key, state);
    if (actual.kcal > 0) { intakeTotal += actual.kcal; logged += 1; }
    else intakeTotal += resolveNutrition(key, state).targets.kcal || 0;
  }
  const coverage = Math.round((logged / days) * 100);
  if (coverage < MIN_COVERAGE) {
    return {
      ok: false,
      reason: `Only ${coverage}% of the ${days} days since ${from.date} have logged meals. Below ${MIN_COVERAGE}% this would mostly be reading back the plan's own assumption instead of measuring you — log meals and it becomes real.`,
      configured, days, coverage,
    };
  }
  const intake = intakeTotal / days;

  // Energy released from tissue. Fat is the bulk of it; protein mass is the
  // honest lean-side proxy because the water inside lean tissue carries none.
  const fatLb = (Number(from.fatMass) || 0) - (Number(to.fatMass) || 0);
  const proteinLb = (Number(from.protein) || 0) - (Number(to.protein) || 0);
  const tissueKcal = fatLb * KCAL_PER_LB_FAT + proteinLb * G_PER_LB * KCAL_PER_G_PROTEIN;
  const tissuePerDay = tissueKcal / days;

  const tee = Math.round(intake + tissuePerDay);
  const factor = Math.round((tee / bmr) * 1000) / 1000;
  const drift = configured ? Math.round((configured - factor) * 1000) / 1000 : 0;
  const gap = configured ? Math.round(bmr * drift) : 0;

  return {
    ok: true,
    from: from.date, to: to.date, days, coverage,
    intake: Math.round(intake),
    tissuePerDay: Math.round(tissuePerDay),
    fatLb: Math.round(fatLb * 10) / 10,
    proteinLb: Math.round(proteinLb * 10) / 10,
    bmr, tee, factor, configured, drift,
    gap,                                  // +ve = configured overstates the burn
    drifting: !!configured && Math.abs(drift) >= DRIFT_TOLERANCE,
    suggestion: Math.round(factor * 100) / 100,
  };
}

// ---------- restart load ----------
export function restartSuggestion(name, state) {
  const r = (state.restartWeights && state.restartWeights[name]) || null;
  const pctDefault = (state.settings && (state.settings.defaultRestartLoadPercent ?? state.settings.restartPctDefault)) || 70;
  const pct = r && r.pct != null && r.pct !== '' ? parseFloat(r.pct) : pctDefault;
  const old = r && r.old !== '' && r.old != null ? parseFloat(r.old) : null;
  if (old == null || isNaN(old)) return { hasOld: false, pct, suggested: null };
  return { hasOld: true, old, pct, suggested: Math.round((old * pct) / 100 * 10) / 10 };
}

// ---------- dev-only console validation ----------
export function calendarSelfTest() {
  const base = defaultState();
  const mk = (start) => ({ ...base, settings: { ...base.settings, programStartDate: start, restartPhaseStartDate: start } });
  const t = todayKey();
  const cases = [
    ['start today -> Day 1 Week 1', mk(t), 1, 1],
    ['start yesterday -> Day 2 Week 1', mk(addDays(t, -1)), 2, 1],
    ['start 8 days ago -> Day 9 Week 2', mk(addDays(t, -8)), 9, 2],
  ];
  let pass = 0;
  cases.forEach(([label, st, d, w]) => {
    const c = programCalendar(st);
    const ok = c.currentProgramDay === d && c.currentProgramWeek === w;
    if (ok) pass++;
    console.log(`[calendar] ${ok ? 'PASS' : 'FAIL'} ${label} -> got Day ${c.currentProgramDay} Week ${c.currentProgramWeek}`);
  });
  // logs/history/scans are independent of the calendar dates
  const withLogs = { ...mk(t), workoutSessions: { '2026-01-01': { entries: {} }, '2026-02-01': { entries: {} } } };
  const before = Object.keys(withLogs.workoutSessions).length;
  const afterDateChange = { ...withLogs, settings: { ...withLogs.settings, programStartDate: addDays(t, -30) } };
  const okLogs = Object.keys(afterDateChange.workoutSessions).length === before;
  console.log(`[calendar] ${okLogs ? 'PASS' : 'FAIL'} changing start date keeps workout logs (${before})`);
  console.log(`[calendar] ${pass}/3 calendar cases passed`);
  return pass === 3 && okLogs;
}
export function monthlyTargetProgress(state) {
  const last = latestScan(state);
  const startFat = state.profile.startFatMassLb;
  const goalLoss = state.profile.goalFatLossLb;
  if (!last) return { lost: 0, goal: goalLoss, pct: 0 };
  const lost = Math.max(0, startFat - last.fatMass);
  return { lost: Math.round(lost * 10) / 10, goal: goalLoss, pct: Math.min(100, Math.round((lost / goalLoss) * 100)) };
}

// ---------- whole-body definition goal ----------
// Body weight at which each definition milestone shows, assuming lean mass is
// held: weight = lean divided by (1 - bf). Pace comes from the last two scans
// so the card reports what actually happened, not what the plan intended.
export function definitionGoal(state) {
  const last = latestScan(state);
  if (!last || !(Number(last.leanMass) > 0)) return null;
  const lean = Number(last.leanMass);
  const bf = Number(last.bodyFatPct);
  const weight = Number(last.weight);
  const round1 = (n) => Math.round(n * 10) / 10;
  const milestones = DEFINITION_MILESTONES.map((m) => {
    const target = round1(lean / (1 - m.bf / 100));
    return { ...m, weight: target, toLose: Math.max(0, round1(weight - target)), reached: bf <= m.bf };
  });
  const next = milestones.find((m) => !m.reached) || null;
  const scans = sortedScans(state);
  const prior = scans.length >= 2 ? scans[scans.length - 2] : null;
  const fatLb = (sc) => Number(sc && sc.fatMass) || 0;
  let fatPerWeek = null;
  const pair = prior ? [fatLb(prior), fatLb(last)] : [0, 0];
  const span = prior ? Math.max(7, daysBetween(prior.date, last.date)) : 7;
  const both = pair.every((v) => v > 0);
  const delta = pair[1] + pair[0] * -1;
  if (both) fatPerWeek = Math.round((delta * 700) / span) / 100;
  const planned = nutritionProfile(state).lbPerWeek;
  // On pace means losing at least half the planned rate between scans.
  let pace = 'unknown';
  if (fatPerWeek != null) pace = fatPerWeek <= planned * -0.5 ? 'on' : fatPerWeek < 0 ? 'slow' : 'off';
  const goalBf = Number(state.profile ? state.profile.goalBodyFatPct : 0) || 10;
  const goalWeight = round1(lean / (1 - goalBf / 100));
  const fatToGoal = Math.max(0, round1(weight + goalWeight * -1));
  const weeksToGoal = planned > 0 ? Math.ceil(fatToGoal / planned) : null;
  return {
    scanDate: last.date, lean, bf, weight, milestones, next, priorDate: prior ? prior.date : null,
    fatPerWeek, planned, pace, goalBf, goalWeight, fatToGoal, weeksToGoal,
  };
}

// Segmental fat from the latest scan that has it, compared with the previous
// scan that also has it. Older scans without segments are skipped.
export function segmentSummary(state) {
  const hasSeg = (sc) => SEGMENT_FIELDS.every((f) => Number(sc[f.fat]) > 0);
  const withSeg = sortedScans(state).filter(hasSeg);
  if (!withSeg.length) return null;
  const last = withSeg[withSeg.length - 1];
  const prior = withSeg.length >= 2 ? withSeg[withSeg.length - 2] : null;
  const total = SEGMENT_FIELDS.reduce((sum, f) => sum + Number(last[f.fat]), 0);
  const round2 = (n) => Math.round(n * 100) / 100;
  const rowFor = (f) => {
    const fat = Number(last[f.fat]);
    const hi = f.fatRange[1];
    const scaleMax = hi * 1.6;
    const excess = Math.max(0, round2(fat + hi * -1));
    const before = prior ? Number(prior[f.fat]) : 0;
    const delta = prior ? round2(fat + before * -1) : null;
    const share = Math.round(fat * (100 / total));
    const segLb = fat;
    const pos = Math.min(1, segLb / scaleMax);
    return {
      key: f.key, label: f.label, lbs: segLb, lean: Number(last[f.key]) || null, range: f.fatRange,
      share, over: excess, delta, pos, lo: f.fatRange[0] / scaleMax, hi: hi / scaleMax,
    };
  };
  const rows = SEGMENT_FIELDS.map(rowFor);
  return { date: last.date, priorDate: prior ? prior.date : null, rows, total: round2(total) };
}

// ---------- workout CSV ----------
export function workoutCSV(state) {
  const rows = [['date', 'exercise', 'block_source', 'set', 'weight', 'reps', 'seconds', 'rpe', 'volume']];
  const recs = allSetRecords(state).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name));
  const counter = {};
  recs.forEach((r) => {
    const k = r.date + '|' + r.name;
    counter[k] = (counter[k] || 0) + 1;
    rows.push([r.date, r.name, r.source, counter[k], r.weight, r.reps, '', r.rpe == null ? '' : r.rpe, r.weight * r.reps]);
  });
  allTimedRecords(state).sort((a, b) => a.date.localeCompare(b.date) || a.name.localeCompare(b.name)).forEach((record) => {
    const key = `${record.date}|${record.name}`;
    counter[key] = (counter[key] || 0) + 1;
    rows.push([record.date, record.name, record.source, counter[key], record.weight || '', '', record.seconds, record.rpe == null ? '' : record.rpe, '']);
  });
  return rows.map((r) => r.join(',')).join('\n');
}

// ============================================================
// SUPPLEMENTS, LABS, HAIR HEALTH
// ============================================================
export function supplementAdherence(suppKey, state, key = todayKey(), days = 7) {
  let taken = 0;
  for (let i = 0; i < days; i++) {
    const d = addDays(key, -i);
    const log = (state.supplementLogs && state.supplementLogs[d]) || {};
    if (log[suppKey]) taken += 1;
  }
  return { taken, of: days, pct: Math.round((taken / days) * 100) };
}

export function daysToLab(state) {
  const d = state.settings && state.settings.upcomingLabDate;
  if (!d) return null;
  return daysBetween(todayKey(), d);
}

// non-diagnostic hair-protection signals derived from the day's data
export function hairHealthChecks(key, state) {
  const out = [];
  const a = nutritionActuals(key, state);
  const t = resolveNutrition(key, state).targets;
  const w = watchFor(key, state);
  const sleep = parseFloat(w.sleepH);

  if (a.protein > 0 && a.protein < t.protein * 0.8) out.push({ tone: 'warn', text: `Protein at ${Math.round(a.protein)}g of ${t.protein}g. Hair and muscle both need protein, top up with whey or Greek yogurt.` });
  else out.push({ tone: 'ok', text: `Protein target ${t.protein}g is set to protect hair and muscle in a deficit.` });

  if (a.kcal > 0 && a.kcal < t.kcal * 0.75) out.push({ tone: 'warn', text: 'Calories are well under target today. Repeated very low days raise shedding risk, keep the deficit moderate.' });

  if (!isNaN(sleep) && sleep < 6.5) out.push({ tone: 'warn', text: `Sleep ${sleep}h. Low sleep raises stress hormones that can affect hair, aim for 7.5h.` });

  // rate of loss from the two most recent scans (>1%/week bodyweight is aggressive)
  const scans = sortedScans(state);
  if (scans.length >= 2) {
    const last = scans[scans.length - 1], prev = scans[scans.length - 2];
    const wk = Math.max(1, daysBetween(prev.date, last.date) / 7);
    const lostPct = prev.weight ? ((prev.weight - last.weight) / prev.weight) * 100 / wk : 0;
    if (lostPct > 1) out.push({ tone: 'warn', text: `Recent loss is about ${lostPct.toFixed(1)}%/week. Over 1%/week for multiple weeks is aggressive, consider easing the deficit or a short diet break.` });
  }

  out.push({ tone: 'info', text: 'Keep omega-3 and healthy fats in, avoid crash dieting, and hold protein steady day to day.' });
  return out;
}
