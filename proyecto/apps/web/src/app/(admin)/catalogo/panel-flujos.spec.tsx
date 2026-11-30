// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { CatalogoAdminPanel } from './panel.tsx';

const menu = {
  id: 'm1',
  nombre: 'Carta [Ensayo]',
  descripcion: '',
  estado: 'publicado',
  versionActualNumero: 2,
  revision: 3,
  actualizadoEn: '2026-11-29T12:00:00Z',
};

const detalle = {
  menu,
  horarios: [],
  categorias: [{ id: 'c1', menuId: 'm1', nombre: 'Bebidas', orden: 0 }],
  productos: [],
};

const version = (numero: number, restauradaDesdeVersion: number | null) => ({
  id: `v${numero}`,
  numero,
  publicadaPor: 'admin-ensayo',
  publicadaEn: '2026-11-29T12:00:00Z',
  restauradaDesdeVersion,
  resumenCambios: { tipo: 'actualizacion', restauradaDesdeVersion, cambios: [] },
});

const registro = {
  id: 'a1',
  entidad: 'menu',
  entidadId: 'm1',
  accion: 'publicar',
  actorId: 'u1',
  actorRol: 'admin',
  antes: null,
  despues: null,
  creadoEn: '2026-11-29T12:00:00Z',
};

type Respuesta = { status: number; body?: unknown } | 'red';

/** Respuestas por «MÉTODO sufijo»; lo no listado responde con los datos de ensayo. */
let respuestas: Record<string, Respuesta>;
let enviados: string[];

const json = (body: unknown, status = 200) =>
  new Response(status === 204 ? null : JSON.stringify(body), { status });

beforeEach(() => {
  respuestas = {};
  enviados = [];
  vi.stubGlobal(
    'fetch',
    vi.fn(async (input: RequestInfo | URL, init?: RequestInit) => {
      const url = String(input).split('?')[0]!;
      const method = init?.method ?? 'GET';
      enviados.push(`${method} ${url}`);
      const clave = Object.keys(respuestas).find((k) => {
        const [m, sufijo] = k.split(' ');
        return m === method && url.endsWith(sufijo!);
      });
      if (clave) {
        const r = respuestas[clave]!;
        if (r === 'red') throw new TypeError('sin red');
        return json(r.body ?? {}, r.status);
      }
      if (url.endsWith('/api/auth/sesion')) {
        return json({ rol: 'admin', mfaVerificado: true, csrf: 'csrf-1' });
      }
      if (url.endsWith('/menus')) return json({ menus: [menu] });
      if (url.endsWith('/menus/m1')) return json(detalle);
      if (url.endsWith('/versiones')) return json({ versiones: [version(2, 1), version(1, null)] });
      if (url.endsWith('/auditoria')) return json({ registros: [registro] });
      return json({});
    }),
  );
});

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});

const pulsar = (name: string) => fireEvent.click(screen.getByRole('button', { name }));
const ver = async (texto: string | RegExp) =>
  expect((await screen.findAllByText(texto)).length).toBeGreaterThan(0);

async function abrirMenu() {
  render(<CatalogoAdminPanel />);
  fireEvent.click(await screen.findByRole('button', { name: 'Abrir menú' }));
  await screen.findByRole('button', { name: 'Publicar menú' });
}

describe('CatalogoAdminPanel — publicación, versiones y fallos', () => {
  it('publica, retira y restaura una versión anterior', async () => {
    await abrirMenu();
    await ver('Restaurada de v1');

    respuestas['POST /publicar'] = { status: 200, body: { version: version(3, null) } };
    pulsar('Publicar menú');
    await ver(/publicado como versión 3/);

    pulsar('Retirar menú');
    await ver('Menú retirado de la tienda.');

    pulsar('Restaurar versión 1');
    pulsar('Cancelar');
    expect(enviados.some((e) => e.endsWith('/restaurar'))).toBe(false);

    respuestas['POST /restaurar'] = { status: 200, body: { version: version(4, 1) } };
    pulsar('Restaurar versión 1');
    pulsar('Confirmar');
    await ver(/restaurada y publicada como versión 4/);
  });

  it('elimina una categoría tras confirmar', async () => {
    await abrirMenu();
    respuestas['DELETE /categorias/c1'] = { status: 204 };
    pulsar('Eliminar categoría');
    pulsar('Confirmar');
    await ver('Categoría «Bebidas» eliminada.');
  });

  it('ante un conflicto de edición ofrece recargar, y muestra los datos que faltan', async () => {
    await abrirMenu();
    respuestas['POST /publicar'] = {
      status: 409,
      body: { codigo: 'conflicto_edicion', mensaje: 'Otro administrador modificó el menú.' },
    };
    pulsar('Publicar menú');
    await ver('Otro administrador modificó el menú.');
    pulsar('Recargar menú actualizado');
    await waitFor(() =>
      expect(screen.queryByRole('button', { name: 'Recargar menú actualizado' })).toBeNull(),
    );

    respuestas['POST /publicar'] = {
      status: 422,
      body: { campos: [{ campo: 'productos', mensaje: 'Añade al menos un producto.' }] },
    };
    pulsar('Publicar menú');
    await ver('No se pudo completar la operación.');
    await ver('Añade al menos un producto.');
  });

  it('rechaza un precio inválido sin llamar a la API', async () => {
    await abrirMenu();
    fireEvent.change(screen.getByLabelText(/Nombre del producto/), {
      target: { value: 'Té [Ensayo]' },
    });
    fireEvent.change(screen.getByLabelText(/Precio en USD/), { target: { value: 'gratis' } });
    pulsar('Guardar producto');
    await ver(/Escribe un precio válido/);
    expect(enviados.some((e) => e.startsWith('POST') && e.endsWith('/productos'))).toBe(false);
  });

  it('explica los fallos de vista previa, guardado e imagen', async () => {
    await abrirMenu();
    respuestas['GET /previsualizacion'] = { status: 500 };
    pulsar('Previsualizar borrador');
    await ver('No pudimos generar la vista previa.');

    respuestas['GET /previsualizacion'] = 'red';
    pulsar('Previsualizar borrador');
    await ver('Error de red al previsualizar el borrador.');

    respuestas['POST /publicar'] = 'red';
    pulsar('Publicar menú');
    await ver('Error de red al guardar los cambios.');

    respuestas['POST /imagenes'] = 'red';
    fireEvent.change(document.getElementById('prod-imagen') as HTMLInputElement, {
      target: { files: [new File([new Uint8Array([1])], 'a.png', { type: 'image/png' })] },
    });
    await ver('Error de red al subir la imagen.');
  });

  it.each([
    [{ status: 500 } as Respuesta, 'No pudimos cargar el detalle del menú.'],
    ['red' as Respuesta, 'No pudimos conectar para cargar el menú.'],
  ])('avisa si no puede abrir el menú', async (respuesta, texto) => {
    respuestas['GET /menus/m1'] = respuesta;
    render(<CatalogoAdminPanel />);
    fireEvent.click(await screen.findByRole('button', { name: 'Abrir menú' }));
    await ver(texto);
  });

  it.each([
    ['GET /menus', 'No pudimos conectar para cargar los menús.'],
    ['GET /api/auth/sesion', 'Necesitas iniciar sesión como administrador'],
  ])('avisa si falla la carga inicial (%s)', async (clave, texto) => {
    respuestas[clave] = 'red';
    render(<CatalogoAdminPanel />);
    await ver(new RegExp(texto));
  });
});
