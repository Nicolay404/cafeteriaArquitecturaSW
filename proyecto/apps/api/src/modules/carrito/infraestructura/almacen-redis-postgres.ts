// Almacén del carrito (T008, T013; research R2, R3, R6; migración 030).
// - Postgres (esquema `cart`) es la fuente de verdad y lleva la versión del bloqueo optimista.
// - Redis guarda una copia para leer rápido, con TTL de 30 días que se renueva al escribir.
// - Redis solo acepta una copia con versión mayor que la que tiene (script atómico), así una
//   lectura lenta no puede pisar una escritura más nueva.
// - Si Postgres rechaza un guardado por versión, se borra la copia de Redis antes de avisar del
//   conflicto: el reintento lee de Postgres y una copia vieja se corrige sola.
// - Si Redis falla, todo sigue funcionando solo con Postgres.

import type { Pool } from 'pg';
import type { createClient } from 'redis';
import { ConflictoCarrito, type AlmacenCarritos } from '../aplicacion/puertos.js';
import type { Carrito, Linea, UltimaEliminacion } from '../dominio/tipos.js';

type ClienteRedis = ReturnType<typeof createClient>;

export interface ConfigAlmacen {
  readonly prefijo: string;
  /** Caducidad de la copia en Redis; por defecto 30 días (research R6). */
  readonly ttlSegundos?: number;
}

const TTL_POR_DEFECTO = 30 * 86_400;

// KEYS[1] = clave; ARGV[1] = documento JSON; ARGV[2] = versión; ARGV[3] = TTL en segundos.
const GUARDAR_SI_ES_MAS_NUEVO = `
local actual = redis.call('GET', KEYS[1])
if actual then
  local ok, doc = pcall(cjson.decode, actual)
  if ok and type(doc) == 'table' and tonumber(doc.version) and tonumber(doc.version) >= tonumber(ARGV[2]) then
    return 0
  end
end
redis.call('SET', KEYS[1], ARGV[1], 'EX', tonumber(ARGV[3]))
return 1`;

interface DocumentoJson {
  lineas: LineaJson[];
  codigoCupon?: string;
  ultimaEliminacion?:
    | { tipo: 'linea'; linea: LineaJson; posicion: number }
    | { tipo: 'vaciado'; lineas: LineaJson[] };
  pedidosAtendidos?: string[];
}

type LineaJson = Omit<Linea, 'agregadaEn'> & { agregadaEn: string };

function aLinea(l: LineaJson): Linea {
  return { ...l, agregadaEn: new Date(l.agregadaEn) };
}

function aEliminacion(e: NonNullable<DocumentoJson['ultimaEliminacion']>): UltimaEliminacion {
  return e.tipo === 'linea'
    ? { tipo: 'linea', linea: aLinea(e.linea), posicion: e.posicion }
    : { tipo: 'vaciado', lineas: e.lineas.map(aLinea) };
}

function aCarrito(
  cuentaId: string,
  doc: DocumentoJson,
  version: number,
  ultimaActividad: Date,
): Carrito {
  return {
    cuentaId,
    lineas: doc.lineas.map(aLinea),
    ultimaActividad,
    version,
    ...(doc.codigoCupon === undefined ? {} : { codigoCupon: doc.codigoCupon }),
    ...(doc.ultimaEliminacion ? { ultimaEliminacion: aEliminacion(doc.ultimaEliminacion) } : {}),
    ...(doc.pedidosAtendidos ? { pedidosAtendidos: doc.pedidosAtendidos } : {}),
  };
}

/** Lo que se guarda en la columna `documento` (las fechas pasan a ISO al serializar). */
function documento(
  c: Carrito,
): Pick<Carrito, 'lineas' | 'codigoCupon' | 'ultimaEliminacion' | 'pedidosAtendidos'> {
  return {
    lineas: c.lineas,
    ...(c.codigoCupon === undefined ? {} : { codigoCupon: c.codigoCupon }),
    ...(c.ultimaEliminacion ? { ultimaEliminacion: c.ultimaEliminacion } : {}),
    ...(c.pedidosAtendidos ? { pedidosAtendidos: c.pedidosAtendidos } : {}),
  };
}

