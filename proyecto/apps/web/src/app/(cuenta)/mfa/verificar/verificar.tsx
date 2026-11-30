'use client';

import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { mfaVerificarRequest } from '@cafeteria/contracts/cuenta';
import type { SesionResponse } from '@cafeteria/contracts/cuenta';
import { AccountShell, Button, ErrorSummary, Field, StatusMessage } from '@cafeteria/ui';
import { camposPorNombre, esperaLegible, llamar, validar } from '../../cliente-api.ts';
import { SPLIT_SEGURIDAD } from '../../paneles-visuales.ts';

type Mode = 'totp' | 'recuperacion';
type SessionState =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; csrf: string };

export function VerificarMfa() {
  const [session, setSession] = useState<SessionState>({ kind: 'loading' });
  const [mode, setMode] = useState<Mode>('totp');
  const [codigo, setCodigo] = useState('');
  const [codigoRecuperacion, setCodigoRecuperacion] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [loggingOut, setLoggingOut] = useState(false);
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    void (async () => {
      const result = await llamar<SesionResponse>('sesion', { method: 'GET' });
      if (!active) return;
      if (result.ok) {
        setSession({ kind: 'ready', csrf: result.data.csrf });
        return;
      }
      setSession(
        result.status === 401
          ? { kind: 'unauth' }
          : { kind: 'error', message: result.error.mensaje },
      );
    })();
    return () => {
      active = false;
    };
  }, []);

  function switchMode(next: Mode) {
    setMode(next);
    setError(undefined);
    setGeneral(null);
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    if (session.kind !== 'ready') return;
    setAttempt((current) => current + 1);
    setGeneral(null);
    const payload =
      mode === 'totp'
        ? { codigo: codigo.replace(/\s+/g, '') }
        : { codigoRecuperacion: codigoRecuperacion.trim() };
    const checked = validar(mfaVerificarRequest, payload);
    if (!checked.ok) {
      const fieldKey = mode === 'totp' ? 'codigo' : 'codigoRecuperacion';
      const fallback =
        mode === 'totp'
          ? 'Escribe los 6 dígitos del código.'
          : 'Escribe el código de recuperación completo, con el formato xxxxx-xxxxx.';
      setError(checked.campos[fieldKey] ?? fallback);
      return;
    }
    setError(undefined);
    setBusy(true);
    const result = await llamar('mfa/verificar', {
      body: checked.data,
      csrf: session.csrf,
    });
    setBusy(false);
    if (result.ok) {
      window.location.assign('/cuenta');
      return;
    }
    if (result.status === 401 && result.error.codigo === 'no_autenticado') {
      setSession({ kind: 'unauth' });
      return;
    }
    if (result.error.campos?.length) {
      const byField = camposPorNombre(result.error.campos);
      const fieldKey = mode === 'totp' ? 'codigo' : 'codigoRecuperacion';
      if (byField[fieldKey]) return setError(byField[fieldKey]);
    }
    setGeneral(
      result.status === 429
        ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
        : result.error.mensaje,
    );
  }

  async function logout() {
    if (session.kind !== 'ready') return;
    setLoggingOut(true);
    await llamar('cierre', { csrf: session.csrf });
    window.location.assign('/acceso');
  }

  if (session.kind === 'loading')
    return (
      <AccountShell title="Verificar segundo factor">
        <output>Comprobando tu sesión…</output>
      </AccountShell>
    );

  if (session.kind === 'unauth')
    return (
      <AccountShell title="Tu sesión terminó">
        <StatusMessage kind="error">
          Inicia sesión de nuevo para verificar tu segundo factor.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Iniciar sesión</a>
        </p>
      </AccountShell>
    );

  if (session.kind === 'error')
    return (
      <AccountShell title="Verificar segundo factor">
        <StatusMessage kind="error">{session.message}</StatusMessage>
      </AccountShell>
    );

  const fieldId = mode === 'totp' ? 'codigo' : 'codigoRecuperacion';

  return (
    <AccountShell
      title="Verificar segundo factor"
      intro={
        mode === 'totp'
          ? 'Escribe el código temporal de 6 dígitos que muestra tu aplicación de autenticación.'
          : 'Escribe uno de los códigos de recuperación que guardaste al activar tu segundo factor.'
      }
      split={SPLIT_SEGURIDAD}
    >
      {general ? <StatusMessage kind="error">{general}</StatusMessage> : null}
      <form onSubmit={(event) => void submit(event)} noValidate>
        <ErrorSummary attempt={attempt} errors={error ? [{ fieldId, message: error }] : []} />
        {mode === 'totp' ? (
          <Field
            id="codigo"
            name="codigo"
            label="Código de 6 dígitos"
            inputMode="numeric"
            autoComplete="one-time-code"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            mono
            maxLength={6}
            required
            value={codigo}
            onChange={(event) => setCodigo(event.target.value)}
            error={error}
          />
        ) : (
          <Field
            id="codigoRecuperacion"
            name="codigoRecuperacion"
            label="Código de recuperación"
            autoComplete="off"
            autoCorrect="off"
            autoCapitalize="none"
            spellCheck={false}
            mono
            maxLength={15}
            hint="Formato xxxxx-xxxxx. Cada código sirve una sola vez."
            required
            value={codigoRecuperacion}
            onChange={(event) => setCodigoRecuperacion(event.target.value)}
            error={error}
          />
        )}
        <Button type="submit" busy={busy} busyLabel="Verificando…" block>
          Verificar y entrar
        </Button>
      </form>

      <div className="cuenta-alternativa acciones">
        {mode === 'totp' ? (
          <Button type="button" variant="secondary" onClick={() => switchMode('recuperacion')}>
            Usar un código de recuperación
          </Button>
        ) : (
          <Button type="button" variant="secondary" onClick={() => switchMode('totp')}>
            Usar código de la aplicación
          </Button>
        )}
        <Button type="button" variant="secondary" busy={loggingOut} onClick={() => void logout()}>
          Cerrar sesión
        </Button>
      </div>
    </AccountShell>
  );
}
