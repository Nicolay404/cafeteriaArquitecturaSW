'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Badge, Button, Cargando, Field, SiteFooter, StatusMessage } from '@cafeteria/ui';
import { CabeceraPrincipal, normalizarRol } from '../../../components/navegacion.tsx';
import {
  ETIQUETA_METODO_PAGO,
  formatearCentavosUsd,
  parsearDolaresACentavos,
} from '../../(tienda)/pago/tipos.ts';
import type { OperationalPaymentUi } from '../../(tienda)/pago/tipos.ts';

interface SesionInfo {
  rol: string;
  csrf: string;
  mfaVerificado: boolean;
}

/**
 * T034 (Spec #7) — Vista operativa de caja para personal y administración:
 * registra cobros en efectivo con cálculo exacto de cambio y aprueba/rechaza transferencias.
 */
export function CajaPagosVista() {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [pagos, setPagos] = useState<OperationalPaymentUi[]>([]);
  const [recibidoPorPago, setRecibidoPorPago] = useState<Record<string, string>>({});
  const [ocupadoId, setOcupadoId] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [anuncio, setAnuncio] = useState('');

  const [pagoRechazar, setPagoRechazar] = useState<OperationalPaymentUi | null>(null);
  const [motivoRechazo, setMotivoRechazo] = useState('');
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);
  const dialogoRechazoRef = useRef<HTMLDialogElement>(null);
  const tituloRechazoId = useId();

  const cargarPendientes = useCallback(async () => {
    try {
      const res = await fetch('/api/payments/pending', { cache: 'no-store' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string; mensaje?: string };
        setMensaje({
          kind: 'error',
          text: err.message ?? err.mensaje ?? 'No pudimos cargar los pagos pendientes.',
        });
        return;
      }
      const data = (await res.json()) as { payments: OperationalPaymentUi[] };
      setPagos(data.payments);
    } catch {
      setMensaje({ kind: 'error', text: 'Error de red al consultar pagos pendientes.' });
    }
  }, []);

  useEffect(() => {
    let activo = true;
    void (async () => {
      try {
        const res = await fetch('/api/auth/sesion', { cache: 'no-store' });
        if (res.ok) {
          const s = (await res.json()) as SesionInfo;
          if (!activo) return;
          setSesion(s);
          if ((s.rol === 'personal' || s.rol === 'admin') && s.mfaVerificado) {
            await cargarPendientes();
          }
        }
      } catch {
        if (activo) setMensaje({ kind: 'error', text: 'No pudimos comprobar tu sesión.' });
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, [cargarPendientes]);

  async function enviarAccionCaja<T>(
    url: string,
    body: Record<string, unknown>,
    fallbackError: string,
  ): Promise<{ ok: true; data: T } | { ok: false; error: string }> {
    if (!sesion) return { ok: false, error: fallbackError };
    const res = await fetch(url, {
      method: 'POST',
      headers: {
        'content-type': 'application/json',
        'x-csrf-token': sesion.csrf,
      },
      body: JSON.stringify(body),
    });
    if (!res.ok) {
      const err = (await res.json().catch(() => ({}))) as { message?: string; mensaje?: string };
      return { ok: false, error: err.message ?? err.mensaje ?? fallbackError };
    }
    return { ok: true, data: (await res.json()) as T };
  }

  async function cobrarEfectivo(pago: OperationalPaymentUi) {
    if (!sesion || ocupadoId) return;
    const recibidosCents = parsearDolaresACentavos(recibidoPorPago[pago.id] ?? '');
    if (recibidosCents === null || recibidosCents < pago.amountCents) {
      setMensaje({
        kind: 'error',
        text: `Ingresa un monto recibido válido igual o mayor a ${formatearCentavosUsd(pago.amountCents)}.`,
      });
      return;
    }

    setOcupadoId(pago.id);
    setMensaje(null);
    try {
      const result = await enviarAccionCaja<{ changeCents: number }>(
        `/api/payments/${pago.id}/collect-cash`,
        { amountReceivedCents: recibidosCents },
        'No pudimos registrar el cobro en efectivo.',
      );
      if (!result.ok) {
        setMensaje({ kind: 'error', text: result.error });
        return;
      }
      const texto = `Cobro en efectivo registrado. Cambio a entregar: ${formatearCentavosUsd(result.data.changeCents)}.`;
      setMensaje({ kind: 'ok', text: texto });
      setAnuncio(texto);
      await cargarPendientes();
    } catch {
      setMensaje({ kind: 'error', text: 'Error de red al registrar el cobro en efectivo.' });
    } finally {
      setOcupadoId(null);
    }
  }

  async function aprobarTransferencia(pago: OperationalPaymentUi) {
    if (!sesion || ocupadoId) return;
    setOcupadoId(pago.id);
    setMensaje(null);
    try {
      const result = await enviarAccionCaja<unknown>(
        `/api/payments/${pago.id}/verify-transfer`,
        { action: 'approve' },
        'No pudimos aprobar la transferencia.',
      );
      if (!result.ok) {
        setMensaje({ kind: 'error', text: result.error });
        return;
      }
      const texto = `Transferencia aprobada para el pedido ${pago.orderId}.`;
      setMensaje({ kind: 'ok', text: texto });
      setAnuncio(texto);
      await cargarPendientes();
    } catch {
      setMensaje({ kind: 'error', text: 'Error de red al aprobar la transferencia.' });
    } finally {
      setOcupadoId(null);
    }
  }

  function abrirRechazo(pago: OperationalPaymentUi) {
    setPagoRechazar(pago);
    setMotivoRechazo('');
    setErrorDialogo(null);
    const dlg = dialogoRechazoRef.current;
    if (dlg && !dlg.open) {
      dlg.returnValue = '';
      dlg.showModal?.();
    }
  }

  function cerrarRechazo() {
    const dlg = dialogoRechazoRef.current;
    if (dlg?.open) {
      dlg.returnValue = '';
      dlg.close?.();
    }
    setPagoRechazar(null);
    setErrorDialogo(null);
  }

  async function confirmarRechazoTransferencia(ev: React.FormEvent) {
    ev.preventDefault();
    if (!sesion || !pagoRechazar || ocupadoId) return;
    if (motivoRechazo.trim().length < 3) {
      setErrorDialogo('Indica un motivo explicativo de al menos 3 caracteres.');
      return;
    }
    setOcupadoId(pagoRechazar.id);
    setErrorDialogo(null);
    try {
      const res = await fetch(`/api/payments/${pagoRechazar.id}/verify-transfer`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({ action: 'reject', rejectionReason: motivoRechazo.trim() }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string; mensaje?: string };
        setErrorDialogo(err.message ?? err.mensaje ?? 'No pudimos rechazar la transferencia.');
        return;
      }
      const pedidoRef = pagoRechazar.orderId;
      cerrarRechazo();
      const texto = `Transferencia rechazada para el pedido ${pedidoRef}.`;
      setMensaje({ kind: 'ok', text: texto });
      setAnuncio(texto);
      await cargarPendientes();
    } catch {
      setErrorDialogo('Error de red al rechazar la transferencia.');
    } finally {
      setOcupadoId(null);
    }
  }

  const rol = normalizarRol(sesion?.rol);
  const autorizado = (rol === 'personal' || rol === 'admin') && Boolean(sesion?.mfaVerificado);
  const efectivos = pagos.filter((p) => p.method === 'cash');
  const transferencias = pagos.filter((p) => p.method === 'transfer');

  return (
    <div className="cuenta">
      <CabeceraPrincipal rutaActual="/pagos" rol={rol} />
      <main id="contenido" className="cuenta-main">
        <div className="pedido-contenedor">
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {anuncio}
          </div>

          <header>
            <h1>Caja y verificación de pagos</h1>
            <p>
              Registra cobros en efectivo con cambio exacto y verifica comprobantes de transferencia
              bancaria.
            </p>
          </header>

          {cargando ? (
            <Cargando>Cargando pagos pendientes…</Cargando>
          ) : !autorizado ? (
            <section className="pedido-tarjeta">
              <h2>Acceso restringido al personal</h2>
              <p>
                Inicia sesión como personal o administrador con segundo factor verificado para
                operar la caja.
              </p>
              <a className="boton" href="/acceso?volver=/pagos">
                Iniciar sesión
              </a>
            </section>
          ) : (
            <>
              {mensaje && <StatusMessage kind={mensaje.kind}>{mensaje.text}</StatusMessage>}

              <section className="pedido-tarjeta" aria-labelledby="titulo-efectivo">
                <h2 id="titulo-efectivo">Cobros en efectivo pendientes ({efectivos.length})</h2>
                {efectivos.length === 0 ? (
                  <p>No hay cobros en efectivo pendientes en este momento.</p>
                ) : (
                  <ol className="cola-lista">
                    {efectivos.map((pago) => {
                      const recibidoCents = parsearDolaresACentavos(recibidoPorPago[pago.id] ?? '');
                      const cambioCents =
                        recibidoCents !== null && recibidoCents >= pago.amountCents
                          ? recibidoCents - pago.amountCents
                          : null;
                      return (
                        <li key={pago.id} className="cola-tarjeta">
                          <div className="cola-cabecera">
                            <h3>
                              Pedido {pago.orderId} · {ETIQUETA_METODO_PAGO.cash}
                            </h3>
                            <Badge tone="warning">
                              Total {formatearCentavosUsd(pago.amountCents)}
                            </Badge>
                          </div>
                          <Field
                            id={`efectivo-${pago.id}`}
                            name={`efectivo-${pago.id}`}
                            label={`Monto recibido en USD para pedido ${pago.orderId}`}
                            hint={`Importe mínimo: ${formatearCentavosUsd(pago.amountCents)}`}
                            value={recibidoPorPago[pago.id] ?? ''}
                            onChange={(e) =>
                              setRecibidoPorPago((prev) => ({
                                ...prev,
                                [pago.id]: e.target.value,
                              }))
                            }
                          />
                          {cambioCents !== null && (
                            <p>
                              Cambio calculado: <strong>{formatearCentavosUsd(cambioCents)}</strong>
                            </p>
                          )}
                          <div className="cola-acciones">
                            <Button
                              type="button"
                              onClick={() => void cobrarEfectivo(pago)}
                              busy={ocupadoId === pago.id}
                              busyLabel="Registrando cobro…"
                            >
                              Registrar cobro en efectivo{' '}
                              <span className="sr-only">del pedido {pago.orderId}</span>
                            </Button>
                          </div>
                        </li>
                      );
                    })}
                  </ol>
                )}
              </section>

              <section className="pedido-tarjeta" aria-labelledby="titulo-transferencias">
                <h2 id="titulo-transferencias">
                  Transferencias por verificar ({transferencias.length})
                </h2>
                {transferencias.length === 0 ? (
                  <p>No hay transferencias pendientes de verificación.</p>
                ) : (
                  <ol className="cola-lista">
                    {transferencias.map((pago) => (
                      <li key={pago.id} className="cola-tarjeta">
                        <div className="cola-cabecera">
                          <h3>Pedido {pago.orderId}</h3>
                          <Badge tone="warning">{formatearCentavosUsd(pago.amountCents)}</Badge>
                        </div>
                        {pago.receipt ? (
                          <p>
                            Comprobante:{' '}
                            <strong>{pago.receipt.originalName ?? pago.receipt.fileName}</strong> (
                            {pago.receipt.mimeType ?? 'archivo'}) · retención LOPDP hasta{' '}
                            {new Date(pago.receipt.retentionUntil).toLocaleDateString('es-EC')}.
                          </p>
                        ) : (
                          <p>Aún sin comprobante adjunto por el cliente.</p>
                        )}
                        <div className="cola-acciones">
                          <Button
                            type="button"
                            onClick={() => void aprobarTransferencia(pago)}
                            busy={ocupadoId === pago.id}
                          >
                            Aprobar transferencia{' '}
                            <span className="sr-only">del pedido {pago.orderId}</span>
                          </Button>
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => abrirRechazo(pago)}
                            busy={ocupadoId === pago.id}
                          >
                            Rechazar transferencia{' '}
                            <span className="sr-only">del pedido {pago.orderId}</span>
                          </Button>
                        </div>
                      </li>
                    ))}
                  </ol>
                )}
              </section>
            </>
          )}

          <dialog
            ref={dialogoRechazoRef}
            className="pedido-dialogo"
            aria-labelledby={tituloRechazoId}
          >
            <h2 id={tituloRechazoId}>
              Rechazar transferencia del pedido {pagoRechazar?.orderId ?? ''}
            </h2>
            <p>Explica el motivo del rechazo para que el cliente pueda corregirlo.</p>
            {errorDialogo && <StatusMessage kind="error">{errorDialogo}</StatusMessage>}
            <form
              onSubmit={(e) => void confirmarRechazoTransferencia(e)}
              className="pedido-contenedor"
              style={{ padding: 0 }}
            >
              <Field
                id="motivo-rechazo-transferencia"
                name="rejectionReason"
                label="Motivo del rechazo"
                required
                maxLength={200}
                value={motivoRechazo}
                onChange={(e) => setMotivoRechazo(e.target.value)}
              />
              <div className="cola-acciones">
                <Button type="button" variant="secondary" onClick={cerrarRechazo}>
                  Cancelar
                </Button>
                <Button type="submit" busy={ocupadoId !== null}>
                  Confirmar rechazo
                </Button>
              </div>
            </form>
          </dialog>
        </div>
      </main>
      <SiteFooter />
    </div>
  );
}
