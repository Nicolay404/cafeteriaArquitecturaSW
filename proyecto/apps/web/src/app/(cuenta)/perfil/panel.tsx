'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import {
  cambioContrasenaRequest,
  cambioCorreoRequest,
  perfilPatch,
} from '@cafeteria/contracts/cuenta';
import type { PerfilResponse, SesionResponse } from '@cafeteria/contracts/cuenta';
import {
  AccountShell,
  Button,
  Cargando,
  ErrorSummary,
  Field,
  PasswordField,
  StatusMessage,
} from '@cafeteria/ui';
import { camposPorNombre, esperaLegible, llamar, validar } from '../cliente-api.ts';
import {
  ReautenticarDialogo,
  esReautenticacionRequerida,
  esSesionTerminada,
  navCliente,
} from '../reautenticar-dialogo.tsx';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; csrf: string; perfil: PerfilResponse };

const NAV = navCliente('perfil');

export function PanelPerfil() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  // Datos básicos
  const [nombre, setNombre] = useState('');
  const [telefono, setTelefono] = useState('');
  const [datosErrors, setDatosErrors] = useState<Record<string, string>>({});
  const [datosAttempt, setDatosAttempt] = useState(0);
  const [datosStatus, setDatosStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [savingDatos, setSavingDatos] = useState(false);

  // Cambio de correo
  const [correoNuevo, setCorreoNuevo] = useState('');
  const [correoErrors, setCorreoErrors] = useState<Record<string, string>>({});
  const [correoAttempt, setCorreoAttempt] = useState(0);
  const [correoStatus, setCorreoStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [savingCorreo, setSavingCorreo] = useState(false);

  // Cambio de contraseña
  const [actual, setActual] = useState('');
  const [nueva, setNueva] = useState('');
  const [claveErrors, setClaveErrors] = useState<Record<string, string>>({});
  const [claveAttempt, setClaveAttempt] = useState(0);
  const [claveStatus, setClaveStatus] = useState<{ kind: 'ok' | 'error'; text: string } | null>(
    null,
  );
  const [savingClave, setSavingClave] = useState(false);

  // Reautenticación pendiente
  const [pendingRetry, setPendingRetry] = useState<(() => Promise<void>) | null>(null);

  // Una carga descartada (el efecto se repite en desarrollo) no puede pisar lo que ya se escribió.
  const load = useCallback(async (vigente: () => boolean) => {
    const [sesion, perfil] = await Promise.all([
      llamar<SesionResponse>('sesion', { method: 'GET' }),
      llamar<PerfilResponse>('yo', { method: 'GET', base: 'clientes' }),
    ]);
    if (!vigente()) return;

    if (!sesion.ok) {
      setState(
        esSesionTerminada(sesion)
          ? { kind: 'unauth' }
          : { kind: 'error', message: sesion.error.mensaje },
      );
      return;
    }

    if (!perfil.ok) {
      if (esSesionTerminada(perfil)) {
        setState({ kind: 'unauth' });
        return;
      }
      if (perfil.status === 403) {
        setState({ kind: 'forbidden', message: perfil.error.mensaje });
        return;
      }
      setState({ kind: 'error', message: perfil.error.mensaje });
      return;
    }

    setNombre(perfil.data.nombre);
    setTelefono(perfil.data.telefono ?? '');
    setState({ kind: 'ready', csrf: sesion.data.csrf, perfil: perfil.data });
  }, []);

  useEffect(() => {
    let active = true;
    void load(() => active);
    return () => {
      active = false;
    };
  }, [load]);

  async function submitDatos(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready') return;
    setDatosAttempt((c) => c + 1);
    setDatosStatus(null);
    const trimmedPhone = telefono.trim();
    const checked = validar(perfilPatch, {
      nombre,
      telefono: trimmedPhone === '' ? null : trimmedPhone,
    });
    if (!checked.ok) return setDatosErrors(checked.campos);
    setDatosErrors({});
    setSavingDatos(true);
    const result = await llamar<PerfilResponse>('yo', {
      base: 'clientes',
      method: 'PATCH',
      body: checked.data,
      csrf: state.csrf,
    });
    setSavingDatos(false);
    if (result.ok) {
      setNombre(result.data.nombre);
      setTelefono(result.data.telefono ?? '');
      setState({ kind: 'ready', csrf: state.csrf, perfil: result.data });
      setDatosStatus({ kind: 'ok', text: 'Guardamos los cambios de tu perfil.' });
      return;
    }
    if (esSesionTerminada(result)) return setState({ kind: 'unauth' });
    if (result.error.campos?.length) return setDatosErrors(camposPorNombre(result.error.campos));
    setDatosStatus({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
          : result.error.mensaje,
    });
  }

  async function executeChangeEmail(csrf: string, nextEmail: string) {
    setSavingCorreo(true);
    const result = await llamar('yo/correo', {
      base: 'clientes',
      method: 'POST',
      body: { correoNuevo: nextEmail },
      csrf,
    });
    setSavingCorreo(false);
    if (result.ok) {
      setCorreoNuevo('');
      setState((current) =>
        current.kind === 'ready'
          ? { ...current, perfil: { ...current.perfil, correoPendiente: nextEmail } }
          : current,
      );
      setCorreoStatus({
        kind: 'ok',
        text: `Enviamos un enlace de confirmación a ${nextEmail} y avisamos a tu correo anterior.`,
      });
      return;
    }
    if (esReautenticacionRequerida(result)) {
      setPendingRetry(() => () => executeChangeEmail(csrf, nextEmail));
      return;
    }
    if (esSesionTerminada(result)) return setState({ kind: 'unauth' });
    if (result.error.campos?.length) return setCorreoErrors(camposPorNombre(result.error.campos));
    setCorreoStatus({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
          : result.error.mensaje,
    });
  }

  async function submitCorreo(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready') return;
    setCorreoAttempt((c) => c + 1);
    setCorreoStatus(null);
    const checked = validar(cambioCorreoRequest, { correoNuevo });
    if (!checked.ok) return setCorreoErrors(checked.campos);
    setCorreoErrors({});
    await executeChangeEmail(state.csrf, checked.data.correoNuevo);
  }

  async function executeChangePassword(csrf: string, payload: { actual: string; nueva: string }) {
    setSavingClave(true);
    const result = await llamar('yo/contrasena', {
      base: 'clientes',
      method: 'POST',
      body: payload,
      csrf,
    });
    setSavingClave(false);
    if (result.ok) {
      setActual('');
      setNueva('');
      setClaveStatus({
        kind: 'ok',
        text: 'Tu contraseña cambió correctamente. Cerramos tus demás sesiones por seguridad.',
      });
      return;
    }
    if (esReautenticacionRequerida(result)) {
      setPendingRetry(() => () => executeChangePassword(csrf, payload));
      return;
    }
    if (esSesionTerminada(result)) return setState({ kind: 'unauth' });
    if (result.error.campos?.length) return setClaveErrors(camposPorNombre(result.error.campos));
    setClaveStatus({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
          : result.error.mensaje,
    });
  }

  async function submitClave(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready') return;
    setClaveAttempt((c) => c + 1);
    setClaveStatus(null);
    const checked = validar(cambioContrasenaRequest, { actual, nueva });
    if (!checked.ok) return setClaveErrors(checked.campos);
    setClaveErrors({});
    await executeChangePassword(state.csrf, checked.data);
  }

  if (state.kind === 'loading')
    return (
      <AccountShell title="Mi perfil" size="wide" nav={NAV}>
        <Cargando>Cargando tu perfil…</Cargando>
      </AccountShell>
    );

  if (state.kind === 'unauth')
    return (
      <AccountShell title="Tu sesión terminó">
        <StatusMessage kind="error">Inicia sesión para ver y editar tu perfil.</StatusMessage>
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
      <AccountShell title="Mi perfil" size="medium" nav={NAV}>
        <StatusMessage kind="error">{state.message}</StatusMessage>
      </AccountShell>
    );

  const datosErrorList = [
    ...(datosErrors['nombre'] ? [{ fieldId: 'nombre', message: datosErrors['nombre'] }] : []),
    ...(datosErrors['telefono'] ? [{ fieldId: 'telefono', message: datosErrors['telefono'] }] : []),
  ];

  const claveErrorList = [
    ...(claveErrors['actual'] ? [{ fieldId: 'actual', message: claveErrors['actual'] }] : []),
    ...(claveErrors['nueva'] ? [{ fieldId: 'nueva', message: claveErrors['nueva'] }] : []),
  ];

  return (
    <AccountShell
      title="Mi perfil"
      intro="Consulta y actualiza tus datos personales, tu correo electrónico y tu contraseña."
      size="wide"
      nav={NAV}
    >
      {state.perfil.correoPendiente ? (
        <StatusMessage kind="warning">
          Tienes un cambio de correo pendiente de confirmar a{' '}
          <strong>{state.perfil.correoPendiente}</strong>. Abre el enlace que te enviamos a esa
          dirección para completarlo.
        </StatusMessage>
      ) : null}

      <section className="panel-bloque" aria-labelledby="perfil-datos-titulo">
        <h2 id="perfil-datos-titulo">Datos personales</h2>
        <p className="campo-ayuda" style={{ marginTop: 0, marginBottom: '1rem' }}>
          Correo actual: <strong>{state.perfil.correo}</strong>
        </p>
        {datosStatus ? (
          <StatusMessage kind={datosStatus.kind}>{datosStatus.text}</StatusMessage>
        ) : null}
        <form
          onSubmit={(event) => void submitDatos(event)}
          noValidate
          aria-labelledby="perfil-datos-titulo"
        >
          <ErrorSummary attempt={datosAttempt} errors={datosErrorList} />
          <Field
            id="nombre"
            name="nombre"
            label="Nombre"
            autoComplete="name"
            required
            value={nombre}
            onChange={(event) => setNombre(event.target.value)}
            error={datosErrors['nombre']}
          />
          <Field
            id="telefono"
            name="telefono"
            label="Teléfono"
            type="tel"
            inputMode="tel"
            autoComplete="tel"
            hint="Opcional. Usa el prefijo del país, por ejemplo +593991234567. Déjalo vacío para quitarlo."
            value={telefono}
            onChange={(event) => setTelefono(event.target.value)}
            error={datosErrors['telefono']}
          />
          <Button type="submit" busy={savingDatos} busyLabel="Guardando…">
            Guardar datos
          </Button>
        </form>
      </section>

      <div className="rejilla-dos">
        <section className="panel-bloque" aria-labelledby="perfil-correo-titulo">
          <h2 id="perfil-correo-titulo">Cambiar correo electrónico</h2>
          <p className="campo-ayuda" style={{ marginTop: 0, marginBottom: '1rem' }}>
            Te enviaremos un enlace al correo nuevo para confirmarlo y avisaremos al correo
            anterior.
          </p>
          {correoStatus ? (
            <StatusMessage kind={correoStatus.kind}>{correoStatus.text}</StatusMessage>
          ) : null}
          <form
            onSubmit={(event) => void submitCorreo(event)}
            noValidate
            aria-labelledby="perfil-correo-titulo"
          >
            <ErrorSummary
              attempt={correoAttempt}
              errors={
                correoErrors['correoNuevo']
                  ? [{ fieldId: 'correoNuevo', message: correoErrors['correoNuevo'] }]
                  : []
              }
            />
            <Field
              id="correoNuevo"
              name="correoNuevo"
              label="Correo electrónico nuevo"
              type="email"
              inputMode="email"
              autoComplete="email"
              autoCorrect="off"
              autoCapitalize="none"
              spellCheck={false}
              required
              value={correoNuevo}
              onChange={(event) => setCorreoNuevo(event.target.value)}
              error={correoErrors['correoNuevo']}
            />
            <Button
              type="submit"
              variant="secondary"
              busy={savingCorreo}
              busyLabel="Enviando enlace…"
            >
              Solicitar cambio de correo
            </Button>
          </form>
        </section>

        <section className="panel-bloque" aria-labelledby="perfil-clave-titulo">
          <h2 id="perfil-clave-titulo">Cambiar contraseña</h2>
          <p className="campo-ayuda" style={{ marginTop: 0, marginBottom: '1rem' }}>
            Al cambiarla cerraremos tus otras sesiones abiertas.
          </p>
          {claveStatus ? (
            <StatusMessage kind={claveStatus.kind}>{claveStatus.text}</StatusMessage>
          ) : null}
          <form
            onSubmit={(event) => void submitClave(event)}
            noValidate
            aria-labelledby="perfil-clave-titulo"
          >
            <ErrorSummary attempt={claveAttempt} errors={claveErrorList} />
            <PasswordField
              id="actual"
              name="actual"
              label="Contraseña actual"
              autoComplete="current-password"
              required
              value={actual}
              onChange={(event) => setActual(event.target.value)}
              error={claveErrors['actual']}
            />
            <PasswordField
              id="nueva"
              name="nueva"
              label="Contraseña nueva"
              autoComplete="new-password"
              hint="Mínimo 12 caracteres. Una frase larga que solo tú conozcas funciona mejor que símbolos."
              required
              value={nueva}
              onChange={(event) => setNueva(event.target.value)}
              error={claveErrors['nueva']}
            />
            <Button type="submit" variant="secondary" busy={savingClave} busyLabel="Cambiando…">
              Cambiar contraseña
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
