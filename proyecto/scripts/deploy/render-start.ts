// Arranque de la demo en Render (plan gratuito, sin worker ni tareas previas de pago): prepara la
// base y ejecuta API y worker en el mismo contenedor. Solo lo usa `Dockerfile.render`.
import { spawn } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { Pool } from 'pg';
import { loadEnvironment, required } from '../../packages/config/src/env.js';
import type { Environment } from '../../packages/config/src/env.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import { readApiConfig } from '../../apps/api/src/platform/config.js';
import { PersonasRepository } from '../../apps/api/src/modules/clientes/personas.repository.js';
import { PiiCipher } from '../../apps/api/src/modules/clientes/pii-cipher.js';
import { hashPassword } from '../../apps/api/src/modules/identidad/auth-support.js';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/password-policy.js';
import { runSeedMenu } from '../catalog/seed-menu.js';
import { MIGRATIONS_DIR, migrate } from '../db/migrate.js';
import { setFlag } from '../flags-set.js';
import { seedAdmin } from '../identity/seed-admin.js';
import { isMain } from '../local-environment.js';

const FLAGS = [
  'identidad-habilitada',
  'catalogo-habilitado',
  'carrito-habilitado',
  'promociones-habilitado',
  'pedidos-habilitado',
] as const;

/** Escribir en la base desde el arranque exige pedirlo expresamente y estar en la demo. */
export function authorizeDemoBootstrap(environment: Environment) {
  if (environment['RENDER_DEMO_BOOTSTRAP'] !== 'true')
    throw new Error('Arranque de demo no autorizado: falta RENDER_DEMO_BOOTSTRAP=true');
}

async function seedAccounts(environment: Environment) {
  const config = readApiConfig({ environment, envFile: null });
  const pool = new Pool({ connectionString: config.databaseUrl, max: 2 });
  try {
    const db = new PgDatabase(pool);
    const cipher = new PiiCipher({ keys: config.piiKeys, indexKey: config.piiIndexKey });
    const personas = new PersonasRepository(db, cipher);
    const policy = new PasswordPolicy();

    await seedAdmin(
      { db, personas, cipher, policy },
      {
        nombre: required(environment, 'SEED_ADMIN_NAME'),
        correo: required(environment, 'SEED_ADMIN_EMAIL'),
        contrasena: required(environment, 'SEED_ADMIN_PASSWORD'),
      },
    );

    // Cliente de demo ya confirmado: en el plan gratuito no se puede enviar el correo.
    const correo = required(environment, 'SEED_CLIENT_EMAIL').trim().toLowerCase();
    const contrasena = required(environment, 'SEED_CLIENT_PASSWORD');
    const nombre = 'Cliente de demostración';
    if (!(await policy.check(contrasena, { correo, nombre })).ok)
      throw new Error('La contraseña del cliente de demo no cumple la política');
    const indice = cipher.blindIndex(correo);
    const existe = await db.query('SELECT 1 FROM identity.cuenta WHERE indice_correo = $1', [
      indice,
    ]);
    if (!existe.rows[0]) {
      const hash = await hashPassword(contrasena);
      await db.transaction(async (tx) => {
        const personaId = await personas.crear({ nombre, correo }, tx, { aceptoLaPolitica: true });
        await tx.query(
          `INSERT INTO identity.cuenta
             (persona_id, indice_correo, hash_contrasena, rol, estado, correo_confirmado_en)
           VALUES ($1, $2, $3, 'cliente', 'activa', now())`,
          [personaId, indice, hash],
        );
      });
    }
  } finally {
    await pool.end();
  }
}

export async function bootstrap(environment: Environment) {
  authorizeDemoBootstrap(environment);
  const result = await migrate({
    databaseUrl: required(environment, 'DATABASE_URL'),
    directory: MIGRATIONS_DIR,
  });
  console.log(`Migraciones aplicadas: ${result.applied.join(', ') || 'ninguna'}`);
  for (const key of FLAGS)
    await setFlag({
      redisUrl: required(environment, 'REDIS_URL'),
      prefix: required(environment, 'FEATURE_FLAGS_PREFIX'),
      key,
      enabled: true,
    });
  await seedAccounts(environment);
  const menu = await runSeedMenu(
    [],
    (line) => console.log(line),
    () => environment,
    authorizeDemoBootstrap,
  );
  if (menu !== 0) console.warn('No se pudo cargar el menú de ejemplo');
}

/** Si cualquiera de los dos procesos termina, termina el contenedor para que Render lo reinicie. */
export function supervise(entries: string[]) {
  const children = entries.map((entry) => spawn(process.execPath, [entry], { stdio: 'inherit' }));
  let stopping = false;
  const stop = (code: number) => {
    if (stopping) return;
    stopping = true;
    process.exitCode = code;
    for (const child of children) child.kill('SIGTERM');
  };
  for (const child of children) child.once('exit', (code) => stop(code ?? 1));
  for (const signal of ['SIGINT', 'SIGTERM'] as const) process.once(signal, () => stop(0));
}

export async function start(environment: Environment) {
  await bootstrap(environment);
  const root = fileURLToPath(new URL('../..', import.meta.url));
  supervise([
    `${root}apps/api/dist/apps/api/src/main.js`,
    `${root}apps/worker/dist/apps/worker/src/main.js`,
  ]);
}

if (isMain(import.meta.url)) await start(loadEnvironment({ envFile: null }));
