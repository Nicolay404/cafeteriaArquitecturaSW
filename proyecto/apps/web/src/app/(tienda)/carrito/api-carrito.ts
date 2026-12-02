import type { CarritoHttp } from '../../../../../../packages/contracts/src/carrito.ts';

// Llamadas del navegador al puente same-origin `/api/carrito` (server/carrito-proxy.ts) y a la
// sesión de Identidad. Todo error vuelve con la misma forma, incluidos los fallos de red, para
// que la pantalla solo tenga un caso que pintar.

export interface ErrorCarrito {
  codigo: string;
  mensaje: string;
}

export type Resultado<T> =
  | { ok: true; status: number; data: T }
  | { ok: false; status: number; error: ErrorCarrito; retryAfterSegundos?: number };

const SIN_CONEXION: ErrorCarrito = {
  codigo: 'servicio_no_disponible',
  mensaje: 'No pudimos conectar con el servicio. Revisa tu conexión e inténtalo de nuevo.',
};

function esError(valor: unknown): valor is ErrorCarrito {
  return (
    typeof valor === 'object' &&
    valor !== null &&
    typeof (valor as { codigo?: unknown }).codigo === 'string' &&
    typeof (valor as { mensaje?: unknown }).mensaje === 'string'
  );
}

async function llamar<T>(
  url: string,
  opciones: { method?: string; body?: unknown; csrf?: string } = {},
): Promise<Resultado<T>> {
  try {
    const respuesta = await fetch(url, {
      method: opciones.method ?? 'GET',
      credentials: 'same-origin',
      cache: 'no-store',
      headers: {
        ...(opciones.body !== undefined ? { 'content-type': 'application/json' } : {}),
        ...(opciones.csrf ? { 'x-csrf-token': opciones.csrf } : {}),
      },
      ...(opciones.body !== undefined ? { body: JSON.stringify(opciones.body) } : {}),
    });
    const texto = await respuesta.text();
    const json: unknown = texto ? JSON.parse(texto) : {};
    if (respuesta.ok) return { ok: true, status: respuesta.status, data: json as T };
    const espera = Number(respuesta.headers.get('retry-after'));
    return {
      ok: false,
      status: respuesta.status,
      error: esError(json) ? json : SIN_CONEXION,
      ...(Number.isFinite(espera) && espera > 0 ? { retryAfterSegundos: espera } : {}),
    };
  } catch {
    return { ok: false, status: 0, error: SIN_CONEXION };
  }
}

export interface SesionWeb {
  rol: string;
  csrf: string;
}

export const leerSesion = () => llamar<SesionWeb>('/api/auth/sesion');

export const verCarrito = () => llamar<CarritoHttp>('/api/carrito');

export const agregarAlCarrito = (csrf: string, productoId: string, cantidad = 1) =>
  llamar<CarritoHttp>('/api/carrito/lineas', {
    method: 'POST',
    csrf,
    body: { productoId, cantidad },
  });

export const fijarCantidad = (csrf: string, productoId: string, cantidad: number) =>
  llamar<CarritoHttp>(`/api/carrito/lineas/${encodeURIComponent(productoId)}`, {
    method: 'PUT',
    csrf,
    body: { cantidad },
  });

export const quitarDelCarrito = (csrf: string, productoId: string) =>
  llamar<CarritoHttp>(`/api/carrito/lineas/${encodeURIComponent(productoId)}`, {
    method: 'DELETE',
    csrf,
  });

export const deshacer = (csrf: string) =>
  llamar<CarritoHttp>('/api/carrito/deshacer', { method: 'POST', csrf });

export const vaciarCarrito = (csrf: string) =>
  llamar<CarritoHttp>('/api/carrito', { method: 'DELETE', csrf });

export const aplicarCupon = (csrf: string, codigo: string) =>
  llamar<CarritoHttp>('/api/carrito/cupon', { method: 'PUT', csrf, body: { codigo } });

export const quitarCupon = (csrf: string) =>
  llamar<CarritoHttp>('/api/carrito/cupon', { method: 'DELETE', csrf });
