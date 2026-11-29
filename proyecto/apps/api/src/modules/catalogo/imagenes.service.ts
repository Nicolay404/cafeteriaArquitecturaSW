import type {
  ImagenSubidaResponse,
  TipoMimeImagen,
} from '../../../../../packages/contracts/src/catalogo.js';
import type { TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import { CatalogoError } from './catalogo.deps.js';
import {
  ImagenInvalidaError,
  NOMBRE_IMAGEN_REGEX,
  validarImagenBinaria,
} from './imagen-validador.js';
import type { AlmacenImagenes, ImagenBinaria, ImagenGuardada } from './ports.js';

// Adaptador PostgreSQL (bytea) para AlmacenImagenes y servicio de subida/lectura segura.
// Las consultas del menú nunca leen la columna `contenido` (bytea): solo `PgAlmacenImagenes.leer`.

export class PgAlmacenImagenes implements AlmacenImagenes {
  constructor(private readonly db: TransactionalDb) {}

  async guardar(input: {
    nombreArchivo: string;
    tipoMime: TipoMimeImagen;
    tamanoBytes: number;
    sha256: string;
    contenido: Buffer;
    subidaPor: string;
  }): Promise<ImagenGuardada> {
    return this.db.transaction(async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        nombre_archivo: string;
        tipo_mime: TipoMimeImagen;
        tamano_bytes: number;
      }>(
        `INSERT INTO catalog.imagen
           (nombre_archivo, tipo_mime, tamano_bytes, sha256, contenido, subida_por)
         VALUES ($1, $2, $3, $4, $5, $6)
         RETURNING id, nombre_archivo, tipo_mime, tamano_bytes`,
        [
          input.nombreArchivo,
          input.tipoMime,
          input.tamanoBytes,
          input.sha256,
          input.contenido,
          input.subidaPor,
        ],
      );
      const row = rows[0]!;
      await tx.query(
        `INSERT INTO catalog.auditoria (entidad, entidad_id, accion, actor_id, actor_rol, despues)
         VALUES ('imagen', $1, 'subir_imagen', $2, 'admin', $3::jsonb)`,
        [
          row.id,
          input.subidaPor,
          JSON.stringify({
            nombreArchivo: row.nombre_archivo,
            tipoMime: row.tipo_mime,
            tamanoBytes: row.tamano_bytes,
          }),
        ],
      );
      return {
        id: row.id,
        nombreArchivo: row.nombre_archivo,
        tipoMime: row.tipo_mime,
        tamanoBytes: row.tamano_bytes,
      };
    });
  }

  async leer(nombreArchivo: string): Promise<ImagenBinaria | null> {
    const { rows } = await this.db.query<{
      tipo_mime: TipoMimeImagen;
      contenido: Buffer;
      sha256: string;
    }>(
      `SELECT tipo_mime, contenido, sha256
       FROM catalog.imagen
       WHERE nombre_archivo = $1`,
      [nombreArchivo],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      tipoMime: row.tipo_mime,
      contenido: row.contenido,
      sha256: row.sha256,
    };
  }
}

export class ImagenesService {
  constructor(private readonly almacen: AlmacenImagenes) {}

  async subir(
    buffer: Buffer,
    contentType: string | undefined,
    actorId: string,
  ): Promise<ImagenSubidaResponse> {
    let validada;
    try {
      validada = validarImagenBinaria(buffer, contentType);
    } catch (error) {
      if (error instanceof ImagenInvalidaError) {
        throw new CatalogoError(error.status, error.codigo, error.message);
      }
      throw error;
    }

    const guardada = await this.almacen.guardar({
      nombreArchivo: validada.nombreArchivo,
      tipoMime: validada.tipoMime,
      tamanoBytes: validada.tamanoBytes,
      sha256: validada.sha256,
      contenido: buffer,
      subidaPor: actorId,
    });

    return {
      ...guardada,
      url: `/api/catalogo/imagenes/${guardada.nombreArchivo}`,
    };
  }

  async obtener(nombreArchivo: string): Promise<ImagenBinaria> {
    if (!NOMBRE_IMAGEN_REGEX.test(nombreArchivo)) {
      throw new CatalogoError(404, 'no_encontrado', 'No encontramos esa imagen.');
    }
    const imagen = await this.almacen.leer(nombreArchivo);
    if (!imagen) {
      throw new CatalogoError(404, 'no_encontrado', 'No encontramos esa imagen.');
    }
    return imagen;
  }
}
