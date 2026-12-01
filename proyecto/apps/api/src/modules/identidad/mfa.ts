import { randomInt } from 'node:crypto';
import { generateSecret, generateURI, verifySync } from 'otplib';

// Research D-09: segundo factor TOTP (RFC 6238: 6 dígitos, paso de 30 s) y 10 códigos de recuperación
// de un solo uso. Aquí solo hay lógica pura; el secreto se guarda cifrado y los códigos con hash en
// mfa.service.ts. La ventana es de ±1 paso para tolerar relojes desfasados, y cada paso se acepta
// UNA vez (se guarda el último aceptado): un código espiado no se puede reutilizar.

export const TOTP_PERIOD_SECONDS = 30;
export const ISSUER = 'Café de tus ojos';
export const RECOVERY_CODE_COUNT = 10;

// Sin i, l, o, 0 ni 1: se dictan o se copian a mano y no deben confundirse.
const ALPHABET = 'abcdefghjkmnpqrstuvwxyz23456789';

export const newSecret = () => generateSecret();

export function otpauthUri(secret: string, account: string): string {
  return generateURI({ issuer: ISSUER, label: account, secret });
}

export type TotpResult = { ok: true; step: number } | { ok: false };

/**
 * Comprueba un código de 6 dígitos. `lastStep` es el último paso aceptado para esta cuenta: un código
 * de ese paso o de uno anterior se rechaza (repetición). `now` se inyecta en las pruebas.
 */
export function verifyTotp(
  secret: string,
  code: string,
  lastStep: number | undefined,
  now: number = Date.now(),
): TotpResult {
  if (!/^\d{6}$/.test(code)) return { ok: false };
  const epoch = Math.floor(now / 1000);
  const result = verifySync({ secret, token: code, epoch, epochTolerance: TOTP_PERIOD_SECONDS });
  if (!result.valid) return { ok: false };
  // `delta` es el desfase en pasos (−1, 0 o +1) respecto del paso actual.
  const step = Math.floor(epoch / TOTP_PERIOD_SECONDS) + result.delta;
  if (lastStep !== undefined && step <= lastStep) return { ok: false };
  return { ok: true, step };
}

const randomBlock = (length: number) =>
  Array.from({ length }, () => ALPHABET[randomInt(ALPHABET.length)]).join('');

/** Diez códigos nuevos con el formato xxxxx-xxxxx (50 bits de entropía cada uno). */
export function generateRecoveryCodes(): string[] {
  const codes = new Set<string>();
  while (codes.size < RECOVERY_CODE_COUNT) codes.add(`${randomBlock(5)}-${randomBlock(5)}`);
  return [...codes];
}

/** Acepta mayúsculas, espacios y el código sin guion; devuelve la forma canónica o null. */
export function normalizeRecoveryCode(input: string): string | null {
  const flat = input.trim().toLowerCase().replace(/[\s-]/g, '');
  if (!/^[a-z0-9]{10}$/.test(flat)) return null;
  return `${flat.slice(0, 5)}-${flat.slice(5)}`;
}
