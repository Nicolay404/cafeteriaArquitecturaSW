import { parseArgs } from 'node:util';
import { Pool } from 'pg';
import { loadEnvironment } from '../../packages/config/src/env.js';
import type { Environment } from '../../packages/config/src/env.js';
import type { TransactionalDb } from '../../packages/contracts/src/db.js';
import { PgDatabase } from '../../apps/api/src/composition/pg-database.js';
import { readApiConfig } from '../../apps/api/src/platform/config.js';
// Rutas directas y no los índices de módulo: estos exportan también los controladores, y tsx no
// compila sus decoradores al ejecutar un script.
import { PersonasRepository } from '../../apps/api/src/modules/clientes/personas.repository.js';
import { PiiCipher } from '../../apps/api/src/modules/clientes/pii-cipher.js';
import { PasswordPolicy } from '../../apps/api/src/modules/identidad/password-policy.js';
import { hashPassword } from '../../apps/api/src/modules/identidad/auth-support.js';
import { isMain, requireLocal, safeError } from '../local-environment.js';

// US2 (research D-16): crea el PRIMER administrador de un entorno LOCAL. Los datos vienen de variables
// de entorno (no de argumentos, para que la contraseña no quede en el historial del terminal). La
// cuenta nace activa y con el correo confirmado, pero sin segundo factor: el primer acceso lo exige.
// Se niega fuera de local; en una plataforma real el administrador inicial se crea de otra forma.

export interface SeedAdminDeps {
  db: TransactionalDb;
  personas: PersonasRepository;
  cipher: PiiCipher;
  policy: PasswordPolicy;
}

export async function seedAdmin(
  deps: SeedAdminDeps,
  input: { nombre: string; correo: string; contrasena: string },
): Promise<{ created: boolean }> {
  const { db, personas, cipher, policy } = deps;
  const correo = input.correo.normalize('NFKC').trim().toLowerCase();
  if (!/^[^\s@]+@[^\s@]+\.[^\s@]+$/.test(correo))
    throw new Error('El correo del administrador no es válido');
  if (!input.nombre.trim()) throw new Error('Falta el nombre del administrador');
  const verdict = await policy.check(input.contrasena, { correo, nombre: input.nombre });
  if (!verdict.ok)
    throw new Error(`La contraseña del administrador no cumple la política (${verdict.motivo})`);

  const indice = cipher.blindIndex(correo);
  if ((await db.query('SELECT 1 FROM identity.cuenta WHERE indice_correo = $1', [indice])).rows[0])
    return { created: false };
  const hash = await hashPassword(input.contrasena);
  await db.transaction(async (tx) => {
    const personaId = await personas.crear({ nombre: input.nombre.trim(), correo }, tx, {
      aceptoLaPolitica: false,
    });
    await tx.query(
      `INSERT INTO identity.cuenta
         (persona_id, indice_correo, hash_contrasena, rol, estado, correo_confirmado_en)
       VALUES ($1, $2, $3, 'admin', 'activa', now())`,
      [personaId, indice, hash],
    );
  });
  return { created: true };
}

export async function runSeedAdmin(
  args: string[],
  load: (envFile: string) => Environment,
  log: (line: string) => void,
): Promise<number> {
  let pool: Pool | undefined;
  try {
    const { values } = parseArgs({
      args: args.filter((argument) => argument !== '--'),
      options: { 'env-file': { type: 'string', default: '.env' } },
    });
    const environment = load(values['env-file']!);
    requireLocal(environment);
    const required = (name: string) => {
      const value = environment[name];
      if (!value) throw new Error(`Falta ${name}`);
      return value;
    };
    const config = readApiConfig({ environment, envFile: null });
    pool = new Pool({ connectionString: config.databaseUrl, max: 2 });
    const db = new PgDatabase(pool);
    const cipher = new PiiCipher({ keys: config.piiKeys, indexKey: config.piiIndexKey });
    const { created } = await seedAdmin(
      { db, personas: new PersonasRepository(db, cipher), cipher, policy: new PasswordPolicy() },
      {
        nombre: required('SEED_ADMIN_NAME'),
        correo: required('SEED_ADMIN_EMAIL'),
        contrasena: required('SEED_ADMIN_PASSWORD'),
      },
    );
    log(
      created
        ? 'Administrador creado. Al iniciar sesión por primera vez tendrá que configurar su segundo factor.'
        : 'Ya existe una cuenta con ese correo: no se cambió nada.',
    );
    return 0;
  } catch (error) {
    log(
      error instanceof Error && error.message.startsWith('Falta')
        ? error.message
        : safeError(error),
    );
    return 1;
  } finally {
    await pool?.end();
  }
}

if (isMain(import.meta.url)) {
  void runSeedAdmin(
    process.argv.slice(2),
    (envFile) => loadEnvironment({ envFile }),
    (line) => console.log(line),
  ).then((code) => {
    process.exitCode = code;
  });
}
