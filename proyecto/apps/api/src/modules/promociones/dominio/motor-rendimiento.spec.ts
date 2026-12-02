// T024 — guarda de regresión del rendimiento del motor (SC-005). Mide el TIEMPO DE CPU del
// propio proceso (process.cpuUsage), no el de reloj: mientras el sistema atiende a otros
// programas o a otras suites, ese tiempo no corre, así que la carga de la máquina no infla la
// medida. Con tiempo de reloj la guarda falló de forma intermitente: primero la mediana con la
// suite completa y después el mínimo de 20 ejecuciones (51-55 ms) con otros contenedores
// consumiendo CPU, frente a los 10-16 ms habituales. Se toma el mínimo de varias ejecuciones.
// El umbral (50 ms de CPU) es varias veces lo medido en el peor caso (evidence/rendimiento.md):
// no falla por la velocidad de la máquina, pero sí si un cambio dispara la complejidad.
import { describe, expect, it } from '@jest/globals';
import { INSTANTE_CARGA, carritoMaximo, promocionesSinteticas } from './escenarios-carga.js';
import { calcularCotizacion } from './motor-precios.js';

function minimoCpuMs(repeticiones: number, fn: () => void): number {
  let minimo = Number.POSITIVE_INFINITY;
  for (let i = 0; i < repeticiones; i += 1) {
    const inicio = process.cpuUsage();
    fn();
    const uso = process.cpuUsage(inicio);
    minimo = Math.min(minimo, (uso.user + uso.system) / 1000);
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
  ])('%s: mínimo de CPU < 50 ms y resultado coherente', (_caso, mismaPrioridad) => {
    const promociones = promocionesSinteticas(200, mismaPrioridad);
    const c = calcularCotizacion({ lineas }, promociones, INSTANTE_CARGA);
    expect(c.totalCentavos).toBe(c.subtotalCentavos - c.descuentoCentavos);
    expect(c.totalCentavos).toBeGreaterThanOrEqual(0);
    expect(c.promocionesAplicadas.length).toBeGreaterThan(0);
    expect(
      minimoCpuMs(20, () => calcularCotizacion({ lineas }, promociones, INSTANTE_CARGA)),
    ).toBeLessThan(50);
  });
});
