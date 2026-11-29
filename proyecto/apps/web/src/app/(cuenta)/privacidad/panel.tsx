'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { eliminacionRequest } from '@cafeteria/contracts/cuenta';
import type {
  Consentimiento,
  ConsentimientosResponse,
  DatoPersonal,
  DatosResponse,
  EliminacionResponse,
  Exportacion,
  SesionResponse,
} from '@cafeteria/contracts/cuenta';
import {
  AccountShell,
  Badge,
  Button,
  Cargando,
  ErrorSummary,
  Field,
  StatusMessage,
} from '@cafeteria/ui';
import { esperaLegible, llamar, validar } from '../cliente-api.ts';
import {
  ReautenticarDialogo,
  esReautenticacionRequerida,
  esSesionTerminada,
  formatearFecha,
  navCliente,
} from '../reautenticar-dialogo.tsx';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'deleted' }
  | {
      kind: 'ready';
      csrf: string;
      datos: DatoPersonal[];
      consentimientos: Consentimiento[];
    };

const NAV = navCliente('privacidad');

const ETIQUETA_FINALIDAD: Record<string, string> = {
  politica_privacidad: 'Política de privacidad',
  marketing: 'Comunicaciones de marketing',
  personalizacion: 'Personalización de la experiencia',
};

function downloadExportJson(data: Exportacion) {
  const blob = new Blob([JSON.stringify(data, null, 2)], {
    type: 'application/json;charset=utf-8',
  });
  const url = URL.createObjectURL(blob);
  const link = document.createElement('a');
  link.href = url;
  link.download = 'mis-datos-cafeteria.json';
  document.body.appendChild(link);
  link.click();
  link.remove();
  URL.revokeObjectURL(url);
}

