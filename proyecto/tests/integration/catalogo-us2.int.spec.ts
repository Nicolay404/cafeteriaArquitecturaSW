import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { IMAGEN_MAX_BYTES } from '../../packages/contracts/src/catalogo.js';
import type {
  MenuDetalleAdmin,
  MenuPublicoResponse,
} from '../../packages/contracts/src/catalogo.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { PNG_VALIDO, crearEntornoCatalogo } from './catalogo-test-helpers.js';

describe('T014 — US2: crear borrador, subir imagen, previsualizar y publicar en < 10 s', () => {
  let infrastructure: Infrastructure;
  let env: Awaited<ReturnType<typeof crearEntornoCatalogo>>;

  beforeAll(async () => {
    infrastructure = await startInfrastructure();
    env = await crearEntornoCatalogo(infrastructure);
  });

  afterAll(async () => {
    await env?.close();
    await infrastructure?.stop();
  });

  test('flujo completo de borrador, validaciones FR-004, previsualización, publicación y permisos', async () => {
    const admin = await env.crearAdminConMfa('admin-us2@ejemplo.com');
    const personal = await env.crearPersonalConMfa('personal-us2@ejemplo.com');

    // Personal no puede crear menús (403).
    const denegado = await env.api('/api/admin/catalogo/menus', {
      method: 'POST',
      actor: personal,
      body: { nombre: 'No permitido' },
    });
    expect(denegado.status).toBe(403);

    // 1. Crear menú en borrador: invisible para clientes.
    const creadoRes = await env.api('/api/admin/catalogo/menus', {
      method: 'POST',
      actor: admin,
      body: { nombre: 'Carta tarde [Ensayo]', descripcion: 'Borrador de ensayo' },
    });
    expect(creadoRes.status).toBe(201);
    const detalle = creadoRes.body as unknown as MenuDetalleAdmin;
    expect(detalle.menu.estado).toBe('borrador');

    const tiendaAntes = (await env.api('/api/catalogo/menu'))
      .body as unknown as MenuPublicoResponse;
    expect(tiendaAntes.menusVigentes).toEqual([]);

    // 2. Crear categoría y producto incompleto (sin imagen, sin alt, sin alérgenos).
    const catRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/categorias`, {
      method: 'POST',
      actor: admin,
      body: { nombre: 'Cafés [Ensayo]', orden: 0, revisionEsperada: detalle.menu.revision },
    });
    expect(catRes.status).toBe(201);
    const catId = (catRes.body['categoria'] as { id: string }).id;
    const revTrasCat = catRes.body['menuRevision'] as number;

    const prodRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/productos`, {
      method: 'POST',
      actor: admin,
      body: {
        categoriaId: catId,
        nombre: 'Espresso [Ensayo]',
        descripcion: 'Shot simple de ensayo',
        precioCentavos: 225,
      },
    });
    expect(prodRes.status).toBe(201);
    const prod = prodRes.body['producto'] as { id: string; revision: number };
    let menuRev = prodRes.body['menuRevision'] as number;
    expect(menuRev).toBe(revTrasCat + 1);

    // 3. Intentar publicar sin imagen/alt/alérgenos -> bloqueado (422).
    const pubBloqueada = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin,
      body: { revisionEsperada: menuRev },
    });
    expect(pubBloqueada.status).toBe(422);
    expect(pubBloqueada.body['codigo']).toBe('publicacion_incompleta');
    expect((pubBloqueada.body['campos'] as unknown[]).length).toBe(3);

    // 4. Subir imagen: rechaza falsificada y > 2 MiB; acepta PNG real.
    const falsa = await env.subirImagen(admin, Buffer.from('<svg></svg>'), 'image/png');
    expect(falsa.status).toBe(400);
    const grande = await env.subirImagen(
      admin,
      Buffer.concat([PNG_VALIDO, Buffer.alloc(IMAGEN_MAX_BYTES)]),
      'image/png',
    );
    expect(grande.status).toBe(413);

    const imgOk = await env.subirImagen(admin, PNG_VALIDO, 'image/png');
    expect(imgOk.status).toBe(201);
    const imagenId = imgOk.body['id'] as string;

    // 5. Completar producto con imagen, texto alternativo y alérgenos declarados ([]).
    const editProd = await env.api(`/api/admin/catalogo/productos/${prod.id}`, {
      method: 'PATCH',
      actor: admin,
      body: {
        revisionEsperada: prod.revision,
        imagenId,
        textoAlternativo: 'Taza pequeña de espresso de ensayo',
        alergenos: [],
      },
    });
    expect(editProd.status).toBe(200);
    menuRev = editProd.body['menuRevision'] as number;

    // 6. Previsualizar borrador antes de publicar (US2.4).
    const prev = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/previsualizacion`, {
      actor: admin,
    });
    expect(prev.status).toBe(200);
    expect(prev.body['erroresPublicacion']).toEqual([]);
    const vista = prev.body['vistaCliente'] as MenuPublicoResponse;
    expect(vista.categorias[0]!.productos[0]!.nombre).toBe('Espresso [Ensayo]');

    // 7. Publicar y comprobar visibilidad pública en < 10 s (SC-002).
    const inicio = performance.now();
    const pubOk = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin,
      body: { revisionEsperada: menuRev },
    });
    expect(pubOk.status).toBe(200);
    const tiendaDespues = (await env.api('/api/catalogo/menu'))
      .body as unknown as MenuPublicoResponse;
    const elapsedMs = performance.now() - inicio;

    expect(elapsedMs).toBeLessThan(10_000);
    expect(tiendaDespues.menusVigentes.map((m) => m.nombre)).toEqual(['Carta tarde [Ensayo]']);
    expect(tiendaDespues.categorias[0]!.productos[0]!.precioCentavos).toBe(225);

    // 8. Editar menú, categoría, eliminar categoría vacía y retirar menú (cobertura CRUD completa).
    const revTrasPub = (pubOk.body['menu'] as { revision: number }).revision;
    const editMenu = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}`, {
      method: 'PATCH',
      actor: admin,
      body: { revisionEsperada: revTrasPub, descripcion: 'Descripción actualizada' },
    });
    expect(editMenu.status).toBe(200);
    let revActual = (editMenu.body['menu'] as { revision: number }).revision;

    const editCat = await env.api(`/api/admin/catalogo/categorias/${catId}`, {
      method: 'PATCH',
      actor: admin,
      body: { revisionEsperada: revActual, nombre: 'Cafés Especiales [Ensayo]' },
    });
    expect(editCat.status).toBe(200);
    revActual = editCat.body['menuRevision'] as number;

    const catExtra = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/categorias`, {
      method: 'POST',
      actor: admin,
      body: { nombre: 'Temporal [Ensayo]', orden: 1, revisionEsperada: revActual },
    });
    revActual = catExtra.body['menuRevision'] as number;
    const catExtraId = (catExtra.body['categoria'] as { id: string }).id;

    const delCat = await env.api(`/api/admin/catalogo/categorias/${catExtraId}`, {
      method: 'DELETE',
      actor: admin,
      body: { revisionEsperada: revActual },
    });
    expect(delCat.status).toBe(204);

    const retirar = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/retirar`, {
      method: 'POST',
      actor: admin,
      body: { revisionEsperada: revActual + 1 },
    });
    expect(retirar.status).toBe(200);
    const tiendaRetirada = (await env.api('/api/catalogo/menu'))
      .body as unknown as MenuPublicoResponse;
    expect(tiendaRetirada.menusVigentes).toEqual([]);
  });
});
