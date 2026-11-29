'use client';

import { useEffect, useState } from 'react';
import { tokenRequest } from '@cafeteria/contracts/cuenta';
import type { SesionResponse } from '@cafeteria/contracts/cuenta';
import { AccountShell, Button, StatusMessage } from '@cafeteria/ui';
import { esperaLegible, llamar, validar } from '../../cliente-api.ts';
import {
  ReautenticarDialogo,
  esReautenticacionRequerida,
  esSesionTerminada,
  navCliente,
} from '../../reautenticar-dialogo.tsx';

type Stage =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'expired'; message: string }
  | { kind: 'ready'; csrf: string }
  | { kind: 'done' }
  | { kind: 'error'; message: string };

const NAV = navCliente('perfil');

export function ConfirmarCorreoNuevo({ token }: Readonly<{ token: string }>) {
  const [stage, setStage] = useState<Stage>(() => {
    const checked = validar(tokenRequest, { token });
    if (!checked.ok) {
      return {
        kind: 'expired',
        message:
          'El enlace ya se usó, caducó o no es válido. Solicita el cambio de nuevo desde tu perfil.',
      };
    }
    return { kind: 'loading' };
  });
  const [busy, setBusy] = useState(false);
  const [general, setGeneral] = useState<string | null>(null);
  const [needsReauth, setNeedsReauth] = useState(false);

  useEffect(() => {
    if (stage.kind !== 'loading') return;
    let active = true;
    void (async () => {
      const sesion = await llamar<SesionResponse>('sesion', { method: 'GET' });
      if (!active) return;
      if (!sesion.ok) {
        setStage(
          esSesionTerminada(sesion)
            ? { kind: 'unauth' }
            : { kind: 'error', message: sesion.error.mensaje },
        );
        return;
      }
      setStage({ kind: 'ready', csrf: sesion.data.csrf });
    })();
    return () => {
      active = false;
    };
  }, [stage.kind]);

  async function confirm(csrf: string) {
    setGeneral(null);
    setBusy(true);
    const result = await llamar('yo/correo/confirmar', {
      base: 'clientes',
      method: 'POST',
      body: { token },
      csrf,
    });
    setBusy(false);
    if (result.ok) {
      setStage({ kind: 'done' });
      return;
    }
    if (esReautenticacionRequerida(result)) {
      setNeedsReauth(true);
      return;
    }
    if (esSesionTerminada(result)) {
      setStage({ kind: 'unauth' });
      return;
    }
    if (result.status === 410) {
      setStage({ kind: 'expired', message: result.error.mensaje });
      return;
    }
    if (result.status === 403) {
      setStage({ kind: 'forbidden', message: result.error.mensaje });
      return;
    }
    setGeneral(
      result.status === 429
        ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
        : result.error.mensaje,
    );
  }

  if (stage.kind === 'loading')
    return (
      <AccountShell title="Confirmar correo nuevo" nav={NAV}>
        <output>Comprobando tu sesión…</output>
      </AccountShell>
    );

  if (stage.kind === 'unauth')
    return (
      <AccountShell title="Tu sesión terminó">
        <StatusMessage kind="error">
          Inicia sesión con tu cuenta para confirmar el cambio de correo.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Iniciar sesión</a>
        </p>
      </AccountShell>
    );

  if (stage.kind === 'forbidden')
    return (
      <AccountShell title="Acceso no permitido" nav={[{ href: '/cuenta', label: 'Mi cuenta' }]}>
        <StatusMessage kind="error">{stage.message}</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/cuenta">Volver a mi cuenta</a>
        </p>
      </AccountShell>
    );

  if (stage.kind === 'expired')
    return (
      <AccountShell title="Este enlace no sirve" nav={NAV}>
        <StatusMessage kind="error">{stage.message}</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/perfil">Volver a mi perfil</a>
        </p>
      </AccountShell>
    );

  if (stage.kind === 'error')
    return (
      <AccountShell title="Confirmar correo nuevo" nav={NAV}>
        <StatusMessage kind="error">{stage.message}</StatusMessage>
      </AccountShell>
    );

  if (stage.kind === 'done')
    return (
      <AccountShell title="Correo actualizado" nav={NAV}>
        <StatusMessage kind="ok">
          Tu correo electrónico nuevo quedó confirmado. Úsalo en tu próximo inicio de sesión.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a className="boton" href="/perfil">
            Volver a mi perfil
          </a>
        </p>
      </AccountShell>
    );

  return (
    <AccountShell
      title="Confirmar correo nuevo"
      intro="Pulsa el botón para completar el cambio de correo electrónico de tu cuenta."
      nav={NAV}
    >
      {general ? <StatusMessage kind="error">{general}</StatusMessage> : null}
      <Button
        type="button"
        busy={busy}
        busyLabel="Confirmando…"
        block
        onClick={() => void confirm(stage.csrf)}
      >
        Confirmar correo nuevo
      </Button>
      <p className="cuenta-alternativa">
        <a href="/perfil">Cancelar y volver a mi perfil</a>
      </p>

      <ReautenticarDialogo
        open={needsReauth}
        csrf={stage.csrf}
        onClose={() => setNeedsReauth(false)}
        onSuccess={() => confirm(stage.csrf)}
        onSessionExpired={() => setStage({ kind: 'unauth' })}
      />
    </AccountShell>
  );
}
