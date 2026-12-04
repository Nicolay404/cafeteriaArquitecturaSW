'use client';

import { useEffect, useRef, useState } from 'react';
import { Badge, Button, Cargando, SiteFooter, StatusMessage } from '@cafeteria/ui';
import { CabeceraPrincipal, normalizarRol } from '../../../../components/navegacion.tsx';
import { formatearMonedaUsd } from '../tipos.ts';
import type { PedidoDetalleUi } from '../tipos.ts';

interface SesionInfo {
  rol: string;
  csrf: string;
}

interface ProductoFaltante {
  productoId: string;
  nombre: string;
  disponibles: number;
}

interface ErrorRespuesta {
  error?: string;
  mensaje?: string;
  productos?: ProductoFaltante[];
  estadoCupon?: string;
  tiempoEsperaSegundos?: number;
}

const STORAGE_KEY = 'cafeteria:confirmacion-idempotency-key';

function obtenerOCrearClaveIdempotencia(): string {
  try {
    const previa = window.sessionStorage.getItem(STORAGE_KEY);
    if (previa) return previa;
    const nueva = crypto.randomUUID();
    window.sessionStorage.setItem(STORAGE_KEY, nueva);
    return nueva;
  } catch {
    return crypto.randomUUID();
  }
}

function limpiarClaveIdempotencia(): void {
  try {
    window.sessionStorage.removeItem(STORAGE_KEY);
  } catch {
    // Entornos sin sessionStorage.
  }
}

/**
 * T015 — Pantalla de confirmación del pedido (US1.1–US1.5, FR-001–FR-003, FR-013, FR-014).
 * Genera y conserva una única `Idempotency-Key` para todos los reintentos.
 */
