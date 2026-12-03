// Llamadas del navegador para administrar promociones (Spec #5, T023). Todo pasa por la web
// (same-origin): `/api/admin/promociones` y, para elegir el alcance, la administración de Catálogo.

import type {
  MenuDetalleAdmin,
  MenuResumenAdmin,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import type {
  AccionPromocion,
  CotizacionHttp,
  DetallePromocionHttp,
  EstadoPromocion,
  PromocionEntradaHttp,
  PromocionHttp,
  SimulacionEntradaHttp,
} from '../../../../../../packages/contracts/src/promociones.ts';

export interface ErrorApi {
  codigo: string;
  mensaje: string;
  campos?: { campo: string; mensaje: string }[];
}

export type Resultado<T> = { ok: true; data: T } | { ok: false; status: number; error: ErrorApi };

export interface Sesion {
  rol: string;
  csrf: string;
  mfaVerificado: boolean;
}

const SIN_CONEXION: ErrorApi = {
  codigo: 'sin_conexion',
  mensaje: 'No pudimos conectar con el servidor. Revisa tu conexión e inténtalo de nuevo.',
};

async function pedir<T>(ruta: string, init: RequestInit = {}): Promise<Resultado<T>> {
  try {
    const res = await fetch(ruta, { cache: 'no-store', ...init });
    const cuerpo: unknown = await res.json().catch(() => ({}));
    if (res.ok) return { ok: true, data: cuerpo as T };
    const error = cuerpo as Partial<ErrorApi>;
    return {
      ok: false,
      status: res.status,
      error: {
        codigo: error.codigo ?? 'error',
        mensaje: error.mensaje ?? 'No se pudo completar la acción. Inténtalo de nuevo.',
        ...(error.campos ? { campos: error.campos } : {}),
      },
    };
  } catch {
    return { ok: false, status: 0, error: SIN_CONEXION };
  }
}

const conCuerpo = (csrf: string, metodo: 'POST' | 'PUT', cuerpo: unknown): RequestInit => ({
  method: metodo,
  headers: { 'content-type': 'application/json', 'x-csrf-token': csrf },
  body: JSON.stringify(cuerpo),
});

const BASE = '/api/admin/promociones';

export const leerSesion = () => pedir<Sesion>('/api/auth/sesion');

export const listar = (estado?: EstadoPromocion) =>
  pedir<PromocionHttp[]>(estado ? `${BASE}?estado=${estado}` : BASE);

export const detalle = (id: string) => pedir<DetallePromocionHttp>(`${BASE}/${id}`);

export const crear = (csrf: string, entrada: PromocionEntradaHttp) =>
  pedir<PromocionHttp>(BASE, conCuerpo(csrf, 'POST', entrada));

export const actualizar = (
  csrf: string,
  id: string,
  entrada: PromocionEntradaHttp,
  revisionEsperada: number,
) =>
  pedir<PromocionHttp>(`${BASE}/${id}`, conCuerpo(csrf, 'PUT', { ...entrada, revisionEsperada }));

export const cambiarEstado = (
  csrf: string,
  id: string,
  accion: AccionPromocion,
  revisionEsperada: number,
) => pedir<PromocionHttp>(`${BASE}/${id}/${accion}`, conCuerpo(csrf, 'POST', { revisionEsperada }));

export const simular = (csrf: string, entrada: SimulacionEntradaHttp) =>
  pedir<CotizacionHttp>(`${BASE}/simular`, conCuerpo(csrf, 'POST', entrada));

/** Menús con sus categorías y productos, para elegir el alcance y el carrito de ejemplo. */
export interface MenuParaElegir {
  id: string;
  nombre: string;
  categorias: {
    id: string;
    nombre: string;
    productos: { id: string; nombre: string; precioCentavos: number }[];
  }[];
}

export async function catalogo(): Promise<Resultado<MenuParaElegir[]>> {
  const menus = await pedir<{ menus: MenuResumenAdmin[] }>('/api/admin/catalogo/menus');
  if (!menus.ok) return menus;
  const detalles = await Promise.all(
    menus.data.menus
      .filter((m) => m.estado !== 'retirado')
      .map((m) => pedir<MenuDetalleAdmin>(`/api/admin/catalogo/menus/${m.id}`)),
  );
  const fallo = detalles.find((d) => !d.ok);
  if (fallo && !fallo.ok) return fallo;
  return {
    ok: true,
    data: detalles.flatMap((d) =>
      d.ok
        ? [
            {
              id: d.data.menu.id,
              nombre: d.data.menu.nombre,
              categorias: [...d.data.categorias]
                .sort((a, b) => a.orden - b.orden)
                .map((c) => ({
                  id: c.id,
                  nombre: c.nombre,
                  productos: d.data.productos
                    .filter((p) => p.categoriaId === c.id)
                    .sort((a, b) => a.orden - b.orden)
                    .map((p) => ({ id: p.id, nombre: p.nombre, precioCentavos: p.precioCentavos })),
                })),
            },
          ]
        : [],
    ),
  };
}

/** Nombre de cada menú, categoría y producto por id, para mostrar textos en vez de ids. */
export function nombresDe(menus: readonly MenuParaElegir[]): Map<string, string> {
  const nombres = new Map<string, string>();
  for (const m of menus) {
    nombres.set(m.id, m.nombre);
    for (const c of m.categorias) {
      nombres.set(c.id, c.nombre);
      for (const p of c.productos) nombres.set(p.id, p.nombre);
    }
  }
  return nombres;
}
