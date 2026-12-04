'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { personalRequest, reautenticarRequest } from '@cafeteria/contracts/cuenta';
import type { PersonalItem, SesionResponse } from '@cafeteria/contracts/cuenta';
import {
  AccountShell,
  Badge,
  Button,
  Cargando,
  ConfirmDialog,
  ErrorSummary,
  Field,
  PasswordField,
  StatusMessage,
} from '@cafeteria/ui';
import { camposPorNombre, esperaLegible, llamar, validar } from '../../(cuenta)/cliente-api.ts';
import {
  construirNav,
  guardarRolCacheado,
  useRolCacheado,
  normalizarRol,
} from '../../../components/navegacion.tsx';
import type { RolNavegacion } from '../../../components/navegacion.tsx';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | {
      kind: 'forbidden';
      rol: RolNavegacion;
      needsMfa: boolean;
      mfaConfigured: boolean;
      message: string;
    }
  | { kind: 'error'; rol: RolNavegacion; message: string }
  | { kind: 'ready'; csrf: string; items: PersonalItem[] };

const NAV_ADMIN = construirNav('admin', '/personal');
const NAV_SIN_SESION = construirNav(null, '/personal');

function estadoBadge(estado: PersonalItem['estado']) {
  if (estado === 'activa') return <Badge tone="ok">Activa</Badge>;
  if (estado === 'pendiente') return <Badge tone="warning">Pendiente</Badge>;
  return <Badge tone="error">Desactivada</Badge>;
}

