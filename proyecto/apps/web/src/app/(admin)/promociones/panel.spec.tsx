// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { PromocionHttp } from '../../../../../../packages/contracts/src/promociones.ts';
import * as api from './api-promociones.ts';
import { PromocionesAdminPanel } from './panel.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
  vi.restoreAllMocks();
});

const ID = '11111111-1111-4111-8111-111111111111';

const PROMO: PromocionHttp = {
  id: ID,
  nombre: 'Navidad 20 %',
  valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
  alcance: { productoIds: ['p1'], categoriaIds: [], menuIds: [] },
  inicio: '2026-12-20T05:00:00.000Z',
  fin: '2026-12-26T05:00:00.000Z',
  inicioLocal: '2026-12-20T00:00',
  finLocal: '2026-12-26T00:00',
  etiquetaFestividad: 'Navidad',
  prioridad: 0,
  acumulable: false,
  cupon: { codigo: 'NAVIDAD', limiteUsos: 50 },
  usos: 3,
  estado: 'activa',
  version: 4,
};

const DETALLE_MENU = {
  menu: { id: 'm1', nombre: 'Carta', estado: 'publicado' },
  horarios: [],
  categorias: [{ id: 'c1', menuId: 'm1', nombre: 'Bebidas', orden: 0 }],
  productos: [
    { id: 'p1', menuId: 'm1', categoriaId: 'c1', nombre: 'Café', precioCentavos: 250, orden: 0 },
  ],
};

interface Llamada {
  url: string;
  method: string;
  headers: Record<string, string>;
  body: unknown;
}

type Respuesta = { status: number; body: unknown };

/** Simula la API: sesión de admin con MFA, catálogo de un menú y las rutas que se le pasen. */
function simularApi(
  rutas: Record<string, (l: Llamada) => Respuesta>,
  sesion: unknown = { rol: 'admin', mfaVerificado: true, csrf: 'csrf-1' },
) {
  const llamadas: Llamada[] = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input);
      const llamada: Llamada = {
        url,
        method: init?.method ?? 'GET',
        headers: (init?.headers ?? {}) as Record<string, string>,
        body: typeof init?.body === 'string' ? JSON.parse(init.body) : undefined,
      };
      llamadas.push(llamada);
      const responder = (r: Respuesta) =>
        new Response(JSON.stringify(r.body), { status: r.status });
      if (url === '/api/auth/sesion') return responder({ status: 200, body: sesion });
      const ruta = rutas[`${llamada.method} ${url}`];
      if (ruta) return responder(ruta(llamada));
      if (url === '/api/admin/catalogo/menus')
        return responder({
          status: 200,
          body: { menus: [{ id: 'm1', nombre: 'Carta', estado: 'publicado' }] },
        });
      if (url === '/api/admin/catalogo/menus/m1')
        return responder({ status: 200, body: DETALLE_MENU });
      return responder({ status: 404, body: { codigo: 'no_encontrado', mensaje: 'No existe.' } });
    }),
  );
  return llamadas;
}

const campo = (id: string) => {
  const el = document.getElementById(id);
  if (!el) throw new Error(`Falta el campo #${id}`);
  return el as HTMLInputElement;
};

