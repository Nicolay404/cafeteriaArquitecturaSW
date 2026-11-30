'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { reautenticarRequest } from '@cafeteria/contracts/cuenta';
import { Button, ConfirmDialog, PasswordField, StatusMessage } from '@cafeteria/ui';
import type { NavItem } from '@cafeteria/ui';
import { esperaLegible, llamar, validar } from './cliente-api.ts';
import type { ApiResult } from './cliente-api.ts';

export function navCliente(current: 'cuenta' | 'perfil' | 'pedidos' | 'privacidad'): NavItem[] {
  return [
    { href: '/menu', label: 'Menú' },
    { href: '/cuenta', label: 'Mi cuenta', current: current === 'cuenta' },
    { href: '/perfil', label: 'Perfil', current: current === 'perfil' },
    { href: '/pedidos', label: 'Pedidos', current: current === 'pedidos' },
    { href: '/privacidad', label: 'Privacidad', current: current === 'privacidad' },
  ];
}

/** Solo 401 `no_autenticado` indica sesión terminada; `contrasena_incorrecta` no cierra sesión. */
export function esSesionTerminada(result: Extract<ApiResult<unknown>, { ok: false }>): boolean {
  return result.status === 401 && result.error.codigo !== 'contrasena_incorrecta';
}

export function esReautenticacionRequerida(
  result: Extract<ApiResult<unknown>, { ok: false }>,
): boolean {
  return result.status === 403 && result.error.codigo === 'reautenticacion_requerida';
}

export function formatearFecha(iso: string): string {
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return iso;
  return new Intl.DateTimeFormat('es-EC', {
    dateStyle: 'medium',
    timeStyle: 'short',
  }).format(date);
}

/**
 * Diálogo nativo para confirmar la contraseña ante `403 reautenticacion_requerida`.
 * Al confirmar llama a `POST /api/auth/reautenticar` y ejecuta `onSuccess` para repetir la acción.
 */
export function ReautenticarDialogo({
  open,
  csrf,
  intro = 'Por seguridad, confirma tu contraseña actual para continuar con esta acción.',
  onClose,
  onSuccess,
  onSessionExpired,
}: Readonly<{
  open: boolean;
  csrf: string;
  intro?: string;
  onClose: () => void;
  onSuccess: () => void | Promise<void>;
  onSessionExpired: () => void;
}>) {
  const [contrasena, setContrasena] = useState('');
  const [error, setError] = useState<string | undefined>();
  const [general, setGeneral] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);

  function close() {
    setContrasena('');
    setError(undefined);
    setGeneral(null);
    onClose();
  }

  async function submit(event: FormEvent) {
    event.preventDefault();
    setGeneral(null);
    const checked = validar(reautenticarRequest, { contrasena });
    if (!checked.ok) {
      setError(checked.campos['contrasena']);
      return;
    }
    setError(undefined);
    setBusy(true);
    const result = await llamar('reautenticar', { body: checked.data, csrf });
    setBusy(false);
    if (result.ok) {
      setContrasena('');
      setError(undefined);
      setGeneral(null);
      onClose();
      await onSuccess();
      return;
    }
    if (esSesionTerminada(result)) {
      close();
      onSessionExpired();
      return;
    }
    setGeneral(
      result.status === 429
        ? `Demasiados intentos. Espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo.`
        : result.error.mensaje,
    );
  }

  return (
    <ConfirmDialog
      open={open}
      title="Confirma tu contraseña"
      titleId="dialogo-reautenticar-titulo"
      intro={intro}
      onClose={close}
    >
      {general ? <StatusMessage kind="error">{general}</StatusMessage> : null}
      <form onSubmit={(event) => void submit(event)} noValidate>
        <PasswordField
          id="reauth-contrasena"
          name="contrasena"
          label="Contraseña actual"
          autoComplete="current-password"
          required
          value={contrasena}
          onChange={(event) => setContrasena(event.target.value)}
          error={error}
        />
        <div className="dialogo-acciones">
          <Button type="button" variant="secondary" onClick={close}>
            Cancelar
          </Button>
          <Button type="submit" busy={busy} busyLabel="Confirmando…">
            Confirmar y continuar
          </Button>
        </div>
      </form>
    </ConfirmDialog>
  );
}
