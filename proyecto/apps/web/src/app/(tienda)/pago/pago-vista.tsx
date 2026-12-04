'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Button, Cargando, SiteFooter, StatusMessage } from '@cafeteria/ui';
import { CabeceraPrincipal, normalizarRol } from '../../../components/navegacion.tsx';
import {
  ETIQUETA_ESTADO_PAGO,
  ETIQUETA_METODO_PAGO,
  FORMATOS_COMPROBANTE_PERMITIDOS,
  MAX_BYTES_COMPROBANTE,
  formatearCentavosUsd,
  tonoEstadoPago,
} from './tipos.ts';
import type {
  EstadoPagoUi,
  MetodoPagoUi,
  OperationalPaymentUi,
  PaymentIntentUi,
  ReceiptUi,
} from './tipos.ts';

interface SesionInfo {
  rol: string;
  csrf: string;
}

interface PedidoResumenApi {
  id: string;
  numero: string;
  totalCentavos: number;
  estado: string;
}

const METODOS: ReadonlyArray<{
  readonly valor: MetodoPagoUi;
  readonly titulo: string;
  readonly descripcion: string;
}> = [
  {
    valor: 'card',
    titulo: 'Tarjeta de crédito o débito',
    descripcion: 'Pasarela externa tokenizada (nunca pedimos ni guardamos datos de tarjeta).',
  },
  {
    valor: 'transfer',
    titulo: 'Transferencia bancaria',
    descripcion:
      'Recibes datos bancarios y referencia única; adjuntas tu comprobante para revisión.',
  },
  {
    valor: 'cash',
    titulo: 'Efectivo en mostrador',
    descripcion: 'El personal registra tu cobro y calcula el cambio exacto al entregar tu pedido.',
  },
];

/**
 * T030, T031, T032, T033 (Spec #7) — Flujo completo de pago del cliente:
 * selección de método, transferencia con comprobante LOPDP, tarjeta sandbox tokenizada
 * y pantalla de resultado (aprobado/rechazado) con reintento.
 */
