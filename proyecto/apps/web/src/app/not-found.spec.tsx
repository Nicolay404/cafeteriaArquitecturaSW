// @vitest-environment jsdom
import { cleanup, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import NoEncontrada from './not-found.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const responder = (body: unknown, status = 200) =>
  vi.stubGlobal(
    'fetch',
    vi.fn(async () => new Response(JSON.stringify(body), { status })),
  );

describe('página no encontrada', () => {
  it('explica el problema en español y ofrece salida', () => {
    responder({}, 401);
    render(<NoEncontrada />);
    expect(screen.getByRole('heading', { level: 1, name: 'Esta taza está vacía' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir al inicio' }).getAttribute('href')).toBe('/');
  });
});
