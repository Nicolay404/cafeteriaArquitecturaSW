// Repositorio de promociones sobre el esquema propio `promotions` (T008, T018, T020; migración 040).
// - Es la FuentePromociones del cotizador: devuelve las activas cuya ventana no ha terminado.
// - Bloqueo optimista por `version` (R9): dos administradores no se pisan.
// - Auditoría (FR-014): cada cambio administrativo escribe en `promotion_changes`, en la misma
//   transacción, el estado antes y después. Un cambio rechazado no deja rastro.
// - Usos de cupón (spec 006): todo o nada por pedido, idempotentes por (promoción, pedido) y sin
//   superar el límite aunque varios pedidos compitan por el último uso.

import { randomUUID } from 'node:crypto';
import type { Pool, PoolClient } from 'pg';
import type { FuentePromociones } from '../aplicacion/cotizador.service.js';
import { siguienteEstado, type AccionEstado, type DatosPromocion } from '../dominio/promocion.js';
import type {
  Alcance,
  EstadoPromocion,
  Promocion,
  ResultadoUsos,
  ValorPromocion,
} from '../dominio/tipos.js';

export class PromocionNoEncontrada extends Error {
  constructor(id: string) {
    super(`No existe la promoción «${id}».`);
    this.name = 'PromocionNoEncontrada';
  }
}

export class ConflictoVersion extends Error {
  constructor() {
    super('Otra persona cambió esta promoción. Recárguela, revise los cambios y vuelva a guardar.');
    this.name = 'ConflictoVersion';
  }
}

export class PromocionArchivada extends Error {
  constructor() {
    super('Una promoción archivada no se puede editar; cree una nueva.');
    this.name = 'PromocionArchivada';
  }
}

export class CuponDuplicado extends Error {
  constructor(codigo: string) {
    super(`El código de cupón «${codigo}» ya lo usa otra promoción; elija otro.`);
    this.name = 'CuponDuplicado';
  }
}

export type AccionAuditada = 'crear' | 'editar' | AccionEstado;

export interface CambioPromocion {
  readonly id: number;
  readonly promocionId: string;
  readonly actorId: string;
  readonly accion: AccionAuditada;
  /** Estado de la promoción antes del cambio (null al crearla), serializado como JSON. */
  readonly antes: Record<string, unknown> | null;
  readonly despues: Record<string, unknown> | null;
  readonly creadoEn: Date;
}

interface Fila {
  id: string;
  nombre: string;
  valor: ValorPromocion;
  alcance: Alcance;
  inicio: Date;
  fin: Date;
  etiqueta_festividad: string | null;
  prioridad: number;
  acumulable: boolean;
  monto_minimo_centavos: string | null;
  cupon_codigo: string | null;
  cupon_limite_usos: number | null;
  usos: number;
  estado: EstadoPromocion;
  version: number;
}

type Consultor = Pick<Pool | PoolClient, 'query'>;

const COLUMNAS = `id, nombre, valor, alcance, inicio, fin, etiqueta_festividad, prioridad, acumulable,
  monto_minimo_centavos, cupon_codigo, cupon_limite_usos, usos, estado, version`;

function aCupon(f: Fila): Promocion['cupon'] {
  if (f.cupon_codigo === null) return undefined;
  if (f.cupon_limite_usos === null) return { codigo: f.cupon_codigo };
  return { codigo: f.cupon_codigo, limiteUsos: f.cupon_limite_usos };
}

function aPromocion(f: Fila): Promocion {
  const cupon = aCupon(f);
  return {
    id: f.id,
    nombre: f.nombre,
    valor: f.valor,
    alcance: f.alcance,
    inicio: f.inicio,
    fin: f.fin,
    prioridad: f.prioridad,
    acumulable: f.acumulable,
    usos: f.usos,
    estado: f.estado,
    version: f.version,
    ...(f.etiqueta_festividad === null ? {} : { etiquetaFestividad: f.etiqueta_festividad }),
    ...(f.monto_minimo_centavos === null
      ? {}
      : { montoMinimoCentavos: Number(f.monto_minimo_centavos) }),
    ...(cupon ? { cupon } : {}),
  };
}

/** Parámetros $3..$14 comunes a crear y actualizar. */
function parametros(d: DatosPromocion): unknown[] {
  return [
    d.nombre,
    d.valor.tipo,
    JSON.stringify(d.valor),
    JSON.stringify(d.alcance),
    d.inicio,
    d.fin,
    d.etiquetaFestividad ?? null,
    d.prioridad,
    d.acumulable,
    d.montoMinimoCentavos ?? null,
    d.cupon?.codigo ?? null,
    d.cupon?.limiteUsos ?? null,
  ];
}

function codigoError(error: unknown): { code?: string; constraint?: string } {
  return error as { code?: string; constraint?: string };
}

