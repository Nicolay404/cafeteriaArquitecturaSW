// @vitest-environment jsdom
import { useState } from 'react';
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it, vi } from 'vitest';
import type { MenuParaElegir } from './api-promociones.ts';
import { EditorPromocion } from './editor.tsx';
import { FORMULARIO_VACIO, aEntrada, type FormularioPromocion } from './formulario.ts';

afterEach(cleanup);

const MENUS: MenuParaElegir[] = [
  {
    id: 'm1',
    nombre: 'Carta',
    categorias: [
      {
        id: 'c1',
        nombre: 'Bebidas',
        productos: [
          { id: 'p1', nombre: 'Café', precioCentavos: 250 },
          { id: 'p2', nombre: 'Té', precioCentavos: 200 },
        ],
      },
    ],
  },
];

/** El editor es controlado: este arnés guarda el estado como lo hace el panel. */
function Arnes({
  inicial = FORMULARIO_VACIO,
  errores = {},
  menus = MENUS,
  onGuardar,
}: Readonly<{
  inicial?: FormularioPromocion;
  errores?: Record<string, string>;
  menus?: MenuParaElegir[];
  onGuardar: (f: FormularioPromocion) => void;
}>) {
  const [f, setF] = useState(inicial);
  return (
    <EditorPromocion
      modo="crear"
      formulario={f}
      errores={errores}
      menus={menus}
      enviando={false}
      cambiar={(clave, valor) => setF((x) => ({ ...x, [clave]: valor }))}
      onGuardar={() => onGuardar(f)}
      onCancelar={() => undefined}
    />
  );
}

const campo = (id: string) => document.getElementById(id) as HTMLInputElement;
const escribir = (id: string, valor: string) =>
  fireEvent.change(campo(id), { target: { value: valor } });
const guardar = () => fireEvent.click(screen.getByRole('button', { name: 'Crear promoción' }));

describe('EditorPromocion (T023)', () => {
  it('arma un combo con varias líneas, quitando una, y el alcance por menú y categoría', () => {
    const onGuardar = vi.fn();
    render(<Arnes onGuardar={onGuardar} />);
    fireEvent.click(screen.getByLabelText('Combo a precio fijo'));
    fireEvent.click(screen.getByRole('button', { name: 'Añadir otro producto' }));
    expect(screen.getAllByRole('button', { name: /^Quitar el producto/ })).toHaveLength(3);
    escribir('promo-combo-0-producto', 'p1');
    escribir('promo-combo-1-producto', 'p2');
    escribir('promo-combo-1-cantidad', '2');
    fireEvent.click(screen.getByRole('button', { name: 'Quitar el producto 3 del combo' }));
    escribir('promo-precio-combo', '4,50');
    escribir('promo-nombre', 'Desayuno');
    fireEvent.click(screen.getByLabelText('Todo el menú Carta'));
    fireEvent.click(screen.getByLabelText('Toda la categoría Bebidas'));
    fireEvent.click(screen.getByLabelText('Té'));
    fireEvent.click(screen.getByLabelText('Té'));
    expect(screen.getByText(/Elegidos: 2\./)).toBeTruthy();
    guardar();

    const r = aEntrada(onGuardar.mock.calls[0]?.[0] as FormularioPromocion);
    expect(r).toMatchObject({
      ok: true,
      entrada: {
        valor: {
          tipo: 'combo',
          productos: [
            { productoId: 'p1', cantidad: 1 },
            { productoId: 'p2', cantidad: 2 },
          ],
          precioCentavos: 450,
        },
        alcance: { productoIds: [], categoriaIds: ['c1'], menuIds: ['m1'] },
      },
    });
  });

  it('usa los campos propios de monto fijo y de lleva N, paga M', () => {
    const onGuardar = vi.fn();
    render(<Arnes onGuardar={onGuardar} />);
    fireEvent.click(screen.getByLabelText('Monto fijo por unidad'));
    escribir('promo-monto', '0,50');
    guardar();
    expect(aEntrada(onGuardar.mock.calls[0]?.[0] as FormularioPromocion)).toMatchObject({
      entrada: { valor: { tipo: 'monto_fijo', centavos: 50 } },
    });

    fireEvent.click(screen.getByLabelText('Lleva N, paga M'));
    escribir('promo-lleva', '3');
    escribir('promo-paga', '2');
    guardar();
    expect(aEntrada(onGuardar.mock.calls[1]?.[0] as FormularioPromocion)).toMatchObject({
      entrada: { valor: { tipo: 'nxm', lleva: 3, paga: 2 } },
    });
  });

  it('recoge las condiciones opcionales y el cupón', () => {
    const onGuardar = vi.fn();
    render(<Arnes onGuardar={onGuardar} />);
    escribir('promo-porcentaje', '10');
    escribir('promo-etiqueta', 'Navidad');
    escribir('promo-prioridad', '3');
    fireEvent.click(screen.getByLabelText('Se puede acumular con otras promociones'));
    escribir('promo-monto-minimo', '10');
    escribir('promo-cupon', 'NAVIDAD');
    escribir('promo-limite-usos', '50');
    escribir('promo-inicio', '2026-12-20T00:00');
    escribir('promo-fin', '2026-12-26T00:00');
    guardar();
    expect(aEntrada(onGuardar.mock.calls[0]?.[0] as FormularioPromocion)).toMatchObject({
      entrada: {
        etiquetaFestividad: 'Navidad',
        prioridad: 3,
        acumulable: true,
        montoMinimoCentavos: 1000,
        cupon: { codigo: 'NAVIDAD', limiteUsos: 50 },
        inicio: '2026-12-20T00:00',
        fin: '2026-12-26T00:00',
      },
    });
  });

  it('liga cada error a su campo y avisa si no hay menús', () => {
    render(
      <Arnes
        inicial={{ ...FORMULARIO_VACIO, tipo: 'combo' }}
        menus={[]}
        errores={{
          combo: 'Elige al menos dos productos.',
          alcance: 'Elige a qué se aplica.',
          inicio: 'Falta el inicio.',
        }}
        onGuardar={() => undefined}
      />,
    );
    expect(screen.getByText(/No hay menús en el catálogo/)).toBeTruthy();
    expect(campo('promo-combo-0-producto').getAttribute('aria-describedby')).toBe(
      'promo-combo-error',
    );
    expect(screen.getByText('Elige a qué se aplica.')).toBeTruthy();
    expect(campo('promo-inicio').getAttribute('aria-invalid')).toBe('true');
    expect(campo('promo-inicio').getAttribute('aria-describedby')).toBe(
      'promo-inicio-ayuda promo-inicio-error',
    );
  });
});