export function ConfirmarPedidoVista() {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [confirmando, setConfirmando] = useState(false);
  const [pedido, setPedido] = useState<PedidoDetalleUi | null>(null);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [faltantes, setFaltantes] = useState<ProductoFaltante[]>([]);
  const [esperaSegundos, setEsperaSegundos] = useState<number | null>(null);
  const claveRef = useRef<string>('');

  useEffect(() => {
    claveRef.current = obtenerOCrearClaveIdempotencia();
    let activo = true;
    void fetch('/api/auth/sesion', { cache: 'no-store' })
      .then((res) => (res.ok ? (res.json() as Promise<SesionInfo>) : null))
      .then((data) => {
        if (!activo) return;
        setSesion(data);
      })
      .catch(() => {
        if (activo) setErrorMsg('No pudimos comprobar tu sesión. Recarga e inténtalo de nuevo.');
      })
      .finally(() => {
        if (activo) setCargando(false);
      });
    return () => {
      activo = false;
    };
  }, []);

  async function confirmarPedido() {
    if (!sesion || confirmando) return;
    setConfirmando(true);
    setErrorMsg(null);
    setFaltantes([]);
    setEsperaSegundos(null);

    try {
      const clave = claveRef.current || obtenerOCrearClaveIdempotencia();
      claveRef.current = clave;

      const res = await fetch('/api/pedidos', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
          'idempotency-key': clave,
        },
        body: '{}',
      });

      if (res.ok) {
        const creado = (await res.json()) as PedidoDetalleUi;
        limpiarClaveIdempotencia();
        setPedido(creado);
        return;
      }

      const err = (await res.json().catch(() => ({}))) as ErrorRespuesta;
      if (res.status === 503 && err.tiempoEsperaSegundos) {
        setEsperaSegundos(err.tiempoEsperaSegundos);
        setErrorMsg(
          `Hay muchos pedidos en este momento. Reintenta en ${err.tiempoEsperaSegundos} segundos sin perder tu carrito.`,
        );
        return;
      }
      if (err.productos && err.productos.length > 0) {
        setFaltantes(err.productos);
      }
      setErrorMsg(err.mensaje ?? 'No pudimos confirmar tu pedido. Inténtalo de nuevo.');
    } catch {
      setErrorMsg(
        'Se interrumpió la conexión. Pulsa «Confirmar pedido» de nuevo: usamos la misma clave para no duplicar tu compra.',
      );
    } finally {
      setConfirmando(false);
    }
  }

  const rol = normalizarRol(sesion?.rol);

  return (
    <div className="cuenta">
      <CabeceraPrincipal rutaActual="/pedido/confirmar" rol={rol} />
      <main id="contenido" className="cuenta-main">
        <div className="pedido-contenedor">
          <header>
            <h1>Confirmar pedido</h1>
            <p>
              Los pedidos de Café de tus ojos se preparan al momento para{' '}
              <strong>retiro en la cafetería</strong>. Recibirás un código de retiro al confirmar.
            </p>
          </header>

          {cargando ? (
            <Cargando>Comprobando tu sesión…</Cargando>
          ) : !sesion ? (
            <section className="pedido-tarjeta">
              <h2>Inicia sesión para confirmar tu pedido</h2>
              <p>Necesitas entrar con tu cuenta de cliente para crear un pedido.</p>
              <p className="cola-acciones">
                <a className="boton" href="/acceso?volver=/pedido/confirmar">
                  Iniciar sesión
                </a>
                <a className="boton boton-secundario" href="/menu">
                  Volver al menú
                </a>
              </p>
            </section>
          ) : pedido ? (
            <section className="pedido-tarjeta" aria-live="polite">
              <div className="cola-cabecera">
                <h2>Pedido {pedido.numero} confirmado</h2>
                <Badge tone="warning">{pedido.estadoTexto}</Badge>
              </div>
              <p>
                Retira tu pedido en el mostrador de la cafetería presentando este código cuando pase
                a <strong>Listo para retirar</strong>.
              </p>
              <div className="pedido-codigo-caja">
                <span>Código de retiro</span>
                <span className="pedido-codigo-valor">{pedido.codigoRetiro}</span>
              </div>
              {pedido.lineas.length > 0 && (
                <ul>
                  {pedido.lineas.map((linea) => (
                    <li key={linea.productoId}>
                      {linea.cantidad} × {linea.nombre} - {formatearMonedaUsd(linea.totalCentavos)}
                    </li>
                  ))}
                </ul>
              )}
              <p>
                <strong>Total a pagar: {formatearMonedaUsd(pedido.totalCentavos)}</strong>
              </p>
              <p className="cola-acciones">
                <a className="boton" href={`/pedido/${pedido.id}`}>
                  Seguir estado del pedido
                </a>
                <a className="boton boton-secundario" href="/pedidos">
                  Ver mis pedidos
                </a>
              </p>
            </section>
          ) : (
            <section className="pedido-tarjeta">
              <h2>Retiro en la cafetería</h2>
              <p>
                Al confirmar, recalculamos precios y descuentos vigentes en el servidor y reservamos
                tus existencias. El pedido permanecerá pendiente de pago durante 30 minutos.
              </p>

              {errorMsg && <StatusMessage kind="error">{errorMsg}</StatusMessage>}

              {faltantes.length > 0 && (
                <section aria-live="polite">
                  <h3>Productos sin existencias suficientes</h3>
                  <ul>
                    {faltantes.map((item) => (
                      <li key={item.productoId}>
                        <strong>{item.nombre}</strong>: disponibles {item.disponibles}.
                      </li>
                    ))}
                  </ul>
                  <p>Tu carrito se conserva para que ajustes cantidades.</p>
                </section>
              )}

              {esperaSegundos !== null && (
                <p role="status" aria-live="polite">
                  Tiempo estimado de espera: {esperaSegundos} segundos.
                </p>
              )}

              <div className="cola-acciones">
                <Button
                  type="button"
                  onClick={() => void confirmarPedido()}
                  busy={confirmando}
                  busyLabel="Confirmando pedido…"
                >
                  Confirmar pedido
                </Button>
                <a className="boton boton-secundario" href="/menu">
                  Volver al menú
                </a>
              </div>
            </section>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