function esCuponDuplicado(error: unknown): boolean {
  const e = codigoError(error);
  return e.code === '23505' && e.constraint === 'promotions_cupon_unico';
}

export class RepositorioPromociones implements FuentePromociones {
  constructor(
    private readonly pool: Pool,
    private readonly generarId: () => string = randomUUID,
  ) {}

  private async enTransaccion<T>(trabajo: (cliente: PoolClient) => Promise<T>): Promise<T> {
    const cliente = await this.pool.connect();
    try {
      await cliente.query('BEGIN');
      const resultado = await trabajo(cliente);
      await cliente.query('COMMIT');
      return resultado;
    } catch (error) {
      await cliente.query('ROLLBACK').catch(() => undefined);
      throw error;
    } finally {
      cliente.release();
    }
  }

  private async auditar(
    cliente: Consultor,
    promocionId: string,
    actorId: string,
    accion: AccionAuditada,
    antes: Promocion | null,
    despues: Promocion,
  ): Promise<void> {
    await cliente.query(
      `INSERT INTO promotions.promotion_changes (promocion_id, actor_id, accion, antes, despues)
       VALUES ($1, $2, $3, $4, $5)`,
      [
        promocionId,
        actorId,
        accion,
        antes === null ? null : JSON.stringify(antes),
        JSON.stringify(despues),
      ],
    );
  }

  /** Lee la promoción bloqueando su fila hasta el fin de la transacción. */
  private async bloquear(cliente: Consultor, id: string): Promise<Promocion> {
    const { rows } = await cliente.query<Fila>(
      `SELECT ${COLUMNAS} FROM promotions.promotions WHERE id = $1 FOR UPDATE`,
      [id],
    );
    if (!rows[0]) throw new PromocionNoEncontrada(id);
    return aPromocion(rows[0]);
  }

  async crear(datos: DatosPromocion, actorId: string): Promise<Promocion> {
    try {
      return await this.enTransaccion(async (cliente) => {
        const { rows } = await cliente.query<Fila>(
          `INSERT INTO promotions.promotions (id, creada_por, nombre, tipo, valor, alcance, inicio,
             fin, etiqueta_festividad, prioridad, acumulable, monto_minimo_centavos, cupon_codigo,
             cupon_limite_usos, actualizada_por)
           VALUES ($1, $2, $3, $4, $5, $6, $7, $8, $9, $10, $11, $12, $13, $14, $2)
           RETURNING ${COLUMNAS}`,
          [this.generarId(), actorId, ...parametros(datos)],
        );
        const creada = aPromocion(rows[0] as Fila);
        await this.auditar(cliente, creada.id, actorId, 'crear', null, creada);
        return creada;
      });
    } catch (error) {
      if (esCuponDuplicado(error)) throw new CuponDuplicado(datos.cupon?.codigo ?? '');
      throw error;
    }
  }

  async obtener(id: string): Promise<Promocion | undefined> {
    const { rows } = await this.pool.query<Fila>(
      `SELECT ${COLUMNAS} FROM promotions.promotions WHERE id = $1`,
      [id],
    );
    return rows[0] ? aPromocion(rows[0]) : undefined;
  }

  async listar(
    filtro: { estado?: EstadoPromocion; etiquetaFestividad?: string } = {},
  ): Promise<Promocion[]> {
    const { rows } = await this.pool.query<Fila>(
      `SELECT ${COLUMNAS} FROM promotions.promotions
       WHERE ($1::text IS NULL OR estado = $1) AND ($2::text IS NULL OR etiqueta_festividad = $2)
       ORDER BY creada_en, id`,
      [filtro.estado ?? null, filtro.etiquetaFestividad ?? null],
    );
    return rows.map(aPromocion);
  }

  async candidatas(instante: Date): Promise<readonly Promocion[]> {
    const { rows } = await this.pool.query<Fila>(
      `SELECT ${COLUMNAS} FROM promotions.promotions
       WHERE estado = 'activa' AND fin > $1 ORDER BY id`,
      [instante],
    );
    return rows.map(aPromocion);
  }

  async actualizar(
    id: string,
    versionEsperada: number,
    datos: DatosPromocion,
    actorId: string,
  ): Promise<Promocion> {
    try {
      return await this.enTransaccion(async (cliente) => {
        const antes = await this.bloquear(cliente, id);
        if (antes.estado === 'archivada') throw new PromocionArchivada();
        if (antes.version !== versionEsperada) throw new ConflictoVersion();
        const { rows } = await cliente.query<Fila>(
          `UPDATE promotions.promotions SET
             nombre = $2, tipo = $3, valor = $4, alcance = $5, inicio = $6, fin = $7,
             etiqueta_festividad = $8, prioridad = $9, acumulable = $10,
             monto_minimo_centavos = $11, cupon_codigo = $12, cupon_limite_usos = $13,
             version = version + 1, actualizada_por = $14, actualizada_en = now()
           WHERE id = $1
           RETURNING ${COLUMNAS}`,
          [id, ...parametros(datos), actorId],
        );
        const despues = aPromocion(rows[0] as Fila);
        await this.auditar(cliente, id, actorId, 'editar', antes, despues);
        return despues;
      });
    } catch (error) {
      if (esCuponDuplicado(error)) throw new CuponDuplicado(datos.cupon?.codigo ?? '');
      throw error;
    }
  }

