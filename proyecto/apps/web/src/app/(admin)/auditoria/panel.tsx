'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { SesionResponse } from '@cafeteria/contracts/cuenta';
import type { AuditLogEntryDto, AuditResponseDto } from '@cafeteria/contracts';
import { AccountShell, Badge, Button, Field, StatusMessage } from '@cafeteria/ui';
import { llamar } from '../../(cuenta)/cliente-api.ts';
import { construirNav } from '../../../components/navegacion.tsx';
import {
  CampoFecha,
  VistaAccesoAdmin,
  formatoFechaHora,
  resolverFalloAdmin,
  type EstadoAcceso,
} from '../admin-reportes-comun.tsx';

const LIMITE_PAGINA = 25;
const NAV_ADMIN = construirNav('admin', '/auditoria');

const ETIQUETA_ROL: Record<string, string> = {
  admin: 'Admin',
  personal: 'Personal',
  system: 'Sistema',
};

type EstadoAuditoria =
  EstadoAcceso | { kind: 'ready'; totalCount: number; entries: AuditLogEntryDto[] };

interface FiltrosAuditoria {
  from: string;
  to: string;
  actorId: string;
  entityType: string;
  action: string;
}

const FILTROS_VACIOS: FiltrosAuditoria = {
  from: '',
  to: '',
  actorId: '',
  entityType: '',
  action: '',
};

function resumenCambio(entry: AuditLogEntryDto): string {
  const partes: string[] = [];
  if (entry.beforeState) partes.push(`Antes: ${JSON.stringify(entry.beforeState)}`);
  if (entry.afterState) partes.push(`Después: ${JSON.stringify(entry.afterState)}`);
  return partes.length > 0 ? partes.join(' · ') : 'Sin detalle adicional';
}

