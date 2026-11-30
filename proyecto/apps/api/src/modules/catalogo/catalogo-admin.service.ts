import type {
  Alergeno,
  AuditoriaRegistroAdmin,
  CategoriaAdmin,
  CategoriaCreateRequest,
  CategoriaPatchRequest,
  Disponibilidad,
  EstadoMenu,
  HorarioFranja,
  MenuCreateRequest,
  MenuDetalleAdmin,
  MenuPatchRequest,
  MenuPublicoResponse,
  MenuResumenAdmin,
  ProductoAdmin,
  ProductoCreateRequest,
  ProductoPatchRequest,
  ResumenCambiosVersion,
  VersionResumenAdmin,
} from '../../../../../packages/contracts/src/catalogo.js';
import type { Db, TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { CatalogoCache } from './catalogo.cache.js';
import { CatalogoError } from './catalogo.deps.js';
import { proyectarMenuPublico } from './horarios.js';
import type { InstantaneaMenu } from './horarios.js';
import {
  calcularResumenCambios,
  construirInstantanea,
  validarMenuParaPublicacion,
} from './version-diff.js';
import type { ErrorPublicacion, MenuEditableParaVersion } from './version-diff.js';

// Casos de uso de administración del catálogo (US2 y US3):
// borradores, categorías, productos, horarios, previsualización, publicación versionada,
// retiro, restauración, bloqueo optimista (409) y auditoría inmutable.

export interface CatalogoAdminServiceDeps {
  db: TransactionalDb;
  cache: CatalogoCache;
  zonaHoraria: string;
  now?: () => number;
}

interface MenuRow {
  id: string;
  nombre: string;
  descripcion: string;
  estado: EstadoMenu;
  version_actual_id: string | null;
  version_numero: number | null;
  revision: number;
  actualizado_en: Date | string;
}

interface ProductoRow {
  id: string;
  menu_id: string;
  categoria_id: string;
  nombre: string;
  descripcion: string;
  precio_centavos: number;
  imagen_id: string | null;
  imagen_nombre: string | null;
  texto_alternativo: string | null;
  alergenos: Alergeno[] | null;
  disponibilidad: Disponibilidad;
  existencias: number | null;
  orden: number;
  revision: number;
}

const iso = (v: Date | string) => (v instanceof Date ? v.toISOString() : String(v));
const horaHHMM = (v: string) => v.slice(0, 5);

function mapMenuResumen(row: MenuRow): MenuResumenAdmin {
  return {
    id: row.id,
    nombre: row.nombre,
    descripcion: row.descripcion,
    estado: row.estado,
    versionActualNumero: row.version_numero,
    revision: row.revision,
    actualizadoEn: iso(row.actualizado_en),
  };
}

function mapProducto(row: ProductoRow): ProductoAdmin {
  return {
    id: row.id,
    menuId: row.menu_id,
    categoriaId: row.categoria_id,
    nombre: row.nombre,
    descripcion: row.descripcion,
    precioCentavos: row.precio_centavos,
    imagenId: row.imagen_id,
    imagenNombre: row.imagen_nombre,
    imagenUrl: row.imagen_nombre ? `/api/catalogo/imagenes/${row.imagen_nombre}` : null,
    textoAlternativo: row.texto_alternativo,
    alergenos: row.alergenos,
    disponibilidad: row.disponibilidad,
    existencias: row.existencias,
    orden: row.orden,
    revision: row.revision,
  };
}

async function registrarAuditoria(
  tx: Db,
  input: {
    entidad: 'menu' | 'categoria' | 'producto' | 'version' | 'imagen';
    entidadId: string;
    accion: string;
    actorId: string;
    actorRol?: 'admin' | 'personal' | 'sistema';
    antes?: unknown;
    despues?: unknown;
  },
): Promise<void> {
  await tx.query(
    `INSERT INTO catalog.auditoria (entidad, entidad_id, accion, actor_id, actor_rol, antes, despues)
     VALUES ($1, $2, $3, $4, $5, $6::jsonb, $7::jsonb)`,
    [
      input.entidad,
      input.entidadId,
      input.accion,
      input.actorId,
      input.actorRol ?? 'admin',
      input.antes === undefined ? null : JSON.stringify(input.antes),
      input.despues === undefined ? null : JSON.stringify(input.despues),
    ],
  );
}

async function reemplazarHorarios(
  tx: Db,
  menuId: string,
  horarios: readonly HorarioFranja[],
): Promise<void> {
  await tx.query(`DELETE FROM catalog.menu_horario WHERE menu_id = $1`, [menuId]);
  for (const h of horarios) {
    await tx.query(
      `INSERT INTO catalog.menu_horario (menu_id, dia_semana, hora_inicio, hora_fin)
       VALUES ($1, $2, $3, $4)`,
      [menuId, h.diaSemana, h.horaInicio, h.horaFin],
    );
  }
}

/**
 * Sincroniza `catalog.producto_operativo` con la instantánea recién publicada o restaurada.
 * Los productos ya publicados conservan su disponibilidad, existencias y revisión operativas
 * (un producto agotado nunca vuelve a disponible en silencio).
 */
async function sincronizarEstadoOperativo(
  tx: Db,
  menuId: string,
  instantanea: InstantaneaMenu,
  inicialPorProducto: ReadonlyMap<
    string,
    { disponibilidad: Disponibilidad; existencias: number | null }
  >,
): Promise<void> {
  const publicados: string[] = [];
  for (const cat of instantanea.categorias) {
    for (const prod of cat.productos) {
      publicados.push(prod.id);
      const inicial = inicialPorProducto.get(prod.id);
      const disp: Disponibilidad = inicial?.disponibilidad ?? 'disponible';
      const existencias = inicial?.existencias ?? null;
      await tx.query(
        `INSERT INTO catalog.producto_operativo
           (producto_id, menu_id, menu_nombre, categoria_nombre, nombre, disponibilidad, existencias, activo)
         VALUES ($1, $2, $3, $4, $5, $6, $7, true)
         ON CONFLICT (producto_id) DO UPDATE
           SET menu_id = EXCLUDED.menu_id,
               menu_nombre = EXCLUDED.menu_nombre,
               categoria_nombre = EXCLUDED.categoria_nombre,
               nombre = EXCLUDED.nombre,
               activo = true,
               actualizado_en = now()`,
        [prod.id, menuId, instantanea.nombre, cat.nombre, prod.nombre, disp, existencias],
      );
    }
  }
  if (publicados.length === 0) {
    await tx.query(
      `UPDATE catalog.producto_operativo
       SET activo = false, actualizado_en = now()
       WHERE menu_id = $1 AND activo = true`,
      [menuId],
    );
  } else {
    await tx.query(
      `UPDATE catalog.producto_operativo
       SET activo = false, actualizado_en = now()
       WHERE menu_id = $1 AND activo = true AND NOT (producto_id = ANY($2::uuid[]))`,
      [menuId, publicados],
    );
  }
}

export class CatalogoAdminService {
  private readonly now: () => number;

  constructor(private readonly deps: CatalogoAdminServiceDeps) {
    this.now = deps.now ?? Date.now;
  }

  async listarMenus(): Promise<MenuResumenAdmin[]> {
    const { rows } = await this.deps.db.query<MenuRow>(
      `SELECT m.id, m.nombre, m.descripcion, m.estado, m.version_actual_id,
              v.numero AS version_numero, m.revision, m.actualizado_en
       FROM catalog.menu m
       LEFT JOIN catalog.menu_version v ON v.id = m.version_actual_id
       ORDER BY m.actualizado_en DESC, m.creado_en DESC`,
    );
    return rows.map(mapMenuResumen);
  }

  async obtenerMenu(menuId: string, conn: Db = this.deps.db): Promise<MenuDetalleAdmin> {
    const { rows: mRows } = await conn.query<MenuRow>(
      `SELECT m.id, m.nombre, m.descripcion, m.estado, m.version_actual_id,
              v.numero AS version_numero, m.revision, m.actualizado_en
       FROM catalog.menu m
       LEFT JOIN catalog.menu_version v ON v.id = m.version_actual_id
       WHERE m.id = $1`,
      [menuId],
    );
    const mRow = mRows[0];
    if (!mRow) throw new CatalogoError(404, 'no_encontrado', 'No encontramos ese menú.');

    const { rows: hRows } = await conn.query<{
      dia_semana: number;
      hora_inicio: string;
      hora_fin: string;
    }>(
      `SELECT dia_semana, hora_inicio::text, hora_fin::text
       FROM catalog.menu_horario
       WHERE menu_id = $1
       ORDER BY dia_semana, hora_inicio`,
      [menuId],
    );

    const { rows: cRows } = await conn.query<{
      id: string;
      menu_id: string;
      nombre: string;
      orden: number;
    }>(
      `SELECT id, menu_id, nombre, orden
       FROM catalog.categoria
       WHERE menu_id = $1
       ORDER BY orden, creada_en`,
      [menuId],
    );

    const { rows: pRows } = await conn.query<ProductoRow>(
      `SELECT p.id, p.menu_id, p.categoria_id, p.nombre, p.descripcion, p.precio_centavos,
              p.imagen_id, i.nombre_archivo AS imagen_nombre, p.texto_alternativo,
              p.alergenos, p.disponibilidad, p.existencias, p.orden, p.revision
       FROM catalog.producto p
       LEFT JOIN catalog.imagen i ON i.id = p.imagen_id
       WHERE p.menu_id = $1
       ORDER BY p.orden, p.creado_en`,
      [menuId],
    );

    return {
      menu: mapMenuResumen(mRow),
      horarios: hRows.map((h) => ({
        diaSemana: h.dia_semana,
        horaInicio: horaHHMM(h.hora_inicio),
        horaFin: horaHHMM(h.hora_fin),
      })),
      categorias: cRows.map((c) => ({
        id: c.id,
        menuId: c.menu_id,
        nombre: c.nombre,
        orden: c.orden,
      })),
      productos: pRows.map(mapProducto),
    };
  }

  async crearMenu(input: MenuCreateRequest, actorId: string): Promise<MenuDetalleAdmin> {
    return this.deps.db.transaction(async (tx) => {
      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO catalog.menu (nombre, descripcion, estado, creado_por)
         VALUES ($1, $2, 'borrador', $3)
         RETURNING id`,
        [input.nombre, input.descripcion, actorId],
      );
      const menuId = rows[0]!.id;
      if (input.horarios.length > 0) await reemplazarHorarios(tx, menuId, input.horarios);
      await registrarAuditoria(tx, {
        entidad: 'menu',
        entidadId: menuId,
        accion: 'crear',
        actorId,
        despues: { nombre: input.nombre, descripcion: input.descripcion, horarios: input.horarios },
      });
      return this.obtenerMenu(menuId, tx);
    });
  }

  private async incrementarRevisionMenu(
    tx: Db,
    menuId: string,
    revisionEsperada: number,
  ): Promise<number> {
    const { rows } = await tx.query<{ revision: number }>(
      `UPDATE catalog.menu
       SET revision = revision + 1, actualizado_en = now()
       WHERE id = $1 AND revision = $2
       RETURNING revision`,
      [menuId, revisionEsperada],
    );
    if (!rows[0]) {
      const { rows: actual } = await tx.query<{ revision: number }>(
        `SELECT revision FROM catalog.menu WHERE id = $1`,
        [menuId],
      );
      if (!actual[0]) throw new CatalogoError(404, 'no_encontrado', 'No encontramos ese menú.');
      throw new CatalogoError(
        409,
        'conflicto_edicion',
        `Otro administrador modificó este menú (revisión actual: ${actual[0].revision}). Recarga antes de guardar para no perder cambios.`,
      );
    }
    return rows[0].revision;
  }

  async editarMenu(
    menuId: string,
    input: MenuPatchRequest,
    actorId: string,
  ): Promise<MenuDetalleAdmin> {
    return this.deps.db.transaction(async (tx) => {
      const antes = await this.obtenerMenu(menuId, tx);
      await this.incrementarRevisionMenu(tx, menuId, input.revisionEsperada);
      const nombre = input.nombre ?? antes.menu.nombre;
      const descripcion = input.descripcion ?? antes.menu.descripcion;
      await tx.query(`UPDATE catalog.menu SET nombre = $1, descripcion = $2 WHERE id = $3`, [
        nombre,
        descripcion,
        menuId,
      ]);
      if (input.horarios !== undefined) await reemplazarHorarios(tx, menuId, input.horarios);
      const despues = await this.obtenerMenu(menuId, tx);
      await registrarAuditoria(tx, {
        entidad: 'menu',
        entidadId: menuId,
        accion: 'editar',
        actorId,
        antes: {
          nombre: antes.menu.nombre,
          descripcion: antes.menu.descripcion,
          horarios: antes.horarios,
        },
        despues: {
          nombre: despues.menu.nombre,
          descripcion: despues.menu.descripcion,
          horarios: despues.horarios,
        },
      });
      return despues;
    });
  }

  async crearCategoria(
    menuId: string,
    input: CategoriaCreateRequest,
    actorId: string,
  ): Promise<{ categoria: CategoriaAdmin; menuRevision: number }> {
    return this.deps.db.transaction(async (tx) => {
      const menuRevision = await this.incrementarRevisionMenu(tx, menuId, input.revisionEsperada);
      try {
        const { rows } = await tx.query<{
          id: string;
          menu_id: string;
          nombre: string;
          orden: number;
        }>(
          `INSERT INTO catalog.categoria (menu_id, nombre, orden)
           VALUES ($1, $2, $3)
           RETURNING id, menu_id, nombre, orden`,
          [menuId, input.nombre, input.orden],
        );
        const cat = rows[0]!;
        await registrarAuditoria(tx, {
          entidad: 'categoria',
          entidadId: cat.id,
          accion: 'crear',
          actorId,
          despues: { menuId, nombre: cat.nombre, orden: cat.orden },
        });
        return {
          categoria: { id: cat.id, menuId: cat.menu_id, nombre: cat.nombre, orden: cat.orden },
          menuRevision,
        };
      } catch (error) {
        if (error instanceof Error && /categoria_menu_nombre_unico/.test(error.message)) {
          throw new CatalogoError(
            409,
            'categoria_duplicada',
            'Ya existe una categoría con ese nombre en este menú.',
          );
        }
        throw error;
      }
    });
  }

  async editarCategoria(
    categoriaId: string,
    input: CategoriaPatchRequest,
    actorId: string,
  ): Promise<{ categoria: CategoriaAdmin; menuRevision: number }> {
    return this.deps.db.transaction(async (tx) => {
      const { rows: prevRows } = await tx.query<{
        id: string;
        menu_id: string;
        nombre: string;
        orden: number;
      }>(`SELECT id, menu_id, nombre, orden FROM catalog.categoria WHERE id = $1`, [categoriaId]);
      const prev = prevRows[0];
      if (!prev) throw new CatalogoError(404, 'no_encontrado', 'No encontramos esa categoría.');

      const menuRevision = await this.incrementarRevisionMenu(
        tx,
        prev.menu_id,
        input.revisionEsperada,
      );
      const nombre = input.nombre ?? prev.nombre;
      const orden = input.orden ?? prev.orden;
      await tx.query(
        `UPDATE catalog.categoria SET nombre = $1, orden = $2, actualizada_en = now() WHERE id = $3`,
        [nombre, orden, categoriaId],
      );
      await registrarAuditoria(tx, {
        entidad: 'categoria',
        entidadId: categoriaId,
        accion: 'editar',
        actorId,
        antes: { nombre: prev.nombre, orden: prev.orden },
        despues: { nombre, orden },
      });
      return {
        categoria: { id: categoriaId, menuId: prev.menu_id, nombre, orden },
        menuRevision,
      };
    });
  }

  async eliminarCategoria(
    categoriaId: string,
    revisionEsperada: number,
    actorId: string,
  ): Promise<void> {
    await this.deps.db.transaction(async (tx) => {
      const { rows: prevRows } = await tx.query<{ id: string; menu_id: string; nombre: string }>(
        `SELECT id, menu_id, nombre FROM catalog.categoria WHERE id = $1`,
        [categoriaId],
      );
      const prev = prevRows[0];
      if (!prev) throw new CatalogoError(404, 'no_encontrado', 'No encontramos esa categoría.');
      await this.incrementarRevisionMenu(tx, prev.menu_id, revisionEsperada);

      const { rows: prodCount } = await tx.query<{ total: string }>(
        `SELECT count(*)::text AS total FROM catalog.producto WHERE categoria_id = $1`,
        [categoriaId],
      );
      if (Number(prodCount[0]?.total ?? 0) > 0) {
        throw new CatalogoError(
          409,
          'categoria_con_productos',
          'Mueve o elimina los productos de esta categoría antes de borrarla.',
        );
      }
      await tx.query(`DELETE FROM catalog.categoria WHERE id = $1`, [categoriaId]);
      await registrarAuditoria(tx, {
        entidad: 'categoria',
        entidadId: categoriaId,
        accion: 'eliminar',
        actorId,
        antes: { menuId: prev.menu_id, nombre: prev.nombre },
      });
    });
  }

  async crearProducto(
    menuId: string,
    input: ProductoCreateRequest,
    actorId: string,
  ): Promise<{ producto: ProductoAdmin; menuRevision: number }> {
    return this.deps.db.transaction(async (tx) => {
      const { rows: catRows } = await tx.query<{ id: string }>(
        `SELECT id FROM catalog.categoria WHERE id = $1 AND menu_id = $2`,
        [input.categoriaId, menuId],
      );
      if (!catRows[0]) {
        throw new CatalogoError(400, 'datos_invalidos', 'La categoría no pertenece a este menú.', [
          { campo: 'categoriaId', mensaje: 'Selecciona una categoría de este menú.' },
        ]);
      }

      const existencias = input.existencias ?? null;
      const disponibilidad: Disponibilidad = existencias === 0 ? 'agotado' : input.disponibilidad;

      const { rows } = await tx.query<{ id: string }>(
        `INSERT INTO catalog.producto
           (menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id,
            texto_alternativo, alergenos, disponibilidad, existencias, orden)
         VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11)
         RETURNING id`,
        [
          menuId,
          input.categoriaId,
          input.nombre,
          input.descripcion,
          input.precioCentavos,
          input.imagenId ?? null,
          input.textoAlternativo ?? null,
          input.alergenos ?? null,
          disponibilidad,
          existencias,
          input.orden,
        ],
      );
      const prodId = rows[0]!.id;
      const { rows: revRows } = await tx.query<{ revision: number }>(
        `UPDATE catalog.menu SET revision = revision + 1, actualizado_en = now()
         WHERE id = $1 RETURNING revision`,
        [menuId],
      );
      const { rows: full } = await tx.query<ProductoRow>(
        `SELECT p.id, p.menu_id, p.categoria_id, p.nombre, p.descripcion, p.precio_centavos,
                p.imagen_id, i.nombre_archivo AS imagen_nombre, p.texto_alternativo,
                p.alergenos, p.disponibilidad, p.existencias, p.orden, p.revision
         FROM catalog.producto p
         LEFT JOIN catalog.imagen i ON i.id = p.imagen_id
         WHERE p.id = $1`,
        [prodId],
      );
      const producto = mapProducto(full[0]!);
      await registrarAuditoria(tx, {
        entidad: 'producto',
        entidadId: prodId,
        accion: 'crear',
        actorId,
        despues: {
          nombre: producto.nombre,
          precioCentavos: producto.precioCentavos,
          alergenos: producto.alergenos,
        },
      });
      return { producto, menuRevision: revRows[0]!.revision };
    });
  }

  async editarProducto(
    productoId: string,
    input: ProductoPatchRequest,
    actorId: string,
  ): Promise<{ producto: ProductoAdmin; menuRevision: number }> {
    return this.deps.db.transaction(async (tx) => {
      const { rows: prevRows } = await tx.query<ProductoRow>(
        `SELECT p.id, p.menu_id, p.categoria_id, p.nombre, p.descripcion, p.precio_centavos,
                p.imagen_id, i.nombre_archivo AS imagen_nombre, p.texto_alternativo,
                p.alergenos, p.disponibilidad, p.existencias, p.orden, p.revision
         FROM catalog.producto p
         LEFT JOIN catalog.imagen i ON i.id = p.imagen_id
         WHERE p.id = $1`,
        [productoId],
      );
      const prev = prevRows[0];
      if (!prev) throw new CatalogoError(404, 'no_encontrado', 'No encontramos ese producto.');

      if (prev.revision !== input.revisionEsperada) {
        throw new CatalogoError(
          409,
          'conflicto_edicion',
          `Otro administrador modificó este producto (revisión actual: ${prev.revision}). Recarga antes de guardar.`,
        );
      }

      const categoriaId = input.categoriaId ?? prev.categoria_id;
      const nombre = input.nombre ?? prev.nombre;
      const descripcion = input.descripcion ?? prev.descripcion;
      const precioCentavos = input.precioCentavos ?? prev.precio_centavos;
      const imagenId = input.imagenId === undefined ? prev.imagen_id : input.imagenId;
      const textoAlternativo =
        input.textoAlternativo === undefined ? prev.texto_alternativo : input.textoAlternativo;
      const alergenos = input.alergenos === undefined ? prev.alergenos : input.alergenos;
      const orden = input.orden ?? prev.orden;

      const { rows: updated } = await tx.query<{ revision: number }>(
        `UPDATE catalog.producto
         SET categoria_id = $1, nombre = $2, descripcion = $3, precio_centavos = $4,
             imagen_id = $5, texto_alternativo = $6, alergenos = $7, orden = $8,
             revision = revision + 1, actualizado_en = now()
         WHERE id = $9 AND revision = $10
         RETURNING revision`,
        [
          categoriaId,
          nombre,
          descripcion,
          precioCentavos,
          imagenId,
          textoAlternativo,
          alergenos,
          orden,
          productoId,
          input.revisionEsperada,
        ],
      );
      if (!updated[0]) {
        throw new CatalogoError(
          409,
          'conflicto_edicion',
          'Otro administrador modificó este producto al mismo tiempo. Recarga antes de guardar.',
        );
      }

      const { rows: revRows } = await tx.query<{ revision: number }>(
        `UPDATE catalog.menu SET revision = revision + 1, actualizado_en = now()
         WHERE id = $1 RETURNING revision`,
        [prev.menu_id],
      );

      const { rows: full } = await tx.query<ProductoRow>(
        `SELECT p.id, p.menu_id, p.categoria_id, p.nombre, p.descripcion, p.precio_centavos,
                p.imagen_id, i.nombre_archivo AS imagen_nombre, p.texto_alternativo,
                p.alergenos, p.disponibilidad, p.existencias, p.orden, p.revision
         FROM catalog.producto p
         LEFT JOIN catalog.imagen i ON i.id = p.imagen_id
         WHERE p.id = $1`,
        [productoId],
      );
      const despues = mapProducto(full[0]!);
      const cambioPrecio = prev.precio_centavos !== precioCentavos;
      await registrarAuditoria(tx, {
        entidad: 'producto',
        entidadId: productoId,
        accion: cambioPrecio ? 'cambiar_precio' : 'editar',
        actorId,
        antes: {
          nombre: prev.nombre,
          descripcion: prev.descripcion,
          precioCentavos: prev.precio_centavos,
          textoAlternativo: prev.texto_alternativo,
          alergenos: prev.alergenos,
        },
        despues: {
          nombre: despues.nombre,
          descripcion: despues.descripcion,
          precioCentavos: despues.precioCentavos,
          textoAlternativo: despues.textoAlternativo,
          alergenos: despues.alergenos,
        },
      });
      return { producto: despues, menuRevision: revRows[0]!.revision };
    });
  }

  async eliminarProducto(
    productoId: string,
    revisionEsperada: number,
    actorId: string,
  ): Promise<void> {
    await this.deps.db.transaction(async (tx) => {
      const { rows } = await tx.query<{
        id: string;
        menu_id: string;
        nombre: string;
        precio_centavos: number;
        revision: number;
      }>(
        `SELECT id, menu_id, nombre, precio_centavos, revision
         FROM catalog.producto WHERE id = $1`,
        [productoId],
      );
      const prev = rows[0];
      if (!prev) throw new CatalogoError(404, 'no_encontrado', 'No encontramos ese producto.');
      if (prev.revision !== revisionEsperada) {
        throw new CatalogoError(
          409,
          'conflicto_edicion',
          `Otro administrador modificó este producto (revisión actual: ${prev.revision}). Recarga antes de eliminarlo.`,
        );
      }
      await tx.query(`DELETE FROM catalog.producto WHERE id = $1`, [productoId]);
      await tx.query(
        `UPDATE catalog.menu SET revision = revision + 1, actualizado_en = now() WHERE id = $1`,
        [prev.menu_id],
      );
      await registrarAuditoria(tx, {
        entidad: 'producto',
        entidadId: productoId,
        accion: 'eliminar',
        actorId,
        antes: { nombre: prev.nombre, precioCentavos: prev.precio_centavos },
      });
    });
  }

  async previsualizarMenu(
    menuId: string,
  ): Promise<{ vistaCliente: MenuPublicoResponse; erroresPublicacion: ErrorPublicacion[] }> {
    const detalle = await this.obtenerMenu(menuId);
    const editable = this.aEditable(detalle);
    const erroresPublicacion = validarMenuParaPublicacion(editable);
    const instantanea = construirInstantanea(editable);
    const disponibilidadPorProducto = Object.fromEntries(
      detalle.productos.map((p) => [
        p.id,
        { disponibilidad: p.disponibilidad, existencias: p.existencias },
      ]),
    );
    const vistaCliente = proyectarMenuPublico({
      menus: [
        {
          menuId,
          versionNumero: (detalle.menu.versionActualNumero ?? 0) + 1,
          publicadaEn: new Date(this.now()).toISOString(),
          instantanea: { ...instantanea, horarios: [] },
        },
      ],
      disponibilidadPorProducto,
      ahora: new Date(this.now()),
      zonaHoraria: this.deps.zonaHoraria,
    });
    return { vistaCliente, erroresPublicacion };
  }

  async publicarMenu(
    menuId: string,
    revisionEsperada: number,
    actorId: string,
  ): Promise<{ menu: MenuResumenAdmin; version: VersionResumenAdmin }> {
    const resultado = await this.deps.db.transaction(async (tx) => {
      const detalle = await this.obtenerMenu(menuId, tx);
      const editable = this.aEditable(detalle);
      const errores = validarMenuParaPublicacion(editable);
      if (errores.length > 0) {
        throw new CatalogoError(
          422,
          'publicacion_incompleta',
          'No se puede publicar el menú hasta completar los datos obligatorios de todos los productos.',
          errores,
        );
      }

      await this.incrementarRevisionMenu(tx, menuId, revisionEsperada);

      const { rows: ultimaRows } = await tx.query<{
        numero: number;
        instantanea: InstantaneaMenu;
      }>(
        `SELECT numero, instantanea
         FROM catalog.menu_version
         WHERE menu_id = $1
         ORDER BY numero DESC
         LIMIT 1`,
        [menuId],
      );
      const previa = ultimaRows[0] ?? null;
      const nuevoNumero = (previa?.numero ?? 0) + 1;
      const instantanea = construirInstantanea(editable);
      const resumenCambios = calcularResumenCambios(previa?.instantanea ?? null, instantanea, null);

      const { rows: vRows } = await tx.query<{
        id: string;
        numero: number;
        publicada_por: string;
        publicada_en: Date | string;
        restaurada_desde_version: number | null;
        resumen_cambios: ResumenCambiosVersion;
      }>(
        `INSERT INTO catalog.menu_version
           (menu_id, numero, instantanea, resumen_cambios, publicada_por, restaurada_desde_version)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, NULL)
         RETURNING id, numero, publicada_por, publicada_en, restaurada_desde_version, resumen_cambios`,
        [menuId, nuevoNumero, JSON.stringify(instantanea), JSON.stringify(resumenCambios), actorId],
      );
      const versionRow = vRows[0]!;

      await tx.query(
        `UPDATE catalog.menu SET estado = 'publicado', version_actual_id = $1 WHERE id = $2`,
        [versionRow.id, menuId],
      );

      const inicialPorProducto = new Map(
        detalle.productos.map((p) => [
          p.id,
          { disponibilidad: p.disponibilidad, existencias: p.existencias },
        ]),
      );
      await sincronizarEstadoOperativo(tx, menuId, instantanea, inicialPorProducto);

      await registrarAuditoria(tx, {
        entidad: 'version',
        entidadId: versionRow.id,
        accion: 'publicar',
        actorId,
        despues: { menuId, numero: nuevoNumero, resumenCambios },
      });

      await tx.query(
        `INSERT INTO catalog.outbox_catalogo (tipo, carga)
         VALUES ('catalogo.menu_publicado', $1::jsonb)`,
        [JSON.stringify({ menuId, versionId: versionRow.id, numero: nuevoNumero })],
      );

      const actualizado = await this.obtenerMenu(menuId, tx);
      return {
        menu: actualizado.menu,
        version: {
          id: versionRow.id,
          numero: versionRow.numero,
          publicadaPor: versionRow.publicada_por,
          publicadaEn: iso(versionRow.publicada_en),
          restauradaDesdeVersion: versionRow.restaurada_desde_version,
          resumenCambios: versionRow.resumen_cambios,
        },
      };
    });

    await this.deps.cache.invalidar();
    return resultado;
  }

  async retirarMenu(
    menuId: string,
    revisionEsperada: number,
    actorId: string,
  ): Promise<MenuResumenAdmin> {
    const menu = await this.deps.db.transaction(async (tx) => {
      await this.incrementarRevisionMenu(tx, menuId, revisionEsperada);
      await tx.query(`UPDATE catalog.menu SET estado = 'retirado' WHERE id = $1`, [menuId]);
      await tx.query(
        `UPDATE catalog.producto_operativo
         SET activo = false, actualizado_en = now()
         WHERE menu_id = $1 AND activo = true`,
        [menuId],
      );
      await registrarAuditoria(tx, {
        entidad: 'menu',
        entidadId: menuId,
        accion: 'retirar',
        actorId,
        despues: { estado: 'retirado' },
      });
      await tx.query(
        `INSERT INTO catalog.outbox_catalogo (tipo, carga)
         VALUES ('catalogo.menu_retirado', $1::jsonb)`,
        [JSON.stringify({ menuId })],
      );
      return (await this.obtenerMenu(menuId, tx)).menu;
    });
    await this.deps.cache.invalidar();
    return menu;
  }

  async listarVersiones(menuId: string): Promise<VersionResumenAdmin[]> {
    const { rows } = await this.deps.db.query<{
      id: string;
      numero: number;
      publicada_por: string;
      publicada_en: Date | string;
      restaurada_desde_version: number | null;
      resumen_cambios: ResumenCambiosVersion;
    }>(
      `SELECT id, numero, publicada_por, publicada_en, restaurada_desde_version, resumen_cambios
       FROM catalog.menu_version
       WHERE menu_id = $1
       ORDER BY numero DESC`,
      [menuId],
    );
    return rows.map((r) => ({
      id: r.id,
      numero: r.numero,
      publicadaPor: r.publicada_por,
      publicadaEn: iso(r.publicada_en),
      restauradaDesdeVersion: r.restaurada_desde_version,
      resumenCambios: r.resumen_cambios,
    }));
  }

  async restaurarVersion(
    menuId: string,
    numeroObjetivo: number,
    revisionEsperada: number,
    actorId: string,
  ): Promise<{ menu: MenuResumenAdmin; version: VersionResumenAdmin }> {
    const resultado = await this.deps.db.transaction(async (tx) => {
      await this.incrementarRevisionMenu(tx, menuId, revisionEsperada);

      const { rows: targetRows } = await tx.query<{ instantanea: InstantaneaMenu }>(
        `SELECT instantanea FROM catalog.menu_version WHERE menu_id = $1 AND numero = $2`,
        [menuId, numeroObjetivo],
      );
      const objetivo = targetRows[0]?.instantanea;
      if (!objetivo) {
        throw new CatalogoError(404, 'no_encontrado', 'No encontramos esa versión del menú.');
      }

      const { rows: ultimaRows } = await tx.query<{
        numero: number;
        instantanea: InstantaneaMenu;
      }>(
        `SELECT numero, instantanea FROM catalog.menu_version WHERE menu_id = $1 ORDER BY numero DESC LIMIT 1`,
        [menuId],
      );
      const ultima = ultimaRows[0]!;
      const nuevoNumero = ultima.numero + 1;

      // Sincronizar tablas editables en sitio (sin reiniciar revisiones de productos existentes).
      await tx.query(`UPDATE catalog.menu SET nombre = $1, descripcion = $2 WHERE id = $3`, [
        objetivo.nombre,
        objetivo.descripcion,
        menuId,
      ]);
      await reemplazarHorarios(tx, menuId, objetivo.horarios);

      const catIds = objetivo.categorias.map((c) => c.id);
      const prodIds: string[] = [];
      for (const cat of objetivo.categorias) {
        await tx.query(
          `INSERT INTO catalog.categoria (id, menu_id, nombre, orden)
           VALUES ($1, $2, $3, $4)
           ON CONFLICT (id) DO UPDATE
             SET nombre = EXCLUDED.nombre, orden = EXCLUDED.orden, actualizada_en = now()`,
          [cat.id, menuId, cat.nombre, cat.orden],
        );
        for (const prod of cat.productos) {
          prodIds.push(prod.id);
          let imagenId: string | null = null;
          if (prod.imagenNombre) {
            const { rows: imgRows } = await tx.query<{ id: string }>(
              `SELECT id FROM catalog.imagen WHERE nombre_archivo = $1`,
              [prod.imagenNombre],
            );
            imagenId = imgRows[0]?.id ?? null;
          }
          await tx.query(
            `INSERT INTO catalog.producto
               (id, menu_id, categoria_id, nombre, descripcion, precio_centavos, imagen_id,
                texto_alternativo, alergenos, disponibilidad, existencias, orden)
             VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, 'disponible', NULL, $10)
             ON CONFLICT (id) DO UPDATE
               SET categoria_id = EXCLUDED.categoria_id,
                   nombre = EXCLUDED.nombre,
                   descripcion = EXCLUDED.descripcion,
                   precio_centavos = EXCLUDED.precio_centavos,
                   imagen_id = EXCLUDED.imagen_id,
                   texto_alternativo = EXCLUDED.texto_alternativo,
                   alergenos = EXCLUDED.alergenos,
                   orden = EXCLUDED.orden,
                   revision = catalog.producto.revision + 1,
                   actualizado_en = now()`,
            [
              prod.id,
              menuId,
              cat.id,
              prod.nombre,
              prod.descripcion,
              prod.precioCentavos,
              imagenId,
              prod.textoAlternativo,
              prod.alergenos,
              prod.orden,
            ],
          );
        }
      }
      if (prodIds.length === 0) {
        await tx.query(`DELETE FROM catalog.producto WHERE menu_id = $1`, [menuId]);
      } else {
        await tx.query(
          `DELETE FROM catalog.producto WHERE menu_id = $1 AND NOT (id = ANY($2::uuid[]))`,
          [menuId, prodIds],
        );
      }
      if (catIds.length === 0) {
        await tx.query(`DELETE FROM catalog.categoria WHERE menu_id = $1`, [menuId]);
      } else {
        await tx.query(
          `DELETE FROM catalog.categoria WHERE menu_id = $1 AND NOT (id = ANY($2::uuid[]))`,
          [menuId, catIds],
        );
      }

      // El estado operativo publicado preserva agotado/existencias/revisión existentes.
      await sincronizarEstadoOperativo(tx, menuId, objetivo, new Map());

      const resumenCambios = calcularResumenCambios(ultima.instantanea, objetivo, numeroObjetivo);
      const { rows: vRows } = await tx.query<{
        id: string;
        numero: number;
        publicada_por: string;
        publicada_en: Date | string;
        restaurada_desde_version: number | null;
        resumen_cambios: ResumenCambiosVersion;
      }>(
        `INSERT INTO catalog.menu_version
           (menu_id, numero, instantanea, resumen_cambios, publicada_por, restaurada_desde_version)
         VALUES ($1, $2, $3::jsonb, $4::jsonb, $5, $6)
         RETURNING id, numero, publicada_por, publicada_en, restaurada_desde_version, resumen_cambios`,
        [
          menuId,
          nuevoNumero,
          JSON.stringify(objetivo),
          JSON.stringify(resumenCambios),
          actorId,
          numeroObjetivo,
        ],
      );
      const versionRow = vRows[0]!;

      await tx.query(
        `UPDATE catalog.menu SET estado = 'publicado', version_actual_id = $1 WHERE id = $2`,
        [versionRow.id, menuId],
      );
      await registrarAuditoria(tx, {
        entidad: 'version',
        entidadId: versionRow.id,
        accion: 'restaurar',
        actorId,
        despues: { menuId, numero: nuevoNumero, restauradaDesdeVersion: numeroObjetivo },
      });
      await tx.query(
        `INSERT INTO catalog.outbox_catalogo (tipo, carga)
         VALUES ('catalogo.menu_publicado', $1::jsonb)`,
        [JSON.stringify({ menuId, versionId: versionRow.id, numero: nuevoNumero })],
      );

      const actualizado = await this.obtenerMenu(menuId, tx);
      return {
        menu: actualizado.menu,
        version: {
          id: versionRow.id,
          numero: versionRow.numero,
          publicadaPor: versionRow.publicada_por,
          publicadaEn: iso(versionRow.publicada_en),
          restauradaDesdeVersion: versionRow.restaurada_desde_version,
          resumenCambios: versionRow.resumen_cambios,
        },
      };
    });

    await this.deps.cache.invalidar();
    return resultado;
  }

  async listarAuditoria(filtros: {
    entidad?: string | undefined;
    entidadId?: string | undefined;
    limite?: number | undefined;
  }): Promise<AuditoriaRegistroAdmin[]> {
    const limite = Math.min(Math.max(filtros.limite ?? 50, 1), 200);
    const clauses: string[] = [];
    const params: unknown[] = [];
    if (filtros.entidad) {
      params.push(filtros.entidad);
      clauses.push(`entidad = $${params.length}`);
    }
    if (filtros.entidadId) {
      params.push(filtros.entidadId);
      clauses.push(`entidad_id = $${params.length}`);
    }
    params.push(limite);
    const where = clauses.length > 0 ? `WHERE ${clauses.join(' AND ')}` : '';
    const { rows } = await this.deps.db.query<{
      id: string;
      entidad: string;
      entidad_id: string;
      accion: string;
      actor_id: string;
      actor_rol: string;
      antes: unknown;
      despues: unknown;
      creado_en: Date | string;
    }>(
      `SELECT id, entidad, entidad_id, accion, actor_id, actor_rol, antes, despues, creado_en
       FROM catalog.auditoria
       ${where}
       ORDER BY creado_en DESC
       LIMIT $${params.length}`,
      params,
    );
    return rows.map((r) => ({
      id: r.id,
      entidad: r.entidad,
      entidadId: r.entidad_id,
      accion: r.accion,
      actorId: r.actor_id,
      actorRol: r.actor_rol,
      antes: r.antes,
      despues: r.despues,
      creadoEn: iso(r.creado_en),
    }));
  }

  private aEditable(detalle: MenuDetalleAdmin): MenuEditableParaVersion {
    return {
      id: detalle.menu.id,
      nombre: detalle.menu.nombre,
      descripcion: detalle.menu.descripcion,
      horarios: detalle.horarios,
      categorias: detalle.categorias,
      productos: detalle.productos,
    };
  }
}
