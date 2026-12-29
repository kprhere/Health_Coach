// @vitest-environment jsdom
import React, { useState } from 'react';
import { cleanup, fireEvent, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { addDays, allSetRecords, cellDone, defaultState, dowOf, initSession, makeCell, makeSet, plateBreakdown, prettyDate, resolveWorkout, totalFromOneSide, nextSetToFill, loadingKind, todayKey } from '../src/helpers.js';
import { NO_MOON_DATES, STORAGE_KEY } from '../src/data.js';
import BodyRecompOS, { BodyTab, MoreTab, NumericField, TrainTab } from '../src/BodyRecompOS.jsx';
import { RestTimer } from '../src/components.jsx';
import { backupAad, decryptJSON, deriveSync, encryptJSON } from '../src/sync.js';
import { SYNC_SECRET_KEY } from '../src/secretStore.js';
import { RoundsLogger, SingleLogger } from '../src/loggers.jsx';

afterEach(cleanup);

const singleBlock = {
  id: 'bench', blockType: 'single', name: 'Bench Press',
  exercises: [{ name: 'Bench Press', sets: 3, repLow: 6, repHigh: 8, rpe: 8, restSec: 120, tempo: '2-1-1' }],
};

function SingleHarness({ initialSets = [makeSet(), makeSet(), makeSet()] }) {
  const [entry, setEntry] = useState({
    blockType: 'single', name: 'Bench Press', exName: 'Bench Press',
    sets: initialSets, skipped: false, replacedWith: '',
  });
  const onMutate = (producer) => setEntry((current) => {
    const next = structuredClone(current);
    producer(next);
    return next;
  });
  return (
    <>
      <SingleLogger block={singleBlock} entry={entry} plan={{}} state={defaultState()} onMutate={onMutate} />
      <output data-testid="entry-state">{JSON.stringify(entry)}</output>
    </>
  );
}

const readEntry = () => JSON.parse(screen.getByTestId('entry-state').textContent);

test('Train workout blocks start folded and open when selected', async () => {
  const user = userEvent.setup();
  const date = '2026-08-17';
  const state = defaultState();
  const plan = resolveWorkout(date, state);
  const session = { ...initSession(plan), date };
  const ctx = {
    state,
    selDate: date,
    getSession: () => session,
    mutateEntry: () => {},
    patchSession: () => {},
    setRestart: () => {},
    setSatMode: () => {},
    toggleActivity: () => {},
    swapWorkoutDates: () => {},
    clearWorkoutSwap: () => {},
    setSetting: () => {},
    setExerciseNote: () => {},
  };

  render(<TrainTab ctx={ctx} />);

  const firstBlock = plan.blocks[0];
  const header = screen.getByRole('button', { name: new RegExp(firstBlock.name, 'i') });
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(`block-body-${firstBlock.id}`)).toBeNull();

  await user.click(header);
  expect(header.getAttribute('aria-expanded')).toBe('true');
  expect(document.getElementById(`block-body-${firstBlock.id}`)).not.toBeNull();

  await user.click(header);
  expect(header.getAttribute('aria-expanded')).toBe('false');
  expect(document.getElementById(`block-body-${firstBlock.id}`)).toBeNull();
});

test('plate calculator returns the plates needed on each side', () => {
  expect(plateBreakdown(225, 45)).toEqual({
    perSide: 90, plates: [{ plate: 45, count: 2 }], remainder: 0, exact: true, reason: null,
  });
  expect(plateBreakdown(47, 45).exact).toBe(false);
});

test('plate calculator loads the target in the fewest plates, not the biggest', () => {
  // 60 a side. Largest-first gives 45 + 10 + 5; two plates beat three.
  expect(plateBreakdown(165, 45).plates).toEqual([{ plate: 35, count: 1 }, { plate: 25, count: 1 }]);
  expect(plateBreakdown(165, 45).exact).toBe(true);
  // The cases largest-first already got right must not regress.
  expect(plateBreakdown(185, 45).plates).toEqual([{ plate: 45, count: 1 }, { plate: 25, count: 1 }]);
  expect(plateBreakdown(315, 45).plates).toEqual([{ plate: 45, count: 3 }]);
});

test('plate calculator never reports a weight it cannot load as exact', () => {
  const odd = plateBreakdown(46, 45);
  expect(odd.exact).toBe(false);
  expect(odd.remainder).toBe(0.5);
  expect(odd.plates).toEqual([]);
  // Bar-only is a real, exactly loadable answer: no plates.
  expect(plateBreakdown(45, 45)).toMatchObject({ perSide: 0, plates: [], exact: true, reason: null });
});

test('one side of plates doubles and adds the bar', () => {
  expect(totalFromOneSide(70, 45).total).toBe(185);
  expect(totalFromOneSide(90, 45).total).toBe(225);
  expect(totalFromOneSide(47.5, 45).total).toBe(140);
  // Plate-loaded machine: plates only.
  expect(totalFromOneSide(90, 0).total).toBe(180);
  expect(totalFromOneSide('', 45).reason).toBe('empty');
  expect(totalFromOneSide('x', 45).reason).toBe('invalid');
});

test('the loaded weight goes to the first empty working set, never a warm-up', () => {
  expect(nextSetToFill([{ weight: '', isWarmup: true }, { weight: '135' }, { weight: '' }])).toBe(2);
  expect(nextSetToFill([{ weight: '135' }])).toBe(-1);
});

test('plate loader shows on barbells, Smith and plate-loaded machines only', () => {
  expect(loadingKind('Back Squat', 'Barbell')).toBe('barbell');
  expect(loadingKind('Smith Machine Split Squat', 'Machine')).toBe('smith');
  expect(loadingKind('Hammer Strength High Row', 'Hammer Strength')).toBe('machine');
  expect(loadingKind('Arsenal Standing Lateral Raise', 'Arsenal')).toBe('machine');
  expect(loadingKind('Lat Pulldown', 'Cable')).toBe(null);
});

test('plate calculator says why a bad entry has no answer', () => {
  expect(plateBreakdown('', 45).reason).toBe('empty');
  expect(plateBreakdown('abc', 45).reason).toBe('invalid');
  expect(plateBreakdown(20, 45).reason).toBe('below-bar');
  // A blank bar field must not be read as a 0 lb bar — that silently turned
  // 225 lb into 112.5 a side and reported it as exact.
  const blankBar = plateBreakdown(225, '');
  expect(blankBar.reason).toBe('no-bar');
  expect(blankBar.exact).toBe(false);
  expect(blankBar.plates).toEqual([]);
});

