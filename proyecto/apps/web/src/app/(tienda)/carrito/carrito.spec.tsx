// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor, within } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type {
  CarritoHttp,
  LineaCarritoHttp,
} from '../../../../../../packages/contracts/src/carrito.ts';
import { mockApi, type MockReply } from '../../../test/api-mock.ts';
import { CarritoVista } from './carrito-vista.tsx';

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const SESION: MockReply = { body: { rol: 'cliente', csrf: 'tok-csrf' } };

const cafe: LineaCarritoHttp = {
  productoId: 'cafe',
  nombre: 'Café americano',
  cantidad: 2,
  precioBaseCentavos: 250,
  subtotalCentavos: 500,
  descuentoCentavos: 100,
  totalCentavos: 400,
  promociones: [{ promocionId: 'nav', nombre: 'Navidad', descuentoCentavos: 100 }],
  avisos: [],
};

function carrito(cambios: Partial<CarritoHttp> = {}): CarritoHttp {
  return {
    lineas: [cafe],
    subtotalCentavos: 500,
    descuentoCentavos: 100,
    totalCentavos: 400,
    avisos: [],
    confirmable: true,
    puedeDeshacer: false,
    version: 3,
    ...cambios,
  };
}

const vivo = () => document.querySelector('[aria-live="polite"]')?.textContent ?? '';

