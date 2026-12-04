'use client';

import { useEffect, useState } from 'react';
import { AccountShell, Badge, Button, Cargando, Icono, StatusMessage } from '@cafeteria/ui';
import type { NavItem } from '@cafeteria/ui';
import { llamar } from '../cliente-api.ts';
import {
  construirNav,
  guardarRolCacheado,
  useRolCacheado,
  normalizarRol,
} from '../../../components/navegacion.tsx';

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
  const rolCacheado = useRolCacheado();
  const [state, setState] = useState<'loading' | 'out' | 'error' | Sesion>('loading');
  const [busy, setBusy] = useState(false);

  useEffect(() => {
    void (async () => {
      const result = await llamar<Sesion>('sesion', { method: 'GET' });
      if (result.ok) {
        guardarRolCacheado(normalizarRol(result.data.rol));
        return setState(result.data);
      }
      if (result.status === 401) guardarRolCacheado(null);
      setState(result.status === 401 ? 'out' : 'error');
    })();
  }, []);

  async function logout(session: Sesion) {
    setBusy(true);
    await llamar('cierre', { csrf: session.csrf });
    guardarRolCacheado(null);
    window.location.assign('/acceso');
  }

  if (state === 'loading')
    return (
      <AccountShell title="Mi cuenta" size="wide" nav={construirNav(rolCacheado, '/cuenta')}>
        <Cargando>Cargando tu cuenta…</Cargando>
      </AccountShell>
    );

  if (state === 'out')
    return (
      <AccountShell title="Tu sesión terminó" nav={construirNav(null, '/cuenta')}>
        <StatusMessage kind="error">Inicia sesión para ver tu cuenta.</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Ir a iniciar sesión</a>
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
  const nav: NavItem[] = construirNav(normalizarRol(state.rol), '/cuenta');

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
              ? 'Tu cuenta está activa. Ya puedes explorar la carta del día y gestionar tus datos cuando quieras.'
              : 'Tu sesión está activa con los accesos asignados a tu rol.'}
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
        <div className="cuenta-atajos cuenta-atajos-grid">
          <article className="cuenta-atajo">
            <div className="cuenta-atajo-cuerpo">
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="persona" tamano={22} />
              </span>
              <h2>Perfil y acceso</h2>
              <p>Actualiza tu nombre, teléfono, correo electrónico y contraseña.</p>
            </div>
            <div className="cuenta-atajo-pie">
              <a className="boton" href="/perfil">
                Mi perfil
              </a>
            </div>
          </article>

          <article className="cuenta-atajo">
            <div className="cuenta-atajo-cuerpo">
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="candado" tamano={22} />
              </span>
              <h2>Seguridad y segundo factor</h2>
              <p>
                {faltaConfigurarMfa
                  ? 'Añade un código temporal desde tu app autenticadora para proteger tu acceso.'
                  : faltaVerificarMfa
                    ? 'Verifica tu segundo factor para completar la protección de esta sesión.'
                    : 'Tu verificación en dos pasos está activa y protege cada inicio de sesión.'}
              </p>
            </div>
            <div className="cuenta-atajo-pie">
              {faltaConfigurarMfa ? (
                <a className="boton boton-secundario" href="/mfa/configurar">
                  Configurar segundo factor
                </a>
              ) : faltaVerificarMfa ? (
                <a className="boton boton-secundario" href="/mfa/verificar">
                  Verificar segundo factor
                </a>
              ) : (
                <Badge tone="ok">Protección activa</Badge>
              )}
            </div>
          </article>

          <article className="cuenta-atajo">
            <div className="cuenta-atajo-cuerpo">
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="recibo" tamano={22} />
              </span>
              <h2>Historial de pedidos</h2>
              <p>Revisa tus pedidos por fecha, total y estado cuando estén activos.</p>
            </div>
            <div className="cuenta-atajo-pie">
              <a className="boton boton-secundario" href="/pedidos">
                Mis pedidos
              </a>
            </div>
          </article>

          <article className="cuenta-atajo">
            <div className="cuenta-atajo-cuerpo">
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="escudo" tamano={22} />
              </span>
              <h2>Privacidad y LOPDP</h2>
              <p>
                Consulta tus datos, gestiona consentimientos, descarga una copia o borra tu cuenta.
              </p>
            </div>
            <div className="cuenta-atajo-pie">
              <a className="boton boton-secundario" href="/privacidad">
                Privacidad y mis datos
              </a>
            </div>
          </article>
        </div>
      ) : (
        <div className="cuenta-atajos cuenta-atajos-grid">
          <article className="cuenta-atajo">
            <div className="cuenta-atajo-cuerpo">
              <span className="tarjeta-icono" aria-hidden="true">
                <Icono nombre="recibo" tamano={22} />
              </span>
              <h2>Disponibilidad del día</h2>
              <p>Marca productos disponibles o agotados y actualiza existencias en barra.</p>
            </div>
            <div className="cuenta-atajo-pie">
              <a className="boton" href="/disponibilidad">
                Gestionar disponibilidad
              </a>
            </div>
          </article>

          {esAdmin ? (
            <>
              <article className="cuenta-atajo">
                <div className="cuenta-atajo-cuerpo">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="recibo" tamano={22} />
                  </span>
                  <h2>Catálogo y carta</h2>
                  <p>Edita borradores, horarios, precios y publica nuevas versiones del menú.</p>
                </div>
                <div className="cuenta-atajo-pie">
                  <a className="boton boton-secundario" href="/catalogo">
                    Administrar catálogo
                  </a>
                </div>
              </article>

              <article className="cuenta-atajo">
                <div className="cuenta-atajo-cuerpo">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="etiqueta" tamano={22} />
                  </span>
                  <h2>Promociones y cupones</h2>
                  <p>Programa descuentos por temporada, combos y códigos promocionales.</p>
                </div>
                <div className="cuenta-atajo-pie">
                  <a className="boton boton-secundario" href="/promociones">
                    Gestionar promociones
                  </a>
                </div>
              </article>

              <article className="cuenta-atajo">
                <div className="cuenta-atajo-cuerpo">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="persona" tamano={22} />
                  </span>
                  <h2>Equipo y personal</h2>
                  <p>Invita cuentas del personal, gestiona accesos y restablece el 2FA.</p>
                </div>
                <div className="cuenta-atajo-pie">
                  <a className="boton boton-secundario" href="/personal">
                    Administrar personal
                  </a>
                </div>
              </article>

              <article className="cuenta-atajo">
                <div className="cuenta-atajo-cuerpo">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="recibo" tamano={22} />
                  </span>
                  <h2>Reportes y ventas</h2>
                  <p>
                    Consulta ventas diarias, ticket promedio, productos más vendidos, promociones y
                    exporta a CSV.
                  </p>
                </div>
                <div className="cuenta-atajo-pie">
                  <a className="boton boton-secundario" href="/reportes">
                    Ver reportes
                  </a>
                </div>
              </article>

              <article className="cuenta-atajo">
                <div className="cuenta-atajo-cuerpo">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="escudo" tamano={22} />
                  </span>
                  <h2>Auditoría del sistema</h2>
                  <p>Revisa el registro inmutable de cambios por fecha, autor, entidad y acción.</p>
                </div>
                <div className="cuenta-atajo-pie">
                  <a className="boton boton-secundario" href="/auditoria">
                    Consultar auditoría
                  </a>
                </div>
              </article>

              <article className="cuenta-atajo">
                <div className="cuenta-atajo-cuerpo">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="candado" tamano={22} />
                  </span>
                  <h2>Configuración operativa</h2>
                  <p>
                    Actualiza parámetros operativos en caliente con confirmación y trazabilidad en
                    auditoría.
                  </p>
                </div>
                <div className="cuenta-atajo-pie">
                  <a className="boton boton-secundario" href="/configuracion">
                    Abrir configuración
                  </a>
                </div>
              </article>
            </>
          ) : null}

          {faltaConfigurarMfa ? (
            <article className="cuenta-atajo">
              <div className="cuenta-atajo-cuerpo">
                <span className="tarjeta-icono" aria-hidden="true">
                  <Icono nombre="candado" tamano={22} />
                </span>
                <h2>Seguridad y segundo factor</h2>
                <p>Configura tu verificación en dos pasos para operar con seguridad.</p>
              </div>
              <div className="cuenta-atajo-pie">
                <a className="boton boton-secundario" href="/mfa/configurar">
                  Configurar segundo factor
                </a>
              </div>
            </article>
          ) : null}
        </div>
      )}
    </AccountShell>
  );
}