export function PagoVista({
  orderIdInicial,
  amountCentsInicial,
}: Readonly<{
  orderIdInicial: string;
  amountCentsInicial?: number | undefined;
}>) {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [orderId] = useState(orderIdInicial);
  const [numeroPedido, setNumeroPedido] = useState<string | null>(null);
  const [amountCents, setAmountCents] = useState<number>(amountCentsInicial ?? 0);
  const [metodo, setMetodo] = useState<MetodoPagoUi>('card');
  const [intent, setIntent] = useState<PaymentIntentUi | null>(null);
  const [estadoPago, setEstadoPago] = useState<EstadoPagoUi | null>(null);
  const [motivoRechazo, setMotivoRechazo] = useState<string | null>(null);
  const [comprobante, setComprobante] = useState<ReceiptUi | null>(null);
  const [archivoSeleccionado, setArchivoSeleccionado] = useState<{
    name: string;
    type: string;
    size: number;
  } | null>(null);
  const [enviando, setEnviando] = useState(false);
  const [errorMsg, setErrorMsg] = useState<string | null>(null);
  const [anuncio, setAnuncio] = useState('');

  const claveIdempotenciaRef = useRef<string>('');

  const refrescarContexto = useCallback(async () => {
    if (!orderId) return;
    try {
      const resPedido = await fetch(`/api/pedidos/${orderId}`, { cache: 'no-store' });
      if (resPedido.ok) {
        const ped = (await resPedido.json()) as PedidoResumenApi;
        setNumeroPedido(ped.numero);
        if (ped.totalCentavos > 0) setAmountCents(ped.totalCentavos);
      }
    } catch {
      // Si el pedido no está disponible, se usa amountCentsInicial si llegó por query.
    }

    try {
      const resPago = await fetch(`/api/payments/order/${orderId}`, { cache: 'no-store' });
      if (resPago.ok) {
        const p = (await resPago.json()) as OperationalPaymentUi;
        setEstadoPago(p.status);
        setMotivoRechazo(p.failureReason);
        setAmountCents(p.amountCents);
        if (p.receipt) setComprobante(p.receipt);
        setIntent({
          paymentId: p.id,
          orderId: p.orderId,
          customerId: p.customerId,
          method: p.method,
          status: p.status,
          amountCents: p.amountCents,
          currency: p.currency,
          gatewaySession: null,
          transferDetails:
            p.method === 'transfer'
              ? {
                  bankName: 'Banco Central de Prueba',
                  accountType: 'Corriente',
                  accountNumber: '1234567890',
                  accountHolder: 'Cafetería Arquitectura S.A.',
                  identification: '1790011223001',
                  referenceCode: `REF-${p.id.slice(0, 8).toUpperCase()}`,
                }
              : null,
          createdAt: p.createdAt,
        });
      }
    } catch {
      // Sin pago previo aún.
    }
  }, [orderId]);

  useEffect(() => {
    claveIdempotenciaRef.current = crypto.randomUUID();
    let activo = true;
    void (async () => {
      try {
        const res = await fetch('/api/auth/sesion', { cache: 'no-store' });
        if (res.ok) {
          const s = (await res.json()) as SesionInfo;
          if (!activo) return;
          setSesion(s);
          await refrescarContexto();
        }
      } catch {
        if (activo) setErrorMsg('No pudimos verificar tu sesión. Recarga e inténtalo de nuevo.');
      } finally {
        if (activo) setCargando(false);
      }
    })();
    return () => {
      activo = false;
    };
  }, [refrescarContexto]);

  async function iniciarPago() {
    if (!sesion || !orderId || amountCents <= 0 || enviando) return;
    setEnviando(true);
    setErrorMsg(null);
    setMotivoRechazo(null);

    try {
      const key = claveIdempotenciaRef.current || crypto.randomUUID();
      claveIdempotenciaRef.current = key;

      const res = await fetch('/api/payments/intent', {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
          'idempotency-key': key,
        },
        body: JSON.stringify({
          orderId,
          method: metodo,
          amountCents,
          currency: 'USD',
        }),
      });

      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string; mensaje?: string };
        setErrorMsg(err.message ?? err.mensaje ?? 'No pudimos iniciar el pago.');
        return;
      }

      const data = (await res.json()) as PaymentIntentUi;
      setIntent(data);
      setEstadoPago(data.status);
      setAnuncio(`Pago iniciado por ${ETIQUETA_METODO_PAGO[data.method]}.`);
    } catch {
      setErrorMsg('No pudimos conectar con el servicio de pagos. Inténtalo de nuevo.');
    } finally {
      setEnviando(false);
    }
  }

  function manejarArchivo(ev: React.ChangeEvent<HTMLInputElement>) {
    setErrorMsg(null);
    const file = ev.target.files?.[0];
    if (!file) {
      setArchivoSeleccionado(null);
      return;
    }
    if (!(FORMATOS_COMPROBANTE_PERMITIDOS as readonly string[]).includes(file.type.toLowerCase())) {
      setArchivoSeleccionado(null);
      setErrorMsg('Formato no admitido. Adjunta una imagen JPG, PNG o un archivo PDF.');
      return;
    }
    if (file.size > MAX_BYTES_COMPROBANTE) {
      setArchivoSeleccionado(null);
      setErrorMsg('El comprobante supera el límite máximo de 5 MB.');
      return;
    }
    setArchivoSeleccionado({ name: file.name, type: file.type, size: file.size });
  }

  async function subirComprobante(ev: React.FormEvent) {
    ev.preventDefault();
    if (!sesion || !intent || !archivoSeleccionado || enviando) return;
    setEnviando(true);
    setErrorMsg(null);
    try {
      const safeName = `rec_${intent.paymentId.slice(0, 8)}_${Date.now()}_${archivoSeleccionado.name.replaceAll(/[^a-zA-Z0-9._-]/g, '_')}`;
      const res = await fetch(`/api/payments/${intent.paymentId}/receipt`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({
          fileName: safeName,
          originalName: archivoSeleccionado.name,
          mimeType: archivoSeleccionado.type,
          fileSizeBytes: archivoSeleccionado.size,
        }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string; mensaje?: string };
        setErrorMsg(err.message ?? err.mensaje ?? 'No pudimos registrar el comprobante.');
        return;
      }
      const guardado = (await res.json()) as ReceiptUi;
      setComprobante(guardado);
      setAnuncio('Comprobante enviado correctamente. El personal verificará tu transferencia.');
    } catch {
      setErrorMsg('Error de red al subir el comprobante. Inténtalo nuevamente.');
    } finally {
      setEnviando(false);
    }
  }

  async function simularTarjeta(outcome: 'approved' | 'rejected') {
    if (!sesion || !intent || enviando) return;
    setEnviando(true);
    setErrorMsg(null);
    try {
      const res = await fetch(`/api/payments/${intent.paymentId}/simulate-card`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({ outcome }),
      });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { message?: string; mensaje?: string };
        setErrorMsg(
          err.message ?? err.mensaje ?? 'No se pudo procesar la respuesta de la pasarela.',
        );
        return;
      }
      const resultado = (await res.json()) as { status?: EstadoPagoUi };
      const nuevoEstado: EstadoPagoUi = resultado.status ?? outcome;
      setEstadoPago(nuevoEstado);
      setIntent((prev) => (prev ? { ...prev, status: nuevoEstado } : prev));
      if (nuevoEstado === 'rejected') {
        setMotivoRechazo('Pago rechazado por la pasarela');
        setAnuncio('El pago con tarjeta fue rechazado. Puedes reintentar o elegir otro método.');
      } else {
        setAnuncio('Pago aprobado correctamente.');
      }
    } catch {
      setErrorMsg('Error de red al comunicar con la pasarela simulada.');
    } finally {
      setEnviando(false);
    }
  }

  function reiniciarParaReintentar() {
    claveIdempotenciaRef.current = crypto.randomUUID();
    setIntent(null);
    setEstadoPago(null);
    setMotivoRechazo(null);
    setComprobante(null);
    setArchivoSeleccionado(null);
    setErrorMsg(null);
    setAnuncio('Puedes elegir un método de pago y reintentar.');
  }

  const rol = normalizarRol(sesion?.rol);

  return (
    <div className="cuenta">
      <CabeceraPrincipal rutaActual="/pago" rol={rol} />
      <main id="contenido" className="cuenta-main">
        <div className="pedido-contenedor">
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {anuncio}
          </div>

          <header>
            <h1>Pagar pedido {numeroPedido ?? ''}</h1>
            <p>
              Elige cómo quieres pagar tu pedido en <strong>Café de tus ojos</strong>. El total
              siempre se valida en el servidor.
            </p>
          </header>

          {cargando ? (
            <Cargando>Cargando detalles de pago…</Cargando>
          ) : !sesion ? (
            <section className="pedido-tarjeta">
              <h2>Inicia sesión para pagar tu pedido</h2>
              <p>Necesitas una sesión activa para registrar y consultar tu pago.</p>
              <a
                className="boton"
                href={`/acceso?volver=/pago?orderId=${encodeURIComponent(orderId)}`}
              >
                Iniciar sesión
              </a>
            </section>
          ) : !orderId || amountCents <= 0 ? (
            <section className="pedido-tarjeta">
              <h2>Selecciona un pedido pendiente</h2>
              <p>
                No encontramos un pedido activo para pagar. Revisa tus pedidos pendientes o confirma
                tu carrito.
              </p>
              <div className="cola-acciones">
                <a className="boton" href="/pedidos">
                  Ver mis pedidos
                </a>
                <a className="boton boton-secundario" href="/menu">
                  Ir al menú
                </a>
              </div>
            </section>
          ) : estadoPago === 'approved' ? (
            <section className="pedido-tarjeta" aria-live="polite">
              <div className="cola-cabecera">
                <h2>Pago aprobado</h2>
                <Badge tone="ok">{ETIQUETA_ESTADO_PAGO.approved}</Badge>
              </div>
              <StatusMessage kind="ok">
                Tu pago de <strong>{formatearCentavosUsd(amountCents)}</strong> fue confirmado. Tu
                pedido ya entra en preparación.
              </StatusMessage>
              <div className="cola-acciones">
                <a className="boton" href={`/pedido/${orderId}`}>
                  Seguir mi pedido
                </a>
                <a className="boton boton-secundario" href="/pedidos">
                  Ver mis pedidos
                </a>
              </div>
            </section>
          ) : estadoPago === 'rejected' ? (
            <section className="pedido-tarjeta" aria-live="polite">
              <div className="cola-cabecera">
                <h2>Pago rechazado</h2>
                <Badge tone="error">{ETIQUETA_ESTADO_PAGO.rejected}</Badge>
              </div>
              <StatusMessage kind="error">
                {motivoRechazo ??
                  'No se pudo completar el pago. Revisa el método e inténtalo nuevamente.'}
              </StatusMessage>
              <div className="cola-acciones">
                <Button type="button" onClick={reiniciarParaReintentar}>
                  Reintentar pago
                </Button>
                <a className="boton boton-secundario" href={`/pedido/${orderId}`}>
                  Ver estado del pedido
                </a>
              </div>
            </section>
          ) : !intent ? (
            <section className="pedido-tarjeta">
              <div className="cola-cabecera">
                <h2>Resumen del importe</h2>
                <strong>{formatearCentavosUsd(amountCents)}</strong>
              </div>

              {errorMsg && <StatusMessage kind="error">{errorMsg}</StatusMessage>}

              <fieldset className="pago-metodos">
                <legend>Elige tu forma de pago</legend>
                {METODOS.map((op) => (
                  <label
                    key={op.valor}
                    className="pago-opcion"
                    data-seleccionado={metodo === op.valor ? 'true' : 'false'}
                  >
                    <input
                      type="radio"
                      name="metodoPago"
                      value={op.valor}
                      checked={metodo === op.valor}
                      onChange={() => setMetodo(op.valor)}
                    />
                    <span>
                      <strong>{op.titulo}</strong>
                      <span className="pago-opcion-desc">{op.descripcion}</span>
                    </span>
                  </label>
                ))}
              </fieldset>

              <div className="cola-acciones">
                <Button
                  type="button"
                  onClick={() => void iniciarPago()}
                  busy={enviando}
                  busyLabel="Preparando pago…"
                >
                  Continuar con {ETIQUETA_METODO_PAGO[metodo]}
                </Button>
                <a className="boton boton-secundario" href={`/pedido/${orderId}`}>
                  Volver al pedido
                </a>
              </div>
            </section>
          ) : intent.method === 'card' ? (
            <section className="pedido-tarjeta">
              <div className="cola-cabecera">
                <h2>Pasarela de tarjeta (entorno sandbox)</h2>
                <Badge tone={tonoEstadoPago(intent.status)}>
                  {ETIQUETA_ESTADO_PAGO[intent.status]}
                </Badge>
              </div>
              <p>
                Importe a cobrar: <strong>{formatearCentavosUsd(intent.amountCents)}</strong>. Por
                seguridad PCI-DSS, Café de tus ojos nunca solicita ni almacena el número de tarjeta
                ni el CVV: la pasarela externa entrega un resultado tokenizado y firmado.
              </p>
              {intent.gatewaySession && (
                <p>
                  Sesión de pasarela: <code>{intent.gatewaySession.sessionId}</code>
                </p>
              )}
              {errorMsg && <StatusMessage kind="error">{errorMsg}</StatusMessage>}
              <div className="cola-acciones">
                <Button
                  type="button"
                  onClick={() => void simularTarjeta('approved')}
                  busy={enviando}
                  busyLabel="Procesando en pasarela…"
                >
                  Confirmar pago con tarjeta (sandbox)
                </Button>
                <Button
                  type="button"
                  variant="secondary"
                  onClick={() => void simularTarjeta('rejected')}
                  busy={enviando}
                >
                  Simular rechazo de tarjeta
                </Button>
              </div>
            </section>
          ) : intent.method === 'transfer' ? (
            <section className="pedido-tarjeta">
              <div className="cola-cabecera">
                <h2>Transferencia bancaria</h2>
                <Badge tone={tonoEstadoPago(intent.status)}>
                  {ETIQUETA_ESTADO_PAGO[intent.status]}
                </Badge>
              </div>
              <p>
                Transfiere exactamente <strong>{formatearCentavosUsd(intent.amountCents)}</strong>{' '}
                usando estos datos e incluye la referencia única:
              </p>
              {intent.transferDetails && (
                <dl className="pago-datos-bancarios">
                  <div>
                    <dt>Banco</dt>
                    <dd>{intent.transferDetails.bankName}</dd>
                  </div>
                  <div>
                    <dt>Tipo y número de cuenta</dt>
                    <dd>
                      {intent.transferDetails.accountType} · {intent.transferDetails.accountNumber}
                    </dd>
                  </div>
                  <div>
                    <dt>Titular</dt>
                    <dd>{intent.transferDetails.accountHolder}</dd>
                  </div>
                  <div>
                    <dt>RUC / Identificación</dt>
                    <dd>{intent.transferDetails.identification}</dd>
                  </div>
                  <div>
                    <dt>Referencia única</dt>
                    <dd>
                      <strong>{intent.transferDetails.referenceCode}</strong>
                    </dd>
                  </div>
                </dl>
              )}

              {errorMsg && <StatusMessage kind="error">{errorMsg}</StatusMessage>}

              {comprobante ? (
                <StatusMessage kind="ok">
                  Comprobante recibido ({comprobante.originalName ?? comprobante.fileName}). El
                  personal revisará tu transferencia en breve. Conservación LOPDP hasta{' '}
                  {new Date(comprobante.retentionUntil).toLocaleDateString('es-EC')}.
                </StatusMessage>
              ) : (
                <form onSubmit={(e) => void subirComprobante(e)} className="pedido-tarjeta">
                  <div className="campo">
                    <label htmlFor="comprobante-transferencia">
                      Comprobante de transferencia (JPG, PNG o PDF, máx. 5 MB)
                    </label>
                    <p id="aviso-lopdp-comprobante">
                      Aviso LOPDP: tu comprobante se usa solo para verificar este pago y se conserva
                      durante 90 días.
                    </p>
                    <input
                      id="comprobante-transferencia"
                      name="comprobante"
                      type="file"
                      accept=".jpg,.jpeg,.png,.pdf,image/jpeg,image/png,application/pdf"
                      aria-describedby="aviso-lopdp-comprobante"
                      onChange={manejarArchivo}
                    />
                  </div>
                  <div className="cola-acciones">
                    <Button type="submit" busy={enviando} busyLabel="Enviando comprobante…">
                      Enviar comprobante
                    </Button>
                    <a className="boton boton-secundario" href={`/pedido/${orderId}`}>
                      Ver estado del pedido
                    </a>
                  </div>
                </form>
              )}
            </section>
          ) : (
            <section className="pedido-tarjeta">
              <div className="cola-cabecera">
                <h2>Pago en efectivo en mostrador</h2>
                <Badge tone="warning">Pendiente de cobro</Badge>
              </div>
              <StatusMessage kind="ok">
                Tu pedido quedó registrado para cobro en efectivo por{' '}
                <strong>{formatearCentavosUsd(intent.amountCents)}</strong>. Acércate a caja para
                pagar y retirar tu pedido.
              </StatusMessage>
              <div className="cola-acciones">
                <a className="boton" href={`/pedido/${orderId}`}>
                  Seguir mi pedido
                </a>
                <a className="boton boton-secundario" href="/pedidos">
                  Ver mis pedidos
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
