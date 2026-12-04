'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { SesionResponse } from '@cafeteria/contracts/cuenta';
import type { OperationalConfigDto } from '@cafeteria/contracts';
import { AccountShell, Badge, Button, ConfirmDialog, Field, StatusMessage } from '@cafeteria/ui';
import { llamar } from '../../(cuenta)/cliente-api.ts';
import { construirNav } from '../../../components/navegacion.tsx';
import {
  VistaAccesoAdmin,
  formatoFechaHora,
  resolverFalloAdmin,
  type EstadoAcceso,
} from '../admin-reportes-comun.tsx';

const NAV_ADMIN = construirNav('admin', '/configuracion');

type EstadoConfig = EstadoAcceso | { kind: 'ready'; csrf: string; items: OperationalConfigDto[] };

function formatearValor(valor: unknown): string {
  if (typeof valor === 'string') return valor;
  if (typeof valor === 'boolean') return valor ? 'true' : 'false';
  if (typeof valor === 'number') return String(valor);
  return JSON.stringify(valor);
}

function parsearValorEditado(
  texto: string,
  valorActual: unknown,
): { ok: true; value: unknown } | { ok: false; error: string } {
  const limpio = texto.trim();
  if (!limpio) {
    return { ok: false, error: 'Ingresa un valor para el parámetro.' };
  }
  if (typeof valorActual === 'boolean') {
    if (limpio === 'true') return { ok: true, value: true };
    if (limpio === 'false') return { ok: true, value: false };
    return { ok: false, error: 'Este parámetro admite únicamente "true" o "false".' };
  }
  if (typeof valorActual === 'number') {
    const numero = Number(limpio);
    if (!Number.isFinite(numero)) {
      return { ok: false, error: 'Ingresa un valor numérico válido.' };
    }
    return { ok: true, value: numero };
  }
  return { ok: true, value: limpio };
}

