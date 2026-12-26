// @vitest-environment jsdom
import React from 'react';
import { cleanup, render, screen, within } from '@testing-library/react';
import userEvent from '@testing-library/user-event';
import { afterEach, expect, test, vi } from 'vitest';

import { defaultState, makeCell, makeSet } from '../src/helpers.js';
import { ExerciseGuide } from '../src/ExerciseGuide.jsx';
import { RoundsLogger, SingleLogger } from '../src/loggers.jsx';
import { howToFor } from '../src/howTo.js';

afterEach(cleanup);

const single = {
  id: 'b', blockType: 'single', name: 'Barbell Bench Press',
  exercises: [{ name: 'Barbell Bench Press', sets: 1, repLow: 6, repHigh: 8, rpe: 8, restSec: 120, tempo: '2-1-1' }],
};
const singleEntry = (replacedWith = '') => ({ blockType: 'single', exName: 'Barbell Bench Press', sets: [makeSet()], replacedWith });
const renderSingle = (entry) => render(<SingleLogger block={single} entry={entry} state={defaultState()} onMutate={() => {}} />);

test('the guide opens with setup and every step, then closes', async () => {
  const user = userEvent.setup();
  renderSingle(singleEntry());
  await user.click(screen.getByRole('button', { name: 'How to do Barbell Bench Press' }));
  const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });
  const guide = howToFor('Barbell Bench Press');
  within(sheet).getByText(guide.setup);
  expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(guide.steps);
  expect(within(sheet).getByRole('link').getAttribute('href')).toBe('https://movekit.com/exercises/barbell-bench-press');
  await user.click(within(sheet).getByRole('button', { name: /^Close/ }));
  expect(screen.queryByRole('dialog')).toBeNull();
});

test('a replaced exercise shows the replacement guide', async () => {
  const user = userEvent.setup();
  renderSingle(singleEntry('Hammer Strength Incline Press'));
  expect(screen.queryByRole('button', { name: 'How to do Barbell Bench Press' })).toBeNull();
  await user.click(screen.getByRole('button', { name: 'How to do Hammer Strength Incline Press' }));
  const sheet = screen.getByRole('dialog');
  within(sheet).getByText(howToFor('Hammer Strength Incline Press').setup);
  expect(within(sheet).queryByRole('link')).toBeNull(); // no exact MoveKit match, so no link
});

test('each circuit exercise has its own guide, swaps included, without touching the log', async () => {
  const user = userEvent.setup();
  const onMutate = vi.fn();
  const names = ['Plank', 'Dead Bug'];
  render(<RoundsLogger
    block={{ blockType: 'circuit', exercises: names.map((name) => ({ name, targetReps: '10', targetRpe: 7 })) }}
    entry={{ exNames: names, plannedRounds: 1, restAfterRoundSec: 60, rounds: [{ done: false, byExercise: { Plank: makeCell(), 'Dead Bug': { ...makeCell(), replacedWith: 'Reverse Crunch' } } }] }}
    state={defaultState()} onMutate={onMutate}
  />);
  screen.getByRole('button', { name: 'How to do Plank' });
  await user.click(screen.getByRole('button', { name: 'How to do Reverse Crunch' }));
  within(screen.getByRole('dialog')).getByText(howToFor('Reverse Crunch').setup);
  expect(onMutate).not.toHaveBeenCalled();
});

test('clicks inside the sheet do not reach the card around it', async () => {
  const user = userEvent.setup();
  const onCard = vi.fn();
  render(<div onClick={onCard}><ExerciseGuide name="Plank" /></div>);
  await user.click(screen.getByRole('button', { name: 'How to do Plank' }));
  onCard.mockClear();
  await user.click(screen.getByText(howToFor('Plank').setup));
  expect(onCard).not.toHaveBeenCalled();
});

test('custom machines fall back to their own cue, or show no button', async () => {
  const user = userEvent.setup();
  const state = { ...defaultState(), customExercises: { 'My Row': { p: 'Lats', cue: 'Pull low' }, 'Bare Machine': { p: 'Lats' } } };
  render(<ExerciseGuide name="My Row" state={state} />);
  await user.click(screen.getByRole('button', { name: 'How to do My Row' }));
  screen.getByText(/Pull low/);
  cleanup();
  render(<ExerciseGuide name="Bare Machine" state={state} />);
  expect(screen.queryByRole('button')).toBeNull();
});

function createMockPlayerModule(catalogEntry, { failLoad = false } = {}) {
  const instances = [];
  class MockExercisePlayer {
    constructor(canvas, options) {
      this.canvas = canvas;
      this.options = options;
      this.speed = 1;
      this.calls = [];
      instances.push(this);
    }
    async load(id, sex, opacity) {
      this.calls.push(['load', id, sex, opacity]);
      if (failLoad) throw new TypeError('offline');
      return true;
    }
    play() { this.calls.push(['play']); }
    pause() { this.calls.push(['pause']); }
    select(index) { this.calls.push(['select', index]); }
    compare(mistake, wrong = true) { this.calls.push(['compare', mistake, wrong]); }
    dispose() { this.calls.push(['dispose']); }
  }
  const loadCatalog = vi.fn(async () => {
    if (failLoad) throw new TypeError('offline');
    return new Map([[catalogEntry.id, catalogEntry]]);
  });
  return {
    instances,
    loadCatalog,
    loadPlayer: async () => ({ ExercisePlayer: MockExercisePlayer, loadCatalog }),
  };
}

