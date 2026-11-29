import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { PASSWORD, startCustomerApp } from './clientes.fixture.js';
import type { Actor, CustomerApp } from './clientes.fixture.js';
import { exportacion } from '../../packages/contracts/src/clientes.js';

// T036 — US4 por HTTP con servicios reales: inventario, consentimientos con fecha, copia completa en
// menos de un minuto y eliminación con reautenticación. El módulo Pedidos (Spec #6) se sustituye por
// un doble; la anonimización de los pedidos en sí no se puede evaluar hasta que exista.
const withOrderInProgress = new Set<string>();

describe('T036 — US4: derechos sobre mis datos', () => {
  let app: CustomerApp;

  beforeAll(async () => {
    app = await startCustomerApp('t036', {
      pedidos: {
        listar: () =>
          Promise.resolve([
            {
              id: 'p1',
              fecha: '2026-11-01T10:00:00.000Z',
              totalCentavos: 500,
              estado: 'entregado' as const,
            },
          ]),
        hayEnCurso: (personaId) => Promise.resolve(withOrderInProgress.has(personaId)),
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

  const accountOf = async (correo: string) =>
    (
      await app.pool.query<{ id: string; persona_id: string }>(
        'SELECT id, persona_id FROM identity.cuenta WHERE indice_correo = $1',
        [app.cipher.blindIndex(correo)],
      )
    ).rows[0];
  const requestsOf = async (personaId: string) =>
    (
      await app.pool.query<{ tipo: string; estado: string }>(
        'SELECT tipo, estado FROM customers.solicitud_derechos WHERE persona_ref = $1 ORDER BY solicitada_en',
        [personaId],
      )
    ).rows;
  const remove = (actor: Actor, confirmacion = 'ELIMINAR') =>
    app.api('/api/clientes/yo', { method: 'DELETE', actor, body: { confirmacion } });
  const consent = (actor: Actor, finalidad: string, estado: string) =>
    app.api(`/api/clientes/yo/consentimientos/${finalidad}`, {
      method: 'PUT',
      actor,
      body: { estado },
    });

  test('el inventario dice qué se guarda, para qué y cuánto tiempo', async () => {
    const ana = await app.customer();
    const result = await app.api('/api/clientes/yo/datos', { method: 'GET', actor: ana });
    expect(result.status).toBe(200);
    const items = result.body['datos'] as Record<string, string>[];
    expect(items.map((item) => item['dato'])).toEqual(
      expect.arrayContaining(['Nombre', 'Correo', 'Teléfono (opcional)', 'Consentimientos']),
    );
    for (const item of items)
      expect(item).toEqual({
        dato: expect.any(String),
        finalidad: expect.any(String),
        base: expect.any(String),
        retencion: expect.any(String),
      });
  });

  test('cada cambio de consentimiento queda con fecha; repetirlo no añade nada', async () => {
    const ana = await app.customer();
    const read = async () =>
      (await app.api('/api/clientes/yo/consentimientos', { method: 'GET', actor: ana })).body as {
        consentimientos: { finalidad: string; estado: string; opcional: boolean }[];
        historial: { finalidad: string; estado: string; cambiadoEn: string }[];
      };
    const initial = await read();
    expect(initial.consentimientos.map((item) => [item.finalidad, item.estado])).toEqual([
      ['politica_privacidad', 'otorgado'],
      ['marketing', 'retirado'],
      ['personalizacion', 'retirado'],
    ]);

    expect((await consent(ana, 'marketing', 'otorgado')).status).toBe(200);
    expect((await consent(ana, 'marketing', 'otorgado')).status).toBe(200);
    expect((await consent(ana, 'marketing', 'retirado')).status).toBe(200);
    const after = await read();
    const marketing = after.historial.filter((item) => item.finalidad === 'marketing');
    expect(marketing.map((item) => item.estado)).toEqual(['otorgado', 'retirado']);
    expect(Date.parse(marketing[1]!.cambiadoEn)).toBeGreaterThan(
      Date.parse(marketing[0]!.cambiadoEn),
    );
    expect((await consent(ana, 'politica_privacidad', 'retirado')).status).toBe(404);
    expect((await consent(ana, 'inventada', 'otorgado')).status).toBe(404);
    expect((await consent(ana, 'marketing', 'quizas')).status).toBe(400);
  });

  test('la copia exige reautenticar, llega en menos de un minuto y trae todo lo propio', async () => {
    const ana = await app.customer('Ana Exporta');
    await app.api('/api/clientes/yo', {
      method: 'PATCH',
      actor: ana,
      body: { telefono: '+593987654321' },
    });
    await consent(ana, 'personalizacion', 'otorgado');
    const download = () => app.api('/api/clientes/yo/exportacion', { method: 'GET', actor: ana });
    app.advance(301);
    expect((await download()).body['codigo']).toBe('reautenticacion_requerida');
    await app.reauthenticate(ana);

    const started = Date.now();
    const result = await download();
    expect(Date.now() - started).toBeLessThan(60_000);
    expect(result.status).toBe(200);
    expect(result.headers.get('content-disposition')).toContain('attachment');
    const data = exportacion.parse(result.body);
    expect(data.perfil).toMatchObject({
      nombre: 'Ana Exporta',
      correo: ana.correo,
      telefono: '+593987654321',
    });
    expect(data.consentimientos.map((item) => item.finalidad)).toEqual([
      'politica_privacidad',
      'personalizacion',
    ]);
    expect(data.pedidos).toHaveLength(1);
    expect(data.solicitudes.map((item) => item.tipo)).toContain('portabilidad');
    expect(data.cuenta.eventosDeSeguridad.map((item) => item.tipo)).toContain('acceso_ok');
    expect(result.text).not.toMatch(/argon2|hash|secreto|csrf/i);
    expect(result.text).not.toContain(PASSWORD);
  });

  test('eliminar exige reautenticar y confirmar; después no queda PII ni acceso', async () => {
    const ana = await app.customer('Nombre Que Debe Desaparecer');
    await app.api('/api/clientes/yo', {
      method: 'PATCH',
      actor: ana,
      body: { telefono: '+593911111111', preferencias: { leche: 'soya' } },
    });
    const second = await app.login(ana.correo);
    const account = (await accountOf(ana.correo))!;

    app.advance(301);
    expect((await remove(ana)).body['codigo']).toBe('reautenticacion_requerida');
    await app.reauthenticate(ana);
    expect((await remove(ana, 'sí')).status).toBe(400);
    const result = await remove(ana);
    expect(result.status).toBe(202);
    expect(result.body).toEqual({ estado: 'completada' });
    expect(result.headers.get('set-cookie')).toContain('Max-Age=0');

    for (const actor of [ana, second])
      expect((await app.api('/api/clientes/yo', { method: 'GET', actor })).status).toBe(401);
    const login = await app.api('/api/auth/acceso', {
      body: { correo: ana.correo, contrasena: PASSWORD },
    });
    expect(login.status).toBe(401);
    // Búsqueda por el correo eliminado: nada.
    expect(await accountOf(ana.correo)).toBeUndefined();

    const person = (
      await app.pool.query<Record<string, string | Date | null>>(
        'SELECT * FROM customers.persona WHERE id = $1',
        [account.persona_id],
      )
    ).rows[0]!;
    expect(person['eliminada_en']).not.toBeNull();
    expect(person['telefono_cifrado']).toBeNull();
    expect(person['preferencias_cifradas']).toBeNull();
    expect(app.cipher.decrypt(person['nombre_cifrado'] as string, 'persona.nombre')).toBe(
      'Cuenta eliminada',
    );
    expect(app.cipher.decrypt(person['correo_cifrado'] as string, 'persona.correo')).toBe(
      'eliminada',
    );
    for (const [table, column, id] of [
      ['customers.consentimiento', 'persona_id', account.persona_id],
      ['identity.token_un_uso', 'cuenta_id', account.id],
      ['identity.segundo_factor', 'cuenta_id', account.id],
      ['identity.codigo_recuperacion', 'cuenta_id', account.id],
    ])
      expect(
        (await app.pool.query(`SELECT 1 FROM ${table} WHERE ${column} = $1`, [id])).rowCount,
      ).toBe(0);
    expect(await requestsOf(account.persona_id)).toEqual([
      { tipo: 'eliminacion', estado: 'completada' },
    ]);
    const outbox = await app.pool.query<{ carga: { personaId: string } }>(
      "SELECT carga FROM customers.outbox_clientes WHERE tipo = 'cliente.eliminado'",
    );
    expect(outbox.rows.map((row) => row.carga)).toContainEqual({ personaId: account.persona_id });
    expect((await app.mailsTo(ana.correo)).map((mail) => mail.Subject)).toContain(
      'Eliminamos tu cuenta',
    );

    // La dirección queda libre para registrarse de nuevo.
    await app.api('/api/auth/registro', {
      body: { nombre: 'Otra vez', correo: ana.correo, contrasena: PASSWORD, aceptaPolitica: true },
    });
    expect(await accountOf(ana.correo)).toBeDefined();
  });

  test('con un pedido en curso la eliminación espera y se completa al terminar', async () => {
    const ana = await app.customer();
    const account = (await accountOf(ana.correo))!;
    withOrderInProgress.add(account.persona_id);

    for (let attempt = 0; attempt < 2; attempt++) {
      const result = await remove(ana);
      expect(result.status).toBe(202);
      expect(result.body).toEqual({ estado: 'pendiente_de_pedidos' });
    }
    expect(await requestsOf(account.persona_id)).toEqual([
      { tipo: 'eliminacion', estado: 'pendiente_de_pedidos' },
    ]);
    expect((await app.api('/api/clientes/yo', { method: 'GET', actor: ana })).status).toBe(200);
    expect(
      (await app.mailsTo(ana.correo)).filter(
        (mail) => mail.Subject === 'Eliminaremos tu cuenta al terminar tu pedido',
      ),
    ).toHaveLength(1);
    expect(await app.rights.completePending(account.persona_id)).toBe(false);

    withOrderInProgress.delete(account.persona_id);
    expect(await app.rights.completePending(account.persona_id)).toBe(true);
    expect(await app.rights.completePending(account.persona_id)).toBe(false);
    expect(await accountOf(ana.correo)).toBeUndefined();
    expect(await requestsOf(account.persona_id)).toEqual([
      { tipo: 'eliminacion', estado: 'completada' },
    ]);
    expect((await app.api('/api/clientes/yo', { method: 'GET', actor: ana })).status).toBe(401);
  });

  test('nadie sin sesión ni sin CSRF puede cambiar o borrar datos', async () => {
    const ana = await app.customer();
    expect((await app.api('/api/clientes/yo/datos', { method: 'GET' })).status).toBe(401);
    const forged = await app.api('/api/clientes/yo', {
      method: 'DELETE',
      actor: ana,
      csrf: 'inventado',
      body: { confirmacion: 'ELIMINAR' },
    });
    expect(forged.status).toBe(403);
    expect((await app.api('/api/clientes/yo', { method: 'GET', actor: ana })).status).toBe(200);
  });
});