export function PanelPrivacidad() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [consentStatus, setConsentStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [busyConsent, setBusyConsent] = useState<string | null>(null);

  const [exportStatus, setExportStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [exporting, setExporting] = useState(false);

  const [confirmacion, setConfirmacion] = useState('');
  const [deleteError, setDeleteError] = useState<string | undefined>();
  const [deleteAttempt, setDeleteAttempt] = useState(0);
  const [deleteStatus, setDeleteStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [deleting, setDeleting] = useState(false);

  const [pendingRetry, setPendingRetry] = useState<(() => Promise<void>) | null>(null);

  const load = useCallback(async () => {
    const [sesion, datos, consentimientos] = await Promise.all([
      llamar<SesionResponse>('sesion', { method: 'GET' }),
      llamar<DatosResponse>('yo/datos', { method: 'GET', base: 'clientes' }),
      llamar<ConsentimientosResponse>('yo/consentimientos', { method: 'GET', base: 'clientes' }),
    ]);

    if (!sesion.ok) {
      setState(
        esSesionTerminada(sesion)
          ? { kind: 'unauth' }
          : { kind: 'error', message: sesion.error.mensaje },
      );
      return;
    }

    const failed = !datos.ok ? datos : !consentimientos.ok ? consentimientos : null;
    if (failed) {
      if (esSesionTerminada(failed)) {
        setState({ kind: 'unauth' });
        return;
      }
      if (failed.status === 403) {
        setState({ kind: 'forbidden', message: failed.error.mensaje });
        return;
      }
      setState({ kind: 'error', message: failed.error.mensaje });
      return;
    }

    if (datos.ok && consentimientos.ok) {
      setState({
        kind: 'ready',
        csrf: sesion.data.csrf,
        datos: datos.data.datos,
        consentimientos: consentimientos.data.consentimientos,
      });
    }
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function toggleConsent(item: Consentimiento) {
    if (state.kind !== 'ready' || !item.opcional) return;
    setConsentStatus(null);
    const nextEstado = item.estado === 'otorgado' ? 'retirado' : 'otorgado';
    setBusyConsent(item.finalidad);
    const result = await llamar<ConsentimientosResponse>(`yo/consentimientos/${item.finalidad}`, {
      base: 'clientes',
      method: 'PUT',
      body: { estado: nextEstado },
      csrf: state.csrf,
    });
    setBusyConsent(null);
    if (result.ok) {
      setState((current) =>
        current.kind === 'ready'
          ? { ...current, consentimientos: result.data.consentimientos }
          : current,
      );
      const label = ETIQUETA_FINALIDAD[item.finalidad] ?? item.finalidad;
      setConsentStatus({
        kind: 'ok',
        text:
          nextEstado === 'otorgado'
            ? `Registramos tu consentimiento para «${label}».`
            : `Retiramos tu consentimiento para «${label}».`,
      });
      return;
    }
    if (esSesionTerminada(result)) return setState({ kind: 'unauth' });
    setConsentStatus({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
          : result.error.mensaje,
    });
  }

  async function executeExport(csrf: string) {
    setExportStatus(null);
    setExporting(true);
    const result = await llamar<Exportacion>('yo/exportacion', {
      base: 'clientes',
      method: 'GET',
    });
    setExporting(false);
    if (result.ok) {
      downloadExportJson(result.data);
      setExportStatus({
        kind: 'ok',
        text: 'Descargamos tu copia de datos personales en formato JSON (cafeteria-export/1).',
      });
      return;
    }
    if (esReautenticacionRequerida(result)) {
      setPendingRetry(() => () => executeExport(csrf));
      return;
    }
    if (esSesionTerminada(result)) return setState({ kind: 'unauth' });
    setExportStatus({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
          : result.error.mensaje,
    });
  }

  async function executeDelete(csrf: string) {
    setDeleteStatus(null);
    setDeleting(true);
    const result = await llamar<EliminacionResponse>('yo', {
      base: 'clientes',
      method: 'DELETE',
      body: { confirmacion: 'ELIMINAR' },
      csrf,
    });
    setDeleting(false);
    if (result.ok) {
      setConfirmacion('');
      if (result.data.estado === 'pendiente_de_pedidos') {
        setDeleteStatus({
          kind: 'ok',
          text: 'Recibimos tu solicitud. Como tienes un pedido en curso, la eliminación de tus datos y la anonimización de tus pedidos se completarán automáticamente al terminar ese pedido.',
        });
        return;
      }
      setState({ kind: 'deleted' });
      return;
    }
    if (esReautenticacionRequerida(result)) {
      setPendingRetry(() => () => executeDelete(csrf));
      return;
    }
    if (esSesionTerminada(result)) return setState({ kind: 'unauth' });
    setDeleteStatus({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
          : result.error.mensaje,
    });
  }

  async function submitDelete(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready') return;
    setDeleteAttempt((c) => c + 1);
    setDeleteStatus(null);
    const checked = validar(eliminacionRequest, { confirmacion: confirmacion.trim() });
    if (!checked.ok) {
      setDeleteError(checked.campos['confirmacion']);
      return;
    }
    setDeleteError(undefined);
    await executeDelete(state.csrf);
  }

  if (state.kind === 'loading')
    return (
      <AccountShell title="Privacidad y mis datos" size="wide" nav={NAV}>
        <Cargando>Cargando tu información de privacidad…</Cargando>
      </AccountShell>
    );

  if (state.kind === 'unauth')
    return (
      <AccountShell title="Tu sesión terminó">
        <StatusMessage kind="error">
          Inicia sesión para consultar y ejercer tus derechos sobre tus datos personales.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Iniciar sesión</a>
        </p>
      </AccountShell>
    );

  if (state.kind === 'forbidden')
    return (
      <AccountShell
        title="Acceso no permitido"
        size="medium"
        nav={[{ href: '/cuenta', label: 'Mi cuenta' }]}
      >
        <StatusMessage kind="error">{state.message}</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/cuenta">Volver a mi cuenta</a>
        </p>
      </AccountShell>
    );

  if (state.kind === 'error')
    return (
      <AccountShell title="Privacidad y mis datos" size="wide" nav={NAV}>
        <StatusMessage kind="error">{state.message}</StatusMessage>
      </AccountShell>
    );

  if (state.kind === 'deleted')
    return (
      <AccountShell title="Tu cuenta fue eliminada" size="medium">
        <StatusMessage kind="ok">
          Eliminamos tus datos personales, cerramos tus sesiones y anonimizamos tus pedidos para
          conservar la contabilidad. Esta acción es definitiva.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/">Volver al inicio</a>
        </p>
      </AccountShell>
    );

  return (
    <AccountShell
      title="Privacidad y mis datos"
      intro="Consulta qué datos personales guardamos, gestiona tus consentimientos, descarga una copia o elimina tu cuenta."
      size="wide"
      nav={NAV}
    >
      <section className="panel-bloque" aria-labelledby="privacidad-datos-titulo">
        <h2 id="privacidad-datos-titulo">Qué datos personales guardamos</h2>
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="privacidad-datos-tabla"
          className="tabla-envoltura"
        >
          <table className="tabla-personal">
            <caption id="privacidad-datos-tabla" className="solo-lectores">
              Inventario de datos personales guardados
            </caption>
            <thead>
              <tr>
                <th scope="col">Dato</th>
                <th scope="col">Finalidad</th>
                <th scope="col">Base legal</th>
                <th scope="col">Retención</th>
              </tr>
            </thead>
            <tbody>
              {state.datos.map((item) => (
                <tr key={item.dato}>
                  <th scope="row">{item.dato}</th>
                  <td data-etiqueta="Finalidad">{item.finalidad}</td>
                  <td data-etiqueta="Base legal">{item.base}</td>
                  <td data-etiqueta="Retención">{item.retencion}</td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      </section>

      <section className="panel-bloque" aria-labelledby="privacidad-consentimientos-titulo">
        <h2 id="privacidad-consentimientos-titulo">Consentimientos</h2>
        {consentStatus ? (
          <StatusMessage kind={consentStatus.kind}>{consentStatus.text}</StatusMessage>
        ) : null}
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="privacidad-consentimientos-tabla"
          className="tabla-envoltura"
        >
          <table className="tabla-personal">
            <caption id="privacidad-consentimientos-tabla" className="solo-lectores">
              Estado de tus consentimientos
            </caption>
            <thead>
              <tr>
                <th scope="col">Finalidad</th>
                <th scope="col">Estado</th>
                <th scope="col">Último cambio</th>
                <th scope="col">Acción</th>
              </tr>
            </thead>
            <tbody>
              {state.consentimientos.map((item) => {
                const label = ETIQUETA_FINALIDAD[item.finalidad] ?? item.finalidad;
                const isBusy = busyConsent === item.finalidad;
                return (
                  <tr key={item.finalidad}>
                    <th scope="row">{label}</th>
                    <td data-etiqueta="Estado">
                      {item.estado === 'otorgado' ? (
                        <Badge tone="ok">Otorgado</Badge>
                      ) : (
                        <Badge tone="neutral">Retirado</Badge>
                      )}
                    </td>
                    <td data-etiqueta="Último cambio">
                      {item.cambiadoEn ? formatearFecha(item.cambiadoEn) : 'Sin registrar'}
                    </td>
                    <td data-etiqueta="Acción">
                      {item.opcional ? (
                        <Button
                          type="button"
                          variant="secondary"
                          busy={isBusy}
                          busyLabel="Guardando…"
                          onClick={() => void toggleConsent(item)}
                        >
                          {item.estado === 'otorgado'
                            ? `Retirar ${label.toLowerCase()}`
                            : `Otorgar ${label.toLowerCase()}`}
                        </Button>
                      ) : (
                        <span className="campo-ayuda">Necesario para la cuenta</span>
                      )}
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      </section>

      <div className="rejilla-dos">
        <section className="panel-bloque" aria-labelledby="privacidad-exportar-titulo">
          <h2 id="privacidad-exportar-titulo">Descargar una copia de mis datos</h2>
          <p style={{ marginTop: 0 }}>
            Obtendrás un archivo JSON legible por máquina con tu perfil, consentimientos,
            solicitudes, pedidos y eventos de seguridad de tu cuenta.
          </p>
          {exportStatus ? (
            <StatusMessage kind={exportStatus.kind}>{exportStatus.text}</StatusMessage>
          ) : null}
          <Button
            type="button"
            variant="secondary"
            busy={exporting}
            busyLabel="Preparando descarga…"
            onClick={() => void executeExport(state.csrf)}
          >
            Descargar mis datos (.json)
          </Button>
        </section>

        <section className="panel-bloque" aria-labelledby="privacidad-eliminar-titulo">
          <h2 id="privacidad-eliminar-titulo">Eliminar mi cuenta</h2>
          <StatusMessage kind="warning">
            Esta acción no se puede deshacer. Eliminaremos tus datos personales, cerraremos tus
            sesiones y anonimizaremos tus pedidos para conservar la contabilidad.
          </StatusMessage>
          {deleteStatus ? (
            <StatusMessage kind={deleteStatus.kind}>{deleteStatus.text}</StatusMessage>
          ) : null}
          <form
            onSubmit={(event) => void submitDelete(event)}
            noValidate
            aria-labelledby="privacidad-eliminar-titulo"
          >
            <ErrorSummary
              attempt={deleteAttempt}
              errors={deleteError ? [{ fieldId: 'confirmacion', message: deleteError }] : []}
            />
            <Field
              id="confirmacion"
              name="confirmacion"
              label="Escribe ELIMINAR para confirmar"
              autoComplete="off"
              autoCorrect="off"
              autoCapitalize="characters"
              spellCheck={false}
              required
              value={confirmacion}
              onChange={(event) => setConfirmacion(event.target.value)}
              error={deleteError}
            />
            <Button type="submit" variant="danger" busy={deleting} busyLabel="Eliminando cuenta…">
              Eliminar mi cuenta definitivamente
            </Button>
          </form>
        </section>
      </div>

      <ReautenticarDialogo
        open={pendingRetry !== null}
        csrf={state.csrf}
        onClose={() => setPendingRetry(null)}
        onSuccess={async () => {
          const retry = pendingRetry;
          setPendingRetry(null);
          if (retry) await retry();
        }}
        onSessionExpired={() => setState({ kind: 'unauth' })}
      />
    </AccountShell>
  );
}