test('timed work completes with seconds and does not require fake reps', () => {
  expect(cellDone({ ...makeCell(), seconds: '45' })).toBe(true);
  expect(cellDone(makeCell())).toBe(false);
});

test('restart load controls render only when the feature flag supplies the updater', () => {
  const state = defaultState();
  const entry = { blockType: 'single', name: 'Bench Press', exName: 'Bench Press', sets: [makeSet()], skipped: false, replacedWith: '' };
  const view = render(<SingleLogger block={singleBlock} entry={entry} state={state} onMutate={() => {}} />);
  expect(screen.queryByText('Restart load')).toBeNull();

  view.rerender(<SingleLogger block={singleBlock} entry={entry} state={state} onMutate={() => {}} setRestart={() => {}} />);
  expect(screen.getByText('Restart load')).toBeTruthy();
});

describe('single-set workout controls', () => {
  test('the real Copy last button fills the next planned row and keeps copies independent', async () => {
    const user = userEvent.setup();
    render(<SingleHarness />);

    await user.type(screen.getByLabelText('Set 1 weight'), '185');
    await user.type(screen.getByLabelText('Set 1 reps'), '8');
    await user.type(screen.getByLabelText('Set 1 RPE'), '8');
    await user.click(screen.getByRole('button', { name: /copy last/i }));

    expect(screen.getAllByPlaceholderText('lb')).toHaveLength(3);
    expect(screen.getByLabelText('Set 2 weight').value).toBe('185');
    expect(screen.getByLabelText('Set 2 reps').value).toBe('8');
    expect(screen.getByLabelText('Set 2 RPE').value).toBe('8');
    expect(screen.getByLabelText('Set 3 weight').value).toBe('');

    await user.clear(screen.getByLabelText('Set 2 reps'));
    await user.type(screen.getByLabelText('Set 2 reps'), '7');
    expect(screen.getByLabelText('Set 1 reps').value).toBe('8');
    expect(readEntry().sets[0].reps).toBe('8');
  });

  test('Add Set adds one blank row and Delete set removes only the selected row', async () => {
    const user = userEvent.setup();
    render(<SingleHarness initialSets={[
      { ...makeSet(), weight: '100', reps: '10' },
      { ...makeSet(), weight: '110', reps: '9' },
    ]} />);

    await user.click(screen.getByRole('button', { name: /^set$/i }));
    expect(readEntry().sets).toHaveLength(3);
    expect(readEntry().sets[2].weight).toBe('');

    await user.click(screen.getByRole('button', { name: 'Set 2 details' }));
    await user.click(screen.getByRole('button', { name: /delete set/i }));
    expect(readEntry().sets).toHaveLength(2);
    expect(readEntry().sets.map((set) => set.weight)).toEqual(['100', '']);
  });

  test('Warm-up and set details persist on the correct rows', async () => {
    const user = userEvent.setup();
    render(<SingleHarness initialSets={[{ ...makeSet(), weight: '185', reps: '8' }]} />);

    await user.click(screen.getByRole('button', { name: /warm-up/i }));
    expect(readEntry().sets[0].isWarmup).toBe(true);
    expect(readEntry().sets[1].weight).toBe('185');

    await user.click(screen.getByRole('button', { name: 'Set 2 details' }));
    await user.type(screen.getByLabelText('Rest used (s)'), '105');
    await user.selectOptions(screen.getByLabelText('Form'), 'Clean');
    await user.type(screen.getByLabelText('Tempo done'), '3-1-1');
    await user.click(within(screen.getByText('Pain (0 none, 5 stop)').parentElement).getByRole('button', { name: '2' }));
    await user.type(screen.getByLabelText('Notes'), 'Strong set');

    expect(readEntry().sets[1]).toMatchObject({ restSec: '105', form: 'Clean', tempo: '3-1-1', pain: 2, notes: 'Strong set' });
    expect(readEntry().sets[0].notes).toBe('');
  });

  test('replace and skip preserve all entered set values', async () => {
    const user = userEvent.setup();
    render(<SingleHarness initialSets={[{ ...makeSet(), weight: '185', reps: '8', rpe: '8' }]} />);

    await user.click(screen.getByRole('button', { name: 'Replacement exercise' }));
    await user.type(screen.getByLabelText('Search replacement exercise'), 'dumbbell bench');
    await user.click(screen.getByRole('option', { name: /Dumbbell Bench Press/ }));
    await user.click(screen.getByRole('button', { name: /^skip$/i }));
    expect(readEntry()).toMatchObject({ replacedWith: 'Dumbbell Bench Press', skipped: true });
    expect(readEntry().sets[0]).toMatchObject({ weight: '185', reps: '8', rpe: '8' });
    await user.click(screen.getByRole('button', { name: /un-skip/i }));
    expect(readEntry().skipped).toBe(false);
  });

  test('machine taken: one tap swaps in the top backup and keeps the sets', async () => {
    const user = userEvent.setup();
    render(<SingleHarness initialSets={[{ ...makeSet(), weight: '185', reps: '8' }]} />);
    const quick = screen.getByRole('button', { name: /Machine taken: use/ });
    const name = quick.getAttribute('aria-label').replace('Machine taken: use ', '');
    await user.click(quick);
    expect(readEntry().replacedWith).toBe(name);
    expect(readEntry().sets[0]).toMatchObject({ weight: '185', reps: '8' });
    expect(screen.queryByRole('button', { name: /Machine taken: use/ })).toBeNull();
  });

  test('replace with: best swaps show before typing, search narrows them, and the swap can be undone', async () => {
    const user = userEvent.setup();
    render(<SingleHarness initialSets={[{ ...makeSet(), weight: '185', reps: '8' }]} />);

    await user.click(screen.getByRole('button', { name: 'Replacement exercise' }));
    const before = screen.getAllByRole('option').map((o) => o.textContent);
    expect(before.length).toBeGreaterThan(0);
    expect(before.some((t) => t.startsWith('Dumbbell Bench Press'))).toBe(true);

    await user.type(screen.getByLabelText('Search replacement exercise'), 'hammer chest');
    const found = screen.getAllByRole('option').map((o) => o.textContent);
    expect(found[0]).toMatch(/^Hammer Strength Bench Press/);

    await user.clear(screen.getByLabelText('Search replacement exercise'));
    await user.type(screen.getByLabelText('Search replacement exercise'), 'zzzz');
    expect(screen.getByText(/No match/)).toBeTruthy();

    // Enter picks the top match.
    await user.clear(screen.getByLabelText('Search replacement exercise'));
    await user.type(screen.getByLabelText('Search replacement exercise'), 'incline dumbbell{Enter}');
    expect(readEntry().replacedWith).toBe('Incline Dumbbell Press');
    expect(screen.getByRole('button', { name: 'Replacement exercise' }).textContent).toContain('Replaced with Incline Dumbbell Press');
    expect(readEntry().sets[0]).toMatchObject({ weight: '185', reps: '8' });

    await user.click(screen.getByRole('button', { name: /use planned exercise/i }));
    expect(readEntry().replacedWith).toBe('');
  });
});

