// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { EVENTO_CARRITO } from '../../../components/carrito-eventos.ts';
import { mockApi, mockLocation } from '../../../test/api-mock.ts';
import { BotonAgregar } from './boton-agregar.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const carrito = (cantidad: number, extra: Record<string, unknown> = {}) => ({
  lineas: [{ productoId: 'cafe', cantidad }],
  subtotalCentavos: 0,
  descuentoCentavos: 0,
  totalCentavos: 0,
  avisos: [],
  confirmable: true,
  puedeDeshacer: false,
  version: 1,
  ...extra,
});

const pulsar = async () =>
  fireEvent.click(await screen.findByRole('button', { name: 'Agregar Café americano al carrito' }));

describe('BotonAgregar (T020)', () => {
  it('tiene un nombre propio que contiene el texto visible «Agregar» (WCAG 2.5.3)', () => {
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    const boton = screen.getByRole('button', { name: 'Agregar Café americano al carrito' });
    expect(boton.textContent).toBe('Agregar');
  });

  it('sin sesión lleva a iniciar sesión y vuelve al menú', async () => {
    mockApi({
      sesion: { status: 401, body: { codigo: 'sesion_requerida', mensaje: 'Inicia sesión.' } },
    });
    const ir = mockLocation();
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    await pulsar();
    await waitFor(() => expect(ir).toHaveBeenCalledWith('/acceso?volver=/menu'));
  });

  it('una cuenta de personal no puede pedir y se le explica', async () => {
    mockApi({ sesion: { body: { rol: 'personal', csrf: 'x' } } });
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    await pulsar();
    expect(await screen.findByText('Para pedir, entra con una cuenta de cliente.')).toBeTruthy();
  });

  it('añade una unidad con CSRF, lo confirma sin mover el foco y avisa a la cabecera', async () => {
    const llamadas = mockApi({
      sesion: { body: { rol: 'cliente', csrf: 'tok' } },
      '/api/carrito/lineas': { body: carrito(3) },
    });
    const oyente = vi.fn();
    window.addEventListener(EVENTO_CARRITO, oyente);
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    const boton = screen.getByRole('button', { name: 'Agregar Café americano al carrito' });
    boton.focus();
    fireEvent.click(boton);
    // Mientras agrega no se deshabilita: en el navegador un botón deshabilitado pierde el foco.
    expect(boton.getAttribute('aria-disabled')).toBe('true');
    expect((boton as HTMLButtonElement).disabled).toBe(false);
    const estado = await screen.findByRole('status');
    await waitFor(() =>
      expect(estado.textContent).toMatch(/Añadido\. Tienes 3 productos en el carrito\./),
    );
    expect(screen.getByRole('link', { name: 'Ver el carrito' }).getAttribute('href')).toBe(
      '/carrito',
    );
    expect(document.activeElement).toBe(boton);
    const llamada = llamadas.find((c) => c.ruta === '/api/carrito/lineas');
    expect(llamada?.method).toBe('POST');
    expect(llamada?.body).toEqual({ productoId: 'cafe', cantidad: 1 });
    expect(llamada?.headers['x-csrf-token']).toBe('tok');
    expect((oyente.mock.calls[0]?.[0] as CustomEvent).detail).toEqual({ unidades: 3 });
    window.removeEventListener(EVENTO_CARRITO, oyente);
  });

  it('con una sola unidad lo dice en singular', async () => {
    mockApi({
      sesion: { body: { rol: 'cliente', csrf: 'tok' } },
      '/api/carrito/lineas': { body: carrito(1) },
    });
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    await pulsar();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/Tienes 1 producto en/),
    );
  });

  it('si se limitó la cantidad explica por qué', async () => {
    mockApi({
      sesion: { body: { rol: 'cliente', csrf: 'tok' } },
      '/api/carrito/lineas': {
        body: carrito(20, {
          ajuste: { productoId: 'cafe', cantidad: 20, motivo: 'maximo_producto' },
        }),
      },
    });
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    await pulsar();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(
        'Dejamos 20 de Café americano: es el máximo por producto.',
      ),
    );
  });

  it('si el producto ya no se puede añadir muestra el mensaje de la API', async () => {
    mockApi({
      sesion: { body: { rol: 'cliente', csrf: 'tok' } },
      '/api/carrito/lineas': {
        status: 422,
        body: {
          codigo: 'producto_no_disponible',
          mensaje: 'El producto no está disponible ahora. Elige otro producto del menú.',
        },
      },
    });
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    await pulsar();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/no está disponible ahora/),
    );
    expect(screen.queryByRole('link', { name: 'Ver el carrito' })).toBeNull();
  });

  it('si falla la red lo dice y deja volver a intentarlo', async () => {
    mockApi({ sesion: { fail: true } });
    render(<BotonAgregar productoId="cafe" nombre="Café americano" />);
    await pulsar();
    await waitFor(() =>
      expect(screen.getByRole('status').textContent).toMatch(/Revisa tu conexión/),
    );
    expect(
      (
        screen.getByRole('button', {
          name: 'Agregar Café americano al carrito',
        }) as HTMLButtonElement
      ).disabled,
    ).toBe(false);
  });
});
