import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { generateSync } from 'otplib';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import { PersonasRepository } from '../../apps/api/src/modules/clientes/index.js';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/index.js';
import { seedAdmin } from '../../scripts/identity/seed-admin.js';
import { PASSWORD, startCustomerApp } from './clientes.fixture.js';
import type { Actor, CustomerApp } from './clientes.fixture.js';

// T027 (Spec #5): Promociones registrado en la app real, con el guard de Identidad (admin con
// segundo factor), Postgres, Redis y el flag `promociones-habilitado` (apagado por defecto).
describe('T027 — Promociones registrado en la API', () => {
  let app: CustomerApp;
  let admin: Actor;

  beforeAll(async () => {
    app = await startCustomerApp('t027promociones');
    const cipher = app.cipher;
    const correo = app.email('admin');
    await seedAdmin(
      {
        db: new PgDatabase(app.pool),
        personas: new PersonasRepository(new PgDatabase(app.pool), cipher),
        cipher,
        policy: new PasswordPolicy(),
      },
      { nombre: 'Admin Promociones', correo, contrasena: PASSWORD },
    );
    admin = await app.login(correo);
    const inicio = await app.api('/api/auth/mfa/activar/iniciar', { actor: admin });
    const codigo = generateSync({ secret: inicio.body['secreto'] as string });
    const confirmado = await app.api('/api/auth/mfa/activar/confirmar', {
      actor: admin,
      body: { codigo },
    });
    expect(confirmado.status).toBe(200);
  });
  afterAll(async () => {
    await app?.stop();
  });
  beforeEach(async () => {
    await app.clearLimits();
    await app.flag(true, 'promociones-habilitado');
  });

  test('con el flag apagado (por defecto) las rutas no existen', async () => {
    await app.flag(false, 'promociones-habilitado');
    const lista = await app.api('/api/admin/promociones', { method: 'GET', actor: admin });
    expect(lista.status).toBe(404);
  });

  test('sin sesión responde 401 y un cliente recibe 403', async () => {
    expect((await app.api('/api/admin/promociones', { method: 'GET' })).status).toBe(401);
    const ana = await app.customer('Ana Cliente');
    const lista = await app.api('/api/admin/promociones', { method: 'GET', actor: ana });
    expect(lista.status).toBe(403);
  });

  test('el administrador crea una promoción y la ve en la lista', async () => {
    const creada = await app.api('/api/admin/promociones', {
      actor: admin,
      body: {
        nombre: 'Navidad',
        valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
        alcance: { productoIds: [], categoriaIds: ['calientes'], menuIds: [] },
        inicio: '2026-12-20T00:00',
        fin: '2026-12-26T00:00',
      },
    });
    expect(creada.status).toBe(201);
    expect(creada.body).toMatchObject({ nombre: 'Navidad', estado: 'activa' });

    const lista = await app.api('/api/admin/promociones', { method: 'GET', actor: admin });
    expect(lista.status).toBe(200);
    expect(lista.body).toEqual([expect.objectContaining({ id: creada.body['id'] })]);

    const invalida = await app.api('/api/admin/promociones', {
      actor: admin,
      body: { nombre: 'Sin valor' },
    });
    expect(invalida.status).toBe(400);
    expect(invalida.body['codigo']).toBe('datos_invalidos');
  });
});