function RoundsHarness() {
  const names = ['Cable Row', 'Lat Pulldown'];
  const blankRound = () => ({ done: false, byExercise: Object.fromEntries(names.map((name) => [name, makeCell()])) });
  const [entry, setEntry] = useState({
    blockType: 'superset', exNames: names, plannedRounds: 2, restAfterRoundSec: 60,
    rounds: [blankRound(), blankRound()], completed: false,
  });
  const block = {
    blockType: 'superset', exercises: names.map((name) => ({ name, targetReps: '8-10', targetRpe: 8 })),
  };
  const onMutate = (producer) => setEntry((current) => {
    const next = structuredClone(current);
    producer(next);
    return next;
  });
  return <><RoundsLogger block={block} entry={entry} state={defaultState()} onMutate={onMutate} /><output data-testid="round-state">{JSON.stringify(entry)}</output></>;
}

function TimedHarness() {
  const timedBlock = {
    id: 'plank', blockType: 'single', name: 'Plank',
    exercises: [{ name: 'Plank', sets: 1, repLow: 30, repHigh: 45, rpe: 7, restSec: 60, tempo: 'hold' }],
  };
  const [entry, setEntry] = useState({ blockType: 'single', name: 'Plank', exName: 'Plank', sets: [makeSet()], skipped: false, replacedWith: '' });
  const onMutate = (producer) => setEntry((current) => { const next = structuredClone(current); producer(next); return next; });
  return <><SingleLogger block={timedBlock} entry={entry} state={defaultState()} onMutate={onMutate} /><output data-testid="timed-state">{JSON.stringify(entry)}</output></>;
}

test('Plank logger stores a timed hold as seconds instead of fake reps', async () => {
  const user = userEvent.setup();
  render(<TimedHarness />);
  await user.type(screen.getByLabelText('Set 1 seconds'), '45');
  const entry = JSON.parse(screen.getByTestId('timed-state').textContent);
  expect(entry.sets[0].seconds).toBe('45');
  expect(entry.sets[0].reps).toBe('');
});

test('superset round copy, completion, and undo keep values with the correct exercise', async () => {
  const user = userEvent.setup();
  render(<RoundsHarness />);
  const weights = screen.getAllByPlaceholderText('lb');
  await user.type(weights[0], '100');
  await user.type(weights[1], '120');
  await user.click(screen.getByRole('button', { name: /copy prev/i }));

  let state = JSON.parse(screen.getByTestId('round-state').textContent);
  expect(state.rounds[1].byExercise['Cable Row'].weight).toBe('100');
  expect(state.rounds[1].byExercise['Lat Pulldown'].weight).toBe('120');

  const completeButtons = screen.getAllByRole('button', { name: /complete$/i });
  await user.click(completeButtons[1]);
  state = JSON.parse(screen.getByTestId('round-state').textContent);
  expect(state.rounds[1].done).toBe(true);
  await user.click(screen.getAllByRole('button', { name: /done$/i })[0]);
  state = JSON.parse(screen.getByTestId('round-state').textContent);
  expect(state.rounds[1].done).toBe(false);
  expect(state.rounds[1].byExercise['Cable Row'].weight).toBe('100');
});

const barbellBlock = {
  id: 'squat', blockType: 'single', name: 'Barbell Back Squat',
  exercises: [{ name: 'Barbell Back Squat', sets: 3, repLow: 5, repHigh: 5, rpe: 8, restSec: 180, tempo: '2-1-1' }],
};

function BarbellHarness() {
  const [entry, setEntry] = useState({
    blockType: 'single', name: 'Barbell Back Squat', exName: 'Barbell Back Squat',
    sets: [makeSet(), makeSet(), makeSet()], skipped: false, replacedWith: '',
  });
  const onMutate = (producer) => setEntry((current) => {
    const next = structuredClone(current);
    producer(next);
    return next;
  });
  return <SingleLogger block={barbellBlock} entry={entry} plan={{}} state={defaultState()} onMutate={onMutate} />;
}

test('the plate loader reverse tab seeds the working weight and explains a blank bar', async () => {
  const user = userEvent.setup();
  const view = render(<BarbellHarness />);

  // Warm-up on row one, working weight on row two. The logger mounts before
  // either exists, so the seed has to happen when the panel is opened.
  await user.type(screen.getByLabelText('Set 1 weight'), '135');
  await user.type(screen.getByLabelText('Set 2 weight'), '225');
  await user.click(screen.getByRole('button', { name: /plate loader/i }));
  await user.click(screen.getByRole('tab', { name: /total → plates/i }));

  expect(screen.getByLabelText('Plate calculator target').value).toBe('225');
  expect(view.container.querySelector('.plate-result').textContent).toContain('2 × 45');

  // A blank bar field is a missing answer, not a 0 lb bar, and must not be
  // reported as an exact load.
  await user.clear(screen.getByLabelText('Bar weight for target'));
  expect(view.container.querySelector('.plate-result')).toBeNull();
  expect(view.container.querySelector('.plate-panel .hint').textContent).toContain('not a 0 lb bar');
  await user.type(screen.getByLabelText('Bar weight for target'), '45');
});

test('tapping one side of plates fills the next empty set with the full total', async () => {
  const user = userEvent.setup();
  render(<BarbellHarness />);
  await user.type(screen.getByLabelText('Set 1 weight'), '135');
  await user.click(screen.getByRole('button', { name: /plate loader/i }));

  // One side: 45 + 25 = 70. Total = 70 x 2 + 45 bar = 185.
  await user.click(screen.getByRole('button', { name: 'Add 45 lb plate' }));
  await user.click(screen.getByRole('button', { name: 'Add 25 lb plate' }));
  expect(screen.getByText('185 lb')).toBeTruthy();
  await user.click(screen.getByRole('button', { name: /use for set 2/i }));
  expect(screen.getByLabelText('Set 2 weight').value).toBe('185');

  // Typing one side works too, and fills the next empty set.
  await user.type(screen.getByLabelText('One side weight'), '90');
  await user.click(screen.getByRole('button', { name: /use for set 3/i }));
  expect(screen.getByLabelText('Set 3 weight').value).toBe('225');
});


