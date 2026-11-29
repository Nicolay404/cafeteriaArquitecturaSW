'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { invitacionAceptarRequest } from '@cafeteria/contracts/cuenta';
import { AccountShell, Button, ErrorSummary, PasswordField, StatusMessage } from '@cafeteria/ui';
import { camposPorNombre, llamar, validar } from '../cliente-api.ts';
import { SPLIT_ACCESO } from '../paneles-visuales.ts';

export function FormularioInvitacion({ token }: Readonly<{ token: string }>) {
  const [contrasena, setContrasena] = useState('');
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<string | null>(null);
  const [expired, setExpired] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);
  const [done, setDone] = useState(false);

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAttempt((current) => current + 1);
    setGeneral(null);
    const checked = validar(invitacionAceptarRequest, { token, contrasena });
    if (!checked.ok) {
      if (checked.campos['token']) setExpired(true);
      return setErrors(
        checked.campos['contrasena'] ? { contrasena: checked.campos['contrasena'] } : {},
      );
    }
    setErrors({});
    setBusy(true);
    const result = await llamar('invitacion/aceptar', { body: checked.data });
    setBusy(false);
    if (result.ok) return setDone(true);
    if (result.status === 410) return setExpired(true);
    if (result.error.campos?.length) return setErrors(camposPorNombre(result.error.campos));
    setGeneral(result.error.mensaje);
  }

  if (done)
    return (
      <AccountShell title="Cuenta activada" nav={[{ href: '/acceso', label: 'Iniciar sesión' }]}>
        <StatusMessage kind="ok">
          Tu contraseña quedó guardada. Inicia sesión con tu correo y contraseña para configurar tu
          segundo factor de autenticación.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a className="boton" href="/acceso">
            Iniciar sesión
          </a>
        </p>
      </AccountShell>
    );

  if (expired || !token)
    return (
      <AccountShell
        title="Esta invitación no sirve"
        nav={[{ href: '/acceso', label: 'Iniciar sesión' }]}
      >
        <StatusMessage kind="error">
          El enlace ya se usó, caducó o no es válido. Pide a un administrador que te envíe una
          invitación nueva.
        </StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Ir a iniciar sesión</a>
        </p>
      </AccountShell>
    );

  return (
    <AccountShell
      title="Aceptar invitación"
      intro="Elige una contraseña para activar tu cuenta de personal. Al iniciar sesión te pediremos configurar un segundo factor."
      nav={[{ href: '/acceso', label: 'Iniciar sesión' }]}
      split={SPLIT_ACCESO}
    >
      {general ? <StatusMessage kind="error">{general}</StatusMessage> : null}
      <form onSubmit={(event) => void submit(event)} noValidate>
        <ErrorSummary
          attempt={attempt}
          errors={
            errors['contrasena'] ? [{ fieldId: 'contrasena', message: errors['contrasena'] }] : []
          }
        />
        <PasswordField
          id="contrasena"
          name="contrasena"
          label="Contraseña"
          autoComplete="new-password"
          hint="Mínimo 12 caracteres. Una frase larga que solo tú conozcas funciona mejor que símbolos."
          required
          value={contrasena}
          onChange={(event) => setContrasena(event.target.value)}
          error={errors['contrasena']}
        />
        <Button type="submit" busy={busy} busyLabel="Activando…" block>
          Activar mi cuenta
        </Button>
      </form>
    </AccountShell>
  );
}