export function PanelPersonal() {
  const rolCacheado = useRolCacheado();
  const [state, setState] = useState<LoadState>({ kind: 'loading' });
  const [status, setStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [busyId, setBusyId] = useState<string | null>(null);

  // Invitación de nuevo personal
  const [inviteOpen, setInviteOpen] = useState(false);
  const [inviteValues, setInviteValues] = useState({ nombre: '', correo: '' });
  const [inviteErrors, setInviteErrors] = useState<Record<string, string>>({});
  const [inviteAttempt, setInviteAttempt] = useState(0);
  const [inviting, setInviting] = useState(false);

  // Diálogo de confirmación de contraseña para restablecer 2FA
  const [resetTarget, setResetTarget] = useState<PersonalItem | null>(null);
  const [adminPassword, setAdminPassword] = useState('');
  const [resetError, setResetError] = useState<string | undefined>();
  const [resetGeneral, setResetGeneral] = useState<string | null>(null);
  const [resetting, setResetting] = useState(false);

  const load = useCallback(async () => {
    const [sesion, list] = await Promise.all([
      llamar<SesionResponse>('sesion', { method: 'GET' }),
      llamar<{ personal: PersonalItem[] }>('personal', { method: 'GET', base: 'admin' }),
    ]);

    if (!sesion.ok) {
      setState(
        sesion.status === 401
          ? { kind: 'unauth' }
          : { kind: 'error', rol: null, message: sesion.error.mensaje },
      );
      return;
    }

    const rol = normalizarRol(sesion.data.rol);
    guardarRolCacheado(rol);

    if (!list.ok) {
      if (list.status === 401) {
        setState({ kind: 'unauth' });
        return;
      }
      if (list.status === 403) {
        setState({
          kind: 'forbidden',
          rol,
          needsMfa: sesion.data.rol === 'admin' && !sesion.data.mfaVerificado,
          mfaConfigured: sesion.data.mfaConfigurado,
          message: list.error.mensaje,
        });
        return;
      }
      setState({ kind: 'error', rol, message: list.error.mensaje });
      return;
    }

    setState({ kind: 'ready', csrf: sesion.data.csrf, items: list.data.personal });
  }, []);

  useEffect(() => {
    void load();
  }, [load]);

  async function refreshList(csrf: string) {
    const list = await llamar<{ personal: PersonalItem[] }>('personal', {
      method: 'GET',
      base: 'admin',
    });
    if (list.ok) {
      setState({ kind: 'ready', csrf, items: list.data.personal });
      return;
    }
    if (list.status === 401) setState({ kind: 'unauth' });
  }

  async function submitInvite(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready') return;
    setInviteAttempt((current) => current + 1);
    setStatus(null);
    const checked = validar(personalRequest, inviteValues);
    if (!checked.ok) return setInviteErrors(checked.campos);
    setInviteErrors({});
    setInviting(true);
    const result = await llamar<{ id: string }>('personal', {
      base: 'admin',
      body: checked.data,
      csrf: state.csrf,
    });
    setInviting(false);
    if (result.ok) {
      setInviteValues({ nombre: '', correo: '' });
      setInviteOpen(false);
      setStatus({
        kind: 'ok',
        text: `Invitación enviada a ${checked.data.correo}. Tiene 72 horas para elegir su contraseña.`,
      });
      await refreshList(state.csrf);
      return;
    }
    if (result.status === 401) return setState({ kind: 'unauth' });
    if (result.status === 403) {
      setStatus({ kind: 'error', text: result.error.mensaje });
      return;
    }
    if (result.error.campos?.length) {
      setInviteErrors(camposPorNombre(result.error.campos));
      return;
    }
    setStatus({ kind: 'error', text: result.error.mensaje });
  }

  async function toggleStatus(item: PersonalItem, action: 'desactivar' | 'reactivar') {
    if (state.kind !== 'ready') return;
    setStatus(null);
    setBusyId(item.id);
    const result = await llamar(`personal/${item.id}/${action}`, {
      base: 'admin',
      csrf: state.csrf,
    });
    setBusyId(null);
    if (result.ok) {
      setStatus({
        kind: 'ok',
        text:
          action === 'desactivar'
            ? `Desactivamos la cuenta de ${item.nombre} y cerramos sus sesiones activas.`
            : `Reactivamos la cuenta de ${item.nombre}.`,
      });
      await refreshList(state.csrf);
      return;
    }
    if (result.status === 401) return setState({ kind: 'unauth' });
    setStatus({ kind: 'error', text: result.error.mensaje });
  }

  function openResetDialog(item: PersonalItem) {
    setResetTarget(item);
    setAdminPassword('');
    setResetError(undefined);
    setResetGeneral(null);
  }

  function closeResetDialog() {
    setResetTarget(null);
    setAdminPassword('');
    setResetError(undefined);
    setResetGeneral(null);
  }

  async function submitResetMfa(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready' || !resetTarget) return;
    setResetGeneral(null);
    const checked = validar(reautenticarRequest, { contrasena: adminPassword });
    if (!checked.ok) {
      setResetError(checked.campos['contrasena']);
      return;
    }
    setResetError(undefined);
    setResetting(true);

    const reauth = await llamar('reautenticar', {
      body: checked.data,
      csrf: state.csrf,
    });
    if (!reauth.ok) {
      setResetting(false);
      if (reauth.status === 401 && reauth.error.codigo === 'no_autenticado') {
        closeResetDialog();
        setState({ kind: 'unauth' });
        return;
      }
      setResetGeneral(
        reauth.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(reauth.retryAfterSeconds)} antes de volver a intentarlo.`
          : reauth.error.mensaje,
      );
      return;
    }

    const reset = await llamar(`personal/${resetTarget.id}/restablecer-mfa`, {
      base: 'admin',
      csrf: state.csrf,
    });
    setResetting(false);
    if (reset.ok) {
      const targetName = resetTarget.nombre;
      closeResetDialog();
      setStatus({
        kind: 'ok',
        text: `Restablecimos el segundo factor de ${targetName}. Deberá configurarlo de nuevo al iniciar sesión.`,
      });
      await refreshList(state.csrf);
      return;
    }
    if (reset.status === 401) {
      closeResetDialog();
      setState({ kind: 'unauth' });
      return;
    }
    setResetGeneral(reset.error.mensaje);
  }

  if (state.kind === 'loading')
    return (
      <AccountShell
        title="Administración de personal"
        size="wide"
        nav={construirNav(rolCacheado ?? 'admin', '/personal')}
      >
        <Cargando>Cargando la lista de personal…</Cargando>
      </AccountShell>
    );

  if (state.kind === 'unauth')
    return (
      <AccountShell title="Tu sesión terminó" nav={NAV_SIN_SESION}>
        <StatusMessage kind="error">
          Inicia sesión con una cuenta de administrador para gestionar el personal.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Ir a iniciar sesión</a>
        </p>
      </AccountShell>
    );

  if (state.kind === 'forbidden')
    return (
      <AccountShell
        title="Acceso no permitido"
        size="medium"
        nav={construirNav(state.rol, '/personal')}
      >
        <StatusMessage kind="error">{state.message}</StatusMessage>
        <p className="cuenta-alternativa">
          {state.needsMfa ? (
            <a className="boton" href={state.mfaConfigured ? '/mfa/verificar' : '/mfa/configurar'}>
              {state.mfaConfigured ? 'Verificar segundo factor' : 'Configurar segundo factor'}
            </a>
          ) : (
            <a href="/cuenta">Volver a mi cuenta</a>
          )}
        </p>
      </AccountShell>
    );

  if (state.kind === 'error')
    return (
      <AccountShell
        title="Administración de personal"
        size="wide"
        nav={construirNav(state.rol, '/personal')}
      >
        <StatusMessage kind="error">{state.message}</StatusMessage>
      </AccountShell>
    );

  const inviteErrorList = [
    ...(inviteErrors['nombre']
      ? [{ fieldId: 'invite-nombre', message: inviteErrors['nombre'] }]
      : []),
    ...(inviteErrors['correo']
      ? [{ fieldId: 'invite-correo', message: inviteErrors['correo'] }]
      : []),
  ];

  return (
    <AccountShell
      title="Administración de personal"
      intro="Invita cuentas de personal, controla su acceso y restablece el segundo factor cuando sea necesario."
      size="wide"
      nav={NAV_ADMIN}
      headerAction={
        <Button
          type="button"
          variant={inviteOpen ? 'secondary' : 'primary'}
          onClick={() => {
            setInviteOpen((current) => !current);
            setInviteErrors({});
          }}
        >
          {inviteOpen ? 'Cerrar formulario' : 'Invitar personal'}
        </Button>
      }
    >
      {status ? <StatusMessage kind={status.kind}>{status.text}</StatusMessage> : null}

      {inviteOpen ? (
        <section
          id="panel-invitar-personal"
          className="panel-bloque"
          aria-labelledby="titulo-invitar-personal"
        >
          <h2 id="titulo-invitar-personal">Invitar a una persona del personal</h2>
          <form onSubmit={(event) => void submitInvite(event)} noValidate>
            <ErrorSummary attempt={inviteAttempt} errors={inviteErrorList} />
            <div className="rejilla-dos">
              <Field
                id="invite-nombre"
                name="nombre"
                label="Nombre"
                autoComplete="name"
                required
                value={inviteValues.nombre}
                onChange={(event) =>
                  setInviteValues((current) => ({ ...current, nombre: event.target.value }))
                }
                error={inviteErrors['nombre']}
              />
              <Field
                id="invite-correo"
                name="correo"
                label="Correo electrónico"
                type="email"
                autoComplete="email"
                inputMode="email"
                autoCorrect="off"
                autoCapitalize="none"
                spellCheck={false}
                required
                value={inviteValues.correo}
                onChange={(event) =>
                  setInviteValues((current) => ({ ...current, correo: event.target.value }))
                }
                error={inviteErrors['correo']}
              />
            </div>
            <div className="acciones">
              <Button type="submit" busy={inviting} busyLabel="Enviando invitación…">
                Enviar invitación
              </Button>
              <Button
                type="button"
                variant="secondary"
                onClick={() => {
                  setInviteOpen(false);
                  setInviteErrors({});
                }}
              >
                Cancelar
              </Button>
            </div>
          </form>
        </section>
      ) : null}

      {state.items.length > 0 ? (
        <section className="resumen-metricas" aria-label="Resumen del personal">
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Total</span>
            <span className="metrica-valor">{state.items.length}</span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Activas</span>
            <span className="metrica-valor">
              {state.items.filter((i) => i.estado === 'activa').length}
            </span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Pendientes</span>
            <span className="metrica-valor">
              {state.items.filter((i) => i.estado === 'pendiente').length}
            </span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Con 2FA</span>
            <span className="metrica-valor">
              {state.items.filter((i) => i.mfaConfigurado).length}
            </span>
          </div>
        </section>
      ) : null}

      {state.items.length === 0 ? (
        <section className="vacio-tarjeta" aria-label="Sin cuentas de personal">
          <h2 style={{ marginTop: 0 }}>Todavía no hay cuentas de personal</h2>
          <p>Invita a una persona para que cree su contraseña y active su segundo factor.</p>
          {!inviteOpen ? (
            <Button type="button" onClick={() => setInviteOpen(true)}>
              Invitar a la primera persona
            </Button>
          ) : null}
        </section>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="tabla-personal-titulo"
          className="tabla-envoltura"
        >
          <table className="tabla-personal">
            <caption id="tabla-personal-titulo">Cuentas de personal ({state.items.length})</caption>
            <thead>
              <tr>
                <th scope="col">Nombre</th>
                <th scope="col">Correo</th>
                <th scope="col">Estado</th>
                <th scope="col">Segundo factor</th>
                <th scope="col">Acciones</th>
              </tr>
            </thead>
            <tbody>
              {state.items.map((item) => {
                const isBusy = busyId === item.id;
                return (
                  <tr key={item.id}>
                    <th scope="row" className="tabla-nombre">
                      {item.nombre || 'Sin nombre'}
                    </th>
                    <td data-etiqueta="Correo" className="tabla-correo">
                      {item.correo}
                    </td>
                    <td data-etiqueta="Estado">{estadoBadge(item.estado)}</td>
                    <td data-etiqueta="Segundo factor">
                      {item.mfaConfigurado ? (
                        <Badge tone="ok">Activo</Badge>
                      ) : (
                        <Badge tone="warning">Sin configurar</Badge>
                      )}
                    </td>
                    <td data-etiqueta="Acciones">
                      <div className="tabla-acciones">
                        {item.estado === 'desactivada' ? (
                          <Button
                            type="button"
                            variant="secondary"
                            busy={isBusy}
                            busyLabel="Reactivando…"
                            onClick={() => void toggleStatus(item, 'reactivar')}
                          >
                            Reactivar
                          </Button>
                        ) : (
                          <Button
                            type="button"
                            variant="danger"
                            busy={isBusy}
                            busyLabel="Desactivando…"
                            onClick={() => void toggleStatus(item, 'desactivar')}
                          >
                            Desactivar
                          </Button>
                        )}
                        {item.mfaConfigurado ? (
                          <Button
                            type="button"
                            variant="secondary"
                            onClick={() => openResetDialog(item)}
                          >
                            Restablecer 2FA
                          </Button>
                        ) : null}
                      </div>
                    </td>
                  </tr>
                );
              })}
            </tbody>
          </table>
        </div>
      )}

      <ConfirmDialog
        open={resetTarget !== null}
        title="Restablecer segundo factor"
        titleId="dialogo-mfa-titulo"
        intro={
          resetTarget
            ? `Al restablecer el segundo factor de ${resetTarget.nombre}, deberá configurarlo de nuevo en su próximo acceso. Confirma tu contraseña de administrador para continuar.`
            : undefined
        }
        onClose={closeResetDialog}
      >
        {resetGeneral ? <StatusMessage kind="error">{resetGeneral}</StatusMessage> : null}
        <form onSubmit={(event) => void submitResetMfa(event)} noValidate>
          <PasswordField
            id="admin-contrasena"
            name="contrasena"
            label="Tu contraseña actual"
            autoComplete="current-password"
            required
            value={adminPassword}
            onChange={(event) => setAdminPassword(event.target.value)}
            error={resetError}
          />
          <div className="dialogo-acciones">
            <Button type="button" variant="secondary" onClick={closeResetDialog}>
              Cancelar
            </Button>
            <Button type="submit" variant="danger" busy={resetting} busyLabel="Restableciendo…">
              Confirmar y restablecer 2FA
            </Button>
          </div>
        </form>
      </ConfirmDialog>
    </AccountShell>
  );
}
