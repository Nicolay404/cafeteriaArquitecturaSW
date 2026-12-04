import { EventEmitter } from 'node:events';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';

const mocks = vi.hoisted(() => ({
  spawn: vi.fn(),
  migrate: vi.fn(),
  setFlag: vi.fn(),
  seedAdmin: vi.fn(),
  runSeedMenu: vi.fn(),
  check: vi.fn(),
  crear: vi.fn(),
  query: vi.fn(),
  end: vi.fn(),
}));

vi.mock('node:child_process', () => ({ spawn: mocks.spawn }));
vi.mock('pg', () => ({
  Pool: class {
    end = mocks.end;
  },
}));
vi.mock('../../apps/api/src/composition/pg-database.js', () => ({
  PgDatabase: class {
    query = mocks.query;
    transaction = (run: (tx: unknown) => unknown) => run({ query: mocks.query });
  },
}));
vi.mock('../../apps/api/src/platform/config.js', () => ({
  readApiConfig: () => ({ databaseUrl: 'postgresql://x', piiKeys: {}, piiIndexKey: 'k' }),
}));
vi.mock('../../apps/api/src/modules/clientes/personas.repository.js', () => ({
  PersonasRepository: class {
    crear = mocks.crear;
  },
}));
vi.mock('../../apps/api/src/modules/clientes/pii-cipher.js', () => ({
  PiiCipher: class {
    blindIndex = (value: string) => `indice:${value}`;
  },
}));
vi.mock('../../apps/api/src/modules/identidad/auth-support.js', () => ({
  hashPassword: () => Promise.resolve('hash'),
}));
vi.mock('../../apps/api/src/modules/identidad/password-policy.js', () => ({
  PasswordPolicy: class {
    check = mocks.check;
  },
}));
vi.mock('../../scripts/catalog/seed-menu.js', () => ({ runSeedMenu: mocks.runSeedMenu }));
vi.mock('../../scripts/db/migrate.js', () => ({ MIGRATIONS_DIR: 'm', migrate: mocks.migrate }));
vi.mock('../../scripts/flags-set.js', () => ({ setFlag: mocks.setFlag }));
vi.mock('../../scripts/identity/seed-admin.js', () => ({ seedAdmin: mocks.seedAdmin }));

const { authorizeDemoBootstrap, bootstrap, start, supervise } =
  await import('../../scripts/deploy/render-start.js');

const environment = {
  RENDER_DEMO_BOOTSTRAP: 'true',
  DATABASE_URL: 'postgresql://x',
  REDIS_URL: 'redis://x',
  FEATURE_FLAGS_PREFIX: 'p',
  SEED_ADMIN_NAME: 'Admin',
  SEED_ADMIN_EMAIL: 'admin@ejemplo.com',
  SEED_ADMIN_PASSWORD: 'valor-de-prueba',
  SEED_CLIENT_EMAIL: ' Cliente@Ejemplo.com ',
  SEED_CLIENT_PASSWORD: 'valor-de-prueba',
};

function child() {
  return Object.assign(new EventEmitter(), { kill: vi.fn() });
}

beforeEach(() => {
  vi.resetAllMocks();
  mocks.migrate.mockResolvedValue({ applied: [] });
  mocks.check.mockResolvedValue({ ok: true });
  mocks.query.mockResolvedValue({ rows: [] });
  mocks.crear.mockResolvedValue('persona');
  mocks.runSeedMenu.mockResolvedValue(0);
  mocks.spawn.mockImplementation(child);
  vi.spyOn(console, 'log').mockImplementation(() => {});
});

afterEach(() => {
  process.exitCode = undefined;
  process.removeAllListeners('SIGINT');
  process.removeAllListeners('SIGTERM');
  vi.restoreAllMocks();
});

describe('arranque de la demo en Render', () => {
  it('no escribe nada sin autorización expresa', async () => {
    expect(() => authorizeDemoBootstrap({})).toThrow('RENDER_DEMO_BOOTSTRAP');
    await expect(bootstrap({})).rejects.toThrow('no autorizado');
    expect(mocks.migrate).not.toHaveBeenCalled();
  });

  it('migra, activa los módulos y crea las cuentas de demo', async () => {
    await bootstrap(environment);
    expect(mocks.setFlag).toHaveBeenCalledTimes(5);
    expect(mocks.seedAdmin).toHaveBeenCalledOnce();
    expect(mocks.crear).toHaveBeenCalledWith(
      expect.objectContaining({ correo: 'cliente@ejemplo.com' }),
      expect.anything(),
      { aceptoLaPolitica: true },
    );
    expect(mocks.runSeedMenu).toHaveBeenCalledOnce();
    expect(mocks.end).toHaveBeenCalledOnce();
  });

  it('no duplica el cliente y avisa si el menú no se pudo cargar', async () => {
    mocks.query.mockResolvedValue({ rows: [{}] });
    mocks.runSeedMenu.mockImplementation((_args, log, load) => {
      log(load().DATABASE_URL);
      return Promise.resolve(1);
    });
    const warn = vi.spyOn(console, 'warn').mockImplementation(() => {});
    await bootstrap(environment);
    expect(mocks.crear).not.toHaveBeenCalled();
    expect(warn).toHaveBeenCalledOnce();
  });

  it('rechaza una contraseña de cliente que no cumple la política', async () => {
    mocks.check.mockResolvedValue({ ok: false });
    await expect(bootstrap(environment)).rejects.toThrow('política');
    expect(mocks.end).toHaveBeenCalledOnce();
  });

  it('arranca API y worker después de preparar la base', async () => {
    await start(environment);
    expect(mocks.spawn).toHaveBeenCalledTimes(2);
  });

  it('si un proceso termina, detiene los dos y conserva su código', () => {
    const children = [child(), child()];
    mocks.spawn.mockReturnValueOnce(children[0]).mockReturnValueOnce(children[1]);
    supervise(['api', 'worker']);
    children[0]!.emit('exit', 3);
    children[1]!.emit('exit', null);
    expect(process.exitCode).toBe(3);
    expect(children[1]!.kill).toHaveBeenCalledExactlyOnceWith('SIGTERM');
  });

  it('trata una salida sin código como error y una señal como parada normal', () => {
    const first = child();
    mocks.spawn.mockReturnValueOnce(first);
    supervise(['api']);
    first.emit('exit', null);
    expect(process.exitCode).toBe(1);

    supervise(['api']);
    process.emit('SIGTERM');
    expect(process.exitCode).toBe(0);
  });
});