  async cambiarEstado(
    id: string,
    versionEsperada: number,
    accion: AccionEstado,
    actorId: string,
  ): Promise<Promocion> {
    return this.enTransaccion(async (cliente) => {
      const antes = await this.bloquear(cliente, id);
      if (antes.version !== versionEsperada) throw new ConflictoVersion();
      const estado = siguienteEstado(antes.estado, accion);
      const { rows } = await cliente.query<Fila>(
        `UPDATE promotions.promotions
         SET estado = $2, version = version + 1, actualizada_por = $3, actualizada_en = now()
         WHERE id = $1
         RETURNING ${COLUMNAS}`,
        [id, estado, actorId],
      );
      const despues = aPromocion(rows[0] as Fila);
      await this.auditar(cliente, id, actorId, accion, antes, despues);
      return despues;
    });
  }

  /** Cambios de una promoción, del más antiguo al más reciente (FR-014). */
  async historial(promocionId: string): Promise<CambioPromocion[]> {
    const { rows } = await this.pool.query<{
      id: string;
      promocion_id: string;
      actor_id: string;
      accion: AccionAuditada;
      antes: Record<string, unknown> | null;
      despues: Record<string, unknown> | null;
      creado_en: Date;
    }>(
      `SELECT id, promocion_id, actor_id, accion, antes, despues, creado_en
       FROM promotions.promotion_changes WHERE promocion_id = $1 ORDER BY id`,
      [promocionId],
    );
    return rows.map((f) => ({
      id: Number(f.id),
      promocionId: f.promocion_id,
      actorId: f.actor_id,
      accion: f.accion,
      antes: f.antes,
      despues: f.despues,
      creadoEn: f.creado_en,
    }));
  }

  /**
   * Consume un uso de cada promoción para el pedido (spec 006). Todo o nada: si alguna llegó a
   * su límite, no se consume ninguna. Reintentar con el mismo pedido no vuelve a contar.
   * Las promociones se procesan ordenadas por id para que dos pedidos no se bloqueen en cruz;
   * por eso van una a una dentro de la transacción (además, una conexión ejecuta en serie).
   */
  async registrarUsos(pedidoId: string, promocionIds: readonly string[]): Promise<ResultadoUsos> {
    const ids = [...new Set(promocionIds)].sort((a, b) => a.localeCompare(b, 'en'));
    if (ids.length === 0) return { ok: true };
    try {
      return await this.enTransaccion(async (cliente) => {
        const agotadas: string[] = [];
        for (const id of ids) {
          const nuevo = await cliente.query(
            `INSERT INTO promotions.coupon_redemptions (promocion_id, pedido_id)
             VALUES ($1, $2) ON CONFLICT DO NOTHING RETURNING promocion_id`,
            [id, pedidoId],
          );
          if (nuevo.rowCount === 0) continue; // ya contado para este pedido
          const consumido = await cliente.query(
            `UPDATE promotions.promotions SET usos = usos + 1
             WHERE id = $1 AND (cupon_limite_usos IS NULL OR usos < cupon_limite_usos)`,
            [id],
          );
          if (consumido.rowCount === 0) agotadas.push(id);
        }
        if (agotadas.length > 0) throw new UsosAgotados(agotadas);
        return { ok: true } as const;
      });
    } catch (error) {
      if (error instanceof UsosAgotados) return { ok: false, agotadas: error.agotadas };
      const e = codigoError(error);
      if (e.code === '23503') throw new PromocionNoEncontrada(ids.join(', '));
      throw error;
    }
  }

  /** Devuelve los usos consumidos por un pedido cancelado. Idempotente. */
  async liberarUsos(pedidoId: string): Promise<void> {
    // Una sola sentencia: borra los usos del pedido y los descuenta de sus promociones.
    await this.pool.query(
      `WITH liberados AS (
         DELETE FROM promotions.coupon_redemptions WHERE pedido_id = $1 RETURNING promocion_id
       )
       UPDATE promotions.promotions p SET usos = p.usos - 1
       FROM liberados l WHERE p.id = l.promocion_id AND p.usos > 0`,
      [pedidoId],
    );
  }
}

/** Señal interna para deshacer la transacción cuando alguna promoción agotó sus usos. */
class UsosAgotados extends Error {
  constructor(readonly agotadas: string[]) {
    super('Promociones sin usos disponibles');
  }
}
