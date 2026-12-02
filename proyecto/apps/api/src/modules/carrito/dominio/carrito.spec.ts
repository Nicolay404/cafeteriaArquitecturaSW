import { describe, expect, it } from '@jest/globals';
import {
  CuponVacio,
  aplicarCupon,
  quitarCupon,
  CantidadInvalida,
  LimiteCarrito,
  LineaNoEncontrada,
  NadaQueDeshacer,
  ProductoNoDisponible,
  agregar,
  carritoVacio,
  deshacer,
  fijarCantidad,
  quitar,
  totalUnidades,
  vaciar,
  vaciarPorPedido,
  vigente,
} from './carrito.js';
import { LIMITES_POR_DEFECTO, type Carrito } from './tipos.js';

const T0 = new Date('2026-12-01T15:00:00.000Z');
const despues = (dias: number, ms = 0) => new Date(T0.getTime() + dias * 86_400_000 + ms);
const L = LIMITES_POR_DEFECTO;

const ids = (c: Carrito) => c.lineas.map((l) => [l.productoId, l.cantidad]);

function conProductos(...items: [string, number][]): Carrito {
  return items.reduce(
    (c, [productoId, cantidad]) => agregar(c, { productoId, cantidad }, T0, L).carrito,
    carritoVacio('cuenta-1', T0),
  );
}

describe('carrito nuevo y caducidad (T003, FR-003, US2.3)', () => {
  it('un carrito nuevo está vacío y pertenece a la cuenta', () => {
    expect(carritoVacio('cuenta-1', T0)).toEqual({
      cuentaId: 'cuenta-1',
      lineas: [],
      ultimaActividad: T0,
      version: 0,
    });
  });

  it('sigue igual antes de 30 días sin actividad', () => {
    const c = conProductos(['cafe', 2]);
    expect(vigente(c, despues(29, 86_399_999), L)).toBe(c);
  });

  it('a los 30 días sin actividad se vacía, conservando cuenta y versión', () => {
    const c = { ...conProductos(['cafe', 2]), version: 7, codigoCupon: 'NAVIDAD' };
    expect(vigente(c, despues(30), L)).toEqual({
      cuentaId: 'cuenta-1',
      lineas: [],
      ultimaActividad: despues(30),
      version: 7,
    });
  });

  it('leer no renueva la actividad; cambiar sí', () => {
    const c = conProductos(['cafe', 1]);
    expect(vigente(c, despues(10), L).ultimaActividad).toEqual(T0);
    const cambiado = agregar(c, { productoId: 'pan', cantidad: 1 }, despues(10), L).carrito;
    expect(cambiado.ultimaActividad).toEqual(despues(10));
  });
});

