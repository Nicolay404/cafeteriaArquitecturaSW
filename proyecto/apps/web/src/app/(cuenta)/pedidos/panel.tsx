'use client';

import { useEffect, useState } from 'react';
import type { PedidoResumen, PedidosResponse } from '@cafeteria/contracts/cuenta';
import { AccountShell, Badge, Cargando, Icono, StatusMessage } from '@cafeteria/ui';
import { llamar } from '../cliente-api.ts';
import { construirNav } from '../../../components/navegacion.tsx';
import { esSesionTerminada, formatearFecha, navCliente } from '../reautenticar-dialogo.tsx';

type LoadState =
  | { kind: 'loading' }
  | { kind: 'unauth' }
  | { kind: 'forbidden'; message: string }
  | { kind: 'error'; message: string }
  | { kind: 'ready'; pedidos: PedidoResumen[] };

const NAV = navCliente('pedidos');

/** Supuesto de moneda local (Ecuador, USD) sobre centavos enteros del servidor. */
function formatearTotal(totalCentavos: number): string {
  return new Intl.NumberFormat('es-EC', {
    style: 'currency',
    currency: 'USD',
  }).format(totalCentavos / 100);
}

function estadoPedidoBadge(estado: PedidoResumen['estado']) {
  switch (estado) {
    case 'entregado':
      return <Badge tone="ok">Entregado</Badge>;
    case 'listo':
      return <Badge tone="ok">Listo para retirar</Badge>;
    case 'en_preparacion':
      return <Badge tone="warning">En preparación</Badge>;
    case 'pendiente':
      return <Badge tone="warning">Pendiente</Badge>;
    case 'cancelado':
      return <Badge tone="error">Cancelado</Badge>;
  }
}

export function PanelPedidos() {
  const [state, setState] = useState<LoadState>({ kind: 'loading' });

  useEffect(() => {
    let active = true;
    void (async () => {
      const result = await llamar<PedidosResponse>('yo/pedidos', {
        method: 'GET',
        base: 'clientes',
      });
      if (!active) return;
      if (result.ok) {
        setState({ kind: 'ready', pedidos: result.data.pedidos });
        return;
      }
      if (esSesionTerminada(result)) {
        setState({ kind: 'unauth' });
        return;
      }
      if (result.status === 403) {
        setState({ kind: 'forbidden', message: result.error.mensaje });
        return;
      }
      setState({ kind: 'error', message: result.error.mensaje });
    })();
    return () => {
      active = false;
    };
  }, []);

  if (state.kind === 'loading')
    return (
      <AccountShell title="Mis pedidos" size="wide" nav={NAV}>
        <Cargando>Cargando tu historial de pedidos…</Cargando>
      </AccountShell>
    );

  if (state.kind === 'unauth')
    return (
      <AccountShell
        title="Inicia sesión para ver tus pedidos"
        intro="Tu historial aparece al entrar con tu cuenta."
        nav={construirNav(null, '/pedidos')}
      >
        <p className="acciones">
          <a className="boton" href="/acceso?volver=/pedidos">
            Iniciar sesión
          </a>
          <a className="boton boton-secundario" href="/menu">
            Ver la carta
          </a>
        </p>
      </AccountShell>
    );

  if (state.kind === 'forbidden')
    return (
      <AccountShell
        title="Acceso no permitido"
        size="medium"
        nav={[{ href: '/cuenta', label: 'Mi cuenta' }]}
      >
        <StatusMessage kind="error">{state.message}</StatusMessage>
        <p className="cuenta-alternativa">
          <a href="/cuenta">Volver a mi cuenta</a>
        </p>
      </AccountShell>
    );

  if (state.kind === 'error')
    return (
      <AccountShell title="Mis pedidos" size="wide" nav={NAV}>
        <StatusMessage kind="error">{state.message}</StatusMessage>
      </AccountShell>
    );

  return (
    <AccountShell
      title="Mis pedidos"
      intro="Aquí aparecen tus pedidos ordenados del más reciente al más antiguo."
      size="wide"
      nav={NAV}
    >
      {state.pedidos.length === 0 ? (
        <section className="vacio-tarjeta" aria-label="Sin pedidos">
          <span className="vacio-icono" aria-hidden="true">
            <Icono nombre="taza" tamano={28} />
          </span>
          <h2 style={{ marginTop: 0 }}>Todavía no tienes pedidos</h2>
          <p>
            Cuando realices pedidos en la cafetería, los verás aquí con su fecha, total y estado
            actual.
          </p>
          <a className="boton boton-secundario" href="/cuenta">
            Volver a mi cuenta
          </a>
        </section>
      ) : (
        <div
          tabIndex={0}
          role="region"
          aria-labelledby="tabla-pedidos-titulo"
          className="tabla-envoltura"
        >
          <table className="tabla-personal">
            <caption id="tabla-pedidos-titulo">
              Historial de pedidos ({state.pedidos.length})
            </caption>
            <thead>
              <tr>
                <th scope="col">Fecha</th>
                <th scope="col">Total</th>
                <th scope="col">Estado</th>
                <th scope="col">Seguimiento</th>
              </tr>
            </thead>
            <tbody>
              {state.pedidos.map((pedido) => (
                <tr key={pedido.id}>
                  <th scope="row">{formatearFecha(pedido.fecha)}</th>
                  <td data-etiqueta="Total">{formatearTotal(pedido.totalCentavos)}</td>
                  <td data-etiqueta="Estado">{estadoPedidoBadge(pedido.estado)}</td>
                  <td data-etiqueta="Seguimiento">
                    <a className="boton boton-secundario" href={`/pedido/${pedido.id}`}>
                      Ver pedido
                    </a>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
        </div>
      )}
    </AccountShell>
  );
}
