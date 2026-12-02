// Casos de uso de la administración de promociones (T010, T011, T022; contracts/admin-http.md).
// - Las fechas llegan en hora local de la cafetería y se guardan en UTC (R4).
// - Valida con el dominio y devuelve TODOS los errores por campo (US1.4).
// - Comprueba en Catálogo que los productos del alcance o del combo existen (T011).
// - La simulación (FR-013) toma precios y categorías reales de Catálogo y cotiza en el
//   instante pedido, con el administrador como sujeto del límite de cupones.
// Los errores salen con el formato común del equipo (AuthError de Identidad).

import { AuthError } from '../../identidad/index.js';
import type { EntradaPromocion, EntradaSimulacion } from '../admin.esquemas.js';
import type { AdministracionPromociones } from '../composicion.js';
import {
  TransicionNoPermitida,
  validarPromocion,
  type AccionEstado,
  type BorradorPromocion,
} from '../dominio/promocion.js';
import type {
  Cotizacion,
  EstadoPromocion,
  Promocion,
  SolicitudCotizacion,
} from '../dominio/tipos.js';
import { FechaInvalida, ZONA_CAFETERIA, localAUtc, utcALocal } from '../dominio/vigencia.js';
import {
  ConflictoVersion,
  CuponDuplicado,
  PromocionArchivada,
  PromocionNoEncontrada,
  type CambioPromocion,
} from '../infraestructura/promociones.repository.js';

/** Lo que la administración necesita de Catálogo (spec 3). */
export interface ProductoParaPromociones {
  readonly productoId: string;
  readonly precioBaseCentavos: number;
  readonly categoriaIds: readonly string[];
  readonly menuId: string;
}

export interface CatalogoParaPromociones {
  /** Undefined si el producto no está publicado. */
  producto(productoId: string): Promise<ProductoParaPromociones | undefined>;
}

export interface DependenciasAdmin {
  readonly administrar: AdministracionPromociones;
  readonly cotizador: { cotizar(solicitud: SolicitudCotizacion): Promise<Cotizacion> };
  readonly catalogo: CatalogoParaPromociones;
  readonly zonaHoraria?: string;
}

export type PromocionRespuesta = Omit<Promocion, 'inicio' | 'fin'> & {
  readonly inicio: string;
  readonly fin: string;
  readonly inicioLocal: string;
  readonly finLocal: string;
};

interface Campo {
  campo: string;
  mensaje: string;
}

const datosInvalidos = (campos: Campo[]) =>
  new AuthError(400, 'datos_invalidos', 'Revisa los datos de la promoción.', { campos });

/** Traduce los errores conocidos del dominio y del repositorio; el resto se propaga. */
function aHttp(error: unknown): unknown {
  if (error instanceof PromocionNoEncontrada)
    return new AuthError(404, 'promocion_no_encontrada', error.message);
  if (error instanceof ConflictoVersion)
    return new AuthError(409, 'conflicto_version', error.message);
  if (error instanceof PromocionArchivada)
    return new AuthError(409, 'promocion_archivada', error.message);
  if (error instanceof TransicionNoPermitida)
    return new AuthError(409, 'transicion_no_permitida', error.message);
  if (error instanceof CuponDuplicado)
    return new AuthError(409, 'cupon_duplicado', error.message, {
      campos: [{ campo: 'cupon.codigo', mensaje: error.message }],
    });
  return error;
}

async function conErroresHttp<T>(operacion: () => Promise<T>): Promise<T> {
  try {
    return await operacion();
  } catch (error) {
    throw aHttp(error);
  }
}

export class AdminPromocionesService {
  private readonly zona: string;

  constructor(private readonly deps: DependenciasAdmin) {
    this.zona = deps.zonaHoraria ?? ZONA_CAFETERIA;
  }

  private respuesta(p: Promocion): PromocionRespuesta {
    return {
      ...p,
      inicio: p.inicio.toISOString(),
      fin: p.fin.toISOString(),
      inicioLocal: utcALocal(p.inicio, this.zona),
      finLocal: utcALocal(p.fin, this.zona),
    };
  }

  private fecha(texto: string, campo: string): Date {
    try {
      return localAUtc(texto, this.zona);
    } catch (error) {
      if (error instanceof FechaInvalida) throw datosInvalidos([{ campo, mensaje: error.message }]);
      throw error;
    }
  }

