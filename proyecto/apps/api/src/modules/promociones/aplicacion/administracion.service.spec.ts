import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AuthError } from '../../identidad/index.js';
import type { EntradaPromocion } from '../admin.esquemas.js';
import type { AdministracionPromociones } from '../composicion.js';
import { TransicionNoPermitida } from '../dominio/promocion.js';
import type { Cotizacion, Promocion, SolicitudCotizacion } from '../dominio/tipos.js';
import {
  ConflictoVersion,
  CuponDuplicado,
  PromocionArchivada,
  PromocionNoEncontrada,
} from '../infraestructura/promociones.repository.js';
import {
  AdminPromocionesService,
  type CatalogoParaPromociones,
  type ProductoParaPromociones,
} from './administracion.service.js';

const ADMIN = 'admin-1';

const entrada: EntradaPromocion = {
  nombre: 'Navidad',
  valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
  alcance: { productoIds: ['cafe'], categoriaIds: [], menuIds: [] },
  inicio: '2026-12-20T00:00',
  fin: '2026-12-26T00:00',
};

const guardada: Promocion = {
  id: '11111111-1111-4111-8111-111111111111',
  nombre: 'Navidad',
  valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
  alcance: { productoIds: ['cafe'], categoriaIds: [], menuIds: [] },
  inicio: new Date('2026-12-20T05:00:00.000Z'),
  fin: new Date('2026-12-26T05:00:00.000Z'),
  prioridad: 0,
  acumulable: false,
  usos: 0,
  estado: 'activa',
  version: 1,
};

function administrarFalso() {
  return {
    crear: jest.fn<AdministracionPromociones['crear']>(() => Promise.resolve(guardada)),
    actualizar: jest.fn<AdministracionPromociones['actualizar']>(() =>
      Promise.resolve({ ...guardada, version: 2 }),
    ),
    cambiarEstado: jest.fn<AdministracionPromociones['cambiarEstado']>(() =>
      Promise.resolve({ ...guardada, estado: 'pausada', version: 2 }),
    ),
    obtener: jest.fn<AdministracionPromociones['obtener']>(() => Promise.resolve(guardada)),
    listar: jest.fn<AdministracionPromociones['listar']>(() => Promise.resolve([guardada])),
    historial: jest.fn<AdministracionPromociones['historial']>(() => Promise.resolve([])),
  };
}

const producto = (productoId: string): ProductoParaPromociones => ({
  productoId,
  precioBaseCentavos: 250,
  categoriaIds: ['calientes'],
  menuId: 'desayuno',
});

async function errorHttp(promesa: Promise<unknown>): Promise<AuthError> {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof AuthError) return error;
    throw error;
  }
  throw new Error('se esperaba un error HTTP');
}

