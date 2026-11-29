import { describe, expect, it } from 'vitest';
import {
  ALERGENOS,
  disponibilidadPatchRequest,
  formatearPrecioUsd,
  horarioFranjaSchema,
  menuCreateRequest,
  productoCreateRequest,
  productoPatchRequest,
} from '../../packages/contracts/src/catalogo.js';

describe('contratos de Catálogo (Spec #3)', () => {
  it('formatea precios en centavos de USD con Intl.NumberFormat(es-EC)', () => {
    const esperado = new Intl.NumberFormat('es-EC', {
      style: 'currency',
      currency: 'USD',
    }).format(3.5);
    expect(formatearPrecioUsd(350)).toBe(esperado);
    expect(formatearPrecioUsd(0)).toContain('0');
  });

  it('valida horarios en formato 24h y rechaza franjas invertidas o días fuera de rango', () => {
    expect(
      horarioFranjaSchema.parse({ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }),
    ).toEqual({ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' });
    expect(() =>
      horarioFranjaSchema.parse({ diaSemana: 1, horaInicio: '11:00', horaFin: '07:00' }),
    ).toThrow(/posterior/);
    expect(() =>
      horarioFranjaSchema.parse({ diaSemana: 8, horaInicio: '07:00', horaFin: '11:00' }),
    ).toThrow();
    expect(() =>
      horarioFranjaSchema.parse({ diaSemana: 2, horaInicio: '7:00', horaFin: '11:00' }),
    ).toThrow();
  });

  it('valida precios en centavos enteros y rechaza flotantes o negativos', () => {
    const base = {
      categoriaId: '11111111-1111-4111-8111-111111111111',
      nombre: 'Café filtrado [Ensayo]',
      precioCentavos: 250,
    };
    expect(productoCreateRequest.parse(base).precioCentavos).toBe(250);
    expect(() => productoCreateRequest.parse({ ...base, precioCentavos: 2.5 })).toThrow();
    expect(() => productoCreateRequest.parse({ ...base, precioCentavos: -10 })).toThrow();
  });

  it('elimina alérgenos duplicados y rechaza valores fuera de la lista cerrada', () => {
    const parsed = productoCreateRequest.parse({
      categoriaId: '11111111-1111-4111-8111-111111111111',
      nombre: 'Pan de ensayo [Ensayo]',
      precioCentavos: 180,
      alergenos: ['gluten', 'leche', 'gluten'],
    });
    expect(parsed.alergenos).toEqual(['gluten', 'leche']);
    expect(ALERGENOS.length).toBeGreaterThan(0);
    expect(() =>
      productoCreateRequest.parse({
        categoriaId: '11111111-1111-4111-8111-111111111111',
        nombre: 'Producto',
        precioCentavos: 100,
        alergenos: ['inventado'],
      }),
    ).toThrow();
  });

  it('disponibilidadPatchRequest es estricto y rechaza precios o contenidos (FR-009)', () => {
    expect(disponibilidadPatchRequest.parse({ disponibilidad: 'agotado', existencias: 0 })).toEqual(
      { disponibilidad: 'agotado', existencias: 0 },
    );
    expect(() =>
      disponibilidadPatchRequest.parse({
        disponibilidad: 'disponible',
        precioCentavos: 999,
      }),
    ).toThrow();
    expect(() =>
      disponibilidadPatchRequest.parse({
        disponibilidad: 'disponible',
        nombre: 'Hack',
      }),
    ).toThrow();
  });

  it('exige revisionEsperada en edición de producto y valida creación de menú', () => {
    expect(menuCreateRequest.parse({ nombre: 'Desayunos [Ensayo]' })).toEqual({
      nombre: 'Desayunos [Ensayo]',
      descripcion: '',
      horarios: [],
    });
    expect(() => productoPatchRequest.parse({ precioCentavos: 300 })).toThrow();
    expect(productoPatchRequest.parse({ revisionEsperada: 2, precioCentavos: 300 })).toEqual({
      revisionEsperada: 2,
      precioCentavos: 300,
    });
  });
});
