'use client';

import { useState } from 'react';
import type { FormEvent } from 'react';
import { accesoRequest } from '@cafeteria/contracts/cuenta';
import type { AccesoResponse } from '@cafeteria/contracts/cuenta';
import {
  AccountShell,
  Button,
  ErrorSummary,
  Field,
  PasswordField,
  StatusMessage,
} from '@cafeteria/ui';
import { camposPorNombre, esperaLegible, llamar, validar } from '../cliente-api.ts';
import { SPLIT_ACCESO } from '../paneles-visuales.ts';
import { construirNav } from '../../../components/navegacion.tsx';

const NAV = construirNav(null, '/acceso');

// Lista cerrada: el parámetro `volver` nunca puede llevar a otro sitio (redirección abierta).
const DESTINOS = new Set(['/cuenta', '/menu', '/pedidos', '/perfil', '/privacidad']);

export function destinoTrasAcceso(consulta: string | undefined): string {
  const volver = new URLSearchParams(consulta ?? '').get('volver');
  return volver && DESTINOS.has(volver) ? volver : '/cuenta';
}

export function FormularioAcceso() {
  const [values, setValues] = useState({ correo: '', contrasena: '' });
  const [errors, setErrors] = useState<Record<string, string>>({});
  const [general, setGeneral] = useState<{ kind: 'error' | 'ok'; text: string } | null>(null);
  const [needsConfirmation, setNeedsConfirmation] = useState(false);
  const [busy, setBusy] = useState(false);
  const [attempt, setAttempt] = useState(0);

  const change = (name: keyof typeof values) => (event: { target: { value: string } }) =>
    setValues((current) => ({ ...current, [name]: event.target.value }));

  async function submit(event: FormEvent) {
    event.preventDefault();
    setAttempt((current) => current + 1);
    setGeneral(null);
    setNeedsConfirmation(false);
    const checked = validar(accesoRequest, values);
    if (!checked.ok) return setErrors(checked.campos);
    setErrors({});
    setBusy(true);
    const result = await llamar<AccesoResponse>('acceso', { body: checked.data });
    setBusy(false);
    if (result.ok) {
      if (result.data.requiereMfa) {
        window.location.assign(result.data.mfaConfigurado ? '/mfa/verificar' : '/mfa/configurar');
        return;
      }
      // Navegación completa: así la cabecera lee la cookie recién creada.
      window.location.assign(destinoTrasAcceso(window.location.search));
      return;
    }
    if (result.error.campos?.length) return setErrors(camposPorNombre(result.error.campos));
    if (result.error.codigo === 'correo_sin_confirmar') setNeedsConfirmation(true);
    setGeneral({
      kind: 'error',
      text:
        result.status === 429
          ? `Demasiados intentos. Por seguridad, espera ${esperaLegible(result.retryAfterSeconds)} antes de volver a intentarlo. Te avisamos por correo.`
          : result.error.mensaje,
    });
  }

  const list = [
    ...(errors['correo'] ? [{ fieldId: 'correo', message: errors['correo'] }] : []),
    ...(errors['contrasena'] ? [{ fieldId: 'contrasena', message: errors['contrasena'] }] : []),
  ];

  return (
    <AccountShell
      title="Iniciar sesión"
      intro="Entra para hacer tus pedidos y ver tu historial."
      nav={NAV}
      split={SPLIT_ACCESO}
    >
      {general ? <StatusMessage kind={general.kind}>{general.text}</StatusMessage> : null}
      {needsConfirmation ? (
        <p>
          <a href="/confirmar">Pedir un nuevo enlace de confirmación</a>
        </p>
      ) : null}
      <form onSubmit={(event) => void submit(event)} noValidate>
        <ErrorSummary attempt={attempt} errors={list} />
        <Field
          id="correo"
          name="correo"
          label="Correo electrónico"
          type="email"
          autoComplete="username"
          inputMode="email"
          autoCorrect="off"
          autoCapitalize="none"
          spellCheck={false}
          required
          value={values.correo}
          onChange={change('correo')}
          error={errors['correo']}
        />
        <PasswordField
          id="contrasena"
          name="contrasena"
          label="Contraseña"
          autoComplete="current-password"
          required
          value={values.contrasena}
          onChange={change('contrasena')}
          error={errors['contrasena']}
        />
        <Button type="submit" busy={busy} block>
          Iniciar sesión
        </Button>
      </form>
      <p className="cuenta-alternativa">
        <a href="/recuperar">Olvidé mi contraseña</a>
      </p>
      <p>
        ¿Aún no tienes cuenta? <a href="/registro">Crea una</a>
      </p>
    </AccountShell>
  );
}
