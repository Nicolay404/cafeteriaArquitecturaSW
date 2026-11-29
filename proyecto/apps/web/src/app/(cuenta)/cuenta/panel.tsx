'use client';

import { useEffect, useState } from 'react';
import { AccountShell, Badge, Button, StatusMessage } from '@cafeteria/ui';
import type { NavItem } from '@cafeteria/ui';
import { llamar } from '../cliente-api.ts';
import { navCliente } from '../reautenticar-dialogo.tsx';

interface Sesion {
  rol: string;
  nombre: string | null;
  mfaVerificado?: boolean;
  mfaConfigurado?: boolean;
  csrf: string;
}

const ETIQUETA_ROL: Record<string, string> = {
  cliente: 'Cliente',
  personal: 'Personal',
  admin: 'Administrador',
};

// Punto de llegada tras iniciar sesión. Muestra el estado de la sesión, accesos según el rol
// (perfil, pedidos y privacidad solo para cliente; personal para admin) y permite cerrar sesión.
export function Panel() {
  const [state, setState] = useState<'loading' | 'out' | 'error' | Sesion>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const result = await llamar<Sesion>('sesion', { method: 'GET' });
      if (result.ok) return setState(result.data);
      setState(result.status === 401 ? 'out' : 'error');
    })();
  }, []);

  async function logout(session: Sesion) {
    setBusy(true);
    await llamar('cierre', { csrf: session.csrf });
    window.location.assign('/acceso');
  }

  if (state === 'loading')
    return (
      <AccountShell title="Mi cuenta">
        <output>Cargando tu cuenta…</output>
      </AccountShell>
    );

  if (state === 'out')
    return (
      <AccountShell title="Tu sesión terminó">
        <StatusMessage kind="error">Inicia sesión para ver tu cuenta.</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Iniciar sesión</a>
        </p>
      </AccountShell>
    );

  if (state === 'error')
    return (
      <AccountShell title="Mi cuenta">
        <StatusMessage kind="error">
          No pudimos cargar tu cuenta. Recarga la página en un momento.
        </StatusMessage>
      </AccountShell>
    );

  const esCliente = state.rol === 'cliente';
  const esAdmin = state.rol === 'admin';
  const faltaVerificarMfa = state.mfaConfigurado === true && state.mfaVerificado === false;
  const faltaConfigurarMfa = state.mfaConfigurado === false;
  const nav: NavItem[] = esCliente
    ? navCliente('cuenta')
    : [
        { href: '/cuenta', label: 'Mi cuenta', current: true },
        ...(esAdmin ? [{ href: '/personal', label: 'Personal' }] : []),
      ];

  return (
    <AccountShell
      title={state.nombre ? `Hola, ${state.nombre}` : 'Mi cuenta'}
      intro={
        esCliente
          ? 'Iniciaste sesión correctamente. Desde aquí puedes gestionar tu perfil, consultar tus pedidos y ejercer tus derechos de privacidad.'
          : 'Iniciaste sesión correctamente.'
      }
      size="medium"
      nav={nav}
    >
      {faltaVerificarMfa ? (
        <StatusMessage kind="warning">
          Falta verificar tu segundo factor para completar el acceso.{' '}
          <a href="/mfa/verificar">Verificar ahora</a>
        </StatusMessage>
      ) : null}

      <section className="panel-bloque" aria-label="Resumen de tu cuenta">
        <dl className="panel-datos">
          <div className="panel-fila">
            <dt className="panel-etiqueta">Tipo de cuenta</dt>
            <dd style={{ margin: 0 }}>
              <Badge>{ETIQUETA_ROL[state.rol] ?? state.rol}</Badge>
            </dd>
          </div>
          {state.mfaConfigurado !== undefined ? (
            <div className="panel-fila">
              <dt className="panel-etiqueta">Segundo factor (2FA)</dt>
              <dd style={{ margin: 0 }}>
                {state.mfaConfigurado ? (
                  state.mfaVerificado === false ? (
                    <Badge tone="warning">Pendiente de verificar</Badge>
                  ) : (
                    <Badge tone="ok">Activo</Badge>
                  )
                ) : (
                  <Badge tone="warning">Sin configurar</Badge>
                )}
              </dd>
            </div>
          ) : null}
        </dl>
      </section>

      <div className="acciones">
        {esCliente ? (
          <>
            <a className="boton" href="/perfil">
              Mi perfil
            </a>
            <a className="boton boton-secundario" href="/pedidos">
              Mis pedidos
            </a>
            <a className="boton boton-secundario" href="/privacidad">
              Privacidad y mis datos
            </a>
          </>
        ) : null}
        {esAdmin ? (
          <a className="boton" href="/personal">
            Administrar personal
          </a>
        ) : null}
        {faltaConfigurarMfa ? (
          <a
            className={esAdmin || esCliente ? 'boton boton-secundario' : 'boton'}
            href="/mfa/configurar"
          >
            Configurar segundo factor
          </a>
        ) : null}
        <Button variant="secondary" busy={busy} onClick={() => void logout(state)}>
          Cerrar sesión
        </Button>
      </div>
    </AccountShell>
  );
}
