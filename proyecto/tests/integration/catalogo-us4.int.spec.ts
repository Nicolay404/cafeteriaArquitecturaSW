import { afterAll, beforeAll, describe, expect, test } from '@jest/globals';
import { randomUUID } from 'node:crypto';
import type {
  MenuDetalleAdmin,
  MenuPublicoResponse,
  ProductoDisponibilidadPersonal,
} from '../../packages/contracts/src/catalogo.js';
import { startInfrastructure } from './infrastructure.fixture.js';
import type { Infrastructure } from './infrastructure.fixture.js';
import { PNG_VALIDO, crearEntornoCatalogo } from './catalogo-test-helpers.js';

describe('T023 — US4: disponibilidad del día, existencias y denegación de precios al personal', () => {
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

  test('personal marca agotado/disponible y ajusta existencias, DescuentoExistencias agota al llegar a 0 y 403 al editar precio', async () => {
    const admin = await env.crearAdminConMfa('admin-us4@ejemplo.com');
    const personal = await env.crearPersonalConMfa('personal-us4@ejemplo.com');

    const img = await env.subirImagen(admin, PNG_VALIDO, 'image/png');
    const imagenId = img.body['id'] as string;

    const menuRes = await env.api('/api/admin/catalogo/menus', {
      method: 'POST',
      actor: admin,
      body: { nombre: 'Carta US4 [Ensayo]', descripcion: '' },
    });
    const detalle = menuRes.body as unknown as MenuDetalleAdmin;
    const catRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/categorias`, {
      method: 'POST',
      actor: admin,
      body: { nombre: 'Repostería [Ensayo]', orden: 0, revisionEsperada: detalle.menu.revision },
    });
    const catId = (catRes.body['categoria'] as { id: string }).id;

    const prodRes = await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/productos`, {
      method: 'POST',
      actor: admin,
      body: {
        categoriaId: catId,
        nombre: 'Galleta de avena [Ensayo]',
        descripcion: 'Horneada de ensayo',
        precioCentavos: 150,
        imagenId,
        textoAlternativo: 'Galleta de avena de ensayo',
        alergenos: ['gluten'],
        existencias: 4,
      },
    });
    const prod = prodRes.body['producto'] as { id: string; revision: number };
    const menuRevTrasProd = prodRes.body['menuRevision'] as number;

    await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/publicar`, {
      method: 'POST',
      actor: admin,
      body: { revisionEsperada: menuRevTrasProd },
    });

    // Añadir un producto al borrador sin publicar (#5): el personal NO debe verlo.
    await env.api(`/api/admin/catalogo/menus/${detalle.menu.id}/productos`, {
      method: 'POST',
      actor: admin,
      body: {
        categoriaId: catId,
        nombre: 'Borrador oculto [Ensayo]',
        descripcion: 'Sin publicar',
        precioCentavos: 200,
      },
    });

    // 1. Personal consulta la lista operativa: solo ve el producto publicado, nunca el borrador.
    const listaRes = await env.api('/api/personal/catalogo/disponibilidad', { actor: personal });
    expect(listaRes.status).toBe(200);
    const productos = listaRes.body['productos'] as ProductoDisponibilidadPersonal[];
    expect(productos.map((p) => p.id)).toEqual([prod.id]);

    // 2. Personal intenta cambiar precio por la ruta admin -> 403 y evento acceso_denegado.
    const hackPrecio = await env.api(`/api/admin/catalogo/productos/${prod.id}`, {
      method: 'PATCH',
      actor: personal,
      body: { revisionEsperada: prod.revision, precioCentavos: 10 },
    });
    expect(hackPrecio.status).toBe(403);
    const { rows: secEvents } = await env.pool.query<{ tipo: string }>(
      `SELECT tipo FROM identity.evento_seguridad WHERE tipo = 'acceso_denegado'`,
    );
    expect(secEvents.length).toBeGreaterThanOrEqual(1);

    // 3. Personal intenta inyectar precioCentavos en la ruta de disponibilidad -> 400 (strict).
    const hackCampo = await env.api(`/api/personal/catalogo/productos/${prod.id}/disponibilidad`, {
      method: 'PATCH',
      actor: personal,
      body: { disponibilidad: 'agotado', precioCentavos: 5 },
    });
    expect(hackCampo.status).toBe(400);

    // 4. Personal marca agotado -> reflejado en /api/catalogo/menu en < 10 s.
    const inicio = performance.now();
    const agotar = await env.api(`/api/personal/catalogo/productos/${prod.id}/disponibilidad`, {
      method: 'PATCH',
      actor: personal,
      body: { disponibilidad: 'agotado' },
    });
    expect(agotar.status).toBe(200);
    const tiendaAgotado = (await env.api('/api/catalogo/menu'))
      .body as unknown as MenuPublicoResponse;
    expect(performance.now() - inicio).toBeLessThan(10_000);
    expect(tiendaAgotado.categorias[0]!.productos[0]!.disponible).toBe(false);
    expect(tiendaAgotado.categorias[0]!.productos[0]!.estadoTexto).toBe('Agotado — no disponible');

    // 5. Personal repone 3 existencias y marca disponible.
    const reponer = await env.api(`/api/personal/catalogo/productos/${prod.id}/disponibilidad`, {
      method: 'PATCH',
      actor: personal,
      body: { disponibilidad: 'disponible', existencias: 3 },
    });
    expect(reponer.status).toBe(200);
    const revOperativaAntesVenta = (reponer.body['producto'] as { revision: number }).revision;

    // #7: descontarPorVenta rechaza producto inexistente (404) y existencias insuficientes (409).
    await expect(
      env.created.disponibilidad.descontarPorVenta(
        [{ productoId: randomUUID(), cantidad: 1 }],
        randomUUID(),
      ),
    ).rejects.toThrow(/no existe/);

    await expect(
      env.created.disponibilidad.descontarPorVenta(
        [{ productoId: prod.id, cantidad: 5 }],
        randomUUID(),
      ),
    ).rejects.toThrow(/existencias suficientes/);

    // 6. Puerto DescuentoExistencias (Spec #6): descuenta 2 unidades (queda 1) y es idempotente por pedidoId.
    const pedido1 = randomUUID();
    const desc1 = await env.created.disponibilidad.descontarPorVenta(
      [{ productoId: prod.id, cantidad: 2 }],
      pedido1,
    );
    expect(desc1.aplicados).toEqual([
      { productoId: prod.id, existenciasRestantes: 1, agotado: false },
    ]);
    const desc1Repetido = await env.created.disponibilidad.descontarPorVenta(
      [{ productoId: prod.id, cantidad: 2 }],
      pedido1,
    );
    expect(desc1Repetido).toEqual(desc1);

    // #7: actualizarDisponibilidad con revisión vieja tras la venta falla con 409 (no pisa la venta).
    const pisaVenta = await env.api(`/api/personal/catalogo/productos/${prod.id}/disponibilidad`, {
      method: 'PATCH',
      actor: personal,
      body: {
        disponibilidad: 'disponible',
        existencias: 10,
        revisionEsperada: revOperativaAntesVenta,
      },
    });
    expect(pisaVenta.status).toBe(409);

    // Descontar la última unidad -> pasa a agotado automáticamente.
    const desc2 = await env.created.disponibilidad.descontarPorVenta(
      [{ productoId: prod.id, cantidad: 1 }],
      randomUUID(),
    );
    expect(desc2.aplicados).toEqual([
      { productoId: prod.id, existenciasRestantes: 0, agotado: true },
    ]);

    const tiendaTrasVenta = (await env.api('/api/catalogo/menu'))
      .body as unknown as MenuPublicoResponse;
    expect(tiendaTrasVenta.categorias[0]!.productos[0]!.disponible).toBe(false);
    expect(tiendaTrasVenta.categorias[0]!.productos[0]!.existencias).toBe(0);

    // #5: eliminar el producto en el borrador SIN publicar NO altera su disponibilidad publicada (sigue agotado).
    const delBorrador = await env.api(`/api/admin/catalogo/productos/${prod.id}`, {
      method: 'DELETE',
      actor: admin,
      body: { revisionEsperada: prod.revision },
    });
    expect(delBorrador.status).toBe(204);
    const tiendaTrasBorrarBorrador = (await env.api('/api/catalogo/menu'))
      .body as unknown as MenuPublicoResponse;
    expect(tiendaTrasBorrarBorrador.categorias[0]!.productos[0]!.disponible).toBe(false);
  });
});
