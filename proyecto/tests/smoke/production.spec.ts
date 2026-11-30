import { expect, test } from '@playwright/test';

// T062 — smoke de «producción» (en local): se repite tras liberar y tras revertir. Comprueba que se
// sirve la versión esperada, que la salud no filtra configuración y que lo incompleto sigue oculto.
// Solo corre con SMOKE_ENV=production y SMOKE_VERSION = SHA que debe estar sirviéndose.
test.skip(process.env.SMOKE_ENV !== 'production', 'solo para SMOKE_ENV=production');

test('sirve la versión esperada (la nueva o la restaurada)', async ({ request }) => {
  const expected = process.env.SMOKE_VERSION;
  expect(expected, 'falta SMOKE_VERSION').toMatch(/^[0-9a-f]{40}$/);
  const response = await request.get('/api/health');
  expect(response.status()).toBe(200);
  expect(await response.json()).toEqual({ status: 'ok', version: expected });
});

test('la salud no filtra credenciales ni direcciones internas', async ({ request }) => {
  const body = await (await request.get(`${process.env.SMOKE_API_ORIGIN}/health`)).text();
  expect(body).not.toMatch(/postgres|redis|amqp|password|solo_pruebas|ensayo_local/i);
});

test('las capacidades incompletas siguen ocultas', async ({ request }) => {
  const api = process.env.SMOKE_API_ORIGIN;
  expect((await request.get(`${api}/platform/capacidad-prueba`)).status()).toBe(404);
  expect((await request.post(`${api}/api/auth/acceso`, { data: {} })).status()).toBe(404);
});