  /** Valida forma de dominio y existencia en Catálogo; devuelve los datos listos para guardar. */
  private async preparar(entrada: EntradaPromocion) {
    const borrador: BorradorPromocion = {
      nombre: entrada.nombre,
      valor: entrada.valor,
      alcance: entrada.alcance,
      inicio: this.fecha(entrada.inicio, 'inicio'),
      fin: this.fecha(entrada.fin, 'fin'),
      ...(entrada.etiquetaFestividad === undefined
        ? {}
        : { etiquetaFestividad: entrada.etiquetaFestividad }),
      ...(entrada.prioridad === undefined ? {} : { prioridad: entrada.prioridad }),
      ...(entrada.acumulable === undefined ? {} : { acumulable: entrada.acumulable }),
      ...(entrada.montoMinimoCentavos === undefined
        ? {}
        : { montoMinimoCentavos: entrada.montoMinimoCentavos }),
      ...(entrada.cupon
        ? {
            cupon:
              entrada.cupon.limiteUsos === undefined
                ? { codigo: entrada.cupon.codigo }
                : { codigo: entrada.cupon.codigo, limiteUsos: entrada.cupon.limiteUsos },
          }
        : {}),
    };
    const validacion = validarPromocion(borrador);
    if (!validacion.ok) throw datosInvalidos(validacion.errores.map((e) => ({ ...e })));

    const enCombo =
      validacion.valor.valor.tipo === 'combo'
        ? validacion.valor.valor.productos.map((p) => p.productoId)
        : [];
    const campos = [
      ...(await this.faltantes(validacion.valor.alcance.productoIds, 'alcance.productoIds')),
      ...(await this.faltantes(enCombo, 'valor.productos')),
    ];
    if (campos.length > 0) throw datosInvalidos(campos);
    return validacion.valor;
  }

  private async faltantes(ids: readonly string[], campo: string): Promise<Campo[]> {
    const ausentes: string[] = [];
    for (const id of new Set(ids)) if (!(await this.deps.catalogo.producto(id))) ausentes.push(id);
    return ausentes.length === 0
      ? []
      : [
          {
            campo,
            mensaje: `No están publicados en el catálogo: ${ausentes.join(', ')}. Elige productos del menú.`,
          },
        ];
  }

  async listar(filtro: {
    estado?: EstadoPromocion;
    etiquetaFestividad?: string;
  }): Promise<PromocionRespuesta[]> {
    return (await this.deps.administrar.listar(filtro)).map((p) => this.respuesta(p));
  }

  async detalle(
    id: string,
  ): Promise<{ promocion: PromocionRespuesta; historial: CambioPromocion[] }> {
    const promocion = await this.deps.administrar.obtener(id);
    if (!promocion) throw aHttp(new PromocionNoEncontrada(id));
    return {
      promocion: this.respuesta(promocion),
      historial: await this.deps.administrar.historial(id),
    };
  }

  async crear(entrada: EntradaPromocion, actorId: string): Promise<PromocionRespuesta> {
    const datos = await this.preparar(entrada);
    return conErroresHttp(async () =>
      this.respuesta(await this.deps.administrar.crear(datos, actorId)),
    );
  }

  async actualizar(
    id: string,
    entrada: EntradaPromocion & { revisionEsperada: number },
    actorId: string,
  ): Promise<PromocionRespuesta> {
    const { revisionEsperada, ...resto } = entrada;
    const datos = await this.preparar(resto);
    return conErroresHttp(async () =>
      this.respuesta(await this.deps.administrar.actualizar(id, revisionEsperada, datos, actorId)),
    );
  }

  cambiarEstado(
    id: string,
    accion: AccionEstado,
    revisionEsperada: number,
    actorId: string,
  ): Promise<PromocionRespuesta> {
    return conErroresHttp(async () =>
      this.respuesta(
        await this.deps.administrar.cambiarEstado(id, revisionEsperada, accion, actorId),
      ),
    );
  }

  async simular(entrada: EntradaSimulacion, actorId: string): Promise<Cotizacion> {
    const instante = this.fecha(entrada.instante, 'instante');
    const lineas = [];
    const ausentes: string[] = [];
    for (const linea of entrada.lineas) {
      const producto = await this.deps.catalogo.producto(linea.productoId);
      if (!producto) {
        ausentes.push(linea.productoId);
        continue;
      }
      lineas.push({
        productoId: producto.productoId,
        categoriaIds: producto.categoriaIds,
        menuId: producto.menuId,
        cantidad: linea.cantidad,
        precioBaseCentavos: producto.precioBaseCentavos,
      });
    }
    if (ausentes.length > 0)
      throw datosInvalidos([
        { campo: 'lineas', mensaje: `No están publicados en el catálogo: ${ausentes.join(', ')}.` },
      ]);
    return this.deps.cotizador.cotizar({
      lineas,
      instante,
      ...(entrada.codigoCupon === undefined ? {} : { codigoCupon: entrada.codigoCupon }),
      sujeto: actorId,
    });
  }
}
