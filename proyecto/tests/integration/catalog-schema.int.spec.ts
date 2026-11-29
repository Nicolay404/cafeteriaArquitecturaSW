import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { migrate } from '../../scripts/db/migrate.js';

const directory = fileURLToPath(new URL('../../infra/migrations/', import.meta.url));

describe('T003 — esquema catalog (020_catalog.sql)', () => {
  let infrastructure: Infrastructure;
  let url = '';
  let client: Client;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    const name = `t003_${randomUUID().replaceAll('-', '')}`;
    const admin = new Client({ connectionString: infrastructure.databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${name}`);
    await admin.end();
    const parsed = new URL(infrastructure.databaseUrl);
    parsed.pathname = `/${name}`;
    url = parsed.toString();
    await migrate({ databaseUrl: url, directory });
    client = new Client({ connectionString: url });
    await client.connect();
  });

  afterAll(async () => {
    await client?.end();
    await infrastructure?.stop();
  });

  test('la migración 020 es idempotente y crea el esquema catalog sin PII', async () => {
    const again = await migrate({ databaseUrl: url, directory });
    expect(again.applied).toEqual([]);
    expect(again.alreadyApplied).toEqual(expect.arrayContaining(['020']));

    const { rows } = await client.query<{ column_name: string }>(
      `SELECT column_name FROM information_schema.columns WHERE table_schema = 'catalog'`,
    );
    const pii = rows.filter(({ column_name }) =>
      /^(correo|email|telefono|cedula)$/.test(column_name),
    );
    expect(pii).toEqual([]);
  });

  test('impone restricciones de horarios, precios no negativos y existencias cero agotadas', async () => {
    const actor = randomUUID();
    const { rows: mRows } = await client.query<{ id: string }>(
      `INSERT INTO catalog.menu (nombre, creado_por) VALUES ('Menú [Ensayo]', $1) RETURNING id`,
      [actor],
    );
    const menuId = mRows[0]!.id;

    await expect(
      client.query(
        `INSERT INTO catalog.menu_horario (menu_id, dia_semana, hora_inicio, hora_fin)
         VALUES ($1, 1, '11:00', '07:00')`,
        [menuId],
      ),
    ).rejects.toThrow(/menu_horario_rango_valido/);

    const { rows: cRows } = await client.query<{ id: string }>(
      `INSERT INTO catalog.categoria (menu_id, nombre) VALUES ($1, 'Bebidas') RETURNING id`,
      [menuId],
    );
    const catId = cRows[0]!.id;

    await expect(
      client.query(
        `INSERT INTO catalog.producto (menu_id, categoria_id, nombre, precio_centavos)
         VALUES ($1, $2, 'Negativo [Ensayo]', -5)`,
        [menuId, catId],
      ),
    ).rejects.toThrow(/check constraint/);

    await expect(
      client.query(
        `INSERT INTO catalog.producto (menu_id, categoria_id, nombre, precio_centavos, disponibilidad, existencias)
         VALUES ($1, $2, 'Sin stock [Ensayo]', 200, 'disponible', 0)`,
        [menuId, catId],
      ),
    ).rejects.toThrow(/producto_sin_existencias_agotado/);
  });

  test('menu_version y auditoria son estrictamente de solo inserción', async () => {
    const actor = randomUUID();
    const { rows: mRows } = await client.query<{ id: string }>(
      `INSERT INTO catalog.menu (nombre, creado_por) VALUES ('Inmutable [Ensayo]', $1) RETURNING id`,
      [actor],
    );
    const menuId = mRows[0]!.id;

    const { rows: vRows } = await client.query<{ id: string }>(
      `INSERT INTO catalog.menu_version (menu_id, numero, instantanea, resumen_cambios, publicada_por)
       VALUES ($1, 1, '{}'::jsonb, '{}'::jsonb, $2) RETURNING id`,
      [menuId, actor],
    );
    const versionId = vRows[0]!.id;

    await expect(
      client.query(`UPDATE catalog.menu_version SET numero = 2 WHERE id = $1`, [versionId]),
    ).rejects.toThrow(/solo inserción/);
    await expect(
      client.query(`DELETE FROM catalog.menu_version WHERE id = $1`, [versionId]),
    ).rejects.toThrow(/solo inserción/);

    const { rows: aRows } = await client.query<{ id: string }>(
      `INSERT INTO catalog.auditoria (entidad, entidad_id, accion, actor_id, actor_rol)
       VALUES ('menu', $1, 'crear', $2, 'admin') RETURNING id`,
      [menuId, actor],
    );
    const audId = aRows[0]!.id;

    await expect(
      client.query(`UPDATE catalog.auditoria SET accion = 'editar' WHERE id = $1`, [audId]),
    ).rejects.toThrow(/solo inserción/);
    await expect(
      client.query(`DELETE FROM catalog.auditoria WHERE id = $1`, [audId]),
    ).rejects.toThrow(/solo inserción/);
  });
});
