// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { ConfirmarPedidoVista } from './confirmar/confirmar-vista.tsx';
import { SeguimientoPedidoVista } from './[id]/seguimiento-vista.tsx';

const PEDIDO_ID = '11111111-1111-4111-8111-111111111111';

const DETALLE_BASE = {
  id: PEDIDO_ID,
  numero: 'P-000012',
  codigoRetiro: 'ACDE34',
  estado: 'pagado',
  estadoTexto: 'Pagado',
  version: 2,
  lineas: [
    {
      productoId: 'prod-1',
      nombre: 'Latte',
      descripcion: 'Espresso doble',
      cantidad: 1,
      precioUnitarioCentavos: 350,
      descuentoCentavos: 0,
      totalCentavos: 350,
      menuVersion: 1,
      promociones: [],
    },
  ],
  subtotalCentavos: 350,
  descuentoCentavos: 0,
  totalCentavos: 350,
  moneda: 'USD',
  cupon: null,
  creadoEn: '2026-12-02T12:00:00.000Z',
  cancelable: true,
  historial: [],
};

beforeEach(() => {
  window.sessionStorage.clear();
  HTMLDialogElement.prototype.showModal = function showModal() {
    this.setAttribute('open', '');
  };
  HTMLDialogElement.prototype.close = function close() {
    this.removeAttribute('open');
  };
});

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
});

describe('Pantallas del cliente — Confirmar y Seguimiento (T015, T021)', () => {
  it('conserva la misma Idempotency-Key en reintentos, muestra faltantes y confirma con código de retiro', async () => {
    const clavesUsadas: string[] = [];
    let intento = 0;

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'csrf-c' }), { status: 200 });
        }
        if (url.endsWith('/api/pedidos') && init?.method === 'POST') {
          const headers = init.headers as Record<string, string>;
          clavesUsadas.push(headers['idempotency-key'] ?? '');
          intento += 1;
          if (intento === 1) {
            return new Response(
              JSON.stringify({
                error: 'sin_existencias',
                mensaje: 'Falta stock.',
                productos: [{ productoId: 'p1', nombre: 'Croissant', disponibles: 0 }],
              }),
              { status: 422 },
            );
          }
          return new Response(JSON.stringify(DETALLE_BASE), { status: 201 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<ConfirmarPedidoVista />);
    const boton = await screen.findByRole('button', { name: 'Confirmar pedido' });

    fireEvent.click(boton);
    await waitFor(() => {
      expect(screen.getByText(/Croissant/)).toBeTruthy();
    });

    fireEvent.click(screen.getByRole('button', { name: 'Confirmar pedido' }));
    await waitFor(() => {
      expect(screen.getByText(/Pedido P-000012 confirmado/)).toBeTruthy();
      expect(screen.getByText('ACDE34')).toBeTruthy();
    });

    expect(clavesUsadas).toHaveLength(2);
    expect(clavesUsadas[0]).toBe(clavesUsadas[1]);
    expect(clavesUsadas[0]).not.toBe('');
  });

  it('muestra tiempo estimado en saturación 503', async () => {
    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        if (String(input).endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'csrf-c' }), { status: 200 });
        }
        if (String(input).endsWith('/api/pedidos') && init?.method === 'POST') {
          return new Response(JSON.stringify({ error: 'saturado', tiempoEsperaSegundos: 4 }), {
            status: 503,
          });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<ConfirmarPedidoVista />);
    fireEvent.click(await screen.findByRole('button', { name: 'Confirmar pedido' }));
    await waitFor(() => {
      expect(screen.getByText(/Tiempo estimado de espera: 4 segundos/)).toBeTruthy();
    });
  });

  it('SeguimientoPedidoVista actualiza por SSE con anuncio aria-live y permite cancelar en diálogo nativo', async () => {
    let estadoActual = { ...DETALLE_BASE };
    const listeners: Record<string, () => void> = {};

    class FakeEventSource {
      onopen: (() => void) | null = null;
      onerror: (() => void) | null = null;
      addEventListener(type: string, cb: () => void) {
        listeners[type] = cb;
      }
      close() {}
    }
    vi.stubGlobal('EventSource', FakeEventSource);

    vi.stubGlobal(
      'fetch',
      vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
        const url = String(input);
        if (url.endsWith('/api/auth/sesion')) {
          return new Response(JSON.stringify({ rol: 'cliente', csrf: 'csrf-c' }), { status: 200 });
        }
        if (url.endsWith(`/api/pedidos/${PEDIDO_ID}/cancelar`) && init?.method === 'POST') {
          estadoActual = {
            ...estadoActual,
            estado: 'cancelado',
            estadoTexto: 'Cancelado',
            cancelable: false,
            version: 3,
          };
          return new Response(JSON.stringify(estadoActual), { status: 200 });
        }
        if (url.endsWith(`/api/pedidos/${PEDIDO_ID}`)) {
          return new Response(JSON.stringify(estadoActual), { status: 200 });
        }
        return new Response('{}', { status: 404 });
      }),
    );

    render(<SeguimientoPedidoVista pedidoId={PEDIDO_ID} />);
    await waitFor(() => {
      expect(screen.getByText('Pedido P-000012')).toBeTruthy();
      expect(screen.getByText('ACDE34')).toBeTruthy();
    });

    // Evento SSE cambia el estado a listo sin recargar.
    estadoActual = {
      ...estadoActual,
      estado: 'listo',
      estadoTexto: 'Listo para retirar',
      version: 3,
    };
    await waitFor(() => {
      expect(listeners['estado']).toBeDefined();
    });
    listeners['estado']?.();

    await waitFor(() => {
      expect(screen.getByText(/Tu pedido P-000012 pasó a: Listo para retirar/)).toBeTruthy();
    });

    // Cancelar pedido desde el diálogo nativo.
    fireEvent.click(screen.getByRole('button', { name: 'Cancelar pedido' }));
    fireEvent.click(screen.getByRole('button', { name: 'Confirmar cancelación' }));
    await waitFor(() => {
      expect(screen.getByText(/Este pedido fue cancelado/)).toBeTruthy();
    });
  });
});
