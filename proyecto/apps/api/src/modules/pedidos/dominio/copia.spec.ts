import { describe, expect, test } from '@jest/globals';
import { calcularHuellaConfirmacion, construirCopiaInmutable } from './copia.js';
import type { CotizacionEntrada, ProductoCatalogoVigente } from './copia.js';
import { DominioPedidoError } from './tipos.js';

const CATALOGO = new Map<string, ProductoCatalogoVigente>([
  [
    'prod-1',
    {
      productoId: 'prod-1',
      nombre: 'Latte de especialidad',
      descripcion: 'Espresso doble con leche vaporizada',
      precioCentavos: 350,
      disponible: true,
      categoriaIds: ['cat-cafe'],
      menuIds: ['menu-1'],
      menuVersion: 4,
    },
  ],
  [
    'prod-2',
    {
      productoId: 'prod-2',
      nombre: 'Croissant de mantequilla',
      descripcion: 'Horneado cada mañana',
      precioCentavos: 225,
      disponible: true,
      categoriaIds: ['cat-pan'],
      menuIds: ['menu-1'],
      menuVersion: 4,
    },
  ],
]);

describe('Dominio — copia inmutable de líneas y totales (FR-001, SC-005)', () => {
  test('arma una copia congelada con precios, descripciones, versión y promociones', () => {
    const cotizacion: CotizacionEntrada = {
      lineas: [
        {
          productoId: 'prod-1',
          cantidad: 2,
          precioBaseCentavos: 350,
          subtotalCentavos: 700,
          descuentoCentavos: 70,
          totalCentavos: 630,
          promociones: [{ promocionId: 'promo-1', nombre: '10% Café', descuentoCentavos: 70 }],
        },
        {
          productoId: 'prod-2',
          cantidad: 1,
          precioBaseCentavos: 225,
          subtotalCentavos: 225,
          descuentoCentavos: 0,
          totalCentavos: 225,
          promociones: [],
        },
      ],
      subtotalCentavos: 925,
      descuentoCentavos: 70,
      totalCentavos: 855,
    };

    const copia = construirCopiaInmutable(cotizacion, CATALOGO);

    expect(copia.moneda).toBe('USD');
    expect(copia.subtotalCentavos).toBe(925);
    expect(copia.descuentoCentavos).toBe(70);
    expect(copia.totalCentavos).toBe(855);
    expect(copia.lineas[0]).toMatchObject({
      productoId: 'prod-1',
      nombre: 'Latte de especialidad',
      descripcion: 'Espresso doble con leche vaporizada',
      menuVersion: 4,
      totalCentavos: 630,
    });
    expect(Object.isFrozen(copia)).toBe(true);
    expect(Object.isFrozen(copia.lineas[0])).toBe(true);
  });

  test('rechaza carrito vacío, productos faltantes o invariantes monetarias rotas', () => {
    expect(() =>
      construirCopiaInmutable(
        { lineas: [], subtotalCentavos: 0, descuentoCentavos: 0, totalCentavos: 0 },
        CATALOGO,
      ),
    ).toThrow(DominioPedidoError);

    expect(() =>
      construirCopiaInmutable(
        {
          lineas: [
            {
              productoId: 'desconocido',
              cantidad: 1,
              precioBaseCentavos: 100,
              subtotalCentavos: 100,
              descuentoCentavos: 0,
              totalCentavos: 100,
              promociones: [],
            },
          ],
          subtotalCentavos: 100,
          descuentoCentavos: 0,
          totalCentavos: 100,
        },
        CATALOGO,
      ),
    ).toThrow(/catálogo/i);

    expect(() =>
      construirCopiaInmutable(
        {
          lineas: [
            {
              productoId: 'prod-1',
              cantidad: 2,
              precioBaseCentavos: 350,
              subtotalCentavos: 600,
              descuentoCentavos: 0,
              totalCentavos: 600,
              promociones: [],
            },
          ],
          subtotalCentavos: 600,
          descuentoCentavos: 0,
          totalCentavos: 600,
        },
        CATALOGO,
      ),
    ).toThrow(/Subtotal inconsistente/);

    expect(() =>
      construirCopiaInmutable(
        {
          lineas: [
            {
              productoId: 'prod-1',
              cantidad: 1,
              precioBaseCentavos: 350,
              subtotalCentavos: 350,
              descuentoCentavos: 50,
              totalCentavos: 300,
              promociones: [],
            },
          ],
          subtotalCentavos: 350,
          descuentoCentavos: 50,
          totalCentavos: 310,
        },
        CATALOGO,
      ),
    ).toThrow(/totales/i);

    expect(() =>
      construirCopiaInmutable(
        {
          lineas: [
            {
              productoId: 'prod-1',
              cantidad: 0,
              precioBaseCentavos: 350,
              subtotalCentavos: 0,
              descuentoCentavos: 0,
              totalCentavos: 0,
              promociones: [],
            },
          ],
          subtotalCentavos: 0,
          descuentoCentavos: 0,
          totalCentavos: 0,
        },
        CATALOGO,
      ),
    ).toThrow(/entero positivo/i);
  });

  test('la huella de confirmación normaliza el cupón y distingue revisiones distintas', () => {
    const h1 = calcularHuellaConfirmacion(3, '  cafe10 ');
    const h2 = calcularHuellaConfirmacion(3, 'CAFE10');
    const h3 = calcularHuellaConfirmacion(4, 'CAFE10');
    const h4 = calcularHuellaConfirmacion(3, null);

    expect(h1).toBe(h2);
    expect(h1).not.toBe(h3);
    expect(h1).not.toBe(h4);
    expect(h1).toHaveLength(64);
  });
});
