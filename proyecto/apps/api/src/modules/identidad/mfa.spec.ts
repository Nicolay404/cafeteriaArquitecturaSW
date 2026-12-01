import { describe, expect, it } from '@jest/globals';
import { generateSync } from 'otplib';
import {
  RECOVERY_CODE_COUNT,
  generateRecoveryCodes,
  newSecret,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from './mfa.js';

// T024 — segundo factor TOTP (RFC 6238) y códigos de recuperación (research D-09).
const NOW = 1_800_000_030_000;
const epoch = (ms: number) => Math.floor(ms / 1000);
const tokenAt = (secret: string, ms: number) => generateSync({ secret, epoch: epoch(ms) });

describe('TOTP', () => {
  const secret = newSecret();

  it('el secreto es base32 de 160 bits o más y cada uno es distinto', () => {
    expect(secret).toMatch(/^[A-Z2-7]{32}$/);
    expect(newSecret()).not.toBe(secret);
  });

  it('acepta el código del paso actual y devuelve el número de paso', () => {
    const result = verifyTotp(secret, tokenAt(secret, NOW), undefined, NOW);
    expect(result).toEqual({ ok: true, step: Math.floor(epoch(NOW) / 30) });
  });

  it('acepta un paso antes y un paso después (desfase de reloj de ±30 s)', () => {
    expect(verifyTotp(secret, tokenAt(secret, NOW - 30_000), undefined, NOW).ok).toBe(true);
    expect(verifyTotp(secret, tokenAt(secret, NOW + 30_000), undefined, NOW).ok).toBe(true);
  });

  it('rechaza dos pasos de desfase', () => {
    expect(verifyTotp(secret, tokenAt(secret, NOW - 90_000), undefined, NOW).ok).toBe(false);
    expect(verifyTotp(secret, tokenAt(secret, NOW + 90_000), undefined, NOW).ok).toBe(false);
  });

  it('un código ya usado (mismo paso o anterior) no vale otra vez', () => {
    const first = verifyTotp(secret, tokenAt(secret, NOW), undefined, NOW);
    expect(first.ok).toBe(true);
    const step = first.ok ? first.step : 0;
    expect(verifyTotp(secret, tokenAt(secret, NOW), step, NOW).ok).toBe(false);
    expect(verifyTotp(secret, tokenAt(secret, NOW - 30_000), step, NOW).ok).toBe(false);
    // El del paso siguiente sí, porque es posterior al último aceptado.
    expect(verifyTotp(secret, tokenAt(secret, NOW + 30_000), step, NOW).ok).toBe(true);
  });

  it.each(['', '12345', '1234567', 'abcdef', '12 3456', ' 123456'])(
    'rechaza el formato «%s» sin consultar el secreto',
    (code) => {
      expect(verifyTotp(secret, code, undefined, NOW).ok).toBe(false);
    },
  );

  it('un código de otro secreto no vale', () => {
    expect(verifyTotp(secret, tokenAt(newSecret(), NOW), undefined, NOW).ok).toBe(false);
  });

  it('el URI otpauth lleva emisor, cuenta y secreto codificados', () => {
    const uri = otpauthUri(secret, 'ana@ejemplo.com');
    expect(uri.startsWith('otpauth://totp/')).toBe(true);
    expect(uri).toContain(`secret=${secret}`);
    expect(uri).toContain('issuer=Caf%C3%A9');
    expect(uri).toContain('ana%40ejemplo.com');
  });
});

describe('códigos de recuperación', () => {
  it(`se generan ${RECOVERY_CODE_COUNT} con el formato xxxxx-xxxxx, sin repetirse y sin caracteres ambiguos`, () => {
    const codes = generateRecoveryCodes();
    expect(codes).toHaveLength(RECOVERY_CODE_COUNT);
    expect(new Set(codes).size).toBe(codes.length);
    for (const code of codes) {
      expect(code).toMatch(/^[a-z2-9]{5}-[a-z2-9]{5}$/);
      expect(code).not.toMatch(/[ilo01]/);
    }
  });

  it('dos tandas no coinciden', () => {
    expect(generateRecoveryCodes()).not.toEqual(generateRecoveryCodes());
  });

  it.each([
    [' ABCDE-FGHJK ', 'abcde-fghjk'],
    ['abcdefghjk', 'abcde-fghjk'],
    ['ABCDE FGHJK', 'abcde-fghjk'],
  ])('normaliza «%s» a «%s»', (input, expected) => {
    expect(normalizeRecoveryCode(input)).toBe(expected);
  });

  it('un texto que no puede ser un código se normaliza a null', () => {
    expect(normalizeRecoveryCode('corto')).toBeNull();
    expect(normalizeRecoveryCode('')).toBeNull();
    expect(normalizeRecoveryCode('abcde-fghjk-xxxxx')).toBeNull();
  });
});
