import { expect } from '@jest/globals';
import { readFileSync } from 'node:fs';
import { parseEnv } from 'node:util';
import { createClient } from 'redis';
import { GenericContainer, Wait } from 'testcontainers';
import type { StartedTestContainer } from 'testcontainers';
import type { Pool } from 'pg';
import { freshMigratedDatabase } from './database.fixture.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { createApp } from '../../apps/api/src/composition/app.js';
import type { AppConfig } from '../../apps/api/src/composition/app.js';
import { PiiCipher } from '../../apps/api/src/modules/clientes/index.js';
import type { TechnicalFlag } from '../../apps/api/src/platform/flags.service.js';
import { setFlag } from '../../scripts/flags-set.js';

// Aplicación completa por HTTP con Postgres, Redis y Mailpit reales, y los pasos de un cliente
// (registrarse, confirmar, entrar, reautenticar) que comparten las pruebas de US3, US4 y FR-016.
const example = parseEnv(readFileSync(new URL('../../.env.example', import.meta.url), 'utf8'));
const prefix = 'cafeteria:test';
export const PASSWORD = 'una frase larga para probar el sistema';

export type Json = Record<string, unknown>;
export interface Actor {
  correo: string;
  cookie: string;
  csrf: string;
}
interface Mail {
  ID: string;
  Subject: string;
  To: { Address: string }[];
}

export async function startCustomerApp(name: string, extra: Partial<AppConfig> = {}) {
  const infrastructure: Infrastructure = await startInfrastructure();
  const mailpit: StartedTestContainer = await new GenericContainer(
    'axllent/mailpit:v1.33.1@sha256:aef2aacc11f075ec0fb6874275ee4a421e688e11a96ebb296134d1735c7761ce',
  )
    .withEnvironment({ MP_SMTP_DISABLE_RDNS: 'true' })
    .withExposedPorts(1025, 8025)
    .withWaitStrategy(Wait.forHttp('/readyz', 8025))
    .start();
  const ui = `http://${mailpit.getHost()}:${mailpit.getMappedPort(8025)}`;
  const database = await freshMigratedDatabase(infrastructure, name);
  const pool: Pool = database.pool;
  const cipher = new PiiCipher({
    keys: { 1: example['PII_KEY_1']! },
    indexKey: example['PII_INDEX_KEY']!,
  });
  let clockOffset = 0;
  const created = await createApp({
    version: 'it',
    appEnv: 'local',
    webOrigin: 'http://127.0.0.1:3000',
    databaseUrl: database.databaseUrl,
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
    ...extra,
  });
  await created.app.listen(0, '127.0.0.1');
  const base = await created.app.getUrl();
  const flag = (enabled: boolean, key: TechnicalFlag = 'identidad-habilitada') =>
    setFlag({
      redisUrl: infrastructure.redisUrl,
      prefix: `${prefix}:flags`,
      key,
      enabled,
    });
  await flag(true);
  let counter = 0;
  const email = (label: string) => `${label}${++counter}@ejemplo.com`;

  async function api(
    path: string,
    init: { method?: string; body?: unknown; actor?: Actor | undefined; csrf?: string } = {},
  ) {
    const method = init.method ?? 'POST';
    const csrf = init.csrf ?? init.actor?.csrf;
    const response = await fetch(`${base}${path}`, {
      method,
      headers: {
        'content-type': 'application/json',
        ...(init.actor ? { cookie: init.actor.cookie } : {}),
        ...(csrf ? { 'x-csrf-token': csrf } : {}),
      },
      ...(init.body !== undefined ? { body: JSON.stringify(init.body) } : {}),
    });
    const text = await response.text();
    return {
      status: response.status,
      headers: response.headers,
      text,
      body: (text ? JSON.parse(text) : {}) as Json,
    };
  }

  async function mailsTo(to: string): Promise<Mail[]> {
    await created.mail.idle();
    const list = (await (await fetch(`${ui}/api/v1/messages?limit=200`)).json()) as {
      messages: Mail[];
    };
    return list.messages.filter((message) => message.To[0]?.Address === to);
  }

  async function tokenFrom(to: string, subject: string): Promise<string> {
    const message = (await mailsTo(to)).find((item) => item.Subject === subject);
    expect(message).toBeDefined();
    const { Text } = (await (await fetch(`${ui}/api/v1/message/${message!.ID}`)).json()) as {
      Text: string;
    };
    return /token=([A-Za-z0-9_-]{43})/.exec(Text)![1]!;
  }

  async function login(correo: string, contrasena = PASSWORD): Promise<Actor> {
    const result = await api('/api/auth/acceso', { body: { correo, contrasena } });
    expect(result.status).toBe(200);
    return {
      correo,
      cookie: result.headers.get('set-cookie')!.split(';')[0]!,
      csrf: result.body['csrf'] as string,
    };
  }

  /** Cliente registrado, con el correo confirmado y la sesión abierta. */
  async function customer(nombre = 'Ana Cliente'): Promise<Actor> {
    const correo = email('cliente');
    const registered = await api('/api/auth/registro', {
      body: { nombre, correo, contrasena: PASSWORD, aceptaPolitica: true },
    });
    expect(registered.status).toBe(202);
    const token = await tokenFrom(correo, 'Confirma tu correo');
    expect((await api('/api/auth/confirmar-correo', { body: { token } })).status).toBe(204);
    return login(correo);
  }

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

  return {
    api,
    cipher,
    rights: created.rights,
    clearLimits,
    customer,
    email,
    flag,
    login,
    mailsTo,
    pool,
    tokenFrom,
    /** Adelanta el reloj de sesiones y reautenticación. */
    advance(seconds: number) {
      clockOffset += seconds * 1000;
    },
    resetClock() {
      clockOffset = 0;
    },
    reauthenticate: (actor: Actor, contrasena = PASSWORD) =>
      api('/api/auth/reautenticar', { actor, body: { contrasena } }),
    async stop() {
      await created.app.close();
      await pool.end();
      await mailpit.stop();
      await infrastructure.stop();
    },
  };
}

export type CustomerApp = Awaited<ReturnType<typeof startCustomerApp>>;
