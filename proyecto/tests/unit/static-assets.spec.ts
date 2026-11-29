import { readFileSync, readdirSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

// Un binario tratado como texto pierde bytes al guardarse en Git (conversión CRLF → LF). Las fuentes
// WOFF2 declaran su tamaño en la cabecera, así que el daño se detecta en cualquier clon.
const fonts = new URL('../../apps/web/public/fonts/', import.meta.url);

describe('archivos binarios del sitio', () => {
  it.each(readdirSync(fonts).filter((name) => name.endsWith('.woff2')))(
    '%s está completa',
    (name) => {
      const bytes = readFileSync(new URL(name, fonts));
      expect(bytes.subarray(0, 4).toString('ascii')).toBe('wOF2');
      expect(bytes).toHaveLength(bytes.readUInt32BE(8));
    },
  );
});