test('bench history card lists barless sessions, applies the bar, then offers undo in More', async () => {
  const { BenchHistoryFix } = await import('../src/BodyRecompOS.jsx');
  const { applyBenchBarFix: apply } = await import('../src/helpers.js');
  const base = defaultState();
  base.workoutSessions = { '2026-11-16': { entries: { b: { exName: 'Hammer Strength Bench Press', sets: [{ weight: '90', reps: '8' }] } } } };
  let state = base;
  const ctx = { get state() { return state; }, mutate: (fn) => { const d = JSON.parse(JSON.stringify(state)); fn(d); state = d; }, setSetting: () => {} };
  const view = render(<BenchHistoryFix ctx={ctx} />);
  expect(screen.getByText(/90→135×8/)).toBeTruthy();
  fireEvent.click(screen.getByText('Add bar to 1 session'));
  expect(state.workoutSessions['2026-11-16'].entries.b.sets[0].weight).toBe('135');
  view.unmount();
  render(<BenchHistoryFix ctx={ctx} always />);
  expect(screen.getByText('Undo bench fix')).toBeTruthy();
  expect(apply(JSON.parse(JSON.stringify(state)))).toBe(0);
});

test('finish exercise marks blank sets missed, and logging a missed set clears it', async () => {
  const user = userEvent.setup();
  render(<BarbellHarness />);
  await user.type(screen.getByLabelText('Set 1 weight'), '225');
  await user.type(screen.getByLabelText('Set 1 reps'), '5');
  await user.click(screen.getByText('Finish exercise'));
  expect(screen.getAllByText('MISS').length).toBe(2);
  expect(screen.getByText(/2 missed sets/)).toBeTruthy();
  await user.type(screen.getByLabelText('Set 3 reps'), '4');
  expect(screen.getAllByText('MISS').length).toBe(1);
  await user.click(screen.getByText('Finished · reopen'));
  expect(screen.queryAllByText('MISS').length).toBe(0);
  await user.click(screen.getByLabelText('Set 2 details'));
  await user.click(screen.getByText('Mark set missed'));
  expect(screen.getAllByText('MISS').length).toBe(1);
});

test('Add exercise defaults to right after the last finished block and lands there', async () => {
  const user = userEvent.setup();
  const date = '2026-08-17';
  const state = defaultState();
  const plan = resolveWorkout(date, state);
  let session = { ...initSession(plan), date };
  const [first, second] = plan.blocks;
  session.entries[first.id].skipped = true; // first block finished (skipped counts)
  const ctx = {
    state, selDate: date, getSession: () => session, mutateEntry: () => {},
    patchSession: (_d, fn) => { const next = structuredClone(session); fn(next); session = next; },
    setRestart: () => {}, setSatMode: () => {}, toggleActivity: () => {}, swapWorkoutDates: () => {},
    clearWorkoutSwap: () => {}, setSetting: () => {}, setExerciseNote: () => {},
  };
  const view = render(<TrainTab ctx={ctx} />);
  await user.click(screen.getByRole('button', { name: /^Add exercise$/ }));
  const select = screen.getByRole('combobox');
  expect(select.value).toBe(first.id);
  expect(select.selectedOptions[0].textContent).toContain('(after last finished)');
  await user.type(screen.getByLabelText('Find an exercise'), 'Side Plank');
  await user.click(document.querySelector('.lib-item'));
  const added = Object.entries(session.entries).find(([id]) => !plan.blocks.some((b) => b.id === id));
  expect(added[1].afterBlockId).toBe(first.id);
  view.rerender(<TrainTab ctx={{ ...ctx }} />);
  const heads = [...document.querySelectorAll('.block-card')].map((el) => el.textContent);
  const iFirst = heads.findIndex((t) => t.includes(first.name));
  const iAdded = heads.findIndex((t) => t.includes('Side Plank'));
  const iSecond = heads.findIndex((t) => t.includes(second.name));
  expect(iFirst).toBeLessThan(iAdded);
  expect(iAdded).toBeLessThan(iSecond);
});

test('skipped and missed round cells recover via inline button, typing, or swap', async () => {
  const user = userEvent.setup();
  const names = ['Dual Low Pulley Curl', 'Overhead Tricep Extension'];
  const block = {
    blockType: 'finisher',
    exercises: names.map((name) => ({ name, targetReps: '12-15', targetRpe: 9 })),
  };
  function SkipRoundsHarness() {
    const [entry, setEntry] = useState({
      blockType: 'finisher',
      exNames: names,
      plannedRounds: 1,
      restAfterRoundSec: 45,
      rounds: [
        {
          done: false,
          byExercise: {
            'Dual Low Pulley Curl': { ...makeCell(), weight: '22.5', reps: '12', done: true },
            'Overhead Tricep Extension': { ...makeCell(), weight: '50', reps: '12', skipped: true, skipReason: 'elbow' },
          },
        },
        {
          done: false,
          byExercise: {
            'Dual Low Pulley Curl': { ...makeCell(), missed: true, autoMissed: true },
            'Overhead Tricep Extension': makeCell(),
          },
        },
      ],
      completed: false,
    });
    const onMutate = (fn) => setEntry((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    return (
      <>
        <RoundsLogger block={block} entry={entry} state={defaultState()} onMutate={onMutate} />
        <output data-testid="skip-round-state">{JSON.stringify(entry)}</output>
      </>
    );
  }

  render(<SkipRoundsHarness />);
  const read = () => JSON.parse(screen.getByTestId('skip-round-state').textContent);

  // Skipped cell displays SKIPPED badge and inline Un-skip button.
  expect(screen.getByText('SKIPPED')).toBeTruthy();
  expect(screen.getByText('Skipped · excluded from history')).toBeTruthy();
  // Missed cell shows MISS badge and inline Undo missed button (no fake green check).
  expect(screen.getByText('MISS')).toBeTruthy();
  expect(screen.getByText('Undo missed')).toBeTruthy();

  // Inline Un-skip clears skipped and now counts in allSetRecords.
  await user.click(screen.getByRole('button', { name: 'Un-skip' }));
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].skipped).toBe(false);
  expect(allSetRecords({ workoutSessions: { '2026-12-28': { entries: { f: read() } } } }).length).toBe(2);

  // Re-skip via details, then typing reps clears skipped + skipReason.
  await user.click(screen.getAllByLabelText('Overhead Tricep Extension details')[0]);
  await user.click(screen.getByRole('button', { name: 'Skip exercise' }));
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].skipped).toBe(true);
  await user.type(screen.getByLabelText('Round 1 Overhead Tricep Extension reps'), '1');
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].skipped).toBe(false);
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].skipReason).toBe('');

  // Re-skip then swap clears skipped.
  await user.click(screen.getByRole('button', { name: 'Skip exercise' }));
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].skipped).toBe(true);
  await user.click(screen.getByRole('button', { name: /Machine taken: use/ }));
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].skipped).toBe(false);
  expect(read().rounds[0].byExercise['Overhead Tricep Extension'].replacedWith).not.toBe('');

  // Inline Undo missed clears missed & autoMissed.
  await user.click(screen.getByRole('button', { name: 'Undo missed' }));
  expect(read().rounds[1].byExercise['Dual Low Pulley Curl'].missed).toBeUndefined();
  expect(read().rounds[1].byExercise['Dual Low Pulley Curl'].autoMissed).toBeUndefined();
});

