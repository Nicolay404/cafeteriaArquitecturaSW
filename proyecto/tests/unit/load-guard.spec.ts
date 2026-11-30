import { describe, expect, it } from 'vitest';
import { assertSafeTarget } from '../load/guard.js';

// T049 — la prueba de carga nunca puede apuntar a producción ni a un destino ajeno.
describe('guardia de la carga', () => {
  it.each([
    ['local', 'http://127.0.0.1:3000'],
    ['staging', 'http://web:3000'],
    ['staging', 'http://api:3001/'],
    ['local', 'http://host.docker.internal:5100'],
    ['staging', 'https://localhost'],
  ])('permite %s contra %s', (environment, target) => {
    expect(assertSafeTarget(environment, target)).toBe(target.replace(/\/$/, ''));
  });

  it.each([['production'], ['preview'], [''], [undefined]])(
    'rechaza el entorno %s',
    (environment) => {
      expect(() => assertSafeTarget(environment, 'http://127.0.0.1:3000')).toThrow(
        /producción nunca/,
      );
    },
  );

  it.each([
    'https://cafeteria.ejemplo.test',
    'http://127.0.0.1.ejemplo.test',
    'http://web.ejemplo.test',
    'http://usuario:clave@127.0.0.1:3000',
    'http://127.0.0.1:3000/ruta',
    'http://localhost@ejemplo.test',
    'ftp://127.0.0.1',
    '',
    undefined,
  ])('rechaza el destino %s', (target) => {
    expect(() => assertSafeTarget('staging', target)).toThrow(/Carga rechazada/);
  });
});
