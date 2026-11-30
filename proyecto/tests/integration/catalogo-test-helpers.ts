import { randomUUID } from 'node:crypto';
import { generateSync } from 'otplib';
import { createApp } from '../../apps/api/src/composition/app.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import { PersonasRepository, PiiCipher } from '../../apps/api/src/modules/clientes/index.js';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/index.js';
import { seedAdmin } from '../../scripts/identity/seed-admin.js';
import { setFlag } from '../../scripts/flags-set.js';
import { freshMigratedDatabase } from './database.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';

export const PNG_VALIDO = Buffer.from(
  'iVBORw0KGgoAAAANSUhEUgAAAAEAAAABCAQAAAC1HAwCAAAAC0lEQVR42mNk+A8AAQUBAScY42YAAAAASUVORK5CYII=',
  'base64',
);

export const TEST_PII_KEY = 'solo_pruebas_locales_clave_pii_version_1';
export const TEST_PII_INDEX = 'solo_pruebas_locales_clave_indice_correo';
export const TEST_SESSION_SECRET = 'solo_pruebas_locales_secreto_de_sesion';
export const ADMIN_PASS = 'taza caliente con aroma de sierra azul';
export const STAFF_PASS = 'tostado medio para jornada matutina';

export interface ActorHttp {
  cookie: string;
  csrf: string;
  cuentaId?: string;
}

export async function crearEntornoCatalogo(infrastructure: Infrastructure, clock?: () => number) {
  const { pool, databaseUrl } = await freshMigratedDatabase(infrastructure);
  const flagsPrefix = `cafeteria:test:cat:${randomUUID()}:flags`;

  const created = await createApp({
    appEnv: 'local',
    version: 'cat-test',
    webOrigin: 'http://localhost:3000',
    databaseUrl,
    redisUrl: infrastructure.redisUrl,
    rabbitmqUrl: infrastructure.rabbitmqUrl,
    flagsPrefix,
    smtpHost: '127.0.0.1',
    smtpPort: 1025,
    piiKeys: { 1: TEST_PII_KEY },
    piiIndexKey: TEST_PII_INDEX,
    sessionSecret: TEST_SESSION_SECRET,
    hibpEnabled: false,
    cafeTimezone: 'America/Guayaquil',
    ...(clock ? { clock } : {}),
  });
  await created.app.listen(0, '127.0.0.1');
  const base = await created.app.getUrl();

  for (const key of ['identidad-habilitada', 'catalogo-habilitado'] as const) {
    await setFlag({ redisUrl: infrastructure.redisUrl, prefix: flagsPrefix, key, enabled: true });
  }

  async function api(
    path: string,
    init: { method?: string; body?: unknown; actor?: ActorHttp } = {},
  ) {
    const res = await fetch(`${base}${path}`, {
      method: init.method ?? 'GET',
      headers: {
        ...(init.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(init.actor ? { cookie: init.actor.cookie, 'x-csrf-token': init.actor.csrf } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await res.text();
    return {
      status: res.status,
      headers: res.headers,
      body: (text ? JSON.parse(text) : {}) as Record<string, unknown>,
    };
  }

  async function subirImagen(actor: ActorHttp, bytes: Buffer, contentType: string) {
    const res = await fetch(`${base}/api/admin/catalogo/imagenes`, {
      method: 'POST',
      headers: {
        'content-type': contentType,
        cookie: actor.cookie,
        'x-csrf-token': actor.csrf,
      },
      body: new Uint8Array(bytes),
    });
    const text = await res.text();
    return { status: res.status, body: (text ? JSON.parse(text) : {}) as Record<string, unknown> };
  }

  async function autenticarConMfa(correo: string, contrasena: string): Promise<ActorHttp> {
    const login = await api('/api/auth/acceso', {
      method: 'POST',
      body: { correo, contrasena },
    });
    const cookie = /(sid=[^;]+)/.exec(login.headers.get('set-cookie') ?? '')![1]!;
    const csrf = login.body['csrf'] as string;
    const actor: ActorHttp = { cookie, csrf };
    const init = await api('/api/auth/mfa/activar/iniciar', { method: 'POST', actor });
    const secret = init.body['secreto'] as string;
    const codigo = generateSync({ secret });
    const conf = await api('/api/auth/mfa/activar/confirmar', {
      method: 'POST',
      actor,
      body: { codigo },
    });
    if (conf.status !== 200) throw new Error(`No se pudo activar MFA: ${conf.status}`);
    return actor;
  }

  const db = new PgDatabase(pool);
  const cipher = new PiiCipher({ keys: { 1: TEST_PII_KEY }, indexKey: TEST_PII_INDEX });
  const personas = new PersonasRepository(db, cipher);
  const policy = new PasswordPolicy();

  async function crearAdminConMfa(correo: string): Promise<ActorHttp> {
    await seedAdmin(
      { db, personas, cipher, policy },
      { nombre: 'Admin Ensayo', correo, contrasena: ADMIN_PASS },
    );
    return autenticarConMfa(correo, ADMIN_PASS);
  }

  async function crearPersonalConMfa(correo: string): Promise<ActorHttp> {
    // Reutilizamos seedAdmin y bajamos el rol a personal en BD de prueba para evitar depender de Mailpit aquí.
    await seedAdmin(
      { db, personas, cipher, policy },
      { nombre: 'Personal Ensayo', correo, contrasena: STAFF_PASS },
    );
    await pool.query(`UPDATE identity.cuenta SET rol = 'personal' WHERE indice_correo = $1`, [
      cipher.blindIndex(correo),
    ]);
    return autenticarConMfa(correo, STAFF_PASS);
  }

  return {
    base,
    pool,
    created,
    api,
    subirImagen,
    crearAdminConMfa,
    crearPersonalConMfa,
    async close() {
      await created.app.close();
      await pool.end();
    },
  };
}
