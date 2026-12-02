import { randomInt, timingSafeEqual } from 'node:crypto';

// Código de retiro en cafetería (FR-013, R2).
// Alfabeto sin caracteres ambiguos (sin 0/O, 1/I/L, 2/Z, 5/S, 8/B, 6/G).
export const ALFABETO_CODIGO_RETIRO = 'ACDEFHJKMNPRTUVWXY3479';
export const LONGITUD_CODIGO_RETIRO = 6;

export function generarCodigoRetiro(aleatorio: (max: number) => number = randomInt): string {
  let codigo = '';
  for (let i = 0; i < LONGITUD_CODIGO_RETIRO; i += 1) {
    const idx = aleatorio(ALFABETO_CODIGO_RETIRO.length);
    codigo += ALFABETO_CODIGO_RETIRO[idx];
  }
  return codigo;
}

export function normalizarCodigoRetiro(codigo: string): string {
  return codigo
    .trim()
    .replaceAll(/[\s-]+/g, '')
    .toUpperCase();
}

export function formatoNumeroPedido(secuencia: number | bigint): string {
  return `P-${String(secuencia).padStart(6, '0')}`;
}

/** Comparación en tiempo constante para evitar oráculos por tiempo (R2). */
export function compararCodigoRetiro(esperado: string, recibido: string): boolean {
  const a = Buffer.from(normalizarCodigoRetiro(esperado), 'utf8');
  const b = Buffer.from(normalizarCodigoRetiro(recibido), 'utf8');
  if (a.length !== LONGITUD_CODIGO_RETIRO || b.length !== LONGITUD_CODIGO_RETIRO) {
    return false;
  }
  return timingSafeEqual(a, b);
}
