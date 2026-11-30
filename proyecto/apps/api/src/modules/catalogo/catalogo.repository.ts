import type { Disponibilidad } from '../../../../../packages/contracts/src/catalogo.js';
import type { TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { DatosPublicosCacheados } from './catalogo.cache.js';
import type {
  EstadoOperativoProducto,
  InstantaneaMenu,
  MenuPublicadoCacheado,
} from './horarios.js';
import type { ProductoPublicadoSnapshot, VersionInmutable } from './ports.js';

// Repositorio SQL parametrizado del esquema `catalog`.
// Nunca selecciona `catalog.imagen.contenido` en consultas del menú (solo `nombre_archivo`).

export class CatalogoRepository {
  constructor(private readonly db: TransactionalDb) {}

  async cargarDatosPublicos(): Promise<DatosPublicosCacheados> {
    const { rows: menuRows } = await this.db.query<{
      menu_id: string;
      numero: number;
      publicada_en: Date | string;
      instantanea: InstantaneaMenu;
    }>(
      `SELECT m.id AS menu_id, v.numero, v.publicada_en, v.instantanea
       FROM catalog.menu m
       JOIN catalog.menu_version v ON v.id = m.version_actual_id
       WHERE m.estado = 'publicado'
       ORDER BY v.publicada_en DESC`,
    );

    const menus: MenuPublicadoCacheado[] = menuRows.map((row) => ({
      menuId: row.menu_id,
      versionNumero: row.numero,
      publicadaEn:
        row.publicada_en instanceof Date
          ? row.publicada_en.toISOString()
          : String(row.publicada_en),
      instantanea: row.instantanea,
    }));

    const { rows: dispRows } = await this.db.query<{
      producto_id: string;
      disponibilidad: Disponibilidad;
      existencias: number | null;
    }>(
      `SELECT o.producto_id, o.disponibilidad, o.existencias
       FROM catalog.producto_operativo o
       JOIN catalog.menu m ON m.id = o.menu_id
       WHERE m.estado = 'publicado' AND o.activo = true`,
    );

    const disponibilidadPorProducto: Record<string, EstadoOperativoProducto> = {};
    for (const row of dispRows) {
      disponibilidadPorProducto[row.producto_id] = {
        disponibilidad: row.disponibilidad,
        existencias: row.existencias,
      };
    }

    return { menus, disponibilidadPorProducto };
  }

  async obtenerProductoPublicado(productoId: string): Promise<ProductoPublicadoSnapshot | null> {
    const { rows } = await this.db.query<{
      menu_id: string;
      version_id: string;
      numero: number;
      instantanea: InstantaneaMenu;
      disponibilidad: Disponibilidad;
      existencias: number | null;
    }>(
      `SELECT m.id AS menu_id, v.id AS version_id, v.numero, v.instantanea,
              o.disponibilidad, o.existencias
       FROM catalog.producto_operativo o
       JOIN catalog.menu m ON m.id = o.menu_id
       JOIN catalog.menu_version v ON v.id = m.version_actual_id
       WHERE o.producto_id = $1 AND m.estado = 'publicado' AND o.activo = true`,
      [productoId],
    );
    const row = rows[0];
    if (!row) return null;

    for (const cat of row.instantanea.categorias) {
      const prod = cat.productos.find((item) => item.id === productoId);
      if (prod) {
        const disponible =
          row.disponibilidad === 'disponible' && (row.existencias === null || row.existencias > 0);
        return {
          productoId: prod.id,
          menuId: row.menu_id,
          menuVersionId: row.version_id,
          numeroVersion: row.numero,
          nombre: prod.nombre,
          descripcion: prod.descripcion,
          precioCentavos: prod.precioCentavos,
          disponible,
          disponibilidad: row.disponibilidad,
          existencias: row.existencias,
        };
      }
    }
    return null;
  }

  async obtenerVersion(menuId: string, numero: number): Promise<VersionInmutable | null> {
    const { rows } = await this.db.query<{
      id: string;
      menu_id: string;
      numero: number;
      publicada_por: string;
      publicada_en: Date | string;
      restaurada_desde_version: number | null;
      instantanea: InstantaneaMenu;
    }>(
      `SELECT id, menu_id, numero, publicada_por, publicada_en, restaurada_desde_version, instantanea
       FROM catalog.menu_version
       WHERE menu_id = $1 AND numero = $2`,
      [menuId, numero],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      id: row.id,
      menuId: row.menu_id,
      numero: row.numero,
      publicadaPor: row.publicada_por,
      publicadaEn:
        row.publicada_en instanceof Date
          ? row.publicada_en.toISOString()
          : String(row.publicada_en),
      restauradaDesdeVersion: row.restaurada_desde_version,
      instantanea: row.instantanea,
    };
  }
}
