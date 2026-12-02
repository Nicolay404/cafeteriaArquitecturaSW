import { describe, expect, test } from '@jest/globals';
import {
  ALFABETO_CODIGO_RETIRO,
  LONGITUD_CODIGO_RETIRO,
  compararCodigoRetiro,
  formatoNumeroPedido,
  generarCodigoRetiro,
  normalizarCodigoRetiro,
} from './codigo-retiro.js';

describe('Dominio — código de retiro y número de pedido (FR-013, R2)', () => {
  test('genera 6 caracteres exclusivos del alfabeto sin ambigüedades', () => {
    for (let i = 0; i < 40; i += 1) {
      const codigo = generarCodigoRetiro();
      expect(codigo).toHaveLength(LONGITUD_CODIGO_RETIRO);
      for (const ch of codigo) {
        expect(ALFABETO_CODIGO_RETIRO).toContain(ch);
      }
      expect(codigo).not.toMatch(/[0O1IL2Z5S8B6G]/);
    }
  });

  test('soporta generador determinista en pruebas', () => {
    let idx = 0;
    const codigo = generarCodigoRetiro(() => idx++);
    expect(codigo).toBe(ALFABETO_CODIGO_RETIRO.slice(0, 6));
  });

  test('normaliza espacios/guiones y compara en tiempo constante', () => {
    expect(normalizarCodigoRetiro('  ac-de 34 ')).toBe('ACDE34');
    expect(compararCodigoRetiro('ACDE34', ' ac-de 34 ')).toBe(true);
    expect(compararCodigoRetiro('ACDE34', 'ACDE35')).toBe(false);
    expect(compararCodigoRetiro('ACDE34', 'ACDE3')).toBe(false);
    expect(compararCodigoRetiro('ACDE34', '')).toBe(false);
  });

  test('formatea el número legible P-000001', () => {
    expect(formatoNumeroPedido(1)).toBe('P-000001');
    expect(formatoNumeroPedido(123456)).toBe('P-123456');
    expect(formatoNumeroPedido(1234567)).toBe('P-1234567');
  });
});