describe('agregar (T004, FR-002, US1.1–1.2)', () => {
  it('añade productos en orden de inserción', () => {
    expect(ids(conProductos(['cafe', 1], ['pan', 2], ['jugo', 1]))).toEqual([
      ['cafe', 1],
      ['pan', 2],
      ['jugo', 1],
    ]);
  });

  it('un producto repetido suma su cantidad en vez de duplicarse', () => {
    const c = conProductos(['cafe', 1], ['pan', 1], ['cafe', 2]);
    expect(ids(c)).toEqual([
      ['cafe', 3],
      ['pan', 1],
    ]);
    expect(c.lineas[0]?.agregadaEn).toEqual(T0);
  });

  it.each([0, -1, 1.5, Number.NaN])(
    'rechaza la cantidad %p explicando cómo corregirla',
    (cantidad) => {
      expect(() => agregar(carritoVacio('c', T0), { productoId: 'cafe', cantidad }, T0, L)).toThrow(
        CantidadInvalida,
      );
    },
  );

  it('rechaza un producto sin identificador', () => {
    expect(() => agregar(carritoVacio('c', T0), { productoId: ' ', cantidad: 1 }, T0, L)).toThrow(
      CantidadInvalida,
    );
  });

  it('limita al máximo por producto (20) y explica el motivo', () => {
    const r = agregar(conProductos(['cafe', 18]), { productoId: 'cafe', cantidad: 5 }, T0, L);
    expect(ids(r.carrito)).toEqual([['cafe', 20]]);
    expect(r.ajuste).toEqual({ productoId: 'cafe', cantidad: 20, motivo: 'maximo_producto' });
  });

  it('limita a las existencias cuando son menores que el máximo', () => {
    const r = agregar(
      carritoVacio('c', T0),
      { productoId: 'pan', cantidad: 5, existencias: 3 },
      T0,
      L,
    );
    expect(ids(r.carrito)).toEqual([['pan', 3]]);
    expect(r.ajuste).toEqual({ productoId: 'pan', cantidad: 3, motivo: 'existencias' });
  });

  it('sin ajuste no informa nada', () => {
    expect(
      agregar(carritoVacio('c', T0), { productoId: 'pan', cantidad: 2, existencias: 3 }, T0, L)
        .ajuste,
    ).toBeUndefined();
  });

  it('con existencias 0 el producto no se puede añadir', () => {
    expect(() =>
      agregar(carritoVacio('c', T0), { productoId: 'pan', cantidad: 1, existencias: 0 }, T0, L),
    ).toThrow(ProductoNoDisponible);
  });

  it('si ya está en el tope, avisa sin cambiar nada', () => {
    const r = agregar(conProductos(['cafe', 20]), { productoId: 'cafe', cantidad: 1 }, T0, L);
    expect(ids(r.carrito)).toEqual([['cafe', 20]]);
    expect(r.ajuste?.motivo).toBe('maximo_producto');
  });

  it('rechaza superar 50 unidades en total, sin cambiar el carrito', () => {
    const c = conProductos(['a', 20], ['b', 20], ['c', 9]);
    expect(totalUnidades(c)).toBe(49);
    expect(() => agregar(c, { productoId: 'd', cantidad: 2 }, T0, L)).toThrow(LimiteCarrito);
    expect(() => agregar(c, { productoId: 'd', cantidad: 2 }, T0, L)).toThrow(/50 unidades/);
    expect(totalUnidades(agregar(c, { productoId: 'd', cantidad: 1 }, T0, L).carrito)).toBe(50);
  });

  it('no modifica el carrito original (inmutable)', () => {
    const c = conProductos(['cafe', 1]);
    agregar(c, { productoId: 'cafe', cantidad: 1 }, T0, L);
    expect(ids(c)).toEqual([['cafe', 1]]);
  });
});

describe('fijarCantidad (T004, US1.3, casos límite)', () => {
  it('cambia la cantidad de una línea', () => {
    expect(ids(fijarCantidad(conProductos(['cafe', 1]), 'cafe', 4, {}, T0, L).carrito)).toEqual([
      ['cafe', 4],
    ]);
  });

  it('cantidad 0 equivale a quitar (y se puede deshacer)', () => {
    const r = fijarCantidad(conProductos(['cafe', 1], ['pan', 1]), 'cafe', 0, {}, T0, L);
    expect(ids(r.carrito)).toEqual([['pan', 1]]);
    expect(r.carrito.ultimaEliminacion?.tipo).toBe('linea');
  });

  it('rechaza cantidades negativas o decimales', () => {
    expect(() => fijarCantidad(conProductos(['cafe', 1]), 'cafe', -2, {}, T0, L)).toThrow(
      CantidadInvalida,
    );
    expect(() => fijarCantidad(conProductos(['cafe', 1]), 'cafe', 2.5, {}, T0, L)).toThrow(
      CantidadInvalida,
    );
  });

  it('limita al máximo y a las existencias', () => {
    expect(fijarCantidad(conProductos(['cafe', 1]), 'cafe', 30, {}, T0, L).ajuste).toEqual({
      productoId: 'cafe',
      cantidad: 20,
      motivo: 'maximo_producto',
    });
    expect(
      fijarCantidad(conProductos(['cafe', 1]), 'cafe', 9, { existencias: 4 }, T0, L).ajuste,
    ).toEqual({
      productoId: 'cafe',
      cantidad: 4,
      motivo: 'existencias',
    });
  });

  it('rechaza superar 50 en total y un producto que no está en el carrito', () => {
    const c = conProductos(['a', 20], ['b', 20], ['c', 5]);
    expect(() => fijarCantidad(c, 'c', 11, {}, T0, L)).toThrow(LimiteCarrito);
    expect(() => fijarCantidad(c, 'zzz', 1, {}, T0, L)).toThrow(LineaNoEncontrada);
  });
});