describe('CarritoVista (T022, T023)', () => {
  it('sin sesión invita a iniciar sesión y volver al carrito', async () => {
    mockApi({
      sesion: { status: 401, body: { codigo: 'sesion_requerida', mensaje: 'Inicia sesión.' } },
    });
    render(<CarritoVista />);
    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión para ver tu carrito' }),
    ).toBeTruthy();
    // La cabecera compartida también ofrece «Iniciar sesión»: se mira el del contenido principal.
    const principal = within(screen.getByRole('main'));
    expect(principal.getByRole('link', { name: 'Iniciar sesión' }).getAttribute('href')).toBe(
      '/acceso?volver=/carrito',
    );
  });

  it('una cuenta de personal no tiene carrito', async () => {
    mockApi({ sesion: { body: { rol: 'personal', csrf: 'x' } } });
    render(<CarritoVista />);
    expect(
      await screen.findByRole('heading', { name: 'El carrito es para cuentas de cliente' }),
    ).toBeTruthy();
  });

  it('un carrito vacío invita a ver el menú', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': {
        body: carrito({
          lineas: [],
          subtotalCentavos: 0,
          descuentoCentavos: 0,
          totalCentavos: 0,
          confirmable: false,
        }),
      },
    });
    render(<CarritoVista />);
    expect(await screen.findByRole('heading', { name: 'Tu carrito está vacío' })).toBeTruthy();
    expect(screen.getByRole('link', { name: 'Ver el menú' }).getAttribute('href')).toBe('/menu');
  });

  it('US1.4: muestra el precio original tachado, el descuento con su promoción y el total', async () => {
    mockApi({ sesion: SESION, '/api/carrito': { body: carrito() } });
    render(<CarritoVista />);
    expect(await screen.findByRole('heading', { name: 'Café americano' })).toBeTruthy();
    const linea = screen.getByRole('heading', { name: 'Café americano' }).closest('li')!;
    expect(linea.querySelector('del')?.textContent).toMatch(/Precio sin descuento: .*5[.,]00/);
    expect(linea.textContent).toMatch(/Navidad: −.*1[.,]00/);
    expect(linea.querySelector('strong')?.textContent).toMatch(/4[.,]00/);
    expect(screen.getByText('Total').nextElementSibling?.textContent).toMatch(/4[.,]00/);
    expect(screen.getByRole('link', { name: 'Continuar al pago' })).toBeTruthy();
  });

  it('los botones de cantidad tienen nombre propio y envían la cantidad con CSRF', async () => {
    const api = mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito() },
      '/api/carrito/lineas/cafe': {
        body: carrito({ lineas: [{ ...cafe, cantidad: 3 }], totalCentavos: 600 }),
      },
    });
    render(<CarritoVista />);
    const mas = (await screen.findByRole('button', {
      name: 'Añadir una unidad de Café americano',
    })) as HTMLButtonElement;
    fireEvent.click(mas);
    // Mientras se guarda no se deshabilita: en el navegador un botón deshabilitado pierde el foco.
    expect(mas.getAttribute('aria-disabled')).toBe('true');
    expect(mas.disabled).toBe(false);
    await waitFor(() => expect(vivo()).toMatch(/Cantidad de Café americano: 3\. Total: .*6[.,]00/));
    const llamada = api.find((c) => c.ruta === '/api/carrito/lineas/cafe');
    expect(llamada?.method).toBe('PUT');
    expect(llamada?.body).toEqual({ cantidad: 3 });
    expect(llamada?.headers['x-csrf-token']).toBe('tok-csrf');
  });

  it('quitar con «−» en la última unidad pide cantidad 0', async () => {
    const api = mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito({ lineas: [{ ...cafe, cantidad: 1 }] }) },
      '/api/carrito/lineas/cafe': {
        body: carrito({ lineas: [], puedeDeshacer: true, confirmable: false }),
      },
    });
    render(<CarritoVista />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Quitar una unidad de Café americano' }),
    );
    await waitFor(() =>
      expect(api.some((c) => c.method === 'PUT' && c.body?.['cantidad'] === 0)).toBe(true),
    );
  });

  it('US1.5: quitar lleva el foco a «Deshacer», y deshacer restaura el producto', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': (c) => ({ body: c.method === 'DELETE' ? carrito() : carrito() }),
      '/api/carrito/lineas/cafe': {
        body: carrito({ lineas: [], puedeDeshacer: true, confirmable: false, totalCentavos: 0 }),
      },
      '/api/carrito/deshacer': { body: carrito() },
    });
    render(<CarritoVista />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Quitar Café americano del carrito' }),
    );
    const deshacer = await screen.findByRole('button', { name: 'Deshacer la última eliminación' });
    await waitFor(() => expect(document.activeElement).toBe(deshacer));
    expect(vivo()).toMatch(/Quitaste Café americano/);
    fireEvent.click(deshacer);
    expect(await screen.findByRole('heading', { name: 'Café americano' })).toBeTruthy();
    await waitFor(() => expect(document.activeElement?.textContent).toBe('Productos'));
  });

  it('US3: los avisos se ven en su línea, se anuncian y bloquean el pago con explicación', async () => {
    const agotado = { tipo: 'agotado' as const, productoId: 'cafe', bloquea: true };
    const precio = {
      tipo: 'cambio_precio' as const,
      productoId: 'cafe',
      bloquea: false,
      precioAnteriorCentavos: 200,
      precioNuevoCentavos: 250,
    };
    mockApi({
      sesion: SESION,
      '/api/carrito': {
        body: carrito({
          lineas: [{ ...cafe, avisos: [agotado, precio] }],
          avisos: [agotado, precio],
          confirmable: false,
        }),
      },
    });
    render(<CarritoVista />);
    expect(await screen.findByText(/Se agotó\. Quítalo para poder pagar\./)).toBeTruthy();
    expect(screen.getByText(/antes .*2[.,]00, ahora .*2[.,]50/)).toBeTruthy();
    expect(vivo()).toMatch(/Tu carrito tiene 2 avisos/);
    const pagar = screen.getByRole('button', { name: 'Continuar al pago' });
    expect((pagar as HTMLButtonElement).disabled).toBe(true);
    expect(
      document.getElementById(pagar.getAttribute('aria-describedby') ?? '')?.textContent,
    ).toMatch(/Resuelve los avisos/);
  });

  it('un producto retirado no tiene precio ni se puede aumentar', async () => {
    const retirado: LineaCarritoHttp = {
      productoId: 'x',
      cantidad: 1,
      subtotalCentavos: 0,
      descuentoCentavos: 0,
      totalCentavos: 0,
      promociones: [],
      avisos: [{ tipo: 'retirado', productoId: 'x', bloquea: true }],
    };
    mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito({ lineas: [retirado], confirmable: false }) },
    });
    render(<CarritoVista />);
    expect(
      await screen.findByRole('heading', { name: 'Producto que ya no está en el menú' }),
    ).toBeTruthy();
    expect(screen.getByText('Sin precio')).toBeTruthy();
    const mas = screen.getByRole('button', {
      name: 'Añadir una unidad de un producto que ya no está en el menú',
    }) as HTMLButtonElement;
    expect(mas.disabled).toBe(true);
  });

  it('T023: el cupón vacío se explica en su campo; uno válido muestra su estado y se puede quitar', async () => {
    const api = mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito() },
      '/api/carrito/cupon': (c) =>
        c.method === 'PUT'
          ? {
              body: carrito({
                codigoCupon: 'NAVIDAD',
                cupon: { estado: 'monto_minimo', faltanteCentavos: 150 },
              }),
            }
          : { body: carrito() },
    });
    render(<CarritoVista />);
    fireEvent.click(await screen.findByRole('button', { name: 'Aplicar cupón' }));
    expect(screen.getByText('Escribe el código del cupón.')).toBeTruthy();
    expect(screen.getByLabelText('Código de cupón').getAttribute('aria-invalid')).toBe('true');
    expect(api.some((c) => c.ruta === '/api/carrito/cupon')).toBe(false);

    fireEvent.change(screen.getByLabelText('Código de cupón'), { target: { value: ' navidad ' } });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar cupón' }));
    // El texto está visible junto al campo y también se anuncia en la región polite.
    await waitFor(() =>
      expect(document.getElementById('estado-cupon')?.textContent).toMatch(
        /NAVIDAD.*Te faltan .*1[.,]50 para usar este cupón\./,
      ),
    );
    expect(vivo()).toMatch(/Te faltan .*1[.,]50 para usar este cupón\./);
    expect(screen.getByLabelText('Código de cupón').getAttribute('aria-describedby')).toBe(
      'estado-cupon',
    );
    expect(api.find((c) => c.ruta === '/api/carrito/cupon')?.body).toEqual({
      codigo: 'navidad',
    });
    fireEvent.click(screen.getByRole('button', { name: 'Quitar cupón' }));
    await waitFor(() => expect(screen.queryByRole('button', { name: 'Quitar cupón' })).toBeNull());
  });

  it('demasiados intentos de cupón muestra el error de la API', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito() },
      '/api/carrito/cupon': {
        status: 429,
        headers: { 'retry-after': '900' },
        body: {
          codigo: 'demasiados_intentos_cupon',
          mensaje: 'Demasiados intentos. Vuelve a intentarlo en 15 minutos.',
        },
      },
    });
    render(<CarritoVista />);
    fireEvent.change(await screen.findByLabelText('Código de cupón'), {
      target: { value: 'ADIVINA' },
    });
    fireEvent.click(screen.getByRole('button', { name: 'Aplicar cupón' }));
    expect((await screen.findByRole('alert')).textContent).toMatch(/15 minutos/);
  });

  it('un ajuste de cantidad se explica de forma visible', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito() },
      '/api/carrito/lineas/cafe': {
        body: carrito({ ajuste: { productoId: 'cafe', cantidad: 2, motivo: 'existencias' } }),
      },
    });
    render(<CarritoVista />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Añadir una unidad de Café americano' }),
    );
    expect(
      await screen.findByText('Dejamos 2 de Café americano: son las que quedan.'),
    ).toBeTruthy();
  });

  it('si la sesión caduca durante un cambio, invita a iniciar sesión', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': { body: carrito() },
      '/api/carrito/lineas/cafe': {
        status: 401,
        body: { codigo: 'sesion_requerida', mensaje: 'Inicia sesión.' },
      },
    });
    render(<CarritoVista />);
    fireEvent.click(
      await screen.findByRole('button', { name: 'Añadir una unidad de Café americano' }),
    );
    expect(
      await screen.findByRole('heading', { name: 'Inicia sesión para ver tu carrito' }),
    ).toBeTruthy();
  });

  it('un fallo al cargar se explica y permite reintentar', async () => {
    let intentos = 0;
    mockApi({
      sesion: SESION,
      '/api/carrito': () => (++intentos === 1 ? { fail: true } : { body: carrito() }),
    });
    render(<CarritoVista />);
    expect((await screen.findByRole('alert')).textContent).toMatch(/Revisa tu conexión/);
    fireEvent.click(screen.getByRole('button', { name: 'Volver a intentarlo' }));
    expect(await screen.findByRole('heading', { name: 'Café americano' })).toBeTruthy();
  });

  it('con el carrito desactivado (404) lo explica sin datos técnicos', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': { status: 404, body: { codigo: 'no_encontrado', mensaje: 'Not Found' } },
    });
    render(<CarritoVista />);
    expect((await screen.findByRole('alert')).textContent).toMatch(
      /El carrito no está disponible por ahora/,
    );
  });

  it('vaciar el carrito lo deja vacío con opción de deshacer', async () => {
    mockApi({
      sesion: SESION,
      '/api/carrito': (c) => ({
        body:
          c.method === 'DELETE'
            ? carrito({ lineas: [], puedeDeshacer: true, confirmable: false })
            : carrito(),
      }),
    });
    render(<CarritoVista />);
    fireEvent.click(await screen.findByRole('button', { name: 'Vaciar el carrito' }));
    expect(await screen.findByRole('heading', { name: 'Tu carrito está vacío' })).toBeTruthy();
    expect(screen.getByRole('button', { name: 'Deshacer la última eliminación' })).toBeTruthy();
  });
});
