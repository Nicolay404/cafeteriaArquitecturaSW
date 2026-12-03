// Lógica pura de la pantalla de promociones (Spec #5, T023): pasar del formulario al cuerpo de
// la API y al revés, describir cada promoción con palabras y llevar cada error de la API al campo
// que lo corrige. Sin React, para probarla aparte.

import { formatearPrecioUsd } from '../../../../../../packages/contracts/src/catalogo.ts';
import type {
  AccionPromocion,
  EstadoPromocion,
  PromocionEntradaHttp,
  PromocionHttp,
  TipoPromocion,
  ValorPromocionHttp,
} from '../../../../../../packages/contracts/src/promociones.ts';

export interface LineaCombo {
  productoId: string;
  cantidad: string;
}

/** Lo que el formulario guarda mientras se escribe: todo como texto, tal cual lo tecleó la persona. */
export interface FormularioPromocion {
  nombre: string;
  tipo: TipoPromocion;
  porcentaje: string;
  monto: string;
  lleva: string;
  paga: string;
  combo: LineaCombo[];
  precioCombo: string;
  productoIds: string[];
  categoriaIds: string[];
  menuIds: string[];
  inicio: string;
  fin: string;
  etiqueta: string;
  prioridad: string;
  acumulable: boolean;
  montoMinimo: string;
  cupon: string;
  limiteUsos: string;
}

export const FORMULARIO_VACIO: FormularioPromocion = {
  nombre: '',
  tipo: 'porcentaje',
  porcentaje: '',
  monto: '',
  lleva: '2',
  paga: '1',
  combo: [
    { productoId: '', cantidad: '1' },
    { productoId: '', cantidad: '1' },
  ],
  precioCombo: '',
  productoIds: [],
  categoriaIds: [],
  menuIds: [],
  inicio: '',
  fin: '',
  etiqueta: '',
  prioridad: '0',
  acumulable: false,
  montoMinimo: '',
  cupon: '',
  limiteUsos: '',
};

/** Id del campo del formulario donde se corrige cada error; base de los enlaces del resumen. */
export const CAMPO: Record<string, string> = {
  nombre: 'promo-nombre',
  tipo: 'promo-tipo-porcentaje',
  porcentaje: 'promo-porcentaje',
  monto: 'promo-monto',
  lleva: 'promo-lleva',
  paga: 'promo-paga',
  combo: 'promo-combo-0-producto',
  precioCombo: 'promo-precio-combo',
  alcance: 'promo-alcance',
  inicio: 'promo-inicio',
  fin: 'promo-fin',
  etiqueta: 'promo-etiqueta',
  prioridad: 'promo-prioridad',
  montoMinimo: 'promo-monto-minimo',
  cupon: 'promo-cupon',
  limiteUsos: 'promo-limite-usos',
};

export interface ErrorDeCampo {
  /** Clave del formulario (`nombre`, `porcentaje`, …): sirve para el id y para el mensaje junto al campo. */
  clave: string;
  mensaje: string;
}

const NUMERO_DECIMAL = /^\d+(?:[.,]\d{1,2})?$/;
const ENTERO = /^\d+$/;

/** «1,50» o «1.5» → 150. Devuelve undefined si no es un importe válido con hasta dos decimales. */
export function aCentavos(texto: string): number | undefined {
  const limpio = texto.trim().replace('$', '').trim();
  if (!NUMERO_DECIMAL.test(limpio)) return undefined;
  const [enteros = '0', decimales = ''] = limpio.replace(',', '.').split('.');
  return Number(enteros) * 100 + Number(decimales.padEnd(2, '0'));
}

/** «20» → 2000 puntos básicos; «12,5» → 1250. */
export const aPuntosBasicos = aCentavos;

const entero = (texto: string): number | undefined =>
  ENTERO.test(texto.trim()) ? Number(texto.trim()) : undefined;

const deCentavos = (centavos: number): string =>
  (centavos / 100).toFixed(2).replace(/\.00$/, '').replace('.', ',');

