// T024 — guarda de regresión del rendimiento del motor (SC-005). Mide el MÍNIMO de varias
// ejecuciones: la contención de CPU (suites en paralelo, cobertura, otra carga de la máquina)
// solo suma tiempo, así que el mínimo refleja el coste del algoritmo y no la carga del momento.
// La mediana fallaba de forma intermitente con la suite completa. El umbral (50 ms) es varias
// veces lo medido en el peor caso (evidence/rendimiento.md): no falla por la velocidad de la
// máquina de CI, pero sí si un cambio dispara la complejidad (p. ej. de cuadrática a cúbica).
import { describe, expect, it } from '@jest/globals';
import { performance } from 'node:perf_hooks';
import { INSTANTE_CARGA, carritoMaximo, promocionesSinteticas } from './escenarios-carga.js';
import { calcularCotizacion } from './motor-precios.js';

function minimoMs(repeticiones: number, fn: () => void): number {
  let minimo = Number.POSITIVE_INFINITY;
  for (let i = 0; i < repeticiones; i += 1) {
    const inicio = performance.now();
    fn();
    minimo = Math.min(minimo, performance.now() - inicio);
  }
  return minimo;
}

describe('rendimiento del motor (T024)', () => {
  const lineas = carritoMaximo();

  it('el carrito máximo tiene 50 unidades', () => {
    expect(lineas.reduce((s, l) => s + l.cantidad, 0)).toBe(50);
  });

  it.each([
    ['200 promociones en 10 prioridades', false],
    ['peor caso: 200 acumulables con la misma prioridad', true],
  ])('%s: mínimo < 50 ms y resultado coherente', (_caso, mismaPrioridad) => {
    const promociones = promocionesSinteticas(200, mismaPrioridad);
    const c = calcularCotizacion({ lineas }, promociones, INSTANTE_CARGA);
    expect(c.totalCentavos).toBe(c.subtotalCentavos - c.descuentoCentavos);
    expect(c.totalCentavos).toBeGreaterThanOrEqual(0);
    expect(c.promocionesAplicadas.length).toBeGreaterThan(0);
    expect(
      minimoMs(20, () => calcularCotizacion({ lineas }, promociones, INSTANTE_CARGA)),
    ).toBeLessThan(50);
  });
});
