import { describe, expect, it } from 'vitest';
import { nombreDe, textoAjuste, textoAviso, textoCupon } from './textos.ts';

describe('textos del carrito', () => {
  it.each([
    [{ tipo: 'agotado' as const }, 'Se agotó. Quítalo para poder pagar.'],
    [{ tipo: 'retirado' as const }, 'Ya no está en el menú. Quítalo para poder pagar.'],
    [
      { tipo: 'fuera_de_horario' as const },
      'No se sirve a esta hora. Quítalo o vuelve cuando esté disponible.',
    ],
    [
      { tipo: 'existencias_insuficientes' as const, cantidadMaxima: 3 },
      'Solo quedan 3. Reduce la cantidad para poder pagar.',
    ],
    [
      { tipo: 'fin_promocion' as const, promocionId: 'nav' },
      'Terminó una promoción que se aplicaba a este producto.',
    ],
  ])('aviso %j', (aviso, texto) => {
    expect(textoAviso({ productoId: 'p', bloquea: true, ...aviso })).toBe(texto);
  });

  it('el cambio de precio dice el anterior y el nuevo', () => {
    expect(
      textoAviso({
        tipo: 'cambio_precio',
        productoId: 'p',
        bloquea: false,
        precioAnteriorCentavos: 200,
        precioNuevoCentavos: 250,
      }),
    ).toMatch(/^Cambió de precio: antes .*2[.,]00, ahora .*2[.,]50\.$/);
  });

  it.each([
    [{ estado: 'aplicado' as const, promocionId: 'p' }, 'ok', 'Cupón aplicado.'],
    [{ estado: 'no_valido' as const }, 'aviso', 'Este cupón no es válido. Revisa el código.'],
    [{ estado: 'no_vigente' as const }, 'aviso', 'Este cupón todavía no está disponible.'],
    [{ estado: 'agotado' as const }, 'aviso', 'Este cupón ya no está disponible.'],
    [
      { estado: 'sin_efecto' as const },
      'aviso',
      'El cupón es válido, pero no mejora el precio de este carrito.',
    ],
  ])('cupón %j', (cupon, tono, texto) => {
    expect(textoCupon(cupon)).toEqual({ tono, texto });
  });

  it('el monto mínimo dice cuánto falta', () => {
    expect(textoCupon({ estado: 'monto_minimo', faltanteCentavos: 150 }).texto).toMatch(
      /^Te faltan .*1[.,]50 para usar este cupón\.$/,
    );
  });

  it('el ajuste explica el motivo', () => {
    expect(textoAjuste({ productoId: 'p', cantidad: 20, motivo: 'maximo_producto' }, 'Café')).toBe(
      'Dejamos 20 de Café: es el máximo por producto.',
    );
    expect(textoAjuste({ productoId: 'p', cantidad: 2, motivo: 'existencias' }, 'Pan')).toBe(
      'Dejamos 2 de Pan: son las que quedan.',
    );
  });

  it('un producto retirado tiene un nombre legible', () => {
    expect(nombreDe(undefined)).toBe('un producto que ya no está en el menú');
    expect(nombreDe('Café')).toBe('Café');
  });
});
