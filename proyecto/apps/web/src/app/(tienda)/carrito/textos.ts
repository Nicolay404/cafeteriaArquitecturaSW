import { formatearPrecioUsd } from '../../../../../../packages/contracts/src/catalogo.ts';
import type {
  AjusteCarritoHttp,
  AvisoCarritoHttp,
  EstadoCuponHttp,
} from '../../../../../../packages/contracts/src/carrito.ts';

// Textos del carrito en un solo sitio, para revisarlos con el equipo (los textos finales
// requieren su aprobación, AGENTS.md). Cada texto dice qué pasó y, si hace falta, qué hacer.

export function textoAviso(aviso: AvisoCarritoHttp): string {
  switch (aviso.tipo) {
    case 'agotado':
      return 'Se agotó. Quítalo para poder pagar.';
    case 'retirado':
      return 'Ya no está en el menú. Quítalo para poder pagar.';
    case 'fuera_de_horario':
      return 'No se sirve a esta hora. Quítalo o vuelve cuando esté disponible.';
    case 'existencias_insuficientes':
      return `Solo quedan ${String(aviso.cantidadMaxima ?? 0)}. Reduce la cantidad para poder pagar.`;
    case 'cambio_precio':
      return `Cambió de precio: antes ${formatearPrecioUsd(aviso.precioAnteriorCentavos ?? 0)}, ahora ${formatearPrecioUsd(aviso.precioNuevoCentavos ?? 0)}.`;
    case 'fin_promocion':
      return 'Terminó una promoción que se aplicaba a este producto.';
  }
}

export function textoCupon(cupon: EstadoCuponHttp): { tono: 'ok' | 'aviso'; texto: string } {
  switch (cupon.estado) {
    case 'aplicado':
      return { tono: 'ok', texto: 'Cupón aplicado.' };
    case 'monto_minimo':
      return {
        tono: 'aviso',
        texto: `Te faltan ${formatearPrecioUsd(cupon.faltanteCentavos)} para usar este cupón.`,
      };
    case 'no_valido':
      return { tono: 'aviso', texto: 'Este cupón no es válido. Revisa el código.' };
    case 'no_vigente':
      return { tono: 'aviso', texto: 'Este cupón todavía no está disponible.' };
    case 'agotado':
      return { tono: 'aviso', texto: 'Este cupón ya no está disponible.' };
    case 'sin_efecto':
      return {
        tono: 'aviso',
        texto: 'El cupón es válido, pero no mejora el precio de este carrito.',
      };
  }
}

export function textoAjuste(ajuste: AjusteCarritoHttp, nombre: string): string {
  return ajuste.motivo === 'existencias'
    ? `Dejamos ${String(ajuste.cantidad)} de ${nombre}: son las que quedan.`
    : `Dejamos ${String(ajuste.cantidad)} de ${nombre}: es el máximo por producto.`;
}

/** Nombre para textos y lectores de pantalla, también si el producto ya no está en el menú. */
export const nombreDe = (nombre: string | undefined): string =>
  nombre ?? 'un producto que ya no está en el menú';
