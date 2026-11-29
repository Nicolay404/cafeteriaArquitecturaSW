import { createHash, randomUUID } from 'node:crypto';
import { IMAGEN_MAX_BYTES } from '../../../../../packages/contracts/src/catalogo.js';
import type { TipoMimeImagen } from '../../../../../packages/contracts/src/catalogo.js';

// Validación estricta de imágenes subidas (T005 / OWASP ASVS L2):
// inspecciona los magic bytes reales, limita el tamaño a 2 MiB y genera nombre UUID en el servidor.

export type ExtensionImagen = 'jpg' | 'png' | 'webp';

export interface ImagenValidada {
  tipoMime: TipoMimeImagen;
  extension: ExtensionImagen;
  tamanoBytes: number;
  sha256: string;
  nombreArchivo: string;
}

export class ImagenInvalidaError extends Error {
  constructor(
    readonly status: number,
    readonly codigo: string,
    message: string,
  ) {
    super(message);
    this.name = 'ImagenInvalidaError';
  }
}

export const NOMBRE_IMAGEN_REGEX = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}\.(jpg|png|webp)$/;

function detectarFirma(
  buffer: Buffer,
): { tipoMime: TipoMimeImagen; extension: ExtensionImagen } | null {
  if (buffer.length >= 3 && buffer[0] === 0xff && buffer[1] === 0xd8 && buffer[2] === 0xff) {
    return { tipoMime: 'image/jpeg', extension: 'jpg' };
  }
  if (
    buffer.length >= 8 &&
    buffer[0] === 0x89 &&
    buffer[1] === 0x50 &&
    buffer[2] === 0x4e &&
    buffer[3] === 0x47 &&
    buffer[4] === 0x0d &&
    buffer[5] === 0x0a &&
    buffer[6] === 0x1a &&
    buffer[7] === 0x0a
  ) {
    return { tipoMime: 'image/png', extension: 'png' };
  }
  if (
    buffer.length >= 12 &&
    buffer.subarray(0, 4).toString('ascii') === 'RIFF' &&
    buffer.subarray(8, 12).toString('ascii') === 'WEBP'
  ) {
    return { tipoMime: 'image/webp', extension: 'webp' };
  }
  return null;
}

export function validarImagenBinaria(buffer: Buffer, contentType?: string): ImagenValidada {
  if (buffer.length === 0) {
    throw new ImagenInvalidaError(
      400,
      'imagen_vacia',
      'El archivo de imagen está vacío. Selecciona una imagen JPEG, PNG o WebP.',
    );
  }
  if (buffer.length > IMAGEN_MAX_BYTES) {
    throw new ImagenInvalidaError(
      413,
      'archivo_demasiado_grande',
      'La imagen supera el máximo de 2 MiB. Reduce su tamaño e inténtalo de nuevo.',
    );
  }

  const detectado = detectarFirma(buffer);
  if (!detectado) {
    throw new ImagenInvalidaError(
      400,
      'imagen_invalida',
      'El archivo no corresponde a una imagen JPEG, PNG o WebP válida.',
    );
  }

  const declarado = contentType?.split(';')[0]?.trim().toLowerCase();
  if (declarado && declarado !== detectado.tipoMime) {
    throw new ImagenInvalidaError(
      400,
      'tipo_imagen_no_coincide',
      'El tipo declarado del archivo no coincide con su contenido real.',
    );
  }

  const sha256 = createHash('sha256').update(buffer).digest('hex');
  return {
    tipoMime: detectado.tipoMime,
    extension: detectado.extension,
    tamanoBytes: buffer.length,
    sha256,
    nombreArchivo: `${randomUUID()}.${detectado.extension}`,
  };
}
