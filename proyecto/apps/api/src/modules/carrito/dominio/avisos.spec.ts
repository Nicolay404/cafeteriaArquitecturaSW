import { describe, expect, it } from '@jest/globals';
import { evaluarCarrito, type EstadoProducto } from './avisos.js';
import type { Carrito, Linea } from './tipos.js';

const T0 = new Date('2026-12-01T15:00:00.000Z');

function linea(productoId: string, cantidad: number, vista?: Linea['vista']): Linea {
  return vista
    ? { productoId, cantidad, agregadaEn: T0, vista }
    : { productoId, cantidad, agregadaEn: T0 };
}

function carrito(...lineas: Linea[]): Carrito {
  return { cuentaId: 'cuenta-1', lineas, ultimaActividad: T0, version: 3 };
}

function producto(cambios: Partial<EstadoProducto> = {}): EstadoProducto {
  return { estado: 'disponible', precioBaseCentavos: 250, dentroDeHorario: true, ...cambios };
}

const sinPromos = new Map<string, readonly string[]>();

describe('evaluarCarrito — avisos que bloquean (T015, FR-006, FR-007, US3.1)', () => {
  it('un carrito sin problemas es confirmable y no tiene avisos', () => {
    const r = evaluarCarrito(carrito(linea('cafe', 2)), new Map([['cafe', producto()]]), sinPromos);
    expect(r.avisos).toEqual([]);
    expect(r.confirmable).toBe(true);
  });

  it('un carrito vacío no es confirmable', () => {
    expect(evaluarCarrito(carrito(), new Map(), sinPromos).confirmable).toBe(false);
  });

  it.each([
    ['retirado', undefined],
    ['retirado', producto({ estado: 'retirado' })],
    ['agotado', producto({ estado: 'agotado' })],
    ['fuera_de_horario', producto({ dentroDeHorario: false })],
  ] as const)('%s bloquea la confirmación', (tipo, estado) => {
    const productos = new Map(estado ? [['cafe', estado]] : []);
    const r = evaluarCarrito(carrito(linea('cafe', 1)), productos, sinPromos);
    expect(r.avisos).toEqual([{ tipo, productoId: 'cafe', bloquea: true }]);
    expect(r.confirmable).toBe(false);
  });

  it('existencias insuficientes bloquean e indican la cantidad máxima', () => {
    const r = evaluarCarrito(
      carrito(linea('pan', 5)),
      new Map([['pan', producto({ existencias: 3 })]]),
      sinPromos,
    );
    expect(r.avisos).toEqual([
      { tipo: 'existencias_insuficientes', productoId: 'pan', bloquea: true, cantidadMaxima: 3 },
    ]);
  });

  it('con existencias suficientes no hay aviso', () => {
    const r = evaluarCarrito(
      carrito(linea('pan', 3)),
      new Map([['pan', producto({ existencias: 3 })]]),
      sinPromos,
    );
    expect(r.avisos).toEqual([]);
  });

  it('un producto agotado no acumula además el aviso de horario', () => {
    const r = evaluarCarrito(
      carrito(linea('cafe', 1)),
      new Map([['cafe', producto({ estado: 'agotado', dentroDeHorario: false })]]),
      sinPromos,
    );
    expect(r.avisos.map((a) => a.tipo)).toEqual(['agotado']);
  });
});

describe('evaluarCarrito — avisos informativos (US3.2–3.3)', () => {
  it('la primera vez no hay nada con qué comparar: no avisa y guarda la vista', () => {
    const r = evaluarCarrito(
      carrito(linea('cafe', 1)),
      new Map([['cafe', producto()]]),
      new Map([['cafe', ['navidad']]]),
    );
    expect(r.avisos).toEqual([]);
    expect(r.carrito.lineas[0]?.vista).toEqual({
      precioBaseCentavos: 250,
      promocionIds: ['navidad'],
    });
  });

  it('un cambio de precio informa del anterior y el nuevo, sin bloquear', () => {
    const r = evaluarCarrito(
      carrito(linea('cafe', 1, { precioBaseCentavos: 250, promocionIds: [] })),
      new Map([['cafe', producto({ precioBaseCentavos: 300 })]]),
      sinPromos,
    );
    expect(r.avisos).toEqual([
      {
        tipo: 'cambio_precio',
        productoId: 'cafe',
        bloquea: false,
        precioAnteriorCentavos: 250,
        precioNuevoCentavos: 300,
      },
    ]);
    expect(r.confirmable).toBe(true);
  });

  it('una promoción que ya no se aplica informa de su fin, una por promoción', () => {
    const r = evaluarCarrito(
      carrito(linea('cafe', 1, { precioBaseCentavos: 250, promocionIds: ['navidad', 'cafe2x1'] })),
      new Map([['cafe', producto()]]),
      new Map([['cafe', ['cafe2x1']]]),
    );
    expect(r.avisos).toEqual([
      { tipo: 'fin_promocion', productoId: 'cafe', bloquea: false, promocionId: 'navidad' },
    ]);
  });

  it('el aviso informativo aparece una sola vez: la vista se actualiza', () => {
    const primera = evaluarCarrito(
      carrito(linea('cafe', 1, { precioBaseCentavos: 250, promocionIds: ['navidad'] })),
      new Map([['cafe', producto({ precioBaseCentavos: 300 })]]),
      sinPromos,
    );
    expect(primera.avisos).toHaveLength(2);
    expect(primera.vistaCambio).toBe(true);
    const segunda = evaluarCarrito(
      primera.carrito,
      new Map([['cafe', producto({ precioBaseCentavos: 300 })]]),
      sinPromos,
    );
    expect(segunda.avisos).toEqual([]);
    expect(segunda.vistaCambio).toBe(false);
  });

  it('si nada cambió (mismo precio y mismas promociones) no hay avisos ni que guardar', () => {
    const c = carrito(linea('cafe', 1, { precioBaseCentavos: 250, promocionIds: ['navidad'] }));
    const r = evaluarCarrito(c, new Map([['cafe', producto()]]), new Map([['cafe', ['navidad']]]));
    expect(r.avisos).toEqual([]);
    expect(r.vistaCambio).toBe(false);
    expect(r.carrito).toBe(c);
  });

  it('actualizar la vista no cuenta como actividad del cliente', () => {
    const c = carrito(linea('cafe', 1));
    const r = evaluarCarrito(c, new Map([['cafe', producto()]]), sinPromos);
    expect(r.carrito.ultimaActividad).toBe(c.ultimaActividad);
    expect(r.carrito.version).toBe(3);
  });

  it('un producto retirado conserva su vista anterior', () => {
    const vista = { precioBaseCentavos: 250, promocionIds: ['navidad'] };
    const r = evaluarCarrito(carrito(linea('cafe', 1, vista)), new Map(), sinPromos);
    expect(r.carrito.lineas[0]?.vista).toEqual(vista);
    expect(r.vistaCambio).toBe(false);
  });

  it('los avisos salen en el orden de las líneas del carrito', () => {
    const r = evaluarCarrito(
      carrito(linea('a', 1), linea('b', 1)),
      new Map([
        ['a', producto({ estado: 'agotado' })],
        ['b', producto({ dentroDeHorario: false })],
      ]),
      sinPromos,
    );
    expect(r.avisos.map((a) => a.productoId)).toEqual(['a', 'b']);
  });
});