export function PanelAuditoria() {
  const [filtros, setFiltros] = useState<FiltrosAuditoria>(FILTROS_VACIOS);
  const [offset, setOffset] = useState(0);
  const [state, setState] = useState<EstadoAuditoria>({ kind: 'loading' });
  const [buscando, setBuscando] = useState(false);
  const [aviso, setAviso] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const consultar = useCallback(
    async (f: FiltrosAuditoria, nuevoOffset: number, esRecarga: boolean) => {
      if (esRecarga) setBuscando(true);
      setAviso(null);

      const params = new URLSearchParams({
        limit: String(LIMITE_PAGINA),
        offset: String(nuevoOffset),
      });
      if (f.from) params.set('from', f.from);
      if (f.to) params.set('to', f.to);
      if (f.actorId.trim()) params.set('actorId', f.actorId.trim());
      if (f.entityType) params.set('entityType', f.entityType);
      if (f.action.trim()) params.set('action', f.action.trim());

      const [sesion, audit] = await Promise.all([
        llamar<SesionResponse>('sesion', { method: 'GET' }),
        llamar<AuditResponseDto>(`audit?${params.toString()}`, { method: 'GET', base: 'admin' }),
      ]);

      setBuscando(false);

      if (!sesion.ok) {
        setState(
          sesion.status === 401
            ? { kind: 'unauth' }
            : { kind: 'error', rol: null, message: sesion.error.mensaje },
        );
        return;
      }

      if (!audit.ok) {
        if (esRecarga && audit.status === 400) {
          setAviso({ kind: 'error', text: audit.error.mensaje });
          return;
        }
        setState(resolverFalloAdmin(audit.status, audit.error.mensaje, sesion.data));
        return;
      }

      setOffset(nuevoOffset);
      setState({
        kind: 'ready',
        totalCount: audit.data.totalCount,
        entries: audit.data.entries,
      });
      if (esRecarga) {
        setAviso({
          kind: 'ok',
          text: `Mostrando ${audit.data.entries.length} de ${audit.data.totalCount} registros de auditoría.`,
        });
      }
    },
    [],
  );

  useEffect(() => {
    void consultar(FILTROS_VACIOS, 0, false);
  }, [consultar]);

  async function buscar(event: FormEvent) {
    event.preventDefault();
    if (filtros.from && filtros.to && filtros.from > filtros.to) {
      setAviso({
        kind: 'error',
        text: 'La fecha de inicio no puede ser posterior a la fecha de fin.',
      });
      return;
    }
    await consultar(filtros, 0, true);
  }

  async function limpiarFiltros() {
    setFiltros(FILTROS_VACIOS);
    await consultar(FILTROS_VACIOS, 0, true);
  }

  if (state.kind !== 'ready') {
    return (
      <VistaAccesoAdmin
        estado={state}
        ruta="/auditoria"
        titulo="Registro de auditoría"
        textoCarga="Cargando eventos de auditoría…"
        textoUnauth="Inicia sesión con una cuenta de administrador para consultar la auditoría."
      />
    );
  }

  const desdeRegistro = state.totalCount === 0 ? 0 : offset + 1;
  const hastaRegistro = Math.min(offset + state.entries.length, state.totalCount);
  const hayAnterior = offset > 0;
  const haySiguiente = offset + state.entries.length < state.totalCount;

  return (
    <AccountShell
      title="Registro de auditoría"
      intro="Historial inmutable de cambios realizados en precios, menú, promociones, pagos, roles y configuración operativa."
      size="wide"
      nav={NAV_ADMIN}
    >
      <div aria-live="polite" aria-atomic="true">
        {aviso ? <StatusMessage kind={aviso.kind}>{aviso.text}</StatusMessage> : null}
      </div>

      <section aria-labelledby="titulo-filtros-auditoria" className="panel-bloque">
        <h2 id="titulo-filtros-auditoria" style={{ marginTop: 0 }}>
          Filtrar eventos
        </h2>
        <form onSubmit={(event) => void buscar(event)} noValidate>
          <div className="cuenta-atajos-grid">
            <CampoFecha
              id="audit-desde"
              name="from"
              label="Fecha desde"
              value={filtros.from}
              onChange={(val) => setFiltros((prev) => ({ ...prev, from: val }))}
            />
            <CampoFecha
              id="audit-hasta"
              name="to"
              label="Fecha hasta"
              value={filtros.to}
              onChange={(val) => setFiltros((prev) => ({ ...prev, to: val }))}
            />
            <Field
              id="audit-autor"
              name="actorId"
              label="Autor (ID de cuenta)"
              value={filtros.actorId}
              onChange={(event) => setFiltros((prev) => ({ ...prev, actorId: event.target.value }))}
            />
            <div className="campo">
              <label htmlFor="audit-entidad">Tipo de entidad</label>
              <select
                id="audit-entidad"
                name="entityType"
                value={filtros.entityType}
                onChange={(event) =>
                  setFiltros((prev) => ({ ...prev, entityType: event.target.value }))
                }
                style={{ minHeight: '44px' }}
              >
                <option value="">Todas las entidades</option>
                <option value="config">Configuración</option>
                <option value="product">Producto</option>
                <option value="menu">Menú</option>
                <option value="promotion">Promoción</option>
                <option value="payment">Pago</option>
                <option value="order">Pedido</option>
                <option value="staff">Personal</option>
              </select>
            </div>
            <Field
              id="audit-accion"
              name="action"
              label="Acción"
              hint="Ej.: CONFIG_UPDATE, PRICE_UPDATE"
              value={filtros.action}
              onChange={(event) => setFiltros((prev) => ({ ...prev, action: event.target.value }))}
            />
          </div>
          <div className="acciones">
            <Button type="submit" busy={buscando} busyLabel="Buscando…">
              Buscar en auditoría
            </Button>
            <Button type="button" variant="secondary" onClick={() => void limpiarFiltros()}>
              Limpiar filtros
            </Button>
          </div>
        </form>
      </section>

      {state.entries.length === 0 ? (
        <section className="vacio-tarjeta" aria-label="Sin eventos de auditoría">
          <h2 style={{ marginTop: 0 }}>No se encontraron eventos de auditoría</h2>
          <p>Ajusta las fechas o los criterios de búsqueda para ver otros registros.</p>
        </section>
      ) : (
        <section aria-labelledby="tabla-auditoria-titulo" className="panel-bloque">
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabla-auditoria-titulo"
            className="tabla-envoltura"
          >
            <table className="tabla-personal">
              <caption id="tabla-auditoria-titulo">
                Eventos registrados ({desdeRegistro}–{hastaRegistro} de {state.totalCount})
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fecha y hora</th>
                  <th scope="col">Autor</th>
                  <th scope="col">Acción</th>
                  <th scope="col">Entidad</th>
                  <th scope="col">Detalle del cambio</th>
                </tr>
              </thead>
              <tbody>
                {state.entries.map((entry) => (
                  <tr key={entry.id}>
                    <th scope="row">{formatoFechaHora(entry.timestamp)}</th>
                    <td data-etiqueta="Autor">
                      <div>{entry.actorId}</div>
                      <Badge>{ETIQUETA_ROL[entry.actorRole] ?? entry.actorRole}</Badge>
                    </td>
                    <td data-etiqueta="Acción">
                      <code>{entry.action}</code>
                    </td>
                    <td data-etiqueta="Entidad">
                      {entry.entityType} ({entry.entityId})
                    </td>
                    <td data-etiqueta="Detalle del cambio">{resumenCambio(entry)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>

          <div className="acciones" style={{ marginTop: '1rem' }}>
            <Button
              type="button"
              variant="secondary"
              busy={buscando}
              onClick={() => {
                if (hayAnterior) void consultar(filtros, Math.max(0, offset - LIMITE_PAGINA), true);
              }}
              aria-disabled={!hayAnterior}
            >
              Página anterior
            </Button>
            <Button
              type="button"
              variant="secondary"
              busy={buscando}
              onClick={() => {
                if (haySiguiente) void consultar(filtros, offset + LIMITE_PAGINA, true);
              }}
              aria-disabled={!haySiguiente}
            >
              Página siguiente
            </Button>
          </div>
        </section>
      )}
    </AccountShell>
  );
}
