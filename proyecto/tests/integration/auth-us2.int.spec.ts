import { afterAll, beforeAll, beforeEach, describe, expect, test } from '@jest/globals';
import { spawnSync } from 'node:child_process';
import { readFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { parseEnv } from 'node:util';
import { generateSync } from 'otplib';
import { createClient } from 'redis';
import { GenericContainer, Wait } from 'testcontainers';
import type { StartedTestContainer } from 'testcontainers';
import type { Pool } from 'pg';
import { freshMigratedDatabase } from './database.fixture.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { createApp } from '../../apps/api/src/composition/app.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import { PersonasRepository, PiiCipher } from '../../apps/api/src/modules/clientes/index.js';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/index.js';
import { runSeedAdmin, seedAdmin } from '../../scripts/identity/seed-admin.js';
import { setFlag } from '../../scripts/flags-set.js';

// T026 — US2 por HTTP con Postgres, Redis y Mailpit reales: el administrador crea personal, todos
// configuran el segundo factor (TOTP y códigos de recuperación), los roles se comprueban en el
// servidor, desactivar corta las sesiones al instante y restablecer el factor exige reautenticar.
const example = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));
const prefix = 'cafeteria:test';
const ADMIN_PASSWORD = 'una frase larga para entrar al sistema';
const STAFF_PASSWORD = 'otra frase larga para el turno de mañana';

interface Mail {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}
type Json = Record<string, unknown>;