export function PanelConfiguracion() {
  const [state, setState] = useState<EstadoConfig>({ kind: 'loading' });
  const [aviso, setAviso] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);
  const [objetivo, setObjetivo] = useState<OperationalConfigDto | null>(null);
  const [valorTexto, setValorTexto] = useState('');
  const [descripcion, setDescripcion] = useState('');
  const [errorValor, setErrorValor] = useState<string | undefined>();
  const [errorDialogo, setErrorDialogo] = useState<string | null>(null);
  const [guardando, setGuardando] = useState(false);

  const cargar = useCallback(async () => {
    const [sesion, config] = await Promise.all([
      llamar<SesionResponse>('sesion', { method: 'GET' }),
      llamar<OperationalConfigDto[]>('config', { method: 'GET', base: 'admin' }),
    ]);

    if (!sesion.ok) {
      setState(
        sesion.status === 401
          ? { kind: 'unauth' }
          : { kind: 'error', rol: null, message: sesion.error.mensaje },
      );
      return;
    }

    if (!config.ok) {
      setState(resolverFalloAdmin(config.status, config.error.mensaje, sesion.data));
      return;
    }

    setState({ kind: 'ready', csrf: sesion.data.csrf, items: config.data });
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  function abrirEdicion(item: OperationalConfigDto) {
    setObjetivo(item);
    setValorTexto(formatearValor(item.configValue));
    setDescripcion(item.description);
    setErrorValor(undefined);
    setErrorDialogo(null);
  }

  function cerrarEdicion() {
    setObjetivo(null);
    setValorTexto('');
    setDescripcion('');
    setErrorValor(undefined);
    setErrorDialogo(null);
  }

  async function guardarCambio(event: FormEvent) {
    event.preventDefault();
    if (state.kind !== 'ready' || !objetivo) return;
    setErrorDialogo(null);

    const parsed = parsearValorEditado(valorTexto, objetivo.configValue);
    if (!parsed.ok) {
      setErrorValor(parsed.error);
      return;
    }
    setErrorValor(undefined);
    setGuardando(true);

    const res = await llamar<OperationalConfigDto>(
      `config/${encodeURIComponent(objetivo.configKey)}`,
      {
        method: 'PUT',
        base: 'admin',
        csrf: state.csrf,
        body: {
          value: parsed.value,
          description: descripcion.trim(),
        },
      },
    );
    setGuardando(false);

    if (!res.ok) {
      if (res.status === 401) {
        cerrarEdicion();
        setState({ kind: 'unauth' });
        return;
      }
      setErrorDialogo(res.error.mensaje);
      return;
    }

    const claveActualizada = objetivo.configKey;
    cerrarEdicion();
    setAviso({
      kind: 'ok',
      text: `Parámetro "${claveActualizada}" actualizado y registrado en la auditoría inmutable.`,
    });
    await cargar();
  }

  if (state.kind !== 'ready') {
    return (
      <VistaAccesoAdmin
        estado={state}
        ruta="/configuracion"
        titulo="Configuración operativa"
        textoCarga="Cargando parámetros operativos…"
        textoUnauth="Inicia sesión con una cuenta de administrador para gestionar la configuración."
      />
    );
  }

  return (
    <AccountShell
      title="Configuración operativa"
      intro="Ajusta parámetros operativos en caliente. Cada modificación requiere confirmación y se registra automáticamente en el historial de auditoría."
      size="wide"
      nav={NAV_ADMIN}
      headerAction={
        <a className="boton boton-secundario" href="/auditoria">
          Ver auditoría
        </a>
      }
    >
      <div aria-live="polite" aria-atomic="true">
        {aviso ? <StatusMessage kind={aviso.kind}>{aviso.text}</StatusMessage> : null}
      </div>

      {state.items.length === 0 ? (
        <section className="vacio-tarjeta" aria-label="Sin parámetros de configuración">
          <h2 style={{ marginTop: 0 }}>No hay parámetros operativos configurados</h2>
          <p>Los parámetros del sistema aparecerán aquí una vez inicializados.</p>
        </section>
      ) : (
        <section aria-labelledby="tabla-config-titulo" className="panel-bloque">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabla-config-titulo"
            className="tabla-envoltura"
          >
            <table className="tabla-personal">
              <caption id="tabla-config-titulo">
                Parámetros operativos vigentes ({state.items.length})
              </caption>
              <thead>
                <tr>
                  <th scope="col">Parámetro</th>
                  <th scope="col">Valor actual</th>
                  <th scope="col">Descripción</th>
                  <th scope="col">Última modificación</th>
                  <th scope="col">Acciones</th>
                </tr>
              </thead>
              <tbody>
                {state.items.map((item) => (
                  <tr key={item.configKey}>
                    <th scope="row">
                      <code>{item.configKey}</code>
                    </th>
                    <td data-etiqueta="Valor actual">
                      <Badge>{formatearValor(item.configValue)}</Badge>
                    </td>
                    <td data-etiqueta="Descripción">{item.description || 'Sin descripción'}</td>
                    <td data-etiqueta="Última modificación">
                      <div>{formatoFechaHora(item.updatedAt)}</div>
                      <small>Por: {item.updatedBy}</small>
                    </td>
                    <td data-etiqueta="Acciones">
                      <Button type="button" variant="secondary" onClick={() => abrirEdicion(item)}>
                        Editar <span className="sr-only">{item.configKey}</span>
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </section>
      )}

      <ConfirmDialog
        open={objetivo !== null}
        title="Confirmar cambio de configuración"
        titleId="dialogo-config-titulo"
        intro={
          objetivo
            ? `Vas a modificar "${objetivo.configKey}". El cambio entrará en vigor de inmediato y quedará trazado en la auditoría inmutable con tu sesión.`
            : undefined
        }
        onClose={cerrarEdicion}
      >
        {errorDialogo ? <StatusMessage kind="error">{errorDialogo}</StatusMessage> : null}
        <form onSubmit={(event) => void guardarCambio(event)} noValidate>
          <Field
            id="config-valor"
            name="value"
            label="Nuevo valor"
            hint={
              objetivo && typeof objetivo.configValue === 'boolean'
                ? 'Escribe true o false.'
                : objetivo && typeof objetivo.configValue === 'number'
                  ? 'Ingresa un número entero o decimal.'
                  : 'Nuevo valor para el parámetro.'
            }
            required
            value={valorTexto}
            onChange={(event) => setValorTexto(event.target.value)}
            error={errorValor}
          />
          <Field
            id="config-descripcion"
            name="description"
            label="Descripción"
            value={descripcion}
            onChange={(event) => setDescripcion(event.target.value)}
          />
          <div className="dialogo-acciones">
            <Button type="button" variant="secondary" onClick={cerrarEdicion}>
              Cancelar
            </Button>
            <Button type="submit" busy={guardando} busyLabel="Guardando…">
              Confirmar y guardar
            </Button>
          </div>
        </form>
      </ConfirmDialog>
    </AccountShell>
  );
}
