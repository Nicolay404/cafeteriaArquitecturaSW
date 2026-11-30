import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { PASSWORD, startCustomerApp } from './clientes.fixture.js';
import type { CustomerApp } from './clientes.fixture.js';
import type { PedidoResumen } from '../../packages/contracts/src/clientes.js';

// T031 — US3 por HTTP con servicios reales: perfil propio, cambio de correo con confirmación y aviso
// al anterior, cambio de contraseña que corta las demás sesiones e historial ordenado (con un doble
// del módulo Pedidos, que llega con el Spec #6).
const NEW_PASSWORD = 'otra frase bastante distinta y larga';
const orders = new Map<string, PedidoResumen[]>();

describe('T031 — US3: perfil, credenciales e historial', () => {
  let app: CustomerApp;

  beforeAll(async () => {
    app = await startCustomerApp('t031', {
      pedidos: {
        listar: (personaId) => Promise.resolve(orders.get(personaId) ?? []),
        hayEnCurso: () => Promise.resolve(false),
      },
    });
  });
  afterAll(async () => {
    await app?.stop();
  });
  beforeEach(async () => {
    app.resetClock();
    await app.clearLimits();
  });

  const personaOf = async (correo: string) =>
    (
      await app.pool.query<{ persona_id: string }>(
        'SELECT persona_id FROM identity.cuenta WHERE indice_correo = $1',
        [app.cipher.blindIndex(correo)],
      )
    ).rows[0]!.persona_id;

  test('cada cliente ve y edita solo su perfil, y nada queda en claro', async () => {
    const ana = await app.customer('Ana Cliente');
    const beto = await app.customer('Beto Cliente');
    const initial = await app.api('/api/clientes/yo', { method: 'GET', actor: ana });
    expect(initial.status).toBe(200);
    expect(initial.headers.get('cache-control')).toBe('no-store');
    expect(initial.body).toEqual({
      nombre: 'Ana Cliente',
      correo: ana.correo,
      telefono: null,
      preferencias: {},
      correoPendiente: null,
    });

    const saved = await app.api('/api/clientes/yo', {
      method: 'PATCH',
      actor: ana,
      body: { nombre: 'Ana María', telefono: '+593991234567', preferencias: { leche: 'avena' } },
    });
    expect(saved.status).toBe(200);
    expect(saved.body).toMatchObject({
      nombre: 'Ana María',
      telefono: '+593991234567',
      preferencias: { leche: 'avena' },
    });
    const other = await app.api('/api/clientes/yo', { method: 'GET', actor: beto });
    expect(other.body).toMatchObject({ nombre: 'Beto Cliente', telefono: null });

    const stored = JSON.stringify((await app.pool.query('SELECT * FROM customers.persona')).rows);
    expect(stored).not.toMatch(/Ana María|991234567|avena/);

    const cleared = await app.api('/api/clientes/yo', {
      method: 'PATCH',
      actor: ana,
      body: { telefono: null, preferencias: {} },
    });
    expect(cleared.body).toMatchObject({ nombre: 'Ana María', telefono: null, preferencias: {} });
  });

  test('rechaza identificadores ajenos, datos mal formados, falta de CSRF y anónimos', async () => {
    const ana = await app.customer();
    const patch = (body: unknown, csrf?: string) =>
      app.api('/api/clientes/yo', {
        method: 'PATCH',
        actor: ana,
        body,
        ...(csrf !== undefined ? { csrf } : {}),
      });
    expect((await patch({ id: 'otro', nombre: 'X' })).status).toBe(400);
    const phone = await patch({ telefono: '0991234567' });
    expect(phone.status).toBe(400);
    expect(JSON.stringify(phone.body['campos'])).toContain('+593');
    expect((await patch({ nombre: 'Ana' }, 'inventado')).status).toBe(403);
    expect((await app.api('/api/clientes/yo', { method: 'GET' })).status).toBe(401);
  });

  test('con el flag apagado las rutas no existen', async () => {
    const ana = await app.customer();
    await app.flag(false);
    try {
      expect((await app.api('/api/clientes/yo', { method: 'GET', actor: ana })).status).toBe(404);
    } finally {
      await app.flag(true);
    }
  });

  test('cambiar la contraseña exige reautenticar y la actual, y cierra las demás sesiones', async () => {
    const ana = await app.customer();
    const second = await app.login(ana.correo);
    const change = (body: unknown) => app.api('/api/clientes/yo/contrasena', { actor: ana, body });

    app.advance(301);
    const stale = await change({ actual: PASSWORD, nueva: NEW_PASSWORD });
    expect(stale.body['codigo']).toBe('reautenticacion_requerida');
    expect((await app.reauthenticate(ana)).status).toBe(204);

    const wrong = await change({ actual: 'no es esta contraseña', nueva: NEW_PASSWORD });
    expect(wrong.status).toBe(401);
    expect(JSON.stringify(wrong.body['campos'])).toContain('actual');
    const weak = await change({ actual: PASSWORD, nueva: 'Password1234' });
    expect(weak.status).toBe(400);
    expect(JSON.stringify(weak.body['campos'])).toContain('nueva');

    expect((await change({ actual: PASSWORD, nueva: NEW_PASSWORD })).status).toBe(204);
    expect((await app.api('/api/clientes/yo', { method: 'GET', actor: ana })).status).toBe(200);
    expect((await app.api('/api/clientes/yo', { method: 'GET', actor: second })).status).toBe(401);
    const old = await app.api('/api/auth/acceso', {
      body: { correo: ana.correo, contrasena: PASSWORD },
    });
    expect(old.status).toBe(401);
    await app.login(ana.correo, NEW_PASSWORD);
  });

  test('el correo nuevo solo se aplica al confirmarlo, avisa al anterior y vale una vez', async () => {
    const ana = await app.customer();
    const nuevo = app.email('nuevo');
    const request = await app.api('/api/clientes/yo/correo', {
      actor: ana,
      body: { correoNuevo: nuevo },
    });
    expect(request.status).toBe(202);
    expect((await app.mailsTo(ana.correo)).map((mail) => mail.Subject)).toContain(
      'Se pidió cambiar el correo de tu cuenta',
    );
    const pending = await app.api('/api/clientes/yo', { method: 'GET', actor: ana });
    expect(pending.body).toMatchObject({ correo: ana.correo, correoPendiente: nuevo });
    await app.login(ana.correo);

    const token = await app.tokenFrom(nuevo, 'Confirma tu nuevo correo');
    // El enlace de Ana no sirve en la cuenta de otra persona y no se gasta al intentarlo.
    const intruder = await app.customer();
    const stolen = await app.api('/api/clientes/yo/correo/confirmar', {
      actor: intruder,
      body: { token },
    });
    expect(stolen.status).toBe(410);

    const confirm = () =>
      app.api('/api/clientes/yo/correo/confirmar', { actor: ana, body: { token } });
    expect((await confirm()).status).toBe(204);
    expect((await confirm()).status).toBe(410);
    const after = await app.api('/api/clientes/yo', { method: 'GET', actor: ana });
    expect(after.body).toMatchObject({ correo: nuevo, correoPendiente: null });
    await app.login(nuevo);
    const old = await app.api('/api/auth/acceso', {
      body: { correo: ana.correo, contrasena: PASSWORD },
    });
    expect(old.status).toBe(401);
    const outbox = await app.pool.query<{ carga: unknown }>(
      "SELECT carga FROM customers.outbox_clientes WHERE tipo = 'cliente.correo_cambiado'",
    );
    expect(JSON.stringify(outbox.rows)).not.toContain('@');
    expect(outbox.rows.length).toBeGreaterThan(0);
  });

  test('pedir un correo ajeno responde igual y no cambia nada; el propio se explica', async () => {
    const ana = await app.customer();
    const beto = await app.customer();
    const request = (correoNuevo: string) =>
      app.api('/api/clientes/yo/correo', { actor: ana, body: { correoNuevo } });
    const taken = await request(beto.correo);
    expect(taken.status).toBe(202);
    expect((await app.mailsTo(beto.correo)).map((mail) => mail.Subject)).toContain(
      'Alguien intentó registrarse con tu correo',
    );
    const profile = await app.api('/api/clientes/yo', { method: 'GET', actor: ana });
    expect(profile.body['correoPendiente']).toBeNull();
    expect((await request(ana.correo)).status).toBe(400);
    expect((await request(app.email('tercero'))).status).toBe(202);
    expect((await request(app.email('cuarto'))).status).toBe(429);
  });

  test('si alguien registra el correo antes de confirmar, el cambio se rechaza', async () => {
    const ana = await app.customer();
    const disputed = app.email('disputado');
    await app.api('/api/clientes/yo/correo', { actor: ana, body: { correoNuevo: disputed } });
    const token = await app.tokenFrom(disputed, 'Confirma tu nuevo correo');
    await app.api('/api/auth/registro', {
      body: { nombre: 'Otra', correo: disputed, contrasena: PASSWORD, aceptaPolitica: true },
    });
    const result = await app.api('/api/clientes/yo/correo/confirmar', {
      actor: ana,
      body: { token },
    });
    expect(result.status).toBe(409);
    const profile = await app.api('/api/clientes/yo', { method: 'GET', actor: ana });
    expect(profile.body['correo']).toBe(ana.correo);
  });

  test('el historial es el propio, del más reciente al más antiguo, y puede estar vacío', async () => {
    const ana = await app.customer();
    const beto = await app.customer();
    const order = (id: string, fecha: string): PedidoResumen => ({
      id,
      fecha,
      totalCentavos: 350,
      estado: 'entregado',
    });
    orders.set(await personaOf(ana.correo), [
      order('viejo', '2026-10-01T10:00:00.000Z'),
      order('nuevo', '2026-11-20T10:00:00.000Z'),
    ]);
    const mine = await app.api('/api/clientes/yo/pedidos', { method: 'GET', actor: ana });
    expect((mine.body['pedidos'] as PedidoResumen[]).map((item) => item.id)).toEqual([
      'nuevo',
      'viejo',
    ]);
    const empty = await app.api('/api/clientes/yo/pedidos', { method: 'GET', actor: beto });
    expect(empty.body).toEqual({ pedidos: [] });
  });
});