describe('T026 — US2 por HTTP con servicios reales', () => {
  let infrastructure: Infrastructure;
  let mailpit: StartedTestContainer;
  let created: Awaited<ReturnType<typeof createApp>>;
  let pool: Pool;
  let databaseUrl = '';
  let base = '';
  let ui = '';
  let counter = 0;
  let clockOffset = 0;
  const email = (name: string) => `${name}${++counter}@ejemplo.com`;

  async function api(
    path: string,
    init: { method?: string; body?: unknown; cookie?: string; csrf?: string } = {},
  ) {
    const response = await fetch(`${base}${path}`, {
      method: init.method ?? 'POST',
      headers: {
        'content-type': 'application/json',
        ...(init.cookie ? { cookie: init.cookie } : {}),
        ...(init.csrf ? { 'x-csrf-token': init.csrf } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      body: (text ? JSON.parse(text) : {}) as Json,
    };
  }

  /** Una sesión con su cookie y su token CSRF, para repetir llamadas como esa persona. */
  interface Actor {
    cookie: string;
    csrf: string;
    body: Json;
  }
  async function loginAs(correo: string, contrasena: string): Promise<Actor> {
    const result = await api('/api/auth/acceso', { body: { correo, contrasena } });
    expect(result.status).toBe(200);
    return {
      cookie: /(sid=[^;]+)/.exec(result.headers.get('set-cookie') ?? '')![1]!,
      csrf: result.body['csrf'] as string,
      body: result.body,
    };
  }
  const as = (actor: Actor, path: string, body?: unknown, method = 'POST') =>
    api(path, {
      method,
      cookie: actor.cookie,
      csrf: actor.csrf,
      ...(body !== undefined ? { body } : {}),
    });

  const totp = (secret: string, offsetSteps = 0) =>
    generateSync({ secret, epoch: Math.floor(Date.now() / 1000) + offsetSteps * 30 });

  /** Configura el segundo factor de esta sesión y devuelve el secreto y los códigos de recuperación. */
  async function setupMfa(actor: Actor) {
    const start = await as(actor, '/api/auth/mfa/activar/iniciar');
    expect(start.status).toBe(200);
    const secreto = start.body['secreto'] as string;
    // Se guarda el código exacto que activó el factor: reutilizarlo es una repetición sin depender de la hora.
    const codigoUsado = totp(secreto);
    const confirm = await as(actor, '/api/auth/mfa/activar/confirmar', { codigo: codigoUsado });
    expect(confirm.status).toBe(200);
    return { secreto, codigoUsado, codigos: confirm.body['codigosRecuperacion'] as string[] };
  }

  async function mailsTo(to: string): Promise<Mail[]> {
    await created.mail.idle();
    const list = (await (await fetch(`${ui}/api/v1/messages`)).json()) as { messages: Mail[] };
    return list.messages.filter((message) => message.To[0]?.Address === to);
  }
  async function invitationToken(to: string) {
    const message = (await mailsTo(to)).find(
      (item) => item.Subject === 'Te invitaron a la cafetería',
    );
    expect(message).toBeDefined();
    const { Text } = (await (await fetch(`${ui}/api/v1/message/${message!.ID}`)).json()) as {
      Text: string;
    };
    return /token=([A-Za-z0-9_-]{43})/.exec(Text)![1]!;
  }

  const seed = async (correo: string, nombre = 'Admin Principal') => {
    const db = new PgDatabase(pool);
    const cipher = new PiiCipher({
      keys: { 1: example['PII_KEY_1']! },
      indexKey: example['PII_INDEX_KEY']!,
    });
    return seedAdmin(
      { db, personas: new PersonasRepository(db, cipher), cipher, policy: new PasswordPolicy() },
      { nombre, correo, contrasena: ADMIN_PASSWORD },
    );
  };

  async function clearLimits() {
    const redis = createClient({ url: infrastructure.redisUrl });
    await redis.connect();
    try {
      const keys = await redis.keys(`${prefix}:limite:*`);
      if (keys.length > 0) await redis.del(keys);
    } finally {
      redis.destroy();
    }
  }

  const idOf = async (correo: string) =>
    (
      await pool.query<{ id: string }>('SELECT id FROM identity.cuenta WHERE indice_correo = $1', [
        new PiiCipher({
          keys: { 1: example['PII_KEY_1']! },
          indexKey: example['PII_INDEX_KEY']!,
        }).blindIndex(correo),
      ])
    ).rows[0]!.id;

  /** Un administrador con el segundo factor ya configurado y la sesión verificada. */
  async function adminReady() {
    const correo = email('admin');
    await seed(correo);
    const actor = await loginAs(correo, ADMIN_PASSWORD);
    const mfa = await setupMfa(actor);
    return { correo, id: await idOf(correo), actor, ...mfa };
  }

  /** Personal invitado, con contraseña elegida y el segundo factor configurado. */
  async function staffReady(admin: Actor, nombre = 'Luis Mesero') {
    const correo = email('personal');
    const invite = await as(admin, '/api/admin/personal', { nombre, correo });
    expect(invite.status).toBe(201);
    const token = await invitationToken(correo);
    expect(
      (await api('/api/auth/invitacion/aceptar', { body: { token, contrasena: STAFF_PASSWORD } }))
        .status,
    ).toBe(204);
    const actor = await loginAs(correo, STAFF_PASSWORD);
    const mfa = await setupMfa(actor);
    return { correo, id: invite.body['id'] as string, actor, ...mfa };
  }

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    mailpit = await new GenericContainer(
      'axllent/mailpit:v1.33.1@sha256:aef2aacc11f075ec0fb6874275ee4a421e688e11a96ebb296134d1735c7761ce',
    )
      .withEnvironment({ MP_SMTP_DISABLE_RDNS: 'true' })
      .withExposedPorts(1025, 8025)
      .withWaitStrategy(Wait.forHttp('/readyz', 8025))
      .start();
    ui = `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}`;
    const database = await freshMigratedDatabase(infrastructure, 't026');
    pool = database.pool;
    databaseUrl = database.databaseUrl;
    created = await createApp({
      version: 'it',
      appEnv: 'local',
      webOrigin: 'http://127.0.0.1:3000',
      databaseUrl,
      redisUrl: infrastructure.redisUrl,
      rabbitmqUrl: infrastructure.rabbitmqUrl,
      flagsPrefix: `${prefix}:flags`,
      smtpHost: mailpit.getHost(),
      smtpPort: mailpit.getMappedPort(1025),
      piiKeys: { 1: example['PII_KEY_1']! },
      piiIndexKey: example['PII_INDEX_KEY']!,
      sessionSecret: example['SESSION_SECRET']!,
      hibpEnabled: false,
      clock: () => Date.now() + clockOffset,
    });
    await created.app.listen(0, '127.0.0.1');
    base = await created.app.getUrl();
    await setFlag({
      redisUrl: infrastructure.redisUrl,
      prefix: `${prefix}:flags`,
      key: 'identidad-habilitada',
      enabled: true,
    });
  });
  afterAll(async () => {
    await created?.app.close();
    await pool?.end();
    await mailpit?.stop();
    await infrastructure?.stop();
  });
  beforeEach(async () => {
    clockOffset = 0;
    await clearLimits();
  });

  describe('primer administrador (seed-admin)', () => {
    test('crea la cuenta activa, con el correo confirmado y sin segundo factor', async () => {
      const correo = email('seed');
      expect(await seed(correo)).toEqual({ created: true });
      const { rows } = await pool.query<{
        rol: string;
        estado: string;
        confirmado: boolean;
        mfa: boolean;
      }>(
        `SELECT c.rol, c.estado, c.correo_confirmado_en IS NOT NULL AS confirmado,
                EXISTS (SELECT 1 FROM identity.segundo_factor f WHERE f.cuenta_id = c.id) AS mfa
           FROM identity.cuenta c ORDER BY c.creada_en DESC LIMIT 1`,
      );
      expect(rows[0]).toEqual({ rol: 'admin', estado: 'activa', confirmado: true, mfa: false });
    });

    test('es idempotente: la segunda vez no cambia nada', async () => {
      const correo = email('seed');
      await seed(correo);
      expect(await seed(correo)).toEqual({ created: false });
    });

    test('rechaza una contraseña débil y un correo inválido', async () => {
      const db = new PgDatabase(pool);
      const cipher = new PiiCipher({
        keys: { 1: example['PII_KEY_1']! },
        indexKey: example['PII_INDEX_KEY']!,
      });
      const deps = {
        db,
        personas: new PersonasRepository(db, cipher),
        cipher,
        policy: new PasswordPolicy(),
      };
      await expect(
        seedAdmin(deps, { nombre: 'A', correo: email('x'), contrasena: 'Password1234' }),
      ).rejects.toThrow(/política/);
      await expect(
        seedAdmin(deps, { nombre: 'A', correo: 'sin-arroba', contrasena: ADMIN_PASSWORD }),
      ).rejects.toThrow(/correo/);
    });

    // Como lo ejecuta una persona: el proceso de tsx no compila decoradores, así que el script no
    // puede arrastrar controladores por sus importaciones.
    test('el comando arranca como proceso y crea la cuenta', () => {
      const result = spawnSync(
        process.execPath,
        [
          'node_modules/tsx/dist/cli.mjs',
          'scripts/identity/seed-admin.ts',
          '--env-file',
          '.env.example',
        ],
        {
          cwd: fileURLToPath(new URL('../../', import.meta.url)),
          encoding: 'utf8',
          env: {
            ...process.env,
            ...example,
            DATABASE_URL: databaseUrl,
            SEED_ADMIN_NAME: 'Admin por comando',
            SEED_ADMIN_EMAIL: email('comando'),
            SEED_ADMIN_PASSWORD: ADMIN_PASSWORD,
          },
        },
      );
      expect(`${result.stderr}${result.stdout}`).toContain('Administrador creado');
      expect(result.status).toBe(0);
    });

    test.each(['staging', 'production'])('el comando se niega con APP_ENV=%s', async (appEnv) => {
      const lines: string[] = [];
      const code = await runSeedAdmin(
        [],
        () => ({ ...example, APP_ENV: appEnv, DATABASE_URL: databaseUrl }),
        (line) => lines.push(line),
      );
      expect(code).toBe(1);
      expect(lines.join('\n')).toMatch(/APP_ENV/);
    });

    test('el comando local crea al administrador y avisa del segundo factor', async () => {
      const lines: string[] = [];
      const env = {
        ...example,
        DATABASE_URL: databaseUrl,
        SEED_ADMIN_NAME: 'Admin Cli',
        SEED_ADMIN_EMAIL: email('cli'),
        SEED_ADMIN_PASSWORD: ADMIN_PASSWORD,
      };
      expect(
        await runSeedAdmin(
          [],
          () => env,
          (line) => lines.push(line),
        ),
      ).toBe(0);
      expect(lines[0]).toMatch(/segundo factor/);
      expect(
        await runSeedAdmin(
          [],
          () => env,
          (line) => lines.push(line),
        ),
      ).toBe(0);
      expect(lines[1]).toMatch(/Ya existe/);
    });

    test('el comando pide las variables que faltan sin mostrar secretos', async () => {
      const lines: string[] = [];
      const code = await runSeedAdmin(
        [],
        () => ({ ...example, DATABASE_URL: databaseUrl }),
        (l) => lines.push(l),
      );
      expect(code).toBe(1);
      expect(lines[0]).toBe('Falta SEED_ADMIN_NAME');
    });
  });

  describe('segundo factor', () => {
    test('el administrador sin factor entra con sesión parcial y no usa ninguna función', async () => {
      const correo = email('admin');
      await seed(correo);
      const admin = await loginAs(correo, ADMIN_PASSWORD);
      expect(admin.body).toMatchObject({ requiereMfa: true, mfaConfigurado: false, rol: 'admin' });
      const list = await as(admin, '/api/admin/personal', undefined, 'GET');
      expect(list.status).toBe(403);
      expect(list.body['codigo']).toBe('mfa_requerido');
      expect(
        (await as(admin, '/api/auth/reautenticar', { contrasena: ADMIN_PASSWORD })).body['codigo'],
      ).toBe('mfa_requerido');
    });

    test('configurarlo: código erróneo no activa; el correcto sí, da 10 códigos y desbloquea la sesión', async () => {
      const correo = email('admin');
      await seed(correo);
      const admin = await loginAs(correo, ADMIN_PASSWORD);
      const start = await as(admin, '/api/auth/mfa/activar/iniciar');
      expect(start.body['uri']).toMatch(/^otpauth:\/\/totp\//);
      expect(start.body['uri']).toContain(encodeURIComponent(correo));
      const secreto = start.body['secreto'] as string;

      const wrong = await as(admin, '/api/auth/mfa/activar/confirmar', { codigo: '000000' });
      expect(wrong.status).toBe(400);
      expect(wrong.body['campos']).toEqual([
        { campo: 'codigo', mensaje: expect.stringMatching(/hora de tu teléfono/) },
      ]);

      const ok = await as(admin, '/api/auth/mfa/activar/confirmar', { codigo: totp(secreto) });
      expect(ok.status).toBe(200);
      expect(ok.body['codigosRecuperacion']).toHaveLength(10);
      expect(ok.headers.get('cache-control')).toBe('no-store');
      expect((await as(admin, '/api/admin/personal', undefined, 'GET')).status).toBe(200);
      expect((await as(admin, '/api/auth/sesion', undefined, 'GET')).body).toMatchObject({
        mfaVerificado: true,
        mfaConfigurado: true,
      });
    });

    test('el secreto se guarda cifrado y los códigos de recuperación con hash', async () => {
      const { secreto, codigos } = await adminReady();
      const dump = JSON.stringify([
        (await pool.query('SELECT * FROM identity.segundo_factor')).rows,
        (await pool.query('SELECT * FROM identity.codigo_recuperacion')).rows,
      ]);
      expect(dump).not.toContain(secreto);
      for (const code of codigos) expect(dump).not.toContain(code);
      expect(dump).toContain('$argon2id$');
      expect(dump).toMatch(/"v1:/);
    });

    test('no se puede reiniciar la configuración de un factor ya activo', async () => {
      const { actor } = await adminReady();
      const again = await as(actor, '/api/auth/mfa/activar/iniciar');
      expect(again.status).toBe(409);
      expect(again.body['codigo']).toBe('mfa_ya_activo');
    });

    test('al volver a entrar hay que verificar; un código ya usado no sirve y el siguiente sí', async () => {
      const { correo, secreto, codigoUsado } = await adminReady();
      const next = await loginAs(correo, ADMIN_PASSWORD);
      expect(next.body).toMatchObject({ requiereMfa: true, mfaConfigurado: true });
      expect((await as(next, '/api/admin/personal', undefined, 'GET')).body['codigo']).toBe(
        'mfa_requerido',
      );

      // El código que activó el factor ya se usó: repetirlo es una repetición.
      expect((await as(next, '/api/auth/mfa/verificar', { codigo: codigoUsado })).status).toBe(401);
      // El mismo texto se reutiliza abajo: la prueba no depende de en qué instante cae el paso.
      const siguiente = totp(secreto, 1);
      const good = await as(next, '/api/auth/mfa/verificar', { codigo: siguiente });
      expect(good.status).toBe(204);
      expect((await as(next, '/api/admin/personal', undefined, 'GET')).status).toBe(200);

      // Y el mismo código tampoco vale para otra sesión.
      const other = await loginAs(correo, ADMIN_PASSWORD);
      expect((await as(other, '/api/auth/mfa/verificar', { codigo: siguiente })).status).toBe(401);
    });

    test('un código de recuperación entra una vez (en cualquier formato) y se gasta', async () => {
      const { correo, codigos } = await adminReady();
      const session = await loginAs(correo, ADMIN_PASSWORD);
      const written = codigos[0]!.replace('-', ' ').toUpperCase();
      expect(
        (await as(session, '/api/auth/mfa/verificar', { codigoRecuperacion: written })).status,
      ).toBe(204);
      expect((await as(session, '/api/admin/personal', undefined, 'GET')).status).toBe(200);

      const again = await loginAs(correo, ADMIN_PASSWORD);
      const reuse = await as(again, '/api/auth/mfa/verificar', { codigoRecuperacion: codigos[0] });
      expect(reuse.status).toBe(401);
      expect(
        (await as(again, '/api/auth/mfa/verificar', { codigoRecuperacion: codigos[1] })).status,
      ).toBe(204);
    });

    test('tras 5 códigos erróneos bloquea con Retry-After, ni el correcto pasa', async () => {
      const { correo, secreto } = await adminReady();
      const session = await loginAs(correo, ADMIN_PASSWORD);
      for (let attempt = 0; attempt < 5; attempt++)
        expect((await as(session, '/api/auth/mfa/verificar', { codigo: '111111' })).status).toBe(
          401,
        );
      const blocked = await as(session, '/api/auth/mfa/verificar', { codigo: totp(secreto, 1) });
      expect(blocked.status).toBe(429);
      expect(blocked.headers.get('retry-after')).not.toBeNull();
    });

    test('quien aún no configuró el factor recibe una explicación al intentar verificar', async () => {
      const correo = email('admin');
      await seed(correo);
      const admin = await loginAs(correo, ADMIN_PASSWORD);
      const result = await as(admin, '/api/auth/mfa/verificar', { codigo: '123456' });
      expect(result.status).toBe(403);
      expect(result.body['codigo']).toBe('mfa_no_configurado');
    });

    test('los datos mal formados se rechazan antes de tocar el factor', async () => {
      const { actor } = await adminReady();
      expect((await as(actor, '/api/auth/mfa/verificar', { codigo: '12' })).status).toBe(400);
      expect((await as(actor, '/api/auth/mfa/verificar', {})).status).toBe(400);
    });
  });

  describe('gestión del personal', () => {
    test('el administrador invita: llega la invitación, la persona elige su contraseña y configura el factor', async () => {
      const { actor: admin } = await adminReady();
      const correo = email('personal');
      const invite = await as(admin, '/api/admin/personal', { nombre: 'Luis Mesero', correo });
      expect(invite.status).toBe(201);

      const token = await invitationToken(correo);
      // Una contraseña débil no gasta la invitación.
      const weak = await api('/api/auth/invitacion/aceptar', {
        body: { token, contrasena: 'Password1234' },
      });
      expect(weak.status).toBe(400);
      expect(
        (await api('/api/auth/invitacion/aceptar', { body: { token, contrasena: STAFF_PASSWORD } }))
          .status,
      ).toBe(204);
      const reuse = await api('/api/auth/invitacion/aceptar', {
        body: { token, contrasena: STAFF_PASSWORD },
      });
      expect(reuse.status).toBe(410);

      const staff = await loginAs(correo, STAFF_PASSWORD);
      expect(staff.body).toMatchObject({
        rol: 'personal',
        requiereMfa: true,
        mfaConfigurado: false,
      });
      await setupMfa(staff);
      expect((await as(staff, '/api/auth/sesion', undefined, 'GET')).body).toMatchObject({
        rol: 'personal',
        mfaVerificado: true,
      });
    });

    test('la invitación no registra una aceptación de la política que la persona no dio', async () => {
      const { actor: admin } = await adminReady();
      const correo = email('personal');
      const invite = await as(admin, '/api/admin/personal', { nombre: 'Sin Politica', correo });
      const { rows } = await pool.query(
        `SELECT 1 FROM customers.consentimiento k JOIN identity.cuenta c ON c.persona_id = k.persona_id
          WHERE c.id = $1`,
        [invite.body['id']],
      );
      expect(rows).toHaveLength(0);
    });

    test('invitar a un correo ya registrado se rechaza con una explicación', async () => {
      const { correo, actor: admin } = await adminReady();
      const result = await as(admin, '/api/admin/personal', { nombre: 'Otra', correo });
      expect(result.status).toBe(409);
      expect(result.body['codigo']).toBe('cuenta_existente');
    });

    test('lista el personal con su estado y si tiene el factor configurado', async () => {
      const { actor: admin } = await adminReady();
      const staff = await staffReady(admin, 'Ana Barista');
      const pending = email('pendiente');
      await as(admin, '/api/admin/personal', { nombre: 'Pendiente', correo: pending });
      const list = (await as(admin, '/api/admin/personal', undefined, 'GET')).body[
        'personal'
      ] as Json[];
      expect(list.find((item) => item['id'] === staff.id)).toMatchObject({
        nombre: 'Ana Barista',
        correo: staff.correo,
        estado: 'activa',
        mfaConfigurado: true,
      });
      expect(list.find((item) => item['correo'] === pending)).toMatchObject({
        estado: 'pendiente',
        mfaConfigurado: false,
      });
    });

    test('un miembro del personal no puede usar funciones de administrador y el intento queda registrado', async () => {
      const { actor: admin } = await adminReady();
      const staff = await staffReady(admin);
      const denied = await as(staff.actor, '/api/admin/personal', undefined, 'GET');
      expect(denied.status).toBe(403);
      expect(denied.body['codigo']).toBe('rol_no_permitido');
      expect(
        (await as(staff.actor, '/api/admin/personal', { nombre: 'X', correo: email('x') })).status,
      ).toBe(403);
      const { rows } = await pool.query<{ detalle: Json }>(
        `SELECT e.detalle FROM identity.evento_seguridad e
          WHERE e.tipo = 'acceso_denegado' AND e.cuenta_id = $1`,
        [staff.id],
      );
      expect(rows.length).toBeGreaterThanOrEqual(2);
      expect(rows[0]!.detalle).toMatchObject({ motivo: 'rol_no_permitido', rol: 'personal' });
    });

    test('un cliente tampoco entra a las funciones de administrador', async () => {
      const correo = email('cliente');
      await api('/api/auth/registro', {
        body: {
          nombre: 'Cliente',
          correo,
          contrasena: 'cafe con leche y pan tostado',
          aceptaPolitica: true,
        },
      });
      await pool.query(
        `UPDATE identity.cuenta SET estado = 'activa', correo_confirmado_en = now() WHERE rol = 'cliente'`,
      );
      const cliente = await loginAs(correo, 'cafe con leche y pan tostado');
      expect((await as(cliente, '/api/admin/personal', undefined, 'GET')).body['codigo']).toBe(
        'rol_no_permitido',
      );
    });

    test('desactivar termina sus sesiones de inmediato, impide entrar y deja el evento en el outbox', async () => {
      const { actor: admin } = await adminReady();
      const staff = await staffReady(admin);
      expect((await as(staff.actor, '/api/auth/sesion', undefined, 'GET')).status).toBe(200);

      expect((await as(admin, `/api/admin/personal/${staff.id}/desactivar`)).status).toBe(204);
      expect((await as(staff.actor, '/api/auth/sesion', undefined, 'GET')).status).toBe(401);
      const retry = await api('/api/auth/acceso', {
        body: { correo: staff.correo, contrasena: STAFF_PASSWORD },
      });
      expect(retry.status).toBe(401);
      expect(retry.body['codigo']).toBe('credenciales_invalidas');

      const outbox = await pool.query<{ carga: Json }>(
        `SELECT carga FROM identity.outbox_identidad WHERE tipo = 'cuenta.desactivada'`,
      );
      expect(outbox.rows.map((row) => row.carga['cuentaId'])).toContain(staff.id);

      expect((await as(admin, `/api/admin/personal/${staff.id}/reactivar`)).status).toBe(204);
      const back = await loginAs(staff.correo, STAFF_PASSWORD);
      expect(back.body).toMatchObject({ requiereMfa: true, mfaConfigurado: true });
    });

    test('desactivar dos veces no falla y nadie se desactiva a sí mismo', async () => {
      const { actor: admin, id: adminId } = await adminReady();
      const staff = await staffReady(admin);
      expect((await as(admin, `/api/admin/personal/${staff.id}/desactivar`)).status).toBe(204);
      expect((await as(admin, `/api/admin/personal/${staff.id}/desactivar`)).status).toBe(204);
      const self = await as(admin, `/api/admin/personal/${adminId}/desactivar`);
      expect(self.status).toBe(403);
      expect(self.body['codigo']).toBe('accion_no_permitida');
    });

    test('los identificadores raros no llegan a la base de datos', async () => {
      const { actor: admin } = await adminReady();
      for (const id of ['abc', '1; DROP TABLE x', '00000000-0000-0000-0000-000000000000'])
        expect(
          (await as(admin, `/api/admin/personal/${encodeURIComponent(id)}/desactivar`)).status,
        ).toBe(404);
    });

    test('restablecer el factor exige haber confirmado la contraseña hace poco y termina las sesiones', async () => {
      const { actor: admin } = await adminReady();
      const staff = await staffReady(admin);

      // Pasan 10 minutos desde que el administrador confirmó su contraseña al iniciar sesión.
      clockOffset = 10 * 60 * 1000;
      const early = await as(admin, `/api/admin/personal/${staff.id}/restablecer-mfa`);
      expect(early.status).toBe(403);
      expect(early.body['codigo']).toBe('reautenticacion_requerida');

      const wrong = await as(admin, '/api/auth/reautenticar', {
        contrasena: 'incorrecta del todo',
      });
      expect(wrong.status).toBe(401);
      expect(wrong.body['codigo']).toBe('contrasena_incorrecta');
      expect(
        (await as(admin, '/api/auth/reautenticar', { contrasena: ADMIN_PASSWORD })).status,
      ).toBe(204);

      expect((await as(admin, `/api/admin/personal/${staff.id}/restablecer-mfa`)).status).toBe(204);
      expect((await as(staff.actor, '/api/auth/sesion', undefined, 'GET')).status).toBe(401);
      const again = await loginAs(staff.correo, STAFF_PASSWORD);
      expect(again.body).toMatchObject({ requiereMfa: true, mfaConfigurado: false });
      const { rows } = await pool.query<{ detalle: Json }>(
        `SELECT detalle FROM identity.evento_seguridad WHERE tipo = 'mfa_restablecido' AND cuenta_id = $1`,
        [staff.id],
      );
      expect(rows).toHaveLength(1);
      await setupMfa(again);
    });

    test('un administrador no puede restablecer su propio factor', async () => {
      const { actor: admin, id: adminId } = await adminReady();
      const result = await as(admin, `/api/admin/personal/${adminId}/restablecer-mfa`);
      expect(result.status).toBe(403);
      expect(result.body['codigo']).toBe('accion_no_permitida');
    });

    test('con el flag apagado las rutas de US2 no existen', async () => {
      const flag = {
        redisUrl: infrastructure.redisUrl,
        prefix: `${prefix}:flags`,
        key: 'identidad-habilitada' as const,
      };
      const { actor: admin } = await adminReady();
      await setFlag({ ...flag, enabled: false });
      try {
        expect((await as(admin, '/api/admin/personal', undefined, 'GET')).status).toBe(404);
        expect((await api('/api/auth/invitacion/aceptar', { body: {} })).status).toBe(404);
      } finally {
        await setFlag({ ...flag, enabled: true });
      }
    });
  });
});
