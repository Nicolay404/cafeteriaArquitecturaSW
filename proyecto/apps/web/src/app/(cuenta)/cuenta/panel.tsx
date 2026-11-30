'use client';

import { useEffect, useState } from 'react';
import { AccountShell, Badge, Button, Cargando, Icono, StatusMessage } from '@cafeteria/ui';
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
      <AccountShell title="Mi cuenta" size="wide">
        <Cargando>Cargando tu cuenta…</Cargando>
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
      <AccountShell title="Mi cuenta" size="wide">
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
        { href: '/menu', label: 'Menú' },
        { href: '/cuenta', label: 'Mi cuenta', current: true },
        { href: '/disponibilidad', label: 'Disponibilidad' },
        ...(esAdmin
          ? [
              { href: '/catalogo', label: 'Catálogo' },
              { href: '/personal', label: 'Personal' },
            ]
          : []),
      ];

  return (
    <AccountShell
      title={state.nombre ? `Hola, ${state.nombre}` : 'Mi cuenta'}
      intro={
        esCliente
          ? 'Iniciaste sesión correctamente. Desde aquí puedes gestionar tu perfil, consultar tus pedidos y ejercer tus derechos de privacidad.'
          : 'Iniciaste sesión correctamente.'
      }
      size="wide"
      nav={nav}
      headerAction={
        <Button variant="secondary" busy={busy} onClick={() => void logout(state)}>
          Cerrar sesión
        </Button>
      }
    >
      {faltaVerificarMfa ? (
        <StatusMessage kind="warning">
          Falta verificar tu segundo factor para completar el acceso.{' '}
          <a href="/mfa/verificar">Verificar ahora</a>
        </StatusMessage>
      ) : null}

      <section className="cuenta-hero-panel" aria-label="Resumen de tu cuenta">
        <div>
          <h2>Estado de tu sesión</h2>
          <p>
            {esCliente
              ? 'Tu cuenta está lista. El menú y los pedidos en línea llegarán pronto.'
              : 'Tienes acceso a las funciones asignadas a tu rol.'}
          </p>
        </div>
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

      {esCliente ? (
        <div className="cuenta-atajos">
          <article className="cuenta-atajo">
            <div>
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="persona" tamano={22} />
              </span>
              <h2 style={{ marginTop: '0.75rem' }}>Perfil y acceso</h2>
              <p>Actualiza tu nombre, teléfono, correo electrónico y contraseña.</p>
            </div>
            <div>
              <a className="boton" href="/perfil">
                Mi perfil
              </a>
            </div>
          </article>

          <article className="cuenta-atajo">
            <div>
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="recibo" tamano={22} />
              </span>
              <h2 style={{ marginTop: '0.75rem' }}>Historial de pedidos</h2>
              <p>Revisa tus pedidos por fecha, total y estado cuando estén activos.</p>
            </div>
            <div>
              <a className="boton boton-secundario" href="/pedidos">
                Mis pedidos
              </a>
            </div>
          </article>

          <article className="cuenta-atajo">
            <div>
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="escudo" tamano={22} />
              </span>
              <h2 style={{ marginTop: '0.75rem' }}>Privacidad y LOPDP</h2>
              <p>
                Consulta tus datos, gestiona consentimientos, descarga una copia o borra tu cuenta.
              </p>
            </div>
            <div>
              <a className="boton boton-secundario" href="/privacidad">
                Privacidad y mis datos
              </a>
            </div>
          </article>
        </div>
      ) : null}

      <div className="acciones">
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
      </div>
    </AccountShell>
  );
}
