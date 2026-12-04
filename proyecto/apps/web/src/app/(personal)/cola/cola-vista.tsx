'use client';

import { useCallback, useEffect, useId, useRef, useState } from 'react';
import { Badge, Button, Cargando, Field, SiteFooter, StatusMessage } from '@cafeteria/ui';
import { CabeceraPrincipal, normalizarRol } from '../../../components/navegacion.tsx';
import { formatearHoraLocal, tonoBadgeEstado } from '../../(tienda)/pedido/tipos.ts';
import type { PedidoColaUi } from '../../(tienda)/pedido/tipos.ts';

interface SesionInfo {
  rol: string;
  csrf: string;
  mfaVerificado: boolean;
}

/**
 * T019 — Cola de pedidos en tiempo real para personal y administración (US3.1–US3.4, FR-008, FR-013, SC-006).
 * Cada pedido avanza con una sola acción; la entrega verifica el código de retiro en un `<dialog>` nativo.
 */
export function ColaPersonalVista() {
  const [sesion, setSesion] = useState<SesionInfo | null>(null);
  const [cargando, setCargando] = useState(true);
  const [pedidos, setPedidos] = useState<PedidoColaUi[]>([]);
  const [ocupadoId, setOcupadoId] = useState<string | null>(null);
  const [mensaje, setMensaje] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [anuncio, setAnuncio] = useState('');

  const [pedidoEntrega, setPedidoEntrega] = useState<PedidoColaUi | null>(null);
  const [codigoRetiro, setCodigoRetiro] = useState('');
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);

  const [pedidoCancelar, setPedidoCancelar] = useState<PedidoColaUi | null>(null);
  const [motivoCancelacion, setMotivoCancelacion] = useState('');

  const dialogoEntregaRef = useRef<HTMLDialogElement>(null);
  const dialogoCancelarRef = useRef<HTMLDialogElement>(null);
  const tituloEntregaId = useId();
  const tituloCancelarId = useId();

  const cargarCola = useCallback(async () => {
    try {
      const res = await fetch('/api/personal/pedidos', { cache: 'no-store' });
      if (!res.ok) {
        const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
        setMensaje({ kind: 'error', text: err.mensaje ?? 'No pudimos cargar la cola de pedidos.' });
        return;
      }
      const data = (await res.json()) as { pedidos: PedidoColaUi[] };
      setPedidos(data.pedidos);
    } catch {
      setMensaje({ kind: 'error', text: 'Error de red al consultar la cola de pedidos.' });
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
            await cargarCola();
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
  }, [cargarCola]);

  useEffect(() => {
    if (
      !sesion ||
      (sesion.rol !== 'personal' && sesion.rol !== 'admin') ||
      !sesion.mfaVerificado ||
      typeof EventSource === 'undefined'
    ) {
      return;
    }
    const fuente = new EventSource('/api/personal/pedidos/eventos');
    fuente.addEventListener('pedido', () => {
      void cargarCola();
    });
    return () => {
      fuente.close();
    };
  }, [sesion, cargarCola]);

  async function avanzarEstado(pedido: PedidoColaUi, hacia: 'en_preparacion' | 'listo') {
    if (!sesion || ocupadoId) return;
    setOcupadoId(pedido.id);
    setMensaje(null);
    try {
      const res = await fetch(`/api/personal/pedidos/${pedido.id}/estado`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({ hacia, versionEsperada: pedido.version }),
      });
      if (res.ok) {
        const actualizado = (await res.json()) as PedidoColaUi;
        setAnuncio(`Pedido ${actualizado.numero} actualizado a ${actualizado.estadoTexto}.`);
        setMensaje({
          kind: 'ok',
          text: `Pedido ${actualizado.numero} actualizado a ${actualizado.estadoTexto}.`,
        });
        await cargarCola();
        return;
      }
      const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
      setMensaje({ kind: 'error', text: err.mensaje ?? 'No fue posible actualizar el pedido.' });
      await cargarCola();
    } catch {
      setMensaje({ kind: 'error', text: 'Error de red al cambiar el estado del pedido.' });
    } finally {
      setOcupadoId(null);
    }
  }

  function abrirEntrega(pedido: PedidoColaUi) {
    setPedidoEntrega(pedido);
    setCodigoRetiro('');
    setErrorDialogo(null);
    const dlg = dialogoEntregaRef.current;
    if (dlg && !dlg.open) {
      dlg.returnValue = '';
      dlg.showModal?.();
    }
  }

  function cerrarEntrega() {
    const dlg = dialogoEntregaRef.current;
    if (dlg?.open) {
      dlg.returnValue = '';
      dlg.close?.();
    }
    setPedidoEntrega(null);
    setErrorDialogo(null);
  }

  async function confirmarEntrega(ev: React.FormEvent) {
    ev.preventDefault();
    if (!sesion || !pedidoEntrega || ocupadoId) return;
    setOcupadoId(pedidoEntrega.id);
    setErrorDialogo(null);
    try {
      const res = await fetch(`/api/personal/pedidos/${pedidoEntrega.id}/entregar`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({
          codigoRetiro: codigoRetiro.trim(),
          versionEsperada: pedidoEntrega.version,
        }),
      });
      if (res.ok) {
        const num = pedidoEntrega.numero;
        cerrarEntrega();
        setAnuncio(`Pedido ${num} entregado.`);
        setMensaje({ kind: 'ok', text: `Pedido ${num} verificado y marcado como entregado.` });
        await cargarCola();
        return;
      }
      const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
      setErrorDialogo(err.mensaje ?? 'Código de retiro no válido.');
      if (res.status === 409) await cargarCola();
    } catch {
      setErrorDialogo('Error de red al verificar el código de retiro.');
    } finally {
      setOcupadoId(null);
    }
  }

  function abrirCancelar(pedido: PedidoColaUi) {
    setPedidoCancelar(pedido);
    setMotivoCancelacion('');
    setErrorDialogo(null);
    const dlg = dialogoCancelarRef.current;
    if (dlg && !dlg.open) {
      dlg.returnValue = '';
      dlg.showModal?.();
    }
  }

  function cerrarCancelar() {
    const dlg = dialogoCancelarRef.current;
    if (dlg?.open) {
      dlg.returnValue = '';
      dlg.close?.();
    }
    setPedidoCancelar(null);
    setErrorDialogo(null);
  }

  async function confirmarCancelacionPersonal(ev: React.FormEvent) {
    ev.preventDefault();
    if (!sesion || !pedidoCancelar || ocupadoId) return;
    if (motivoCancelacion.trim().length < 3) {
      setErrorDialogo('Escribe un motivo de al menos 3 caracteres.');
      return;
    }
    setOcupadoId(pedidoCancelar.id);
    setErrorDialogo(null);
    try {
      const res = await fetch(`/api/personal/pedidos/${pedidoCancelar.id}/estado`, {
        method: 'POST',
        headers: {
          'content-type': 'application/json',
          'x-csrf-token': sesion.csrf,
        },
        body: JSON.stringify({
          hacia: 'cancelado',
          versionEsperada: pedidoCancelar.version,
          motivo: motivoCancelacion.trim(),
        }),
      });
      if (res.ok) {
        const num = pedidoCancelar.numero;
        cerrarCancelar();
        setAnuncio(`Pedido ${num} cancelado.`);
        setMensaje({ kind: 'ok', text: `Pedido ${num} cancelado correctamente.` });
        await cargarCola();
        return;
      }
      const err = (await res.json().catch(() => ({}))) as { mensaje?: string };
      setErrorDialogo(err.mensaje ?? 'No fue posible cancelar el pedido.');
      if (res.status === 409) await cargarCola();
    } catch {
      setErrorDialogo('Error de red al cancelar el pedido.');
    } finally {
      setOcupadoId(null);
    }
  }

  const rol = normalizarRol(sesion?.rol);
  const autorizado = (rol === 'personal' || rol === 'admin') && Boolean(sesion?.mfaVerificado);

  return (
    <div className="cuenta">
      <CabeceraPrincipal rutaActual="/cola" rol={rol} />
      <main id="contenido" className="cuenta-main">
        <div className="pedido-contenedor">
          <div role="status" aria-live="polite" aria-atomic="true" className="sr-only">
            {anuncio}
          </div>

          <header>
            <h1>Cola de pedidos</h1>
            <p>Pedidos pagados ordenados por llegada. Avanza cada pedido con una sola acción.</p>
          </header>

          {cargando ? (
            <Cargando>Cargando cola de pedidos…</Cargando>
          ) : !autorizado ? (
            <section className="pedido-tarjeta">
              <h2>Acceso restringido al personal</h2>
              <p>
                Inicia sesión con tu cuenta de personal y segundo factor activo para operar la cola.
              </p>
              <a className="boton" href="/acceso?volver=/cola">
                Iniciar sesión
              </a>
            </section>
          ) : (
            <>
              {mensaje && <StatusMessage kind={mensaje.kind}>{mensaje.text}</StatusMessage>}

              {pedidos.length === 0 ? (
                <section className="pedido-tarjeta">
                  <h2>No hay pedidos pendientes en la cola</h2>
                  <p>Los nuevos pedidos pagados aparecerán aquí automáticamente en segundos.</p>
                </section>
              ) : (
                <ol className="cola-lista">
                  {pedidos.map((pedido) => (
                    <li key={pedido.id} className="cola-tarjeta">
                      <div className="cola-cabecera">
                        <h2>
                          Pedido {pedido.numero}{' '}
                          <span className="sr-only">- estado {pedido.estadoTexto}</span>
                        </h2>
                        <Badge tone={tonoBadgeEstado(pedido.estado)}>{pedido.estadoTexto}</Badge>
                      </div>
                      <p>Recibido en cola: {formatearHoraLocal(pedido.pagadoEn)}</p>
                      <ul>
                        {pedido.lineas.map((linea, idx) => (
                          <li key={`${pedido.id}-${idx}`}>
                            {linea.cantidad} × {linea.nombre}
                          </li>
                        ))}
                      </ul>
                      <div className="cola-acciones">
                        {pedido.estado === 'pagado' && (
                          <Button
                            type="button"
                            onClick={() => void avanzarEstado(pedido, 'en_preparacion')}
                            busy={ocupadoId === pedido.id}
                          >
                            Iniciar preparación{' '}
                            <span className="sr-only">del pedido {pedido.numero}</span>
                          </Button>
                        )}
                        {pedido.estado === 'en_preparacion' && (
                          <Button
                            type="button"
                            onClick={() => void avanzarEstado(pedido, 'listo')}
                            busy={ocupadoId === pedido.id}
                          >
                            Marcar listo <span className="sr-only">el pedido {pedido.numero}</span>
                          </Button>
                        )}
                        {pedido.estado === 'listo' && (
                          <Button
                            type="button"
                            onClick={() => abrirEntrega(pedido)}
                            busy={ocupadoId === pedido.id}
                          >
                            Verificar retiro y entregar{' '}
                            <span className="sr-only">pedido {pedido.numero}</span>
                          </Button>
                        )}
                        {(pedido.estado === 'pagado' || pedido.estado === 'en_preparacion') && (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => abrirCancelar(pedido)}
                            busy={ocupadoId === pedido.id}
                          >
                            Cancelar <span className="sr-only">pedido {pedido.numero}</span>
                          </Button>
                        )}
                      </div>
                    </li>
                  ))}
                </ol>
              )}
            </>
          )}

          <dialog
            ref={dialogoEntregaRef}
            className="pedido-dialogo"
            aria-labelledby={tituloEntregaId}
          >
            <h2 id={tituloEntregaId}>Entregar pedido {pedidoEntrega?.numero ?? ''}</h2>
            <p>Pide al cliente su código de retiro de 6 caracteres antes de entregar.</p>
            {errorDialogo && <StatusMessage kind="error">{errorDialogo}</StatusMessage>}
            <form
              onSubmit={(e) => void confirmarEntrega(e)}
              className="pedido-contenedor"
              style={{ padding: 0 }}
            >
              <Field
                id="codigo-retiro-input"
                name="codigoRetiro"
                label="Código de retiro"
                required
                maxLength={12}
                autoComplete="off"
                value={codigoRetiro}
                onChange={(e) => setCodigoRetiro(e.target.value)}
              />
              <div className="cola-acciones">
                <Button type="button" variant="secondary" onClick={cerrarEntrega}>
                  Cerrar
                </Button>
                <Button type="submit" busy={ocupadoId !== null}>
                  Confirmar entrega
                </Button>
              </div>
            </form>
          </dialog>

          <dialog
            ref={dialogoCancelarRef}
            className="pedido-dialogo"
            aria-labelledby={tituloCancelarId}
          >
            <h2 id={tituloCancelarId}>Cancelar pedido {pedidoCancelar?.numero ?? ''}</h2>
            <p>Indica el motivo de la cancelación (entre 3 y 200 caracteres).</p>
            {errorDialogo && <StatusMessage kind="error">{errorDialogo}</StatusMessage>}
            <form
              onSubmit={(e) => void confirmarCancelacionPersonal(e)}
              className="pedido-contenedor"
              style={{ padding: 0 }}
            >
              <Field
                id="motivo-cancelacion-input"
                name="motivo"
                label="Motivo de cancelación"
                required
                maxLength={200}
                value={motivoCancelacion}
                onChange={(e) => setMotivoCancelacion(e.target.value)}
              />
              <div className="cola-acciones">
                <Button type="button" variant="secondary" onClick={cerrarCancelar}>
                  Volver
                </Button>
                <Button type="submit" busy={ocupadoId !== null}>
                  Confirmar cancelación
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
