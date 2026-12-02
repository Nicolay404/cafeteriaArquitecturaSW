'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Badge, Button, Cargando, SiteFooter, StatusMessage } from '@cafeteria/ui';
import { CabeceraPrincipal, normalizarRol } from '../../../../components/navegacion.tsx';
import {
  PASOS_SEGUIMIENTO,
  formatearHoraLocal,
  formatearMonedaUsd,
  tonoBadgeEstado,
} from '../tipos.ts';
import type { EstadoPedidoUi, PedidoDetalleUi } from '../tipos.ts';

interface SesionInfo {
  rol: string;
  csrf: string;
}

const INDICE_ESTADO: Readonly<Record<EstadoPedidoUi, number>> = {
  pendiente_pago: 0,
  pagado: 1,
  en_preparacion: 2,
  listo: 3,
  entregado: 4,
  cancelado: -1,
};

/**
 * T021 — Seguimiento en tiempo casi real del pedido (US2.1–US2.4, US4.1–US4.2, FR-007, FR-014).
 * Escucha SSE (`/api/pedidos/:id/eventos`), relee el pedido completo tras reconectar y anuncia
 * cambios de estado por `aria-live="polite"`.
 */
export function SeguimientoPedidoVista({ pedidoId }: Readonly<{ pedidoId: string }>) {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [pedido, setPedido] = useState<PedidoDetalleUi | null>(null);
  const [cargando, setCargando] = useState(true);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [contactoNoCancelable, setContactoNoCancelable] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState('');
  const [conexionPerdida, setConexionPerdida] = useState(false);
  const [cancelando, setCancelando] = useState(false);

  const dialogoCancelarRef = useRef<HTMLDialogElement>(null);
  const dialogoTituloId = useId();
  const desconectadoRef = useRef(false);
  const ultimoEstadoRef = useRef<EstadoPedidoUi | null>(null);

  const cargarPedido = useCallback(
    async (anunciarSiCambio = false) => {
      try {
        const res = await fetch(`/api/pedidos/${pedidoId}`, { cache: 'no-store' });
        if (!res.ok) {
          const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
          setErrorMsg(err.mensaje ?? 'No pudimos cargar el estado de tu pedido.');
          return;
        }
        const data = (await res.json()) as PedidoDetalleUi;
        if (
          anunciarSiCambio &&
          ultimoEstadoRef.current &&
          ultimoEstadoRef.current !== data.estado
        ) {
          setAnuncio(`Tu pedido ${data.numero} pasó a: ${data.estadoTexto}.`);
        }
        ultimoEstadoRef.current = data.estado;
        setPedido(data);
        setErrorMsg(null);
      } catch {
        setErrorMsg('No pudimos conectar para leer tu pedido.');
      }
    },
    [pedidoId],
  );

  useEffect(() => {
    let activo = true;
    void (async () => {
      try {
        const res = await fetch('/api/auth/sesion', { cache: 'no-store' });
        if (res.ok) {
          const s = (await res.json()) as SesionInfo;
          if (!activo) return;
          setSesion(s);
          await cargarPedido(false);
        }
      } catch {
        if (activo) setErrorMsg('No pudimos comprobar tu sesión.');
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, [cargarPedido]);

  useEffect(() => {
    if (!sesion || typeof EventSource === 'undefined') return;
    const fuente = new EventSource(`/api/pedidos/${pedidoId}/eventos`);

    fuente.addEventListener('estado', () => {
      setConexionPerdida(false);
      void cargarPedido(true);
    });

    fuente.onopen = () => {
      if (desconectadoRef.current) {
        desconectadoRef.current = false;
        setConexionPerdida(false);
        void cargarPedido(true);
      }
    };

    fuente.onerror = () => {
      desconectadoRef.current = true;
      setConexionPerdida(true);
    };

    return () => {
      fuente.close();
    };
  }, [sesion, pedidoId, cargarPedido]);

  function abrirDialogoCancelar() {
    const dlg = dialogoCancelarRef.current;
    if (dlg && !dlg.open) {
      dlg.returnValue = '';
      dlg.showModal?.();
    }
  }

  function cerrarDialogoCancelar() {
    const dlg = dialogoCancelarRef.current;
    if (dlg?.open) {
      dlg.returnValue = '';
      dlg.close?.();
    }
  }

  async function confirmarCancelacion() {
    if (!sesion || !pedido || cancelando) return;
    setCancelando(true);
    setErrorMsg(null);
    setContactoNoCancelable(null);
    try {
      const res = await fetch(`/api/pedidos/${pedido.id}/cancelar`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({ versionEsperada: pedido.version }),
      });
      cerrarDialogoCancelar();
      if (res.ok) {
        const actualizado = (await res.json()) as PedidoDetalleUi;
        ultimoEstadoRef.current = actualizado.estado;
        setPedido(actualizado);
        setAnuncio(`Pedido ${actualizado.numero} cancelado.`);
        return;
      }
      const err = (await res.json().catch(() => ({}))) as {
        error?: string;
        mensaje?: string;
        contacto?: string;
      };
      if (err.error === 'no_cancelable' && err.contacto) {
        setContactoNoCancelable(err.contacto);
      }
      setErrorMsg(err.mensaje ?? 'No fue posible cancelar el pedido.');
      await cargarPedido(false);
    } catch {
      setErrorMsg('No pudimos enviar la cancelación. Inténtalo de nuevo.');
    } finally {
      setCancelando(false);
    }
  }

  const rol = normalizarRol(sesion?.rol);
  const indiceActual = pedido ? INDICE_ESTADO[pedido.estado] : -1;

  return (
    <div className="cuenta">
      <CabeceraPrincipal rutaActual={`/pedido/${pedidoId}`} rol={rol} />
      <main id="contenido" className="cuenta-main">
        <div className="pedido-contenedor">
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {anuncio}
          </div>

          {cargando ? (
            <Cargando>Cargando estado del pedido…</Cargando>
          ) : !sesion ? (
            <section className="pedido-tarjeta">
              <h1>Inicia sesión para seguir tu pedido</h1>
              <p>Por privacidad, solo el titular de la cuenta puede consultar su pedido.</p>
              <a className="boton" href={`/acceso?volver=/pedido/${pedidoId}`}>
                Iniciar sesión
              </a>
            </section>
          ) : !pedido ? (
            <section className="pedido-tarjeta">
              <h1>Pedido no disponible</h1>
              {errorMsg && <StatusMessage kind="error">{errorMsg}</StatusMessage>}
              <a className="boton boton-secundario" href="/pedidos">
                Volver a mis pedidos
              </a>
            </section>
          ) : (
            <>
              <header className="cola-cabecera">
                <div>
                  <h1>Pedido {pedido.numero}</h1>
                  <p>Creado el {formatearHoraLocal(pedido.creadoEn)} · Retiro en cafetería</p>
                </div>
                <Badge tone={tonoBadgeEstado(pedido.estado)}>{pedido.estadoTexto}</Badge>
              </header>

              {conexionPerdida && (
                <StatusMessage kind="warning">
                  Reconectando actualizaciones en vivo… Al restablecerse, actualizaremos tu pedido
                  automáticamente.
                </StatusMessage>
              )}

              {pedido.estado === 'listo' && (
                <StatusMessage kind="ok">
                  Tu pedido está listo para retirar en mostrador. Presenta el código{' '}
                  <strong>{pedido.codigoRetiro}</strong>.
                </StatusMessage>
              )}

              {errorMsg && <StatusMessage kind="error">{errorMsg}</StatusMessage>}
              {contactoNoCancelable && (
                <StatusMessage kind="warning">{contactoNoCancelable}</StatusMessage>
              )}

              <section className="pedido-tarjeta" aria-label="Progreso del pedido">
                <h2>Estado actual: {pedido.estadoTexto}</h2>
                {pedido.estado === 'cancelado' ? (
                  <p>Este pedido fue cancelado y no continuará a preparación.</p>
                ) : (
                  <ol className="pedido-pasos">
                    {PASOS_SEGUIMIENTO.map((paso, idx) => {
                      const estadoPaso =
                        idx < indiceActual
                          ? 'completado'
                          : idx === indiceActual
                            ? 'actual'
                            : 'pendiente';
                      return (
                        <li
                          key={paso.estado}
                          className="pedido-paso"
                          data-estado={estadoPaso}
                          aria-current={estadoPaso === 'actual' ? 'step' : undefined}
                        >
                          <span>{paso.etiqueta}</span>
                        </li>
                      );
                    })}
                  </ol>
                )}

                <div className="pedido-codigo-caja">
                  <span>Código de retiro en mostrador</span>
                  <span className="pedido-codigo-valor">{pedido.codigoRetiro}</span>
                </div>
              </section>

              <section className="pedido-tarjeta">
                <h2>Detalle de tu compra</h2>
                <div className="tabla-envoltura" tabIndex={0}>
                  <table className="tabla-personal">
                    <caption>Productos con precios vigentes al confirmar</caption>
                    <thead>
                      <tr>
                        <th scope="col">Producto</th>
                        <th scope="col">Cantidad</th>
                        <th scope="col">Total</th>
                      </tr>
                    </thead>
                    <tbody>
                      {pedido.lineas.map((linea) => (
                        <tr key={linea.productoId}>
                          <th scope="row">
                            {linea.nombre}
                            {linea.descripcion ? ` — ${linea.descripcion}` : ''}
                          </th>
                          <td>{linea.cantidad}</td>
                          <td>{formatearMonedaUsd(linea.totalCentavos)}</td>
                        </tr>
                      ))}
                    </tbody>
                  </table>
                </div>
                <p>
                  Subtotal: {formatearMonedaUsd(pedido.subtotalCentavos)} · Descuento:{' '}
                  {formatearMonedaUsd(pedido.descuentoCentavos)} ·{' '}
                  <strong>Total: {formatearMonedaUsd(pedido.totalCentavos)}</strong>
                </p>

                <div className="cola-acciones">
                  {pedido.cancelable && (
                    <Button
                      type="button"
                      variant="secondary"
                      onClick={abrirDialogoCancelar}
                      busy={cancelando}
                    >
                      Cancelar pedido
                    </Button>
                  )}
                  <a className="boton boton-secundario" href="/pedidos">
                    Volver a mis pedidos
                  </a>
                </div>
              </section>

              <dialog
                ref={dialogoCancelarRef}
                className="pedido-dialogo"
                aria-labelledby={dialogoTituloId}
              >
                <h2 id={dialogoTituloId}>¿Cancelar el pedido {pedido.numero}?</h2>
                <p>
                  {pedido.estado === 'pagado'
                    ? 'Como el pedido ya está pagado, iniciaremos el proceso de reembolso automáticamente.'
                    : 'Liberaremos los productos reservados y el pedido quedará cancelado.'}
                </p>
                <div className="cola-acciones">
                  <button
                    type="button"
                    className="boton boton-secundario"
                    autoFocus
                    onClick={cerrarDialogoCancelar}
                  >
                    Mantener pedido
                  </button>
                  <Button
                    type="button"
                    onClick={() => void confirmarCancelacion()}
                    busy={cancelando}
                    busyLabel="Cancelando…"
                  >
                    Confirmar cancelación
                  </Button>
                </div>
              </dialog>
            </>
          )}
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
