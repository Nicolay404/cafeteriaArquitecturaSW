import { beforeEach, describe, expect, it } from '@jest/globals';
import { CotizadorPromociones, type FuentePromociones } from '../../promociones/index.js';
import { ProductoNoDisponible, NadaQueDeshacer } from '../dominio/carrito.js';
import type { Carrito } from '../dominio/tipos.js';
import { CarritoService } from './carrito.service.js';
import {
  ConflictoCarrito,
  type AlmacenCarritos,
  type CatalogoParaCarrito,
  type ProductoParaCarrito,
} from './puertos.js';

type Promocion = Awaited<ReturnType<FuentePromociones['candidatas']>>[number];

const T0 = new Date('2026-12-23T15:00:00.000Z');
const CUENTA = 'cuenta-1';

/** Almacén en memoria con la misma regla de versión que el real (research R3). */
class AlmacenEnMemoria implements AlmacenCarritos {
  readonly datos = new Map<string, Carrito>();
  conflictosPendientes = 0;
  caido = false;
  guardados = 0;

  obtener(cuentaId: string): Promise<Carrito | undefined> {
    return Promise.resolve(this.datos.get(cuentaId));
  }

  guardar(carrito: Carrito): Promise<Carrito> {
    if (this.caido) return Promise.reject(new Error('base de datos caída'));
    const actual = this.datos.get(carrito.cuentaId);
    if (this.conflictosPendientes > 0 || (actual?.version ?? 0) !== carrito.version) {
      this.conflictosPendientes = Math.max(0, this.conflictosPendientes - 1);
      return Promise.reject(new ConflictoCarrito());
    }
    const guardado = { ...carrito, version: carrito.version + 1 };
    this.datos.set(carrito.cuentaId, guardado);
    this.guardados += 1;
    return Promise.resolve(guardado);
  }

  borrar(cuentaId: string): Promise<void> {
    this.datos.delete(cuentaId);
    return Promise.resolve();
  }
}

function producto(
  productoId: string,
  cambios: Partial<ProductoParaCarrito> = {},
): ProductoParaCarrito {
  return {
    productoId,
    nombre: productoId === 'cafe' ? 'Café americano' : 'Pan de yuca',
    estado: 'disponible',
    precioBaseCentavos: productoId === 'cafe' ? 250 : 100,
    categoriaIds: productoId === 'cafe' ? ['calientes'] : ['panaderia'],
    menuId: 'desayuno',
    dentroDeHorario: true,
    ...cambios,
  };
}

const navidad: Promocion = {
  id: 'navidad',
  nombre: '20 % en bebidas calientes',
  valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
  alcance: { productoIds: [], categoriaIds: ['calientes'], menuIds: [] },
  inicio: new Date('2026-12-20T05:00:00.000Z'),
  fin: new Date('2026-12-26T05:00:00.000Z'),
  prioridad: 0,
  acumulable: false,
  usos: 0,
  estado: 'activa',
  version: 1,
};

