import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { migrate } from '../../scripts/db/migrate.js';
import { runSeedMenu } from '../../scripts/catalog/seed-menu.js';
import { CATEGORIAS_EJEMPLO, MENU_EJEMPLO } from '../../scripts/catalog/menu-ejemplo.js';

const migrationsDir = fileURLToPath(new URL('../../infra/migrations/', import.meta.url));
const totalProductos = CATEGORIAS_EJEMPLO.reduce((suma, c) => suma + c.productos.length, 0);

describe('carga de la carta de ejemplo (integración)', () => {
  let infrastructure: Infrastructure;
  let pg: Client;
  let entorno: Record<string, string>;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    const dbName = `semilla_${randomUUID().replaceAll('-', '')}`;
    const admin = new Client({ connectionString: infrastructure.databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const url = new URL(infrastructure.databaseUrl);
    url.pathname = `/${dbName}`;
    await migrate({ databaseUrl: url.toString(), directory: migrationsDir });
    pg = new Client({ connectionString: url.toString() });
    await pg.connect();
    entorno = {
      APP_ENV: 'local',
      DATABASE_URL: url.toString(),
      REDIS_URL: infrastructure.redisUrl,
      RABBITMQ_URL: infrastructure.rabbitmqUrl,
      API_BASE_URL: 'http://127.0.0.1:3001',
      WEB_ORIGIN: 'http://127.0.0.1:3000',
      SMTP_HOST: '127.0.0.1',
      FEATURE_FLAGS_PREFIX: `cafeteria:test:semilla:${randomUUID()}:flags`,
    };
  });

  afterAll(async () => {
    await pg?.end();
    await infrastructure?.stop();
  });

  async function cargar(cambios: Record<string, string> = {}) {
    const salida: string[] = [];
    const codigo = await runSeedMenu(
      [],
      (linea) => salida.push(linea),
      () => ({ ...entorno, ...cambios }),
    );
    return { codigo, salida: salida.join('\n') };
  }

  const contar = async () =>
    (
      await pg.query<{ menus: string; productos: string }>(
        `SELECT (SELECT count(*) FROM catalog.menu) AS menus,
                (SELECT count(*) FROM catalog.producto) AS productos`,
      )
    ).rows[0]!;

  test('se niega fuera de un entorno local y no escribe nada', async () => {
    const resultado = await cargar({ APP_ENV: 'production' });
    expect(resultado.codigo).toBe(1);
    expect(resultado.salida).toContain('APP_ENV');
    expect(await contar()).toEqual({ menus: '0', productos: '0' });
  });

  test('publica la carta completa con sus fotos', async () => {
    const resultado = await cargar();
    expect(resultado).toMatchObject({ codigo: 0 });
    expect(resultado.salida).toContain(`${totalProductos} productos`);
    const { rows } = await pg.query<{ estado: string; fotos: string }>(
      `SELECT m.estado, count(p.imagen_id) AS fotos
         FROM catalog.menu m JOIN catalog.producto p ON p.menu_id = m.id
        WHERE m.nombre = $1 GROUP BY m.id`,
      [MENU_EJEMPLO.nombre],
    );
    expect(rows).toEqual([{ estado: 'publicado', fotos: String(totalProductos) }]);
  });

  test('repetirla no duplica datos', async () => {
    const resultado = await cargar();
    expect(resultado.codigo).toBe(0);
    expect(resultado.salida).toContain('ya está publicado');
    expect(await contar()).toEqual({ menus: '1', productos: String(totalProductos) });
  });

  test('con la carta retirada avisa y no la toca', async () => {
    await pg.query(`UPDATE catalog.menu SET estado = 'retirado'`);
    const resultado = await cargar();
    expect(resultado.codigo).toBe(1);
    expect(resultado.salida).toContain('sin publicar');
    expect(await contar()).toEqual({ menus: '1', productos: String(totalProductos) });
  });
});
