import { describe, expect, it } from 'vitest';
import {
  NOMBRE_IMAGEN_REGEX,
  validarImagenBinaria,
} from '../../apps/api/src/modules/catalogo/imagen-validador.js';
import { IMAGEN_MAX_BYTES } from '../../packages/contracts/src/catalogo.js';

const PNG_HEADER = Buffer.from([0x89, 0x50, 0x4e, 0x47, 0x0d, 0x0a, 0x1a, 0x0a, 0x00, 0x00]);
const JPEG_HEADER = Buffer.from([0xff, 0xd8, 0xff, 0xe0, 0x00, 0x10]);
const WEBP_HEADER = Buffer.concat([
  Buffer.from('RIFF', 'ascii'),
  Buffer.from([0x24, 0x00, 0x00, 0x00]),
  Buffer.from('WEBP', 'ascii'),
  Buffer.from([0x56, 0x50, 0x38, 0x20]),
]);

describe('T005 — validación segura de imágenes por magic bytes', () => {
  it('acepta PNG, JPEG y WebP válidos y genera nombre UUID en el servidor', () => {
    const png = validarImagenBinaria(PNG_HEADER, 'image/png');
    expect(png.tipoMime).toBe('image/png');
    expect(png.extension).toBe('png');
    expect(png.nombreArchivo).toMatch(NOMBRE_IMAGEN_REGEX);
    expect(png.sha256).toHaveLength(64);

    const jpg = validarImagenBinaria(JPEG_HEADER, 'image/jpeg');
    expect(jpg.extension).toBe('jpg');

    const webp = validarImagenBinaria(WEBP_HEADER, 'image/webp');
    expect(webp.extension).toBe('webp');
  });

  it('rechaza archivos falsificados (SVG/HTML/texto disfrazado de image/png)', () => {
    const svg = Buffer.from(
      '<svg xmlns="http://www.w3.org/2000/svg"><script>alert(1)</script></svg>',
    );
    expect(() => validarImagenBinaria(svg, 'image/png')).toThrow(/no corresponde/);
  });

  it('rechaza cuando el Content-Type declarado no coincide con la firma real', () => {
    expect(() => validarImagenBinaria(PNG_HEADER, 'image/jpeg')).toThrow(/no coincide/);
  });

  it('rechaza archivos vacíos y archivos mayores a 2 MiB (413)', () => {
    expect(() => validarImagenBinaria(Buffer.alloc(0), 'image/png')).toThrow(/vacío/);
    const grande = Buffer.concat([PNG_HEADER, Buffer.alloc(IMAGEN_MAX_BYTES)]);
    try {
      validarImagenBinaria(grande, 'image/png');
      expect.unreachable('debió rechazar por tamaño');
    } catch (error) {
      expect((error as { status?: number }).status).toBe(413);
    }
  });
});