/** Valor de la promoción a partir del formulario, o el error del campo que hay que corregir. */
function valorDe(f: FormularioPromocion): ValorPromocionHttp | ErrorDeCampo {
  if (f.tipo === 'porcentaje') {
    const puntosBasicos = aPuntosBasicos(f.porcentaje);
    return puntosBasicos === undefined
      ? { clave: 'porcentaje', mensaje: 'Escribe el porcentaje de descuento, por ejemplo 20.' }
      : { tipo: 'porcentaje', puntosBasicos };
  }
  if (f.tipo === 'monto_fijo') {
    const centavos = aCentavos(f.monto);
    return centavos === undefined
      ? { clave: 'monto', mensaje: 'Escribe cuánto se descuenta por unidad, por ejemplo 0,50.' }
      : { tipo: 'monto_fijo', centavos };
  }
  if (f.tipo === 'nxm') {
    const lleva = entero(f.lleva);
    const paga = entero(f.paga);
    if (lleva === undefined)
      return {
        clave: 'lleva',
        mensaje: 'Escribe cuántas unidades lleva el cliente, por ejemplo 2.',
      };
    if (paga === undefined)
      return { clave: 'paga', mensaje: 'Escribe cuántas unidades paga, por ejemplo 1.' };
    return { tipo: 'nxm', lleva, paga };
  }
  const precioCentavos = aCentavos(f.precioCombo);
  if (precioCentavos === undefined)
    return { clave: 'precioCombo', mensaje: 'Escribe el precio del combo, por ejemplo 4,50.' };
  const productos = f.combo
    .filter((l) => l.productoId !== '')
    .map((l) => ({ productoId: l.productoId, cantidad: entero(l.cantidad) ?? Number.NaN }));
  if (productos.some((p) => Number.isNaN(p.cantidad)))
    return { clave: 'combo', mensaje: 'Indica una cantidad entera para cada producto del combo.' };
  return { tipo: 'combo', productos, precioCentavos };
}

/**
 * Convierte el formulario en el cuerpo para la API. Aquí solo se comprueba que los números se
 * puedan leer; las reglas de negocio (fechas, alcance, límites) las valida el servidor.
 */
export function aEntrada(
  f: FormularioPromocion,
): { ok: true; entrada: PromocionEntradaHttp } | { ok: false; errores: ErrorDeCampo[] } {
  const errores: ErrorDeCampo[] = [];
  const valor = valorDe(f);
  if ('clave' in valor) errores.push(valor);

  const prioridad = f.prioridad.trim() === '' ? 0 : entero(f.prioridad);
  if (prioridad === undefined)
    errores.push({
      clave: 'prioridad',
      mensaje: 'La prioridad es un número entero, por ejemplo 0.',
    });
  const montoMinimo = f.montoMinimo.trim() === '' ? undefined : aCentavos(f.montoMinimo);
  if (f.montoMinimo.trim() !== '' && montoMinimo === undefined)
    errores.push({ clave: 'montoMinimo', mensaje: 'Escribe el monto mínimo, por ejemplo 10,00.' });
  const limite = f.limiteUsos.trim() === '' ? undefined : entero(f.limiteUsos);
  if (f.limiteUsos.trim() !== '' && limite === undefined)
    errores.push({ clave: 'limiteUsos', mensaje: 'El límite de usos es un número entero.' });
  if (f.limiteUsos.trim() !== '' && f.cupon.trim() === '')
    errores.push({
      clave: 'cupon',
      mensaje: 'El límite de usos solo aplica con un código de cupón.',
    });

  if (errores.length > 0 || 'clave' in valor) return { ok: false, errores };
  const codigo = f.cupon.trim();
  return {
    ok: true,
    entrada: {
      nombre: f.nombre.trim(),
      valor,
      alcance: { productoIds: f.productoIds, categoriaIds: f.categoriaIds, menuIds: f.menuIds },
      inicio: f.inicio,
      fin: f.fin,
      ...(f.etiqueta.trim() ? { etiquetaFestividad: f.etiqueta.trim() } : {}),
      prioridad: prioridad ?? 0,
      acumulable: f.acumulable,
      ...(montoMinimo === undefined ? {} : { montoMinimoCentavos: montoMinimo }),
      ...(codigo
        ? { cupon: { codigo, ...(limite === undefined ? {} : { limiteUsos: limite }) } }
        : {}),
    },
  };
}

/** Rellena el formulario con una promoción guardada, para editarla. */
export function desdePromocion(p: PromocionHttp): FormularioPromocion {
  const v = p.valor;
  return {
    ...FORMULARIO_VACIO,
    nombre: p.nombre,
    tipo: v.tipo,
    porcentaje: v.tipo === 'porcentaje' ? deCentavos(v.puntosBasicos) : '',
    monto: v.tipo === 'monto_fijo' ? deCentavos(v.centavos) : '',
    lleva: v.tipo === 'nxm' ? String(v.lleva) : FORMULARIO_VACIO.lleva,
    paga: v.tipo === 'nxm' ? String(v.paga) : FORMULARIO_VACIO.paga,
    combo:
      v.tipo === 'combo'
        ? v.productos.map((l) => ({ productoId: l.productoId, cantidad: String(l.cantidad) }))
        : FORMULARIO_VACIO.combo,
    precioCombo: v.tipo === 'combo' ? deCentavos(v.precioCentavos) : '',
    productoIds: [...p.alcance.productoIds],
    categoriaIds: [...p.alcance.categoriaIds],
    menuIds: [...p.alcance.menuIds],
    inicio: p.inicioLocal,
    fin: p.finLocal,
    etiqueta: p.etiquetaFestividad ?? '',
    prioridad: String(p.prioridad),
    acumulable: p.acumulable,
    montoMinimo: p.montoMinimoCentavos === undefined ? '' : deCentavos(p.montoMinimoCentavos),
    cupon: p.cupon?.codigo ?? '',
    limiteUsos: p.cupon?.limiteUsos === undefined ? '' : String(p.cupon.limiteUsos),
  };
}