interface CopiaRedis extends DocumentoJson {
  cuentaId: string;
  version: number;
  ultimaActividad: string;
}

export class AlmacenRedisPostgres implements AlmacenCarritos {
  private readonly ttl: number;

  constructor(
    private readonly pool: Pool,
    private readonly redis: ClienteRedis,
    private readonly config: ConfigAlmacen,
  ) {
    this.ttl = config.ttlSegundos ?? TTL_POR_DEFECTO;
  }

  private clave(cuentaId: string): string {
    return `${this.config.prefijo}:carrito:${cuentaId}`;
  }

  async obtener(cuentaId: string): Promise<Carrito | undefined> {
    const copia = await this.leerRedis(cuentaId);
    if (copia) return copia;
    const { rows } = await this.pool.query<{
      documento: DocumentoJson;
      version: number;
      ultima_actividad: Date;
    }>('SELECT documento, version, ultima_actividad FROM cart.carts WHERE cuenta_id = $1', [
      cuentaId,
    ]);
    const fila = rows[0];
    if (!fila) return undefined;
    const carrito = aCarrito(cuentaId, fila.documento, fila.version, fila.ultima_actividad);
    await this.escribirRedis(carrito);
    return carrito;
  }

  async guardar(carrito: Carrito): Promise<Carrito> {
    const doc = JSON.stringify(documento(carrito));
    const { rows } =
      carrito.version === 0
        ? await this.pool.query<{ version: number }>(
            `INSERT INTO cart.carts (cuenta_id, documento, version, ultima_actividad)
             VALUES ($1, $2, 1, $3) ON CONFLICT (cuenta_id) DO NOTHING RETURNING version`,
            [carrito.cuentaId, doc, carrito.ultimaActividad],
          )
        : await this.pool.query<{ version: number }>(
            `UPDATE cart.carts SET documento = $2, version = version + 1, ultima_actividad = $3
             WHERE cuenta_id = $1 AND version = $4 RETURNING version`,
            [carrito.cuentaId, doc, carrito.ultimaActividad, carrito.version],
          );
    const fila = rows[0];
    if (!fila) {
      await this.borrarRedis(carrito.cuentaId);
      throw new ConflictoCarrito();
    }
    const guardado = { ...carrito, version: fila.version };
    await this.escribirRedis(guardado);
    return guardado;
  }

  async borrar(cuentaId: string): Promise<void> {
    await this.pool.query('DELETE FROM cart.carts WHERE cuenta_id = $1', [cuentaId]);
    // Sin tragarse el error: si la copia no se borra, quien llama reintenta (LOPDP, T014).
    await this.redis.del(this.clave(cuentaId));
  }

  /** Borra los carritos sin actividad desde `antesDe` (research R6). Devuelve cuántos. */
  async purgarCaducados(antesDe: Date): Promise<number> {
    const { rows } = await this.pool.query<{ cuenta_id: string }>(
      'DELETE FROM cart.carts WHERE ultima_actividad < $1 RETURNING cuenta_id',
      [antesDe],
    );
    await Promise.all(rows.map((r) => this.borrarRedis(r.cuenta_id)));
    return rows.length;
  }

  private async leerRedis(cuentaId: string): Promise<Carrito | undefined> {
    try {
      const texto = await this.redis.get(this.clave(cuentaId));
      if (texto === null) return undefined;
      const copia = JSON.parse(texto) as CopiaRedis;
      return aCarrito(cuentaId, copia, copia.version, new Date(copia.ultimaActividad));
    } catch {
      return undefined; // Redis caído o copia ilegible: se lee de Postgres.
    }
  }

  private async escribirRedis(carrito: Carrito): Promise<void> {
    try {
      await this.redis.eval(GUARDAR_SI_ES_MAS_NUEVO, {
        keys: [this.clave(carrito.cuentaId)],
        arguments: [JSON.stringify(carrito), String(carrito.version), String(this.ttl)],
      });
    } catch {
      // Sin copia esta vez; Postgres sigue siendo la fuente de verdad.
    }
  }

  private async borrarRedis(cuentaId: string): Promise<void> {
    try {
      await this.redis.del(this.clave(cuentaId));
    } catch {
      // El TTL acaba retirando la copia.
    }
  }
}
