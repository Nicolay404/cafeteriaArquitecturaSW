import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import type {
  AuditoriaRegistroAdmin,
  MenuDetalleAdmin,
  MenuPublicoResponse,
  VersionResumenAdmin,
} from '../../packages/contracts/src/catalogo.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { PNG_VALIDO, crearEntornoCatalogo } from './catalogo-test-helpers.js';

describe('T019 — US3: versionado inmutable, conflicto 409, restauración y auditoría', () => {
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

  test('crea v2 al cambiar precio sin alterar v1, detecta conflicto 409, restaura v1 como v3 y audita', async () => {
    const admin1 = await env.crearAdminConMfa('admin1-us3@ejemplo.com');
    const admin2 = await env.crearAdminConMfa('admin2-us3@ejemplo.com');

    const img = await env.subirImagen(admin1, PNG_VALIDO, 'image/png');
    expect(img.status).toBe(201);
    const imagenId = img.body['id'] as string;

    // Crear menú, categoría, producto y publicar v1 con precio 250 ($2,50).
    const menuRes = await env.api('/api/admin/catalogo/menus', {
      method: 'POST',
      actor: admin1,
      body: { nombre: 'Carta US3 [Ensayo]', descripcion: 'Versión inicial' },
    });
    const detalle = menuRes.body as unknown as MenuDetalleAdmin;

    const catRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/categorias`, {
      method: 'POST',
      actor: admin1,
      body: { nombre: 'Clásicos [Ensayo]', orden: 0, revisionEsperada: detalle.menu.revision },
    });
    const catId = (catRes.body['categoria'] as { id: string }).id;
    let menuRev = catRes.body['menuRevision'] as number;

    const prodRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/productos`, {
      method: 'POST',
      actor: admin1,
      body: {
        categoriaId: catId,
        nombre: 'Americano [Ensayo]',
        descripcion: 'Receta original de ensayo',
        precioCentavos: 250,
        imagenId,
        textoAlternativo: 'Taza de americano de ensayo',
        alergenos: [],
      },
    });
    const prod = prodRes.body['producto'] as { id: string; revision: number };
    menuRev = prodRes.body['menuRevision'] as number;

    const pub1 = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin1,
      body: { revisionEsperada: menuRev },
    });
    expect(pub1.status).toBe(200);
    menuRev = (pub1.body['menu'] as { revision: number }).revision;

    // Marcar producto como agotado en estado operativo para comprobar que restaurar NO lo revierte.
    const personal = await env.crearPersonalConMfa('personal-us3@ejemplo.com');
    const agotar = await env.api(`/api/personal/catalogo/productos/${prod.id}/disponibilidad`, {
      method: 'PATCH',
      actor: personal,
      body: { disponibilidad: 'agotado' },
    });
    expect(agotar.status).toBe(200);

    // Edición concurrente (FR-011): admin1 y admin2 tienen prod.revision; admin1 guarda primero.
    const menuRevAntesDeEditar = menuRev;
    const editOk = await env.api(`/api/admin/catalogo/productos/${prod.id}`, {
      method: 'PATCH',
      actor: admin1,
      body: { revisionEsperada: prod.revision, precioCentavos: 375 },
    });
    expect(editOk.status).toBe(200);
    menuRev = editOk.body['menuRevision'] as number;
    const prodRevTrasEdit = (editOk.body['producto'] as { revision: number }).revision;

    // FR-011 (#8): admin2 con la revisión anterior del menú NO puede publicar cambios que no vio.
    const pubConRevVieja = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin2,
      body: { revisionEsperada: menuRevAntesDeEditar },
    });
    expect(pubConRevVieja.status).toBe(409);
    expect(pubConRevVieja.body['codigo']).toBe('conflicto_edicion');

    const editConflicto = await env.api(`/api/admin/catalogo/productos/${prod.id}`, {
      method: 'PATCH',
      actor: admin2,
      body: { revisionEsperada: prod.revision, precioCentavos: 999 },
    });
    expect(editConflicto.status).toBe(409);
    expect(editConflicto.body['codigo']).toBe('conflicto_edicion');

    // Publicar v2 con precio 375.
    const pub2 = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin1,
      body: { revisionEsperada: menuRev },
    });
    expect(pub2.status).toBe(200);
    menuRev = (pub2.body['menu'] as { revision: number }).revision;

    // La tienda muestra v2 (375), pero ConsultaCatalogo.obtenerVersion(menuId, 1) conserva v1 intacta (250).
    const tiendaV2 = (await env.api('/api/catalogo/menu')).body as unknown as MenuPublicoResponse;
    expect(tiendaV2.categorias[0]!.productos[0]!.precioCentavos).toBe(375);
    expect(tiendaV2.categorias[0]!.productos[0]!.disponible).toBe(false);

    const v1Inmutable = await env.created.catalogo.obtenerVersion(detalle.menu.id, 1);
    expect(v1Inmutable?.instantanea.categorias[0]!.productos[0]!.precioCentavos).toBe(250);
    expect(v1Inmutable?.instantanea.categorias[0]!.productos[0]!.descripcion).toBe(
      'Receta original de ensayo',
    );

    const productoVigente = await env.created.catalogo.obtenerProductoPublicado(prod.id);
    expect(productoVigente?.numeroVersion).toBe(2);
    expect(productoVigente?.precioCentavos).toBe(375);

    // Historial de versiones con autor, fecha y diff de precio (US3.4).
    const verRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/versiones`, {
      actor: admin1,
    });
    expect(verRes.status).toBe(200);
    const versiones = verRes.body['versiones'] as VersionResumenAdmin[];
    expect(versiones.map((v) => v.numero)).toEqual([2, 1]);
    expect(versiones[0]!.resumenCambios.cambios).toContainEqual(
      expect.objectContaining({ campo: 'precioCentavos', antes: 250, despues: 375 }),
    );

    // Restaurar v1 -> crea v3 con restauradaDesdeVersion = 1, la tienda vuelve a 250,
    // el producto sigue agotado y su revisión NO se reinicia a 1 (#6).
    const restRes = await env.api(
      `/api/admin/catalogo/menus/${detalle.menu.id}/versiones/1/restaurar`,
      {
        method: 'POST',
        actor: admin1,
        body: { revisionEsperada: menuRev },
      },
    );
    expect(restRes.status).toBe(200);
    const v3 = restRes.body['version'] as VersionResumenAdmin;
    expect(v3.numero).toBe(3);
    expect(v3.restauradaDesdeVersion).toBe(1);

    const tiendaV3 = (await env.api('/api/catalogo/menu')).body as unknown as MenuPublicoResponse;
    expect(tiendaV3.categorias[0]!.productos[0]!.precioCentavos).toBe(250);
    expect(tiendaV3.categorias[0]!.productos[0]!.disponible).toBe(false);

    const detTrasRest = (
      await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}`, { actor: admin1 })
    ).body as unknown as MenuDetalleAdmin;
    expect(detTrasRest.productos[0]!.revision).toBeGreaterThan(prodRevTrasEdit);

    // #7: Retirar el producto agotado en v4 y luego restaurar v1 (v5) -> sigue agotado.
    let revMenuActual = detTrasRest.menu.revision;
    const prod2Res = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/productos`, {
      method: 'POST',
      actor: admin1,
      body: {
        categoriaId: detTrasRest.categorias[0]!.id,
        nombre: 'Té temporal [Ensayo]',
        descripcion: 'Producto temporal para publicar v4 sin el agotado',
        precioCentavos: 200,
        imagenId: detTrasRest.productos[0]!.imagenId,
        textoAlternativo: 'Taza de té de ensayo',
        alergenos: [],
        orden: 1,
      },
    });
    expect(prod2Res.status).toBe(201);
    revMenuActual = prod2Res.body['menuRevision'] as number;

    const delProdRes = await env.api(`/api/admin/catalogo/productos/${prod.id}`, {
      method: 'DELETE',
      actor: admin1,
      body: { revisionEsperada: detTrasRest.productos[0]!.revision },
    });
    expect(delProdRes.status).toBe(204);
    revMenuActual += 1;

    const pub4 = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin1,
      body: { revisionEsperada: revMenuActual },
    });
    expect(pub4.status).toBe(200);
    revMenuActual = (pub4.body['menu'] as { revision: number }).revision;

    const rest5 = await env.api(
      `/api/admin/catalogo/menus/${detalle.menu.id}/versiones/1/restaurar`,
      {
        method: 'POST',
        actor: admin1,
        body: { revisionEsperada: revMenuActual },
      },
    );
    expect(rest5.status).toBe(200);

    const tiendaV5 = (await env.api('/api/catalogo/menu')).body as unknown as MenuPublicoResponse;
    expect(tiendaV5.categorias[0]!.productos[0]!.id).toBe(prod.id);
    expect(tiendaV5.categorias[0]!.productos[0]!.disponible).toBe(false);

    // Auditoría inmutable registra cambio de precio, publicaciones y restauración (FR-012).
    const audRes = await env.api('/api/admin/catalogo/auditoria?limite=50', { actor: admin1 });
    expect(audRes.status).toBe(200);
    const acciones = (audRes.body['registros'] as AuditoriaRegistroAdmin[]).map((r) => r.accion);
    expect(acciones).toEqual(expect.arrayContaining(['cambiar_precio', 'publicar', 'restaurar']));
  });
});