describe('CarritoService (T006, T016)', () => {
  let almacen: AlmacenEnMemoria;
  let catalogo: Map<string, ProductoParaCarrito>;
  let promociones: Promocion[];
  let ahora: Date;
  let servicio: CarritoService;

  const crearServicio = () => {
    const fuente: CatalogoParaCarrito = {
      productos: (ids) =>
        Promise.resolve(
          new Map(
            ids.flatMap((id) => {
              const p = catalogo.get(id);
              return p ? [[id, p] as const] : [];
            }),
          ),
        ),
    };
    const precios = new CotizadorPromociones(
      { candidatas: () => Promise.resolve(promociones) },
      {
        limitador: {
          estaBloqueado: () => Promise.resolve(false),
          registrarFallo: () => Promise.resolve(),
        },
        reloj: () => ahora,
      },
    );
    return new CarritoService({ almacen, catalogo: fuente, precios, reloj: () => ahora });
  };

  beforeEach(() => {
    almacen = new AlmacenEnMemoria();
    catalogo = new Map([
      ['cafe', producto('cafe')],
      ['pan', producto('pan')],
    ]);
    promociones = [navidad];
    ahora = T0;
    servicio = crearServicio();
  });

  it('un cliente sin carrito ve uno vacío y no confirmable', async () => {
    expect(await servicio.ver(CUENTA)).toEqual({
      lineas: [],
      subtotalCentavos: 0,
      descuentoCentavos: 0,
      totalCentavos: 0,
      avisos: [],
      confirmable: false,
      puedeDeshacer: false,
      version: 0,
    });
  });

  it('US1.4: muestra precio original, descuento y final calculados en el servidor', async () => {
    await servicio.agregar(CUENTA, 'pan', 1);
    const v = await servicio.agregar(CUENTA, 'cafe', 2);
    expect(v.lineas).toEqual([
      {
        productoId: 'pan',
        nombre: 'Pan de yuca',
        cantidad: 1,
        precioBaseCentavos: 100,
        subtotalCentavos: 100,
        descuentoCentavos: 0,
        totalCentavos: 100,
        promociones: [],
        avisos: [],
      },
      {
        productoId: 'cafe',
        nombre: 'Café americano',
        cantidad: 2,
        precioBaseCentavos: 250,
        subtotalCentavos: 500,
        descuentoCentavos: 100,
        totalCentavos: 400,
        promociones: [
          { promocionId: 'navidad', nombre: '20 % en bebidas calientes', descuentoCentavos: 100 },
        ],
        avisos: [],
      },
    ]);
    expect(v).toMatchObject({
      subtotalCentavos: 600,
      descuentoCentavos: 100,
      totalCentavos: 500,
      confirmable: true,
    });
  });

  it.each([
    ['agotado', { estado: 'agotado' as const }],
    ['retirado', { estado: 'retirado' as const }],
    ['fuera de horario', { dentroDeHorario: false }],
  ])('no deja añadir un producto %s', async (_caso, cambio) => {
    catalogo.set('cafe', producto('cafe', cambio));
    await expect(servicio.agregar(CUENTA, 'cafe', 1)).rejects.toThrow(ProductoNoDisponible);
    expect(almacen.datos.size).toBe(0);
  });

  it('no deja añadir un producto que no existe en el catálogo', async () => {
    await expect(servicio.agregar(CUENTA, 'fantasma', 1)).rejects.toThrow(ProductoNoDisponible);
  });

  it('limita a las existencias y explica el ajuste', async () => {
    catalogo.set('pan', producto('pan', { existencias: 3 }));
    const v = await servicio.agregar(CUENTA, 'pan', 5);
    expect(v.ajuste).toEqual({ productoId: 'pan', cantidad: 3, motivo: 'existencias' });
    expect(v.lineas[0]?.cantidad).toBe(3);
  });

  it('US2.1: otro dispositivo (otra instancia) ve el mismo carrito', async () => {
    await servicio.agregar(CUENTA, 'cafe', 2);
    const otro = crearServicio();
    expect((await otro.ver(CUENTA)).lineas.map((l) => [l.productoId, l.cantidad])).toEqual([
      ['cafe', 2],
    ]);
  });

  it('US2.2: si otro dispositivo guardó antes, relee y aplica el cambio sin perder nada', async () => {
    await servicio.agregar(CUENTA, 'cafe', 1);
    almacen.conflictosPendientes = 2;
    const v = await servicio.agregar(CUENTA, 'pan', 1);
    expect(v.lineas.map((l) => l.productoId)).toEqual(['cafe', 'pan']);
  });

  it('tras varios conflictos seguidos se rinde con un error claro', async () => {
    almacen.conflictosPendientes = 10;
    await expect(servicio.agregar(CUENTA, 'cafe', 1)).rejects.toThrow(ConflictoCarrito);
  });

  it('US3.2: un cambio de precio se avisa una sola vez', async () => {
    await servicio.agregar(CUENTA, 'pan', 1);
    catalogo.set('pan', producto('pan', { precioBaseCentavos: 120 }));
    const primera = await servicio.ver(CUENTA);
    expect(primera.avisos).toEqual([
      {
        tipo: 'cambio_precio',
        productoId: 'pan',
        bloquea: false,
        precioAnteriorCentavos: 100,
        precioNuevoCentavos: 120,
      },
    ]);
    expect(primera.lineas[0]?.avisos).toHaveLength(1);
    expect((await servicio.ver(CUENTA)).avisos).toEqual([]);
  });

  it('US3.3: el fin de una promoción se avisa', async () => {
    await servicio.agregar(CUENTA, 'cafe', 1);
    ahora = new Date('2026-12-27T00:00:00.000Z');
    const v = await servicio.ver(CUENTA);
    expect(v.avisos).toEqual([
      { tipo: 'fin_promocion', productoId: 'cafe', bloquea: false, promocionId: 'navidad' },
    ]);
    expect(v.totalCentavos).toBe(250);
  });

  it('US3.1: un producto que se agota bloquea la confirmación; uno retirado sale del total', async () => {
    await servicio.agregar(CUENTA, 'cafe', 1);
    await servicio.agregar(CUENTA, 'pan', 1);
    catalogo.set('cafe', producto('cafe', { estado: 'agotado' }));
    catalogo.delete('pan');
    const v = await servicio.ver(CUENTA);
    expect(v.confirmable).toBe(false);
    expect(v.avisos.map((a) => [a.tipo, a.productoId])).toEqual([
      ['agotado', 'cafe'],
      ['retirado', 'pan'],
    ]);
    const pan = v.lineas.find((l) => l.productoId === 'pan');
    expect(pan).toMatchObject({ nombre: undefined, totalCentavos: 0, subtotalCentavos: 0 });
    expect(v.subtotalCentavos).toBe(250);
  });

  it('cambiar cantidad, quitar, deshacer y vaciar', async () => {
    await servicio.agregar(CUENTA, 'cafe', 1);
    await servicio.agregar(CUENTA, 'pan', 1);
    expect((await servicio.fijarCantidad(CUENTA, 'cafe', 3)).lineas[0]?.cantidad).toBe(3);
    const sinPan = await servicio.quitar(CUENTA, 'pan');
    expect(sinPan.lineas.map((l) => l.productoId)).toEqual(['cafe']);
    expect(sinPan.puedeDeshacer).toBe(true);
    expect((await servicio.deshacer(CUENTA)).lineas.map((l) => l.productoId)).toEqual([
      'cafe',
      'pan',
    ]);
    expect((await servicio.vaciar(CUENTA)).lineas).toEqual([]);
    expect((await servicio.deshacer(CUENTA)).lineas).toHaveLength(2);
    await expect(servicio.deshacer(CUENTA)).rejects.toThrow(NadaQueDeshacer);
  });

  it('fijar cantidad respeta las existencias actuales', async () => {
    await servicio.agregar(CUENTA, 'pan', 1);
    catalogo.set('pan', producto('pan', { existencias: 2 }));
    expect((await servicio.fijarCantidad(CUENTA, 'pan', 5)).ajuste?.cantidad).toBe(2);
  });

  it('fijar cantidad de un producto retirado no lo valida contra existencias', async () => {
    await servicio.agregar(CUENTA, 'pan', 2);
    catalogo.delete('pan');
    expect((await servicio.fijarCantidad(CUENTA, 'pan', 1)).lineas[0]?.cantidad).toBe(1);
  });

  it('cupón: se aplica, informa su estado y se puede quitar', async () => {
    promociones = [{ ...navidad, cupon: { codigo: 'NAVIDAD' } }];
    await servicio.agregar(CUENTA, 'cafe', 1);
    const con = await servicio.aplicarCupon(CUENTA, ' navidad ');
    expect(con.cupon).toEqual({ estado: 'aplicado', promocionId: 'navidad' });
    expect(con.codigoCupon).toBe('NAVIDAD');
    expect(con.totalCentavos).toBe(200);
    const sin = await servicio.quitarCupon(CUENTA);
    expect(sin.cupon).toBeUndefined();
    expect(sin.totalCentavos).toBe(250);
  });

  it('FR-003: un carrito con 30 días sin actividad se vacía y queda guardado vacío', async () => {
    await servicio.agregar(CUENTA, 'cafe', 1);
    ahora = new Date(T0.getTime() + 30 * 86_400_000);
    expect((await servicio.ver(CUENTA)).lineas).toEqual([]);
    expect(almacen.datos.get(CUENTA)?.lineas).toEqual([]);
  });
  it('un fallo del almacén que no es un conflicto se propaga, nunca se da por guardado', async () => {
    almacen.caido = true;
    await expect(servicio.agregar(CUENTA, 'cafe', 1)).rejects.toThrow('base de datos caída');
    almacen.caido = false;
    await servicio.agregar(CUENTA, 'cafe', 1);
    almacen.caido = true;
    catalogo.set('cafe', producto('cafe', { precioBaseCentavos: 300 }));
    await expect(servicio.ver(CUENTA)).rejects.toThrow('base de datos caída');
  });
  describe('CarritoApi para Pedidos (T017)', () => {
    it('paraConfirmar devuelve líneas, versión y cupón sin modificar el carrito', async () => {
      await servicio.agregar(CUENTA, 'cafe', 2);
      await servicio.aplicarCupon(CUENTA, 'navidad');
      catalogo.set('cafe', producto('cafe', { precioBaseCentavos: 300 }));
      const guardadosAntes = almacen.guardados;
      const c = await servicio.paraConfirmar(CUENTA);
      expect(c).toEqual({
        clienteId: CUENTA,
        version: almacen.datos.get(CUENTA)?.version,
        lineas: [{ productoId: 'cafe', cantidad: 2 }],
        codigoCupon: 'NAVIDAD',
        confirmable: true,
        avisos: [expect.objectContaining({ tipo: 'cambio_precio', productoId: 'cafe' })],
      });
      expect(almacen.guardados).toBe(guardadosAntes);
    });

    it('paraConfirmar explica por qué no se puede confirmar', async () => {
      expect(await servicio.paraConfirmar(CUENTA)).toMatchObject({
        lineas: [],
        confirmable: false,
      });
      await servicio.agregar(CUENTA, 'cafe', 1);
      catalogo.set('cafe', producto('cafe', { estado: 'agotado' }));
      const c = await servicio.paraConfirmar(CUENTA);
      expect(c.confirmable).toBe(false);
      expect(c.avisos).toEqual([expect.objectContaining({ tipo: 'agotado', bloquea: true })]);
    });

    it('vaciarTrasPedido vacía una sola vez por pedido y no toca lo añadido después', async () => {
      await servicio.agregar(CUENTA, 'cafe', 1);
      await servicio.aplicarCupon(CUENTA, 'navidad');
      await servicio.vaciarTrasPedido(CUENTA, 'pedido-1');
      const vacio = await servicio.ver(CUENTA);
      expect(vacio.lineas).toEqual([]);
      expect(vacio.codigoCupon).toBeUndefined();
      expect(vacio.puedeDeshacer).toBe(false);

      await servicio.agregar(CUENTA, 'pan', 1);
      const guardados = almacen.guardados;
      await servicio.vaciarTrasPedido(CUENTA, 'pedido-1');
      expect(almacen.guardados).toBe(guardados);
      expect((await servicio.ver(CUENTA)).lineas.map((l) => l.productoId)).toEqual(['pan']);
    });

    it('vaciarTrasPedido con lo pedido conserva lo que se añadió mientras tanto', async () => {
      await servicio.agregar(CUENTA, 'cafe', 3);
      await servicio.agregar(CUENTA, 'pan', 1);
      await servicio.vaciarTrasPedido(CUENTA, 'pedido-1', [{ productoId: 'cafe', cantidad: 2 }]);
      expect(almacen.datos.get(CUENTA)?.lineas.map((l) => [l.productoId, l.cantidad])).toEqual([
        ['cafe', 1],
        ['pan', 1],
      ]);
    });

    it('vaciarTrasPedido sin carrito guardado no hace nada; ante un conflicto reintenta', async () => {
      await servicio.vaciarTrasPedido(CUENTA, 'pedido-1');
      expect(almacen.datos.has(CUENTA)).toBe(false);
      await servicio.agregar(CUENTA, 'cafe', 1);
      almacen.conflictosPendientes = 1;
      await servicio.vaciarTrasPedido(CUENTA, 'pedido-2');
      expect(almacen.datos.get(CUENTA)?.lineas).toEqual([]);
    });

    it('vaciarTrasPedido se rinde tras varios conflictos seguidos', async () => {
      await servicio.agregar(CUENTA, 'cafe', 1);
      almacen.conflictosPendientes = 5;
      await expect(servicio.vaciarTrasPedido(CUENTA, 'pedido-1')).rejects.toThrow(ConflictoCarrito);
    });
  });
});
