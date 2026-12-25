// @vitest-environment jsdom
import React from 'react';
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, test, vi } from 'vitest';

import { HealthAutoCard } from '../src/BodyRecompOS.jsx';
import { defaultState } from '../src/helpers.js';

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

function makeCtx(overrides = {}) {
  const state = defaultState();
  state.settings.syncUrl = 'https://worker.test';
  state.settings.healthAuto = true;
  if (overrides.settings) Object.assign(state.settings, overrides.settings);
  return {
    state,
    getSyncSecret: () => overrides.secret ?? 'long secret passphrase',
    setSetting: vi.fn(),
    healthCheck: overrides.healthCheck ?? { busy: false, message: '' },
    healthReady: overrides.healthReady ?? true,
    checkHealth: vi.fn(),
  };
}

describe('HealthAutoCard', () => {
  test('rejects insecure http:// sync URLs before enabling automatic imports', () => {
    const ctx = makeCtx({ settings: { syncUrl: 'http://worker.test', healthAuto: false } });
    render(<HealthAutoCard ctx={ctx} />);
    expect(screen.getByText(/plain https:\/\/ address/i)).toBeTruthy();
    expect(screen.queryByRole('button', { name: /turn on automatic/i })).toBeNull();
  });

  test('hides the unencrypted Shortcut address until explicitly opted in', async () => {
    const ctx = makeCtx({ settings: { healthAuto: true, healthShortcut: false } });
    const { rerender } = render(<HealthAutoCard ctx={ctx} />);

    expect(screen.queryByLabelText('Health address')).toBeNull();
    fireEvent.click(screen.getByRole('button', { name: /allow unencrypted shortcut uploads/i }));
    expect(ctx.setSetting).toHaveBeenCalledWith('healthShortcut', true);

    const optedInCtx = makeCtx({ settings: { healthAuto: true, healthShortcut: true } });
    rerender(<HealthAutoCard ctx={optedInCtx} />);
    await waitFor(() => {
      const input = screen.getByLabelText('Health address');
      expect(input.value).toMatch(/^https:\/\/worker\.test\/sync\/[0-9a-f]{40}-$/);
    });
  });

  test('disables Check now while waiting for Cloud sync hydration', () => {
    const ctx = makeCtx({
      healthReady: false,
      healthCheck: { busy: false, message: 'Waiting for Cloud sync before checking Apple Health…' },
    });
    render(<HealthAutoCard ctx={ctx} />);
    expect(screen.getByRole('button', { name: 'Check now' }).disabled).toBe(true);
    expect(screen.getByRole('status').textContent).toMatch(/Waiting for Cloud sync/);
  });
});