test('Copy prev preserves swap, skips skipped source cells, + Round inherits swap, Delete round stops at 1', async () => {
  const user = userEvent.setup();
  const names = ['Dual Low Pulley Curl', 'Rope Pushdown'];
  const block = {
    blockType: 'superset',
    exercises: names.map((name) => ({ name, targetReps: '12-15', targetRpe: 9 })),
  };
  function CopyDeleteHarness() {
    const [entry, setEntry] = useState({
      blockType: 'superset',
      exNames: names,
      plannedRounds: 2,
      restAfterRoundSec: 60,
      rounds: [
        {
          done: false,
          byExercise: {
            'Dual Low Pulley Curl': { ...makeCell(), weight: '25', reps: '12', replacedWith: 'Cable Curl' },
            'Rope Pushdown': { ...makeCell(), weight: '50', reps: '12', skipped: true },
          },
        },
        {
          done: false,
          byExercise: {
            'Dual Low Pulley Curl': { ...makeCell(), skipped: true, missed: true },
            'Rope Pushdown': { ...makeCell(), weight: '40', reps: '15' },
          },
        },
      ],
      completed: false,
    });
    const onMutate = (fn) => setEntry((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    return (
      <>
        <RoundsLogger block={block} entry={entry} state={defaultState()} onMutate={onMutate} />
        <output data-testid="copy-delete-state">{JSON.stringify(entry)}</output>
      </>
    );
  }

  render(<CopyDeleteHarness />);
  const read = () => JSON.parse(screen.getByTestId('copy-delete-state').textContent);

  await user.click(screen.getByRole('button', { name: /copy prev/i }));
  let st = read();
  // Active swapped source copies weight/reps/replacedWith and clears destination skipped/missed.
  expect(st.rounds[1].byExercise['Dual Low Pulley Curl']).toMatchObject({
    weight: '25', reps: '12', replacedWith: 'Cable Curl', skipped: false,
  });
  expect(st.rounds[1].byExercise['Dual Low Pulley Curl'].missed).toBeUndefined();
  // Skipped source cell is NOT copied over Round 2's active entry.
  expect(st.rounds[1].byExercise['Rope Pushdown']).toMatchObject({ weight: '40', reps: '15' });

  // + Round inherits replacedWith from last round.
  await user.click(screen.getByRole('button', { name: /^Round$/ }));
  st = read();
  expect(st.rounds).toHaveLength(3);
  expect(st.rounds[2].byExercise['Dual Low Pulley Curl'].replacedWith).toBe('Cable Curl');

  // Delete rounds down to 1, after which no delete button remains.
  await user.click(screen.getByRole('button', { name: 'Delete round 3' }));
  expect(read().rounds).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: 'Delete round 2' }));
  expect(read().rounds).toHaveLength(1);
  expect(screen.queryByRole('button', { name: /Delete round/ })).toBeNull();
});