describe('PromocionesAdminPanel (T023)', () => {
  it('pide iniciar sesión como admin con segundo factor', async () => {
    simularApi({}, { rol: 'admin', mfaVerificado: false, csrf: 'x' });
    render(<PromocionesAdminPanel />);
    expect(await screen.findByText(/inicia sesión como administrador/)).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ir a iniciar sesión' })).toBeTruthy();
  });

  it('explica que el módulo no está habilitado cuando la API responde 404', async () => {
    simularApi({});
    render(<PromocionesAdminPanel />);
    expect(await screen.findByText(/no está habilitada todavía/)).toBeTruthy();
  });

  it('lista las promociones con su estado, descuento, ventana y usos del cupón', async () => {
    simularApi({ 'GET /api/admin/promociones': () => ({ status: 200, body: [PROMO] }) });
    render(<PromocionesAdminPanel />);
    const titulo = await screen.findByRole('heading', { name: 'Navidad 20 %' });
    const item = titulo.closest('li') as HTMLElement;
    expect(within(item).getByText('Activa')).toBeTruthy();
    expect(within(item).getByText('Navidad')).toBeTruthy();
    expect(within(item).getByText(/Cupón NAVIDAD: 3 usos de 50/)).toBeTruthy();
    expect(within(item).getByRole('button', { name: 'Pausar' })).toBeTruthy();
    await waitFor(() => expect(within(item).getByText(/Café/)).toBeTruthy());
  });

  it('valida en el cliente y lleva los errores de la API a cada campo', async () => {
    const llamadas = simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [] }),
      'POST /api/admin/promociones': () => ({
        status: 400,
        body: {
          codigo: 'datos_invalidos',
          mensaje: 'Datos inválidos',
          campos: [{ campo: 'fin', mensaje: 'El fin debe ser posterior al inicio.' }],
        },
      }),
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva promoción' }));
    expect(document.activeElement?.textContent).toBe('Nueva promoción');

    fireEvent.click(screen.getByRole('button', { name: 'Crear promoción' }));
    await waitFor(() =>
      expect(campo('promo-porcentaje').getAttribute('aria-invalid')).toBe('true'),
    );
    expect(llamadas.some((l) => l.method === 'POST')).toBe(false);

    fireEvent.change(campo('promo-nombre'), { target: { value: 'Navidad 20 %' } });
    fireEvent.change(campo('promo-porcentaje'), { target: { value: '20' } });
    fireEvent.change(campo('promo-inicio'), { target: { value: '2026-12-20T00:00' } });
    fireEvent.change(campo('promo-fin'), { target: { value: '2026-12-26T00:00' } });
    fireEvent.click(await screen.findByLabelText('Café'));
    fireEvent.click(screen.getByRole('button', { name: 'Crear promoción' }));

    await waitFor(() => expect(campo('promo-fin').getAttribute('aria-invalid')).toBe('true'));
    expect(screen.getAllByText('El fin debe ser posterior al inicio.').length).toBeGreaterThan(0);
    const post = llamadas.find((l) => l.method === 'POST');
    expect(post?.headers['x-csrf-token']).toBe('csrf-1');
    expect(post?.body).toMatchObject({
      nombre: 'Navidad 20 %',
      valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
      alcance: { productoIds: ['p1'], categoriaIds: [], menuIds: [] },
      inicio: '2026-12-20T00:00',
      fin: '2026-12-26T00:00',
    });
  });

  it('avisa del conflicto de versión al editar', async () => {
    const llamadas = simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [PROMO] }),
      [`PUT /api/admin/promociones/${ID}`]: () => ({
        status: 409,
        body: { codigo: 'conflicto_version', mensaje: 'Conflicto' },
      }),
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Editar' }));
    expect(campo('promo-nombre').value).toBe('Navidad 20 %');
    fireEvent.click(screen.getByRole('button', { name: 'Guardar cambios' }));
    expect(await screen.findByText(/Otra persona cambió esta promoción/)).toBeTruthy();
    expect(llamadas.find((l) => l.method === 'PUT')?.body).toMatchObject({ revisionEsperada: 4 });
  });

  it('pide confirmación antes de archivar y envía la revisión esperada', async () => {
    let archivada = false;
    const llamadas = simularApi({
      'GET /api/admin/promociones': () => ({
        status: 200,
        body: [archivada ? { ...PROMO, estado: 'archivada', version: 5 } : PROMO],
      }),
      [`POST /api/admin/promociones/${ID}/archivar`]: () => {
        archivada = true;
        return { status: 200, body: { ...PROMO, estado: 'archivada', version: 5 } };
      },
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Archivar' }));
    const dialogo = await screen.findByRole('dialog');
    expect(within(dialogo).getByText(/ya no se puede reanudar ni editar/)).toBeTruthy();
    expect(llamadas.some((l) => l.url.endsWith('/archivar'))).toBe(false);

    fireEvent.click(within(dialogo).getByRole('button', { name: 'Archivar promoción' }));
    expect(await screen.findByText('Promoción «Navidad 20 %» archivada.')).toBeTruthy();
    expect(llamadas.find((l) => l.url.endsWith('/archivar'))?.body).toEqual({
      revisionEsperada: 4,
    });
    await waitFor(() => expect(screen.getByText('Archivada')).toBeTruthy());
    expect(screen.queryByRole('button', { name: 'Editar' })).toBeNull();
  });

  it('muestra el historial de cambios', async () => {
    simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [PROMO] }),
      [`GET /api/admin/promociones/${ID}`]: () => ({
        status: 200,
        body: {
          promocion: PROMO,
          historial: [
            {
              id: 1,
              promocionId: ID,
              actorId: 'abcdef12-0000-4000-8000-000000000000',
              accion: 'crear',
              antes: null,
              despues: {},
              creadoEn: '2026-12-01T15:00:00.000Z',
            },
          ],
        },
      }),
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Ver historial' }));
    expect(
      await screen.findByRole('heading', { name: 'Historial de «Navidad 20 %»' }),
    ).toBeTruthy();
    expect(screen.getByText('Creada')).toBeTruthy();
    expect(screen.getByText('abcdef12')).toBeTruthy();
  });

  it('simula un carrito en una fecha y muestra el total con descuento', async () => {
    const llamadas = simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [PROMO] }),
      'POST /api/admin/promociones/simular': () => ({
        status: 200,
        body: {
          instante: '2026-12-21T15:00:00.000Z',
          lineas: [
            {
              productoId: 'p1',
              cantidad: 2,
              precioBaseCentavos: 250,
              subtotalCentavos: 500,
              descuentoCentavos: 100,
              totalCentavos: 400,
              promociones: [{ promocionId: ID, nombre: 'Navidad 20 %', descuentoCentavos: 100 }],
            },
          ],
          subtotalCentavos: 500,
          descuentoCentavos: 100,
          totalCentavos: 400,
          promocionesAplicadas: [
            { promocionId: ID, nombre: 'Navidad 20 %', descuentoCentavos: 100 },
          ],
          cupon: { estado: 'aplicado', promocionId: ID },
        },
      }),
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Calcular precio' }));
    await waitFor(() => expect(screen.getByText('Elige la fecha y hora a simular.')).toBeTruthy());

    fireEvent.change(campo('sim-instante'), { target: { value: '2026-12-21T10:00' } });
    await waitFor(() =>
      expect(campo('sim-linea-0-producto').querySelectorAll('option').length).toBe(2),
    );
    fireEvent.change(campo('sim-linea-0-producto'), { target: { value: 'p1' } });
    fireEvent.change(campo('sim-linea-0-cantidad'), { target: { value: '2' } });
    fireEvent.change(campo('sim-cupon'), { target: { value: ' NAVIDAD ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Calcular precio' }));

    expect(await screen.findByRole('table')).toBeTruthy();
    // La sección y la caja desplazable de la tabla tienen nombres distintos (axe landmark-unique).
    expect(screen.getByRole('region', { name: 'Resultado de la simulación' })).toBeTruthy();
    expect(
      screen.getByRole('region', { name: 'Precio de cada producto con las promociones' }),
    ).toBeTruthy();
    expect(screen.getByText('El cupón se aplicó.')).toBeTruthy();
    expect(llamadas.find((l) => l.url.endsWith('/simular'))?.body).toEqual({
      instante: '2026-12-21T10:00',
      lineas: [{ productoId: 'p1', cantidad: 2 }],
      codigoCupon: 'NAVIDAD',
    });
  });
  it('crea una promoción, cierra el formulario y recarga la lista', async () => {
    let creada = false;
    simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: creada ? [PROMO] : [] }),
      'POST /api/admin/promociones': () => {
        creada = true;
        return { status: 201, body: PROMO };
      },
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Nueva promoción' }));
    fireEvent.change(campo('promo-nombre'), { target: { value: 'Navidad 20 %' } });
    fireEvent.change(campo('promo-porcentaje'), { target: { value: '20' } });
    fireEvent.click(screen.getByRole('button', { name: 'Crear promoción' }));
    expect(await screen.findByText('Promoción «Navidad 20 %» creada.')).toBeTruthy();
    expect(screen.queryByRole('heading', { name: 'Nueva promoción' })).toBeNull();
    expect(await screen.findByRole('heading', { name: 'Navidad 20 %' })).toBeTruthy();
  });

  it('filtra por estado y avisa si fallan el catálogo o la lista', async () => {
    const llamadas = simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [PROMO] }),
      'GET /api/admin/promociones?estado=pausada': () => ({
        status: 500,
        body: { codigo: 'error', mensaje: 'Fallo al filtrar.' },
      }),
      'GET /api/admin/catalogo/menus': () => ({
        status: 500,
        body: { codigo: 'error', mensaje: 'Catálogo caído.' },
      }),
    });
    render(<PromocionesAdminPanel />);
    expect(await screen.findByText('No se cargó el catálogo: Catálogo caído.')).toBeTruthy();
    fireEvent.click(screen.getByLabelText('Pausadas'));
    expect(await screen.findByText('Fallo al filtrar.')).toBeTruthy();
    expect(llamadas.some((l) => l.url === '/api/admin/promociones?estado=pausada')).toBe(true);
  });

  it('cancelar el archivado no envía nada y un fallo del historial se anuncia', async () => {
    const llamadas = simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [PROMO] }),
      [`GET /api/admin/promociones/${ID}`]: () => ({
        status: 500,
        body: { codigo: 'error', mensaje: 'No se pudo leer el historial.' },
      }),
    });
    render(<PromocionesAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Archivar' }));
    const dialogo = await screen.findByRole('dialog');
    fireEvent.click(within(dialogo).getByRole('button', { name: 'Cancelar' }));
    await waitFor(() => expect(screen.queryByRole('dialog')).toBeNull());
    expect(llamadas.some((l) => l.url.endsWith('/archivar'))).toBe(false);

    fireEvent.click(screen.getByRole('button', { name: 'Ver historial' }));
    expect(await screen.findByText('No se pudo leer el historial.')).toBeTruthy();
  });

  it('el simulador valida cantidades, muestra errores de la API y el cupón con mínimo', async () => {
    let intento = 0;
    simularApi({
      'GET /api/admin/promociones': () => ({ status: 200, body: [] }),
      'POST /api/admin/promociones/simular': () => {
        intento += 1;
        if (intento === 1)
          return {
            status: 400,
            body: {
              codigo: 'datos_invalidos',
              mensaje: 'Datos inválidos',
              campos: [{ campo: 'instante', mensaje: 'La fecha no es válida.' }],
            },
          };
        return {
          status: 201,
          body: {
            instante: '2026-12-21T15:00:00.000Z',
            lineas: [
              {
                productoId: 'p1',
                cantidad: 1,
                precioBaseCentavos: 250,
                subtotalCentavos: 250,
                descuentoCentavos: 0,
                totalCentavos: 250,
                promociones: [],
              },
            ],
            subtotalCentavos: 250,
            descuentoCentavos: 0,
            totalCentavos: 250,
            promocionesAplicadas: [],
            cupon: { estado: 'monto_minimo', faltanteCentavos: 500 },
          },
        };
      },
    });
    render(<PromocionesAdminPanel />);
    await waitFor(() =>
      expect(campo('sim-linea-0-producto').querySelectorAll('option').length).toBe(2),
    );
    fireEvent.change(campo('sim-instante'), { target: { value: '2026-12-21T10:00' } });
    fireEvent.change(campo('sim-linea-0-producto'), { target: { value: 'p1' } });
    fireEvent.change(campo('sim-linea-0-cantidad'), { target: { value: '0' } });
    fireEvent.click(screen.getByRole('button', { name: 'Calcular precio' }));
    expect(
      (await screen.findAllByText('Cada cantidad debe ser un entero desde 1.')).length,
    ).toBeGreaterThan(0);

    fireEvent.change(campo('sim-linea-0-cantidad'), { target: { value: '1' } });
    fireEvent.click(screen.getByRole('button', { name: 'Añadir otro producto' }));
    expect(campo('sim-linea-1-producto')).toBeTruthy();
    fireEvent.click(screen.getByRole('button', { name: 'Calcular precio' }));
    expect(await screen.findByText('La fecha no es válida.')).toBeTruthy();

    fireEvent.click(screen.getByRole('button', { name: 'Calcular precio' }));
    expect(await screen.findByText(/le faltan .+ para la compra mínima del cupón/)).toBeTruthy();
    expect(screen.getByText(/Ninguna promoción se aplica/)).toBeTruthy();
  });
});