const BENCH_ENTRY = {
  id: 'barbell-bench-press',
  name: 'Barbell Bench Press',
  muscles: [
    { name: 'Chest', share: 1 },
    { name: 'Front Delts', share: 0.4 },
    { name: 'Triceps', share: 0.4 },
  ],
  mistakes: [
    { id: 'flare', region: 'elbows', label: 'Elbows flare out' },
  ],
  frames: 108,
  fps: 30,
};

test('3D viewer loads with gender default, toggles body/muscles/mistakes, and disposes on close', async () => {
  const user = userEvent.setup();
  const mock = createMockPlayerModule(BENCH_ENTRY);
  render(<ExerciseGuide name="Barbell Bench Press" state={defaultState()} loadPlayer={mock.loadPlayer} />);

  await user.click(screen.getByRole('button', { name: 'How to do Barbell Bench Press' }));
  const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });

  await within(sheet).findByRole('button', { name: 'Chest' });
  const player = mock.instances[0];
  expect(player.calls).toContainEqual(['load', 'barbell-bench-press', 'male', [1, 0.4, 0.4]]);

  // Step listitem and link invariants stay intact.
  const guide = howToFor('Barbell Bench Press');
  expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(guide.steps);
  expect(within(sheet).getByRole('link').getAttribute('href')).toBe('https://movekit.com/exercises/barbell-bench-press');

  // Switch body model to Female.
  await user.click(within(sheet).getByRole('button', { name: 'Female' }));
  expect(player.calls).toContainEqual(['load', 'barbell-bench-press', 'female', [1, 0.4, 0.4]]);

  // Toggle muscle highlight on then off.
  const chestBtn = within(sheet).getByRole('button', { name: 'Chest' });
  await user.click(chestBtn);
  expect(player.calls).toContainEqual(['select', 1]);
  await user.click(chestBtn);
  expect(player.calls).toContainEqual(['select', 0]);

  // Select mistake -> compare wrong form, switch to correct form, then whole body.
  await user.click(within(sheet).getByRole('button', { name: 'Elbows flare out' }));
  expect(player.calls).toContainEqual(['compare', BENCH_ENTRY.mistakes[0], true]);

  await user.click(within(sheet).getByRole('button', { name: 'Correct form' }));
  expect(player.calls).toContainEqual(['compare', BENCH_ENTRY.mistakes[0], false]);

  await user.click(within(sheet).getByRole('button', { name: 'Whole body' }));
  expect(player.calls).toContainEqual(['compare', null, false]);

  // Close disposes the WebGL player.
  await user.click(within(sheet).getByRole('button', { name: /^Close/ }));
  expect(player.calls).toContainEqual(['dispose']);
});

test('3D viewer defaults to female model when user profile gender is Female', async () => {
  const user = userEvent.setup();
  const mock = createMockPlayerModule(BENCH_ENTRY);
  const state = { ...defaultState(), profile: { ...defaultState().profile, gender: 'Female' } };
  render(<ExerciseGuide name="Barbell Bench Press" state={state} loadPlayer={mock.loadPlayer} />);

  await user.click(screen.getByRole('button', { name: 'How to do Barbell Bench Press' }));
  const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });
  await within(sheet).findByRole('button', { name: 'Chest' });
  expect(mock.instances[0].calls).toContainEqual(['load', 'barbell-bench-press', 'female', [1, 0.4, 0.4]]);
});

test('3D viewer shows offline fallback with Try again while keeping written steps visible', async () => {
  const user = userEvent.setup();
  const mock = createMockPlayerModule(BENCH_ENTRY, { failLoad: true });
  render(<ExerciseGuide name="Barbell Bench Press" state={defaultState()} loadPlayer={mock.loadPlayer} />);

  await user.click(screen.getByRole('button', { name: 'How to do Barbell Bench Press' }));
  const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });

  await within(sheet).findByRole('button', { name: 'Try again' });
  within(sheet).getByText(howToFor('Barbell Bench Press').setup);
  expect(within(sheet).getAllByRole('listitem').map((li) => li.textContent)).toEqual(howToFor('Barbell Bench Press').steps);
});

test('hovering or focusing How to before clicking opens the guide cleanly', async () => {
  const user = userEvent.setup();
  const mock = createMockPlayerModule(BENCH_ENTRY);
  render(<ExerciseGuide name="Barbell Bench Press" state={defaultState()} loadPlayer={mock.loadPlayer} />);

  const btn = screen.getByRole('button', { name: 'How to do Barbell Bench Press' });
  await user.hover(btn);
  btn.focus();
  await user.click(btn);
  const sheet = screen.getByRole('dialog', { name: 'Barbell Bench Press' });
  await within(sheet).findByRole('button', { name: 'Chest' });
  expect(mock.instances[0].calls).toContainEqual(['load', 'barbell-bench-press', 'male', [1, 0.4, 0.4]]);
});