describe('quitar, vaciar y deshacer (T004–T005, FR-002, US1.5)', () => {
  it('quitar elimina la línea y permite deshacer en la misma posición', () => {
    const c = conProductos(['cafe', 1], ['pan', 2], ['jugo', 1]);
    const sinPan = quitar(c, 'pan', despues(0, 1));
    expect(ids(sinPan)).toEqual([
      ['cafe', 1],
      ['jugo', 1],
    ]);
    const restaurado = deshacer(sinPan, despues(0, 2), L);
    expect(ids(restaurado)).toEqual(ids(c));
    expect(restaurado.ultimaEliminacion).toBeUndefined();
    expect(restaurado.ultimaActividad).toEqual(despues(0, 2));
  });

  it('deshacer no tiene límite de tiempo (constitución I)', () => {
    const sinPan = quitar(conProductos(['pan', 2]), 'pan', T0);
    expect(ids(deshacer(sinPan, despues(29), L))).toEqual([['pan', 2]]);
  });

  it('si el producto se volvió a añadir, deshacer suma respetando el máximo', () => {
    let c = quitar(conProductos(['cafe', 15]), 'cafe', T0);
    c = agregar(c, { productoId: 'cafe', cantidad: 10 }, T0, L).carrito;
    expect(ids(deshacer(c, T0, L))).toEqual([['cafe', 20]]);
  });

  it('la nueva eliminación reemplaza a la anterior', () => {
    let c = conProductos(['cafe', 1], ['pan', 1]);
    c = quitar(quitar(c, 'cafe', T0), 'pan', T0);
    expect(ids(deshacer(c, T0, L))).toEqual([['pan', 1]]);
  });

  it('vaciar deja el carrito sin líneas y se puede deshacer', () => {
    const c = conProductos(['cafe', 1], ['pan', 2]);
    const vacio = vaciar(c, T0);
    expect(vacio.lineas).toEqual([]);
    expect(ids(deshacer(vacio, T0, L))).toEqual(ids(c));
  });

  it('vaciar un carrito vacío no crea nada que deshacer', () => {
    expect(vaciar(carritoVacio('c', T0), T0).ultimaEliminacion).toBeUndefined();
  });

  it('deshacer un vaciado tras añadir otros productos los conserva y respeta el total', () => {
    let c = vaciar(conProductos(['a', 20], ['b', 20]), T0);
    c = agregar(c, { productoId: 'z', cantidad: 5 }, T0, L).carrito;
    expect(ids(deshacer(c, T0, L))).toEqual([
      ['a', 20],
      ['b', 20],
      ['z', 5],
    ]);
    c = agregar(c, { productoId: 'y', cantidad: 6 }, T0, L).carrito;
    expect(() => deshacer(c, T0, L)).toThrow(LimiteCarrito);
  });

  it('sin nada que deshacer da un error claro', () => {
    expect(() => deshacer(conProductos(['cafe', 1]), T0, L)).toThrow(NadaQueDeshacer);
  });

  it('quitar un producto ausente es un error', () => {
    expect(() => quitar(conProductos(['cafe', 1]), 'pan', T0)).toThrow(LineaNoEncontrada);
  });
});

