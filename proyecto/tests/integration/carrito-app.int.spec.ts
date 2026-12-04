import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { startCustomerApp } from './clientes.fixture.js';
import type { CustomerApp } from './clientes.fixture.js';

// T011 (Spec #4): el Carrito registrado en la app real, con el guard de sesión y rol de
// Identidad, Postgres, Redis y el flag `carrito-habilitado` (apagado por defecto).
describe('T011 — Carrito registrado en la API', () => {
  let app: CustomerApp;

  beforeAll(async () => {
    app = await startCustomerApp('t011carrito');
  });
  afterAll(async () => {
    await app?.stop();
  });
  beforeEach(async () => {
    await app.clearLimits();
    await app.flag(true, 'carrito-habilitado');
  });

  test('con el flag apagado (por defecto) las rutas no existen', async () => {
    await app.flag(false, 'carrito-habilitado');
    const ana = await app.customer('Ana Carrito');
    expect((await app.api('/api/carrito', { method: 'GET', actor: ana })).status).toBe(404);
  });

  test('sin sesión responde 401 y con un rol que no es cliente, 403', async () => {
    expect((await app.api('/api/carrito', { method: 'GET' })).status).toBe(401);

    const bea = await app.customer('Bea Personal');
    await app.pool.query(`UPDATE identity.cuenta SET rol = 'personal' WHERE indice_correo = $1`, [
      app.cipher.blindIndex(bea.correo),
    ]);
    const personal = await app.login(bea.correo);
    expect((await app.api('/api/carrito', { method: 'GET', actor: personal })).status).toBe(403);
  });

  test('cada cliente usa su propio carrito y los productos se validan contra Catálogo', async () => {
    const ana = await app.customer('Ana Cliente');
    const vista = await app.api('/api/carrito', { method: 'GET', actor: ana });
    expect(vista.status).toBe(200);
    expect(vista.body).toMatchObject({ lineas: [] });

    const agregar = await app.api('/api/carrito/lineas', {
      actor: ana,
      body: { productoId: randomUUID(), cantidad: 1 },
    });
    expect(agregar.status).toBe(422);
    expect(agregar.body['codigo']).toBe('producto_no_disponible');

    const sinCsrf = await app.api('/api/carrito', { method: 'DELETE', actor: ana, csrf: '' });
    expect(sinCsrf.status).toBe(403);
  });
});