/** Lleva el `campo` de un error de la API (`valor.puntosBasicos`, `cupon.codigo`…) a su campo. */
export function claveDeCampoApi(campo: string, tipo: TipoPromocion): string {
  if (campo.startsWith('alcance')) return 'alcance';
  if (campo === 'etiquetaFestividad') return 'etiqueta';
  if (campo === 'montoMinimoCentavos') return 'montoMinimo';
  if (campo === 'cupon.limiteUsos') return 'limiteUsos';
  if (campo.startsWith('cupon')) return 'cupon';
  if (campo.startsWith('valor.productos')) return 'combo';
  if (campo === 'valor.precioCentavos') return 'precioCombo';
  if (campo === 'valor.lleva') return 'lleva';
  if (campo === 'valor.paga') return 'paga';
  if (campo.startsWith('valor')) {
    const porTipo: Record<TipoPromocion, string> = {
      porcentaje: 'porcentaje',
      monto_fijo: 'monto',
      nxm: 'lleva',
      combo: 'precioCombo',
    };
    return porTipo[tipo];
  }
  return campo in CAMPO ? campo : 'nombre';
}

export const ETIQUETA_TIPO: Record<TipoPromocion, string> = {
  porcentaje: 'Porcentaje',
  monto_fijo: 'Monto fijo por unidad',
  nxm: 'Lleva N, paga M',
  combo: 'Combo a precio fijo',
};

export const ESTADO: Record<
  EstadoPromocion,
  { texto: string; tono: 'ok' | 'warning' | 'neutral' }
> = {
  activa: { texto: 'Activa', tono: 'ok' },
  pausada: { texto: 'Pausada', tono: 'warning' },
  archivada: { texto: 'Archivada', tono: 'neutral' },
};

/** Acciones de estado que se ofrecen en cada estado; archivar es definitivo. */
export function accionesPara(estado: EstadoPromocion): AccionPromocion[] {
  if (estado === 'activa') return ['pausar', 'archivar'];
  if (estado === 'pausada') return ['reanudar', 'archivar'];
  return [];
}

export const TEXTO_ACCION: Record<AccionPromocion, string> = {
  pausar: 'Pausar',
  reanudar: 'Reanudar',
  archivar: 'Archivar',
};

/** El descuento en palabras: «20 % de descuento», «Lleva 2 y paga 1»… */
export function describirValor(
  v: ValorPromocionHttp,
  nombres: ReadonlyMap<string, string>,
): string {
  if (v.tipo === 'porcentaje') return `${deCentavos(v.puntosBasicos)} % de descuento`;
  if (v.tipo === 'monto_fijo') return `${formatearPrecioUsd(v.centavos)} menos por unidad`;
  if (v.tipo === 'nxm') return `Lleva ${String(v.lleva)} y paga ${String(v.paga)}`;
  const partes = v.productos.map(
    (p) => `${String(p.cantidad)} × ${nombres.get(p.productoId) ?? 'producto sin nombre'}`,
  );
  return `${partes.join(' + ')} por ${formatearPrecioUsd(v.precioCentavos)}`;
}

const FORMATO_FECHA = new Intl.DateTimeFormat('es-EC', {
  day: 'numeric',
  month: 'short',
  year: 'numeric',
  hour: '2-digit',
  minute: '2-digit',
  hour12: false,
  timeZone: 'UTC',
});

/** «2026-12-20T08:00» (hora local de la cafetería) → «20 dic 2026, 08:00», sin convertir de zona. */
export function fechaLegible(local: string): string {
  if (!/^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/.test(local)) return local;
  const fecha = new Date(`${local}:00Z`);
  return Number.isNaN(fecha.getTime()) ? local : FORMATO_FECHA.format(fecha).replace('.', '');
}

/** A qué se aplica, en palabras. */
export function describirAlcance(
  p: Pick<PromocionHttp, 'alcance'>,
  nombres: ReadonlyMap<string, string>,
): string {
  const lista = (ids: readonly string[]) => ids.map((id) => nombres.get(id) ?? id).join(', ');
  const partes = [
    p.alcance.menuIds.length > 0 ? `menús: ${lista(p.alcance.menuIds)}` : '',
    p.alcance.categoriaIds.length > 0 ? `categorías: ${lista(p.alcance.categoriaIds)}` : '',
    p.alcance.productoIds.length > 0 ? `productos: ${lista(p.alcance.productoIds)}` : '',
  ].filter(Boolean);
  return partes.length > 0 ? `Se aplica a ${partes.join('; ')}.` : 'Sin alcance definido.';
}
