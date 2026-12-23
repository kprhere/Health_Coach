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
