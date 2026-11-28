import { expect, test } from '@playwright/test';

// T046 — smoke propio de staging: sirve EXACTAMENTE el candidato esperado y no expone capacidades
// ocultas. Solo corre cuando SMOKE_ENV=staging (con SMOKE_VERSION = SHA del candidato).
test.skip(process.env.SMOKE_ENV !== 'staging', 'solo para SMOKE_ENV=staging');

test('la web y la API sirven la versión del candidato liberado', async ({ request }) => {
  const expected = process.env.SMOKE_VERSION;
  expect(expected, 'falta SMOKE_VERSION').toMatch(/^[0-9a-f]{40}$/);
  for (const url of ['/api/health', `${process.env.SMOKE_API_ORIGIN}/health`]) {
    const response = await request.get(url);
    expect(response.status()).toBe(200);
    expect(await response.json()).toEqual({ status: 'ok', version: expected });
  }
});

test('la capacidad técnica de prueba está oculta por defecto', async ({ request }) => {
  const response = await request.get(`${process.env.SMOKE_API_ORIGIN}/platform/capacidad-prueba`);
  expect(response.status()).toBe(404);
});