describe('api-promociones', () => {
  it('ordena categorías y productos del catálogo y avisa si no hay conexión', async () => {
    simularApi({
      'GET /api/admin/catalogo/menus/m1': () => ({
        status: 200,
        body: {
          ...DETALLE_MENU,
          categorias: [
            { id: 'c2', menuId: 'm1', nombre: 'Postres', orden: 1 },
            { id: 'c1', menuId: 'm1', nombre: 'Bebidas', orden: 0 },
          ],
          productos: [
            { id: 'p2', categoriaId: 'c1', nombre: 'Té', precioCentavos: 200, orden: 1 },
            { id: 'p1', categoriaId: 'c1', nombre: 'Café', precioCentavos: 250, orden: 0 },
          ],
        },
      }),
    });
    const r = await api.catalogo();
    expect(r.ok && r.data[0]?.categorias.map((c) => c.nombre)).toEqual(['Bebidas', 'Postres']);
    expect(r.ok && r.data[0]?.categorias[0]?.productos.map((p) => p.id)).toEqual(['p1', 'p2']);

    vi.stubGlobal(
      'fetch',
      vi.fn(async () => Promise.reject(new TypeError('sin red'))),
    );
    const fallo = await api.listar();
    expect(fallo).toMatchObject({ ok: false, status: 0, error: { codigo: 'sin_conexion' } });
  });
});
