// @vitest-environment jsdom
import { act, cleanup, render, screen } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { AVISOS, DespertarApi } from './despertar-api.tsx';

const avanzar = (ms: number) => act(() => vi.advanceTimersByTimeAsync(ms));

beforeEach(() => {
  vi.useFakeTimers();
});

afterEach(() => {
  cleanup();
  vi.useRealTimers();
  vi.unstubAllGlobals();
});

describe('DespertarApi', () => {
  it('no muestra nada si la API responde a la primera', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: true });
    vi.stubGlobal('fetch', fetcher);
    render(<DespertarApi />);
    await avanzar(20_000);
    expect(screen.getByRole('status').textContent).toBe('');
    expect(fetcher).toHaveBeenCalledTimes(1);
    expect(fetcher).toHaveBeenCalledWith('/api/health', { cache: 'no-store' });
  });

  it('avisa mientras despierta, confirma cuando responde y se retira', async () => {
    vi.stubGlobal(
      'fetch',
      vi
        .fn()
        .mockResolvedValueOnce({ ok: false })
        .mockRejectedValueOnce(new Error('sin red'))
        .mockResolvedValue({ ok: true }),
    );
    render(<DespertarApi />);
    await avanzar(0);
    expect(screen.getByRole('status').textContent).toBe(AVISOS.preparando);
    await avanzar(10_000);
    expect(screen.getByRole('status').textContent).toBe(AVISOS.listo);
    await avanzar(6000);
    expect(screen.getByRole('status').textContent).toBe('');
  });

  it('deja de insistir tras dos minutos y lo dice', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal('fetch', fetcher);
    render(<DespertarApi />);
    await avanzar(300_000);
    expect(screen.getByRole('status').textContent).toBe(AVISOS.caido);
    expect(fetcher).toHaveBeenCalledTimes(24);
  });

  it('al desmontarse no sigue consultando', async () => {
    const fetcher = vi.fn().mockResolvedValue({ ok: false });
    vi.stubGlobal('fetch', fetcher);
    render(<DespertarApi />).unmount();
    await avanzar(60_000);
    expect(fetcher).toHaveBeenCalledTimes(1);
  });
});