test('Copy prev ignores missed source cells and skipping a missed cell does not resurrect MISS on un-skip', async () => {
  const user = userEvent.setup();
  const names = ['Dual Low Pulley Curl', 'Rope Pushdown'];
  const block = {
    blockType: 'superset',
    exercises: names.map((name) => ({ name, targetReps: '12-15', targetRpe: 9 })),
  };
  function MissedEdgeHarness() {
    const [entry, setEntry] = useState({
      blockType: 'superset',
      exNames: names,
      plannedRounds: 2,
      restAfterRoundSec: 60,
      rounds: [
        {
          done: false,
          byExercise: {
            'Dual Low Pulley Curl': { ...makeCell(), weight: '', reps: '', missed: true, autoMissed: true },
            'Rope Pushdown': { ...makeCell(), weight: '50', reps: '12', missed: true },
          },
        },
        {
          done: false,
          byExercise: {
            'Dual Low Pulley Curl': { ...makeCell(), weight: '25', reps: '10' },
            'Rope Pushdown': { ...makeCell(), weight: '45', reps: '12' },
          },
        },
      ],
      completed: false,
    });
    const onMutate = (fn) => setEntry((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    return (
      <>
        <RoundsLogger block={block} entry={entry} state={defaultState()} onMutate={onMutate} />
        <output data-testid="missed-edge-state">{JSON.stringify(entry)}</output>
      </>
    );
  }

  render(<MissedEdgeHarness />);
  const read = () => JSON.parse(screen.getByTestId('missed-edge-state').textContent);

  await user.click(screen.getByRole('button', { name: /copy prev/i }));
  expect(read().rounds[1].byExercise['Dual Low Pulley Curl']).toMatchObject({ weight: '25', reps: '10' });
  expect(read().rounds[1].byExercise['Rope Pushdown']).toMatchObject({ weight: '45', reps: '12' });

  // Skip the missed Round 1 curl via details, then Un-skip inline: MISS must stay cleared.
  await user.click(screen.getAllByLabelText('Dual Low Pulley Curl details')[0]);
  await user.click(screen.getByRole('button', { name: 'Skip exercise' }));
  expect(read().rounds[0].byExercise['Dual Low Pulley Curl'].skipped).toBe(true);
  expect(read().rounds[0].byExercise['Dual Low Pulley Curl'].missed).toBeUndefined();
  await user.click(screen.getAllByRole('button', { name: 'Un-skip' })[0]);
  expect(read().rounds[0].byExercise['Dual Low Pulley Curl'].skipped).toBe(false);
  expect(read().rounds[0].byExercise['Dual Low Pulley Curl'].missed).toBeUndefined();
});

test('SingleLogger preserves previous reps on + Set and + Warm-up and shifts openIdx', async () => {
  const user = userEvent.setup();
  render(<SingleHarness initialSets={[{ ...makeSet(), weight: '135', reps: '8' }]} />);
  await user.click(screen.getByLabelText('Set 1 details'));
  await user.type(screen.getByLabelText('Notes'), 'Set one note');
  await user.click(screen.getByRole('button', { name: /^Set$/ }));
  expect(screen.getByLabelText('Set 1 reps').value).toBe('8');
  expect(readEntry().sets).toHaveLength(2);
  await user.click(screen.getByRole('button', { name: /^Warm-up$/ }));
  // Prepending a warm-up shifts the original set to index 1 (Set 2) while keeping its note drawer open.
  expect(readEntry().sets).toHaveLength(3);
  expect(screen.getByLabelText('Set 2 reps').value).toBe('8');
  expect(screen.getByLabelText('Notes').value).toBe('Set one note');
});

test('BodyRecompOS keeps newly typed reps and added set when an auto-push resolves mid-edit', async () => {
  const origFetch = globalThis.fetch;
  const origScrollTo = window.scrollTo;
  window.scrollTo = () => {};
  localStorage.clear();

  const pass = 'gym-sync-race-test-passphrase';
  const syncUrl = 'https://worker.test';
  const today = todayKey();
  const seed = defaultState();
  seed.settings.syncUrl = syncUrl;
  seed.settings.syncAuto = true;
  seed.settings.healthAuto = false;
  seed.profile.gender = 'male';
  let plan = resolveWorkout(today, seed);
  if (!plan.blocks.some((b) => b.blockType === 'single')) {
    seed.program.days[dowOf(today)] = structuredClone(seed.program.days[1]);
    plan = resolveWorkout(today, seed);
  }
  const singlePlanBlock = plan.blocks.find((b) => b.blockType === 'single');
  expect(singlePlanBlock).toBeTruthy();

  const sync = await deriveSync(pass);
  let cloudRecord = {
    updatedAt: 1000,
    cipher: await encryptJSON(sync.key, seed, backupAad(sync.syncId)),
  };
  let putCalls = 0;
  let releaseFirstPut;
  const firstPutStarted = new Promise((resolve) => {
    globalThis.fetch = async (url, opts = {}) => {
      const u = String(url);
      if (u.includes('/sync/')) {
        if ((opts.method || 'GET').toUpperCase() === 'PUT') {
          putCalls += 1;
          const body = JSON.parse(opts.body);
          if (putCalls === 1) {
            resolve();
            await new Promise((res) => { releaseFirstPut = res; });
          }
          cloudRecord = { updatedAt: body.updatedAt, cipher: body.cipher };
          return new Response(JSON.stringify({ ok: true, updatedAt: body.updatedAt }), {
            status: 200,
            headers: { 'content-type': 'application/json' },
          });
        }
        return new Response(JSON.stringify(cloudRecord), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      return new Response('not mocked', { status: 404 });
    };
  });

  localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
  localStorage.setItem(SYNC_SECRET_KEY, pass);

  const user = userEvent.setup();
  try {
    render(<BodyRecompOS />);
    await user.click(screen.getAllByRole('button', { name: /Train/i })[0]);
    const blockHeader = await screen.findByText(singlePlanBlock.name);
    await user.click(blockHeader);

    const set1Weight = await screen.findByLabelText('Set 1 weight');
    const initCount = screen.getAllByPlaceholderText('reps').length;
    await user.type(set1Weight, '135');

    // Wait for the debounced auto-push PUT (2.5s) to start and hang on releaseFirstPut.
    await firstPutStarted;
    expect(putCalls).toBe(1);

    // While PUT #1 is still in flight, type reps='10' and click '+ Set'.
    await user.type(screen.getByLabelText('Set 1 reps'), '10');
    await user.click(screen.getByRole('button', { name: /^Set$/ }));
    expect(screen.getByLabelText('Set 1 reps').value).toBe('10');
    expect(screen.getAllByPlaceholderText('reps').length).toBe(initCount + 1);

    // Resolve the stale PUT #1 and give React a moment to process any state updates.
    releaseFirstPut();
    await new Promise((r) => setTimeout(r, 100));

    // Reps and new set must survive intact!
    expect(screen.getByLabelText('Set 1 reps').value).toBe('10');
    expect(screen.getAllByPlaceholderText('reps').length).toBe(initCount + 1);

    // Wait for the queued follow-up auto-push PUT #2 to persist the latest edits to cloud.
    for (let i = 0; i < 40 && putCalls < 2; i++) {
      await new Promise((r) => setTimeout(r, 100));
    }
    expect(putCalls).toBeGreaterThanOrEqual(2);
    const saved = await decryptJSON(sync.key, cloudRecord.cipher, backupAad(sync.syncId));
    const entry = saved.workoutSessions[today].entries[singlePlanBlock.id];
    expect(entry.sets[0].weight).toBe('135');
    expect(entry.sets[0].reps).toBe('10');
    expect(entry.sets.length).toBe(initCount + 1);
  } finally {
    releaseFirstPut?.();
    globalThis.fetch = origFetch;
    window.scrollTo = origScrollTo;
    localStorage.clear();
  }
}, 15000);

test('SingleLogger clears skipped flag when typing weight/reps or picking a replacement', async () => {
  const user = userEvent.setup();
  const block = {
    id: 'bench', blockType: 'single', name: 'Barbell Bench Press',
    exercises: [{ name: 'Barbell Bench Press', sets: 1, repLow: 6, repHigh: 8, rpe: 8, restSec: 120, tempo: '2-1-1' }],
  };
  function SingleSkipHarness() {
    const [entry, setEntry] = useState({
      blockType: 'single', name: 'Barbell Bench Press', exName: 'Barbell Bench Press',
      sets: [makeSet()], skipped: true, skipReason: 'taken', replacedWith: '',
    });
    const onMutate = (fn) => setEntry((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    return (
      <>
        <SingleLogger block={block} entry={entry} state={defaultState()} onMutate={onMutate} />
        <output data-testid="single-skip-state">{JSON.stringify(entry)}</output>
      </>
    );
  }
  render(<SingleSkipHarness />);
  const read = () => JSON.parse(screen.getByTestId('single-skip-state').textContent);

  await user.type(screen.getByLabelText('Set 1 weight'), '185');
  expect(read().skipped).toBe(false);
  expect(read().skipReason).toBe('');

  await user.click(screen.getByRole('button', { name: /^skip$/i }));
  expect(read().skipped).toBe(true);
  await user.click(screen.getByRole('button', { name: /Machine taken: use/ }));
  expect(read().skipped).toBe(false);
  expect(read().replacedWith).not.toBe('');
});

test('RestTimer tracks wall-clock elapsed time across background/sleep', () => {
  vi.useFakeTimers();
  const base = new Date('2026-12-29T15:00:00Z').getTime();
  vi.setSystemTime(base);
  try {
    render(<RestTimer seconds={90} label="Rest" />);
    fireEvent.click(screen.getByRole('button', { name: /Rest 90s/i }));
    expect(screen.getByText('1:30')).toBeTruthy();

    // Simulate iPhone locking for 65 seconds without interval callbacks firing.
    vi.setSystemTime(base + 65000);
    fireEvent(document, new Event('visibilitychange'));
    expect(screen.getByText('0:25')).toBeTruthy();

    // Advance past end of rest period and resume.
    vi.setSystemTime(base + 95000);
    fireEvent(window, new Event('focus'));
    expect(screen.getByText('Go')).toBeTruthy();
  } finally {
    vi.useRealTimers();
  }
});

test('SingleLogger shows inline Un-skip bar and clears skipped/missed on Plate loader, Restart Use, and Copy last', async () => {
  const user = userEvent.setup();
  const barBlock = {
    id: 'bench', blockType: 'single', name: 'Barbell Bench Press',
    exercises: [{ name: 'Barbell Bench Press', sets: 2, repLow: 6, repHigh: 8, rpe: 8, restSec: 120, tempo: '2-1-1' }],
  };
  function RecoveryHarness({ initialEntry, restart }) {
    const [entry, setEntry] = useState(initialEntry);
    const onMutate = (fn) => setEntry((cur) => {
      const next = structuredClone(cur);
      fn(next);
      return next;
    });
    const st = defaultState();
    st.restartWeights['Barbell Bench Press'] = { old: '200', pct: '70' };
    return (
      <>
        <SingleLogger block={barBlock} entry={entry} state={st} onMutate={onMutate} setRestart={restart ? () => {} : null} />
        <output data-testid="rec-state">{JSON.stringify(entry)}</output>
      </>
    );
  }
  const read = () => JSON.parse(screen.getByTestId('rec-state').textContent);

  // Inline Un-skip bar renders once (no duplicate Un-skip button).
  const view = render(<RecoveryHarness initialEntry={{
    blockType: 'single', name: 'Barbell Bench Press', exName: 'Barbell Bench Press',
    sets: [{ ...makeSet(), missed: true, autoMissed: true }, makeSet()],
    skipped: true, skipReason: 'busy', replacedWith: '',
  }} restart />);
  expect(screen.getByText('Skipped · excluded from history')).toBeTruthy();
  expect(screen.getAllByRole('button', { name: 'Un-skip' })).toHaveLength(1);

  // Restart Use clears skipped and picks the non-missed set (or clears missed if all missed).
  await user.click(screen.getByRole('button', { name: 'Use' }));
  expect(read().skipped).toBe(false);
  expect(read().skipReason).toBe('');
  expect(read().sets[1].weight).toBe('140');
  view.unmount();

  // Restart Use on a single missed set clears missed too.
  const viewMissed = render(<RecoveryHarness initialEntry={{
    blockType: 'single', name: 'Barbell Bench Press', exName: 'Barbell Bench Press',
    sets: [{ ...makeSet(), missed: true, autoMissed: true }],
    skipped: true, skipReason: 'busy', replacedWith: '',
  }} restart />);
  await user.click(screen.getByRole('button', { name: 'Use' }));
  expect(read().skipped).toBe(false);
  expect(read().sets[0].weight).toBe('140');
  expect(read().sets[0].missed).toBeUndefined();
  viewMissed.unmount();

  // Plate loader Use clears skipped.
  const viewPlate = render(<RecoveryHarness initialEntry={{
    blockType: 'single', name: 'Barbell Bench Press', exName: 'Barbell Bench Press',
    sets: [makeSet()], skipped: true, skipReason: 'busy', replacedWith: '',
  }} />);
  await user.click(screen.getByRole('button', { name: /plate loader/i }));
  await user.click(screen.getByRole('button', { name: 'Add 45 lb plate' }));
  await user.click(screen.getByRole('button', { name: /use for set 1/i }));
  expect(read().skipped).toBe(false);
  expect(read().sets[0].weight).toBe('135');
  viewPlate.unmount();

  // Copy last clears skipped when copying a populated set.
  render(<RecoveryHarness initialEntry={{
    blockType: 'single', name: 'Barbell Bench Press', exName: 'Barbell Bench Press',
    sets: [{ ...makeSet(), weight: '135', reps: '8' }, makeSet()],
    skipped: true, skipReason: 'busy', replacedWith: '',
  }} />);
  await user.click(screen.getByRole('button', { name: /copy last/i }));
  expect(read().skipped).toBe(false);
  expect(read().sets[1].weight).toBe('135');
});

test('NumericField in MoreTab preserves trailing decimal while typing and normalizes blank on blur', async () => {
  const user = userEvent.setup();
  const committed = [];
  function NumHarness() {
    const [factor, setFactor] = useState(1.37);
    const [scanDays, setScanDays] = useState(14);
    return (
      <>
        <NumericField label="Activity factor" value={factor} fallback={1.37} onCommit={(v) => { committed.push(['factor', v]); setFactor(v); }} />
        <NumericField label="Scan every (days)" value={scanDays} integer min={1} fallback={30} onCommit={(v) => { committed.push(['scanDays', v]); setScanDays(v); }} />
      </>
    );
  }
  render(<NumHarness />);
  const factorInput = screen.getByLabelText('Activity factor');
  await user.clear(factorInput);
  await user.type(factorInput, '1.');
  expect(factorInput.value).toBe('1.');
  await user.type(factorInput, '45');
  expect(factorInput.value).toBe('1.45');
  expect(committed.at(-1)).toEqual(['factor', 1.45]);

  const scanInput = screen.getByLabelText('Scan every (days)');
  await user.clear(scanInput);
  expect(scanInput.value).toBe('');
  await user.type(scanInput, '21');
  expect(scanInput.value).toBe('21');
  expect(committed.at(-1)).toEqual(['scanDays', 21]);

  await user.clear(scanInput);
  fireEvent.blur(scanInput);
  expect(scanInput.value).toBe('30');
  expect(committed.at(-1)).toEqual(['scanDays', 30]);
});

test('BodyTab scan editor disables Save when date is blank and converts invalid decimal to 0', async () => {
  const user = userEvent.setup();
  const saved = [];
  const ctx = {
    state: defaultState(),
    today: '2026-12-29',
    addScan: (scan) => saved.push(scan),
    updateScan: () => {},
    deleteScan: () => {},
    setWatch: () => {},
  };
  render(<BodyTab ctx={ctx} />);
  await user.click(screen.getByRole('button', { name: /^Scan$/ }));
  const saveBtn = screen.getByRole('button', { name: /Save scan/i });
  const dateInput = document.querySelector('input[type="date"]');
  fireEvent.change(dateInput, { target: { value: '' } });
  expect(saveBtn.disabled).toBe(true);
  expect(screen.getByRole('alert').textContent).toMatch(/valid scan date/i);

  fireEvent.change(dateInput, { target: { value: '2026-12-29' } });
  expect(saveBtn.disabled).toBe(false);
  const weightLabel = screen.getByText(/^Weight \(lb\)$/);
  const weightInput = weightLabel.parentElement.querySelector('input');
  await user.type(weightInput, '.');
  await user.click(saveBtn);
  expect(saved).toHaveLength(1);
  expect(saved[0].weight).toBe(0);
  expect(Number.isNaN(saved[0].weight)).toBe(false);
});

test('BodyRecompOS advances Train and Fuel across midnight and lets View 1 PM plan update Fuel', async () => {
  vi.useFakeTimers({ shouldAdvanceTime: true });
  const origScrollTo = window.scrollTo;
  window.scrollTo = () => {};
  localStorage.clear();

  const noMoon = NO_MOON_DATES.find((d) => d >= '2026-12-20') || '2027-01-07';
  const dayBefore = addDays(noMoon, -1);
  const seed = defaultState();
  seed.settings.syncAuto = false;
  seed.settings.healthAuto = false;
  localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
  vi.setSystemTime(new Date(`${dayBefore}T23:59:00`));

  const user = userEvent.setup({ advanceTimers: vi.advanceTimersByTime });
  try {
    render(<BodyRecompOS />);
    // Dismiss no-moon modal later or use it right after switching to Fuel.
    const closeBtn = screen.queryByRole('button', { name: /Close No-moon fast coming up/i });
    if (closeBtn) await user.click(closeBtn);

    await user.click(screen.getAllByRole('button', { name: /Train/i })[0]);
    expect(screen.getByText(prettyDate(dayBefore))).toBeTruthy();

    // Cross midnight and wake the PWA.
    vi.setSystemTime(new Date(`${noMoon}T00:02:00`));
    fireEvent(document, new Event('visibilitychange'));
    expect(await screen.findByText(prettyDate(noMoon))).toBeTruthy();

    // Navigate to Fuel on a different day, then verify clicking View 1 PM plan updates Fuel.
    await user.click(screen.getAllByRole('button', { name: /Fuel/i })[0]);
    await user.click(screen.getByRole('button', { name: 'Previous day' }));
    expect(screen.getByText(prettyDate(dayBefore))).toBeTruthy();

    const viewPlanBtn = await screen.findByRole('button', { name: 'View 1 PM plan' });
    await user.click(viewPlanBtn);
    expect(await screen.findByText(prettyDate(noMoon))).toBeTruthy();
  } finally {
    vi.useRealTimers();
    window.scrollTo = origScrollTo;
    localStorage.clear();
  }
});

test('BodyRecompOS skips redundant PUT on identical v2 cloud state and tolerates localStorage QuotaExceededError', async () => {
  const origFetch = globalThis.fetch;
  const origSetItem = Storage.prototype.setItem;
  const origScrollTo = window.scrollTo;
  window.scrollTo = () => {};
  localStorage.clear();

  const pass = 'idle-sync-no-echo-passphrase';
  const syncUrl = 'https://worker.test';
  const seed = defaultState();
  seed.settings.syncUrl = syncUrl;
  seed.settings.syncAuto = true;
  seed.settings.healthAuto = false;
  const sync = await deriveSync(pass);
  const remoteState = structuredClone(seed);
  remoteState.settings.syncUrl = 'https://other-device.worker.test';
  remoteState.settings.syncAuto = false;
  remoteState.lastHealthSync = { at: 123, date: '2026-12-28', count: 1, fields: ['steps'] };
  const cloudRecord = {
    updatedAt: 5000,
    cipher: await encryptJSON(sync.key, remoteState, backupAad(sync.syncId)),
  };

  let putCalls = 0;
  let getCalls = 0;
  globalThis.fetch = async (url, opts = {}) => {
    const u = String(url);
    if (u.includes('/sync/')) {
      if ((opts.method || 'GET').toUpperCase() === 'PUT') {
        putCalls += 1;
        return new Response(JSON.stringify({ ok: true, updatedAt: 6000 }), {
          status: 200,
          headers: { 'content-type': 'application/json' },
        });
      }
      getCalls += 1;
      return new Response(JSON.stringify(cloudRecord), {
        status: 200,
        headers: { 'content-type': 'application/json' },
      });
    }
    return new Response('not mocked', { status: 404 });
  };

  localStorage.setItem(STORAGE_KEY, JSON.stringify(seed));
  localStorage.setItem(SYNC_SECRET_KEY, pass);

  // Throw QuotaExceededError when rememberCloudWrite persists recomp-sync-updated.
  Storage.prototype.setItem = function setItemPatched(key, val) {
    if (key === 'recomp-sync-updated') {
      const err = new Error('QuotaExceededError');
      err.name = 'QuotaExceededError';
      throw err;
    }
    return origSetItem.call(this, key, val);
  };

  try {
    render(<BodyRecompOS />);
    await new Promise((r) => setTimeout(r, 3200));
    expect(getCalls).toBeGreaterThanOrEqual(1);
    expect(putCalls).toBe(0);
    // Sync must remain Ready/Synced instead of flipping to Failed.
    expect(screen.queryByText('Failed')).toBeNull();
  } finally {
    Storage.prototype.setItem = origSetItem;
    globalThis.fetch = origFetch;
    window.scrollTo = origScrollTo;
    localStorage.clear();
  }
}, 10000);