describe('AdminPromocionesService (T010, T011, T022)', () => {
  let administrar: ReturnType<typeof administrarFalso>;
  let catalogo: Map<string, ProductoParaPromociones>;
  let cotizar: jest.Mock<(s: SolicitudCotizacion) => Promise<Cotizacion>>;
  let servicio: AdminPromocionesService;

  beforeEach(() => {
    administrar = administrarFalso();
    catalogo = new Map([
      ['cafe', producto('cafe')],
      ['sanduche', producto('sanduche')],
    ]);
    cotizar = jest.fn<(s: SolicitudCotizacion) => Promise<Cotizacion>>(() =>
      Promise.resolve({
        instante: '',
        lineas: [],
        subtotalCentavos: 0,
        descuentoCentavos: 0,
        totalCentavos: 0,
        promocionesAplicadas: [],
      }),
    );
    const fuente: CatalogoParaPromociones = { producto: (id) => Promise.resolve(catalogo.get(id)) };
    servicio = new AdminPromocionesService({
      administrar,
      cotizador: { cotizar },
      catalogo: fuente,
    });
  });

  it('crear convierte la hora local de Guayaquil a UTC y aplica los valores por defecto', async () => {
    const r = await servicio.crear(entrada, ADMIN);
    expect(administrar.crear).toHaveBeenCalledWith(
      {
        nombre: 'Navidad',
        valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
        alcance: { productoIds: ['cafe'], categoriaIds: [], menuIds: [] },
        inicio: new Date('2026-12-20T05:00:00.000Z'),
        fin: new Date('2026-12-26T05:00:00.000Z'),
        prioridad: 0,
        acumulable: false,
      },
      ADMIN,
    );
    expect(r).toMatchObject({
      id: guardada.id,
      inicio: '2026-12-20T05:00:00.000Z',
      inicioLocal: '2026-12-20T00:00',
      finLocal: '2026-12-26T00:00',
    });
  });

  it('pasa los campos opcionales y normaliza el cupón', async () => {
    await servicio.crear(
      {
        ...entrada,
        etiquetaFestividad: 'Navidad',
        prioridad: 5,
        acumulable: true,
        montoMinimoCentavos: 500,
        cupon: { codigo: 'navidad', limiteUsos: 10 },
      },
      ADMIN,
    );
    expect(administrar.crear.mock.calls[0]?.[0]).toMatchObject({
      etiquetaFestividad: 'Navidad',
      prioridad: 5,
      acumulable: true,
      montoMinimoCentavos: 500,
      cupon: { codigo: 'NAVIDAD', limiteUsos: 10 },
    });
  });

  it('US1.4: errores de dominio → 400 con todos los campos y cómo corregirlos', async () => {
    const e = await errorHttp(
      servicio.crear(
        {
          ...entrada,
          nombre: 'x',
          fin: '2026-12-19T00:00',
          alcance: { productoIds: [], categoriaIds: [], menuIds: [] },
        },
        ADMIN,
      ),
    );
    expect([e.status, e.codigo]).toEqual([400, 'datos_invalidos']);
    expect(e.options.campos?.map((c) => c.campo).sort()).toEqual(['alcance', 'fin', 'nombre']);
    expect(administrar.crear).not.toHaveBeenCalled();
  });

  it('una fecha que no existe en el calendario → 400 en ese campo', async () => {
    const e = await errorHttp(servicio.crear({ ...entrada, inicio: '2026-02-30T08:00' }, ADMIN));
    expect(e.options.campos?.[0]?.campo).toBe('inicio');
  });

  it('T011: un producto del alcance que no está en el catálogo → 400', async () => {
    const e = await errorHttp(
      servicio.crear(
        {
          ...entrada,
          alcance: { productoIds: ['cafe', 'fantasma'], categoriaIds: [], menuIds: [] },
        },
        ADMIN,
      ),
    );
    expect(e.options.campos).toEqual([
      {
        campo: 'alcance.productoIds',
        mensaje: expect.stringContaining('fantasma') as unknown as string,
      },
    ]);
    expect(administrar.crear).not.toHaveBeenCalled();
  });

  it('T011: también comprueba los productos de un combo', async () => {
    const combo: EntradaPromocion = {
      ...entrada,
      valor: {
        tipo: 'combo',
        productos: [
          { productoId: 'cafe', cantidad: 1 },
          { productoId: 'fantasma', cantidad: 1 },
        ],
        precioCentavos: 400,
      },
      alcance: { productoIds: [], categoriaIds: [], menuIds: [] },
    };
    const e = await errorHttp(servicio.crear(combo, ADMIN));
    expect(e.options.campos?.[0]?.campo).toBe('valor.productos');
  });

  it.each([
    ['no encontrada', new PromocionNoEncontrada('x'), 404, 'promocion_no_encontrada'],
    ['conflicto de versión', new ConflictoVersion(), 409, 'conflicto_version'],
    ['archivada', new PromocionArchivada(), 409, 'promocion_archivada'],
    ['cupón duplicado', new CuponDuplicado('NAVIDAD'), 409, 'cupon_duplicado'],
  ])('editar: %s → HTTP %p', async (_caso, error, status, codigo) => {
    administrar.actualizar.mockRejectedValueOnce(error);
    const e = await errorHttp(
      servicio.actualizar(guardada.id, { ...entrada, revisionEsperada: 1 }, ADMIN),
    );
    expect([e.status, e.codigo]).toEqual([status, codigo]);
  });

  it('editar pasa la revisión esperada y el actor', async () => {
    await servicio.actualizar(guardada.id, { ...entrada, revisionEsperada: 3 }, ADMIN);
    expect(administrar.actualizar.mock.calls[0]?.[0]).toBe(guardada.id);
    expect(administrar.actualizar.mock.calls[0]?.[1]).toBe(3);
    expect(administrar.actualizar.mock.calls[0]?.[3]).toBe(ADMIN);
  });

  it('cambiar de estado; una transición no permitida → 409', async () => {
    expect((await servicio.cambiarEstado(guardada.id, 'pausar', 1, ADMIN)).estado).toBe('pausada');
    expect(administrar.cambiarEstado).toHaveBeenCalledWith(guardada.id, 1, 'pausar', ADMIN);
    administrar.cambiarEstado.mockRejectedValueOnce(
      new TransicionNoPermitida('archivada', 'pausar'),
    );
    const e = await errorHttp(servicio.cambiarEstado(guardada.id, 'pausar', 2, ADMIN));
    expect([e.status, e.codigo]).toEqual([409, 'transicion_no_permitida']);
  });

  it('un error desconocido se propaga sin disfrazarlo', async () => {
    const caido = new Error('base de datos caída');
    administrar.listar.mockRejectedValueOnce(caido);
    await expect(servicio.listar({})).rejects.toBe(caido);
  });

  it('listar filtra y devuelve las fechas en UTC y en hora local', async () => {
    const r = await servicio.listar({ estado: 'activa', etiquetaFestividad: 'Navidad' });
    expect(administrar.listar).toHaveBeenCalledWith({
      estado: 'activa',
      etiquetaFestividad: 'Navidad',
    });
    expect(r[0]).toMatchObject({ fin: '2026-12-26T05:00:00.000Z', finLocal: '2026-12-26T00:00' });
  });

  it('el detalle incluye el historial; si no existe → 404', async () => {
    expect(await servicio.detalle(guardada.id)).toMatchObject({
      promocion: { id: guardada.id },
      historial: [],
    });
    administrar.obtener.mockResolvedValueOnce(undefined);
    expect((await errorHttp(servicio.detalle(guardada.id))).status).toBe(404);
  });

  it('T022/FR-013: simula con precios y categorías reales del catálogo, en el instante pedido', async () => {
    await servicio.simular(
      {
        instante: '2026-12-24T09:00',
        codigoCupon: 'NAVIDAD',
        lineas: [{ productoId: 'cafe', cantidad: 2 }],
      },
      ADMIN,
    );
    expect(cotizar).toHaveBeenCalledWith({
      lineas: [
        {
          productoId: 'cafe',
          categoriaIds: ['calientes'],
          menuId: 'desayuno',
          cantidad: 2,
          precioBaseCentavos: 250,
        },
      ],
      instante: new Date('2026-12-24T14:00:00.000Z'),
      codigoCupon: 'NAVIDAD',
      sujeto: ADMIN,
    });
  });

  it('simular con un producto que no está en el catálogo → 400', async () => {
    const e = await errorHttp(
      servicio.simular(
        { instante: '2026-12-24T09:00', lineas: [{ productoId: 'fantasma', cantidad: 1 }] },
        ADMIN,
      ),
    );
    expect(e.options.campos?.[0]?.campo).toBe('lineas');
    expect(cotizar).not.toHaveBeenCalled();
  });

  it('simular con un instante inválido → 400', async () => {
    const e = await errorHttp(
      servicio.simular(
        { instante: '2026-13-01T09:00', lineas: [{ productoId: 'cafe', cantidad: 1 }] },
        ADMIN,
      ),
    );
    expect(e.options.campos?.[0]?.campo).toBe('instante');
  });
});
