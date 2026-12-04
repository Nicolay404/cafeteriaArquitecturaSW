'use client';

import { AccountShell, Cargando, StatusMessage } from '@cafeteria/ui';
import type { SesionResponse } from '@cafeteria/contracts/cuenta';
import { construirNav, normalizarRol, useRolCacheado } from '../../components/navegacion.tsx';
import type { RolNavegacion } from '../../components/navegacion.tsx';

export type EstadoAcceso =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | {
      kind: 'forbidden';
      rol: RolNavegacion;
      needsMfa: boolean;
      mfaConfigured: boolean;
      message: string;
    }
  | { kind: 'error'; rol: RolNavegacion; message: string };

export const ETIQUETA_METODO_PAGO: Record<string, string> = {
  card: 'Tarjeta',
  cash: 'Efectivo',
  transfer: 'Transferencia',
};

export function formatoDinero(cents: number): string {
  const safe = Number.isFinite(cents) ? Math.round(cents) : 0;
  const negativo = safe < 0 ? '-' : '';
  const abs = Math.abs(safe);
  const dolares = Math.floor(abs / 100);
  const centavos = String(abs % 100).padStart(2, '0');
  return `${negativo}$${dolares.toLocaleString('en-US')}.${centavos}`;
}

export function formatoFechaHora(iso: string): string {
  const fecha = new Date(iso);
  if (Number.isNaN(fecha.getTime())) return iso;
  return fecha.toLocaleString('es-EC', {
    year: 'numeric',
    month: '2-digit',
    day: '2-digit',
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
  });
}

export function rangoUltimosDias(dias = 7): { from: string; to: string } {
  const hoy = new Date();
  const inicio = new Date(hoy.getTime() - (dias - 1) * 86_400_000);
  return {
    from: inicio.toISOString().slice(0, 10),
    to: hoy.toISOString().slice(0, 10),
  };
}

export function resolverFalloAdmin(
  status: number,
  message: string,
  sesion: SesionResponse,
): EstadoAcceso {
  const rol = normalizarRol(sesion.rol);
  if (status === 401) return { kind: 'unauth' };
  if (status === 403) {
    return {
      kind: 'forbidden',
      rol,
      needsMfa: sesion.rol === 'admin' && !sesion.mfaVerificado,
      mfaConfigured: sesion.mfaConfigurado,
      message,
    };
  }
  return { kind: 'error', rol, message };
}

export function CampoFecha({
  id,
  name,
  label,
  value,
  required,
  onChange,
}: Readonly<{
  id: string;
  name: string;
  label: string;
  value: string;
  required?: boolean;
  onChange: (value: string) => void;
}>) {
  return (
    <div className="campo">
      <label htmlFor={id}>{label}</label>
      <input
        id={id}
        name={name}
        type="date"
        required={required}
        value={value}
        onChange={(event) => onChange(event.target.value)}
        style={{ minHeight: '44px' }}
      />
    </div>
  );
}

export function VistaAccesoAdmin({
  estado,
  ruta,
  titulo,
  textoCarga,
  textoUnauth,
}: Readonly<{
  estado: EstadoAcceso;
  ruta: string;
  titulo: string;
  textoCarga: string;
  textoUnauth: string;
}>) {
  const navSinSesion = construirNav(null, ruta);
  const rolCacheado = useRolCacheado();

  if (estado.kind === 'loading') {
    const navCarga = construirNav(rolCacheado ?? 'admin', ruta);
    return (
      <AccountShell title={titulo} size="wide" nav={navCarga}>
        <Cargando>{textoCarga}</Cargando>
      </AccountShell>
    );
  }

  if (estado.kind === 'unauth') {
    return (
      <AccountShell title="Tu sesión terminó" nav={navSinSesion}>
        <StatusMessage kind="error">{textoUnauth}</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/acceso">Ir a iniciar sesión</a>
        </p>
      </AccountShell>
    );
  }

  if (estado.kind === 'forbidden') {
    return (
      <AccountShell title="Acceso no permitido" size="medium" nav={construirNav(estado.rol, ruta)}>
        <StatusMessage kind="error">{estado.message}</StatusMessage>
        <p className="cuenta-alternativa">
          {estado.needsMfa ? (
            <a className="boton" href={estado.mfaConfigured ? '/mfa/verificar' : '/mfa/configurar'}>
              {estado.mfaConfigured ? 'Verificar segundo factor' : 'Configurar segundo factor'}
            </a>
          ) : (
            <a href="/cuenta">Volver a mi cuenta</a>
          )}
        </p>
      </AccountShell>
    );
  }

  return (
    <AccountShell title={titulo} size="wide" nav={construirNav(estado.rol, ruta)}>
      <StatusMessage kind="error">{estado.message}</StatusMessage>
    </AccountShell>
  );
}
