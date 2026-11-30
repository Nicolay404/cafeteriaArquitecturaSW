import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import { fileURLToPath } from 'node:url';
import { Client } from 'pg';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { migrate } from '../../scripts/db/migrate.js';
import { setFlag } from '../../scripts/flags-set.js';
import { createApp } from '../../apps/api/src/composition/app.js';
import type { MenuPublicoResponse } from '../../packages/contracts/src/catalogo.js';

const migrationsDir = fileURLToPath(new URL('../../infra/migrations/', import.meta.url));
const PNG_BYTES = Buffer.from([
  0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00, 0x00, 0x0d, 0x49, 0x48, 0x44, 0x52,
]);

describe('US1 — consulta pública del menú e imágenes seguras (integración)', () => {
  let infrastructure: Infrastructure;
  let dbUrl = '';
  let pg: Client;
  let baseUrl = '';
  let clockMs = Date.parse('2026-11-30T13:30:00.000Z'); // Lunes 08:30 America/Guayaquil
  let appBundle: Awaited<ReturnType<typeof createApp>>;
  const flagsPrefix = `cafeteria:test:us1:${randomUUID()}:flags`;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    const dbName = `us1_${randomUUID().replaceAll('-', '')}`;
    const admin = new Client({ connectionString: infrastructure.databaseUrl });
    await admin.connect();
    await admin.query(`CREATE DATABASE ${dbName}`);
    await admin.end();
    const parsed = new URL(infrastructure.databaseUrl);
    parsed.pathname = `/${dbName}`;
    dbUrl = parsed.toString();
    await migrate({ databaseUrl: dbUrl, directory: migrationsDir });
    pg = new Client({ connectionString: dbUrl });
    await pg.connect();

    appBundle = await createApp({
      appEnv: 'local',
      version: 'us1-test',
      webOrigin: 'http://localhost:3000',
      databaseUrl: dbUrl,
      redisUrl: infrastructure.redisUrl,
      rabbitmqUrl: infrastructure.rabbitmqUrl,
      flagsPrefix,
      smtpHost: '127.0.0.1',
      smtpPort: 1025,
      piiKeys: { 1: 'solo_pruebas_locales_clave_pii_version_1' },
      piiIndexKey: 'solo_pruebas_locales_clave_indice_correo',
      sessionSecret: 'solo_pruebas_locales_secreto_de_sesion',
      hibpEnabled: false,
      cafeTimezone: 'America/Guayaquil',
      clock: () => clockMs,
    });
    await appBundle.app.listen(0, '127.0.0.1');
    baseUrl = await appBundle.app.getUrl();
  });

  afterAll(async () => {
    await appBundle?.app.close();
    await pg?.end();
    await infrastructure?.stop();
  });

  test('con el flag apagado devuelve 404 y al encenderlo sirve el menú público con filtros, horarios e imágenes', async () => {
    const apagado = await fetch(`${baseUrl}/api/catalogo/menu`);
    expect(apagado.status).toBe(404);

    await setFlag({
      redisUrl: infrastructure.redisUrl,
      prefix: flagsPrefix,
      key: 'catalogo-habilitado',
      enabled: true,
    });

    // Subir una imagen de ensayo mediante el servicio real (bytea en PostgreSQL).
    const actor = randomUUID();
    const subida = await appBundle.imagenes.subir(PNG_BYTES, 'image/png', actor);

    // Sembrar un menú de desayuno publicado (07:00-11:00 lunes) y un menú en borrador (invisible).
    const menuId = randomUUID();
    const catId = randomUUID();
    const prodOkId = randomUUID();
    const prodAgotadoId = randomUUID();
    const prodLecheId = randomUUID();

    await pg.query(
      `INSERT INTO catalog.menu (id, nombre, descripcion, estado, creado_por)
       VALUES ($1, 'Desayuno [Ensayo]', 'Menú de mañana de ensayo', 'publicado', $2)`,
      [menuId, actor],
    );
    await pg.query(
      `INSERT INTO catalog.categoria (id, menu_id, nombre, orden)
       VALUES ($1, $2, 'Bebidas [Ensayo]', 0)`,
      [catId, menuId],
    );
    await pg.query(
      `INSERT INTO catalog.producto
         (id, menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id, texto_alternativo, alergenos, disponibilidad, existencias, orden)
       VALUES
         ($1, $4, $5, 'Café filtrado [Ensayo]', 'Taza de ensayo', 250, $6, 'Taza de café de ensayo', '{}', 'disponible', NULL, 0),
         ($2, $4, $5, 'Croissant [Ensayo]', 'Horneado de ensayo', 300, $6, 'Croissant de ensayo', '{gluten}', 'agotado', 0, 1),
         ($3, $4, $5, 'Latte [Ensayo]', 'Con leche de ensayo', 350, $6, 'Vaso de latte de ensayo', '{leche}', 'disponible', 5, 2)`,
      [prodOkId, prodAgotadoId, prodLecheId, menuId, catId, subida.id],
    );
    const instantanea = {
      menuId,
      nombre: 'Desayuno [Ensayo]',
      descripcion: 'Menú de mañana de ensayo',
      horarios: [{ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }],
      categorias: [
        {
          id: catId,
          nombre: 'Bebidas [Ensayo]',
          orden: 0,
          productos: [
            {
              id: prodOkId,
              nombre: 'Café filtrado [Ensayo]',
              descripcion: 'Taza de ensayo',
              precioCentavos: 250,
              imagenNombre: subida.nombreArchivo,
              textoAlternativo: 'Taza de café de ensayo',
              alergenos: [],
              orden: 0,
            },
            {
              id: prodAgotadoId,
              nombre: 'Croissant [Ensayo]',
              descripcion: 'Horneado de ensayo',
              precioCentavos: 300,
              imagenNombre: subida.nombreArchivo,
              textoAlternativo: 'Croissant de ensayo',
              alergenos: ['gluten'],
              orden: 1,
            },
            {
              id: prodLecheId,
              nombre: 'Latte [Ensayo]',
              descripcion: 'Con leche de ensayo',
              precioCentavos: 350,
              imagenNombre: subida.nombreArchivo,
              textoAlternativo: 'Vaso de latte de ensayo',
              alergenos: ['leche'],
              orden: 2,
            },
          ],
        },
      ],
    };
    const { rows: vRows } = await pg.query<{ id: string }>(
      `INSERT INTO catalog.menu_version (menu_id, numero, instantanea, resumen_cambios, publicada_por)
       VALUES ($1, 1, $2::jsonb, '{"tipo":"publicacion_inicial","restauradaDesdeVersion":null,"cambios":[]}'::jsonb, $3)
       RETURNING id`,
      [menuId, JSON.stringify(instantanea), actor],
    );
    await pg.query(
      `INSERT INTO catalog.producto_operativo
         (producto_id, menu_id, menu_nombre, categoria_nombre, nombre, disponibilidad, existencias)
       VALUES
         ($1, $4, 'Desayuno [Ensayo]', 'Bebidas [Ensayo]', 'Café filtrado [Ensayo]', 'disponible', NULL),
         ($2, $4, 'Desayuno [Ensayo]', 'Bebidas [Ensayo]', 'Croissant [Ensayo]', 'agotado', 0),
         ($3, $4, 'Desayuno [Ensayo]', 'Bebidas [Ensayo]', 'Latte [Ensayo]', 'disponible', 5)`,
      [prodOkId, prodAgotadoId, prodLecheId, menuId],
    );
    await pg.query(`UPDATE catalog.menu SET version_actual_id = $1 WHERE id = $2`, [
      vRows[0]!.id,
      menuId,
    ]);
    // Menú en borrador: nunca debe aparecer en la tienda pública.
    await pg.query(
      `INSERT INTO catalog.menu (nombre, estado, creado_por) VALUES ('Borrador oculto [Ensayo]', 'borrador', $1)`,
      [actor],
    );
    await appBundle.catalogoCache.invalidar();

    // 1. Consulta en horario vigente (lunes 08:30 local).
    const res = await fetch(`${baseUrl}/api/catalogo/menu`);
    expect(res.status).toBe(200);
    expect(res.headers.get('cache-control')).toBe('public, max-age=5, stale-while-revalidate=5');
    const body = (await res.json()) as MenuPublicoResponse;
    expect(body.moneda).toBe('USD');
    expect(body.menusVigentes.map((m) => m.nombre)).toEqual(['Desayuno [Ensayo]']);
    expect(body.categorias).toHaveLength(1);
    expect(body.categorias[0]!.productos).toHaveLength(3);
    const agotado = body.categorias[0]!.productos.find((p) => p.id === prodAgotadoId)!;
    expect(agotado.disponible).toBe(false);
    expect(agotado.estadoTexto).toBe('Agotado — no disponible');

    // 2. Filtro excluyendo leche.
    const sinLecheRes = await fetch(`${baseUrl}/api/catalogo/menu?excluirAlergenos=leche`);
    expect(sinLecheRes.status).toBe(200);
    const sinLeche = (await sinLecheRes.json()) as MenuPublicoResponse;
    expect(sinLeche.categorias[0]!.productos.map((p) => p.id)).toEqual([prodOkId, prodAgotadoId]);

    // 3. Consulta fuera de horario (lunes 12:30 local -> próximo lunes 07:00-11:00).
    clockMs = Date.parse('2026-11-30T17:30:00.000Z');
    const fueraRes = await fetch(`${baseUrl}/api/catalogo/menu`);
    const fuera = (await fueraRes.json()) as MenuPublicoResponse;
    expect(fuera.menusVigentes).toEqual([]);
    expect(fuera.proximosMenus).toHaveLength(1);
    expect(fuera.proximosMenus[0]!.proximaDisponibilidadTexto).toContain('07:00');

    // 4. Servicio seguro de imagen (nosniff, CSP, immutable) y rechazo de nombres inválidos.
    const imgRes = await fetch(`${baseUrl}${subida.url}`);
    expect(imgRes.status).toBe(200);
    expect(imgRes.headers.get('content-type')).toBe('image/png');
    expect(imgRes.headers.get('x-content-type-options')).toBe('nosniff');
    expect(imgRes.headers.get('content-security-policy')).toBe("default-src 'none'");
    expect(imgRes.headers.get('cache-control')).toBe('public, max-age=31536000, immutable');
    const bytes = Buffer.from(await imgRes.arrayBuffer());
    expect(bytes.equals(PNG_BYTES)).toBe(true);

    const traversal = await fetch(`${baseUrl}/api/catalogo/imagenes/..%2Fsecreto.png`);
    expect(traversal.status).toBe(404);
  });
});