describe('cupón del carrito (R9)', () => {
  it('guarda el código normalizado y renueva la actividad', () => {
    const c = aplicarCupon(conProductos(['cafe', 1]), ' navidad 2026 ', despues(1));
    expect(c.codigoCupon).toBe('NAVIDAD2026');
    expect(c.ultimaActividad).toEqual(despues(1));
  });

  it('rechaza un código vacío', () => {
    expect(() => aplicarCupon(conProductos(['cafe', 1]), '   ', T0)).toThrow(CuponVacio);
  });

  it('quitar el cupón conserva líneas y lo pendiente de deshacer', () => {
    const conCupon = aplicarCupon(
      quitar(conProductos(['cafe', 1], ['pan', 1]), 'pan', T0),
      'NAVIDAD',
      T0,
    );
    const sinCupon = quitarCupon(conCupon, despues(1));
    expect('codigoCupon' in sinCupon).toBe(false);
    expect(ids(sinCupon)).toEqual([['cafe', 1]]);
    expect(sinCupon.ultimaEliminacion?.tipo).toBe('linea');
    expect('ultimaEliminacion' in quitarCupon(conProductos(['cafe', 1]), T0)).toBe(false);
  });
});

describe('vaciar tras un pedido (T017, contrato CarritoApi)', () => {
  it('sin cantidades pedidas vacía todo, quita el cupón y no deja nada que deshacer', () => {
    const c = aplicarCupon(conProductos(['cafe', 2], ['pan', 1]), 'NAVIDAD', T0);
    const r = vaciarPorPedido(c, 'pedido-1', undefined, despues(0, 5));
    expect(r.cambio).toBe(true);
    expect(r.carrito.lineas).toEqual([]);
    expect('codigoCupon' in r.carrito).toBe(false);
    expect('ultimaEliminacion' in r.carrito).toBe(false);
    expect(r.carrito.pedidosAtendidos).toEqual(['pedido-1']);
    expect(r.carrito.ultimaActividad).toEqual(despues(0, 5));
  });

  it('con cantidades pedidas solo descuenta esas y conserva lo añadido después', () => {
    const c = conProductos(['cafe', 3], ['pan', 1], ['jugo', 1]);
    const r = vaciarPorPedido(
      c,
      'pedido-1',
      [
        { productoId: 'cafe', cantidad: 2 },
        { productoId: 'pan', cantidad: 1 },
        { productoId: 'te', cantidad: 1 },
      ],
      T0,
    );
    expect(ids(r.carrito)).toEqual([
      ['cafe', 1],
      ['jugo', 1],
    ]);
  });

  it('es idempotente por pedido: repetirlo no toca lo añadido después', () => {
    const primero = vaciarPorPedido(conProductos(['cafe', 1]), 'pedido-1', undefined, T0).carrito;
    const conNuevo = agregar(primero, { productoId: 'pan', cantidad: 1 }, despues(1), L).carrito;
    const repetido = vaciarPorPedido(conNuevo, 'pedido-1', undefined, despues(2));
    expect(repetido.cambio).toBe(false);
    expect(repetido.carrito).toBe(conNuevo);
  });

  it('recuerda solo los últimos pedidos atendidos', () => {
    let c = conProductos(['cafe', 1]);
    for (let i = 1; i <= 12; i += 1) c = vaciarPorPedido(c, 'p' + i, undefined, T0).carrito;
    expect(c.pedidosAtendidos).toHaveLength(10);
    expect(c.pedidosAtendidos?.[0]).toBe('p3');
    expect(c.pedidosAtendidos?.at(-1)).toBe('p12');
  });

  it('los demás cambios conservan los pedidos atendidos', () => {
    const atendido = vaciarPorPedido(conProductos(['cafe', 1]), 'pedido-1', undefined, T0).carrito;
    const conCupon = aplicarCupon(
      agregar(atendido, { productoId: 'pan', cantidad: 1 }, T0, L).carrito,
      'X',
      T0,
    );
    expect(quitarCupon(conCupon, T0).pedidosAtendidos).toEqual(['pedido-1']);
    expect(deshacer(quitar(conCupon, 'pan', T0), T0, L).pedidosAtendidos).toEqual(['pedido-1']);
    expect(vigente(conCupon, despues(31), L).pedidosAtendidos).toEqual(['pedido-1']);
  });
});
