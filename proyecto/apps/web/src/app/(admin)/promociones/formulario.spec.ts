import { describe, expect, it } from 'vitest';
import type { PromocionHttp } from '../../../../../../packages/contracts/src/promociones.ts';
import {
  FORMULARIO_VACIO,
  aCentavos,
  aEntrada,
  accionesPara,
  claveDeCampoApi,
  desdePromocion,
  describirAlcance,
  describirValor,
  fechaLegible,
  type FormularioPromocion,
} from './formulario.ts';

const base: FormularioPromocion = {
  ...FORMULARIO_VACIO,
  nombre: ' Navidad en bebidas ',
  porcentaje: '20',
  categoriaIds: ['cat-calientes'],
  inicio: '2026-12-20T08:00',
  fin: '2026-12-26T00:00',
};

const guardada: PromocionHttp = {
  id: 'p1',
  nombre: 'Navidad',
  valor: { tipo: 'porcentaje', puntosBasicos: 1250 },
  alcance: { productoIds: ['cafe'], categoriaIds: [], menuIds: ['desayuno'] },
  inicio: '2026-12-20T13:00:00.000Z',
  fin: '2026-12-26T05:00:00.000Z',
  inicioLocal: '2026-12-20T08:00',
  finLocal: '2026-12-26T00:00',
  etiquetaFestividad: 'Navidad',
  prioridad: 5,
  acumulable: true,
  montoMinimoCentavos: 1000,
  cupon: { codigo: 'NAVIDAD', limiteUsos: 100 },
  usos: 3,
  estado: 'activa',
  version: 2,
};

describe('importes y porcentajes', () => {
  it.each([
    ['1,50', 150],
    ['1.5', 150],
    ['$ 2', 200],
    ['0,05', 5],
    [' 20 ', 2000],
  ])('%s → %d', (texto, esperado) => expect(aCentavos(texto)).toBe(esperado));

  it.each(['', 'abc', '1,555', '-1', '1,2,3'])('rechaza «%s»', (texto) =>
    expect(aCentavos(texto)).toBeUndefined(),
  );
});

describe('aEntrada: del formulario al cuerpo de la API', () => {
  it('porcentaje con categoría y valores por defecto', () => {
    expect(aEntrada(base)).toEqual({
      ok: true,
      entrada: {
        nombre: 'Navidad en bebidas',
        valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
        alcance: { productoIds: [], categoriaIds: ['cat-calientes'], menuIds: [] },
        inicio: '2026-12-20T08:00',
        fin: '2026-12-26T00:00',
        prioridad: 0,
        acumulable: false,
      },
    });
  });

  it('monto fijo, N×M y combo', () => {
    const monto = aEntrada({ ...base, tipo: 'monto_fijo', monto: '0,50' });
    expect(monto.ok && monto.entrada.valor).toEqual({ tipo: 'monto_fijo', centavos: 50 });
    const nxm = aEntrada({ ...base, tipo: 'nxm', lleva: '3', paga: '2' });
    expect(nxm.ok && nxm.entrada.valor).toEqual({ tipo: 'nxm', lleva: 3, paga: 2 });
    const combo = aEntrada({
      ...base,
      tipo: 'combo',
      precioCombo: '4,50',
      combo: [
        { productoId: 'cafe', cantidad: '1' },
        { productoId: 'sanduche', cantidad: '1' },
        { productoId: '', cantidad: '1' },
      ],
    });
    expect(combo.ok && combo.entrada.valor).toEqual({
      tipo: 'combo',
      productos: [
        { productoId: 'cafe', cantidad: 1 },
        { productoId: 'sanduche', cantidad: 1 },
      ],
      precioCentavos: 450,
    });
  });

  it('opcionales: etiqueta, prioridad, acumulable, monto mínimo y cupón con límite', () => {
    const r = aEntrada({
      ...base,
      etiqueta: ' Navidad ',
      prioridad: '7',
      acumulable: true,
      montoMinimo: '10',
      cupon: ' navidad ',
      limiteUsos: '100',
    });
    expect(r.ok && r.entrada).toMatchObject({
      etiquetaFestividad: 'Navidad',
      prioridad: 7,
      acumulable: true,
      montoMinimoCentavos: 1000,
      cupon: { codigo: 'navidad', limiteUsos: 100 },
    });
  });

  it('devuelve todos los números ilegibles a la vez, con el campo que los corrige', () => {
    const r = aEntrada({
      ...base,
      porcentaje: 'veinte',
      prioridad: 'alta',
      montoMinimo: 'x',
      limiteUsos: '1,5',
    });
    expect(r.ok).toBe(false);
    if (!r.ok)
      expect(r.errores.map((e) => e.clave)).toEqual([
        'porcentaje',
        'prioridad',
        'montoMinimo',
        'limiteUsos',
        'cupon',
      ]);
  });

  it.each([
    [{ tipo: 'monto_fijo' as const, monto: '' }, 'monto'],
    [{ tipo: 'nxm' as const, lleva: 'dos' }, 'lleva'],
    [{ tipo: 'nxm' as const, paga: '' }, 'paga'],
    [{ tipo: 'combo' as const, precioCombo: '' }, 'precioCombo'],
    [
      { tipo: 'combo' as const, precioCombo: '4', combo: [{ productoId: 'cafe', cantidad: 'x' }] },
      'combo',
    ],
  ])('señala el campo del valor que falta: %j → %s', (cambios, clave) => {
    const r = aEntrada({ ...base, ...cambios });
    expect(!r.ok && r.errores[0]?.clave).toBe(clave);
  });
});

describe('desdePromocion: editar una promoción guardada', () => {
  it('rellena el formulario y vuelve a dar la misma entrada', () => {
    const f = desdePromocion(guardada);
    expect(f).toMatchObject({
      porcentaje: '12,50',
      inicio: '2026-12-20T08:00',
      montoMinimo: '10',
      cupon: 'NAVIDAD',
      limiteUsos: '100',
      prioridad: '5',
    });
    const r = aEntrada(f);
    expect(r.ok && r.entrada.valor).toEqual(guardada.valor);
    expect(r.ok && r.entrada.alcance).toEqual(guardada.alcance);
  });

  it('otros tipos y sin opcionales', () => {
    const sinOpcionales: PromocionHttp = {
      id: guardada.id,
      nombre: guardada.nombre,
      alcance: guardada.alcance,
      inicio: guardada.inicio,
      fin: guardada.fin,
      inicioLocal: guardada.inicioLocal,
      finLocal: guardada.finLocal,
      prioridad: 0,
      acumulable: false,
      usos: 0,
      estado: 'pausada',
      version: 1,
      valor: {
        tipo: 'combo',
        productos: [{ productoId: 'cafe', cantidad: 2 }],
        precioCentavos: 500,
      },
    };
    expect(desdePromocion(sinOpcionales)).toMatchObject({
      tipo: 'combo',
      combo: [{ productoId: 'cafe', cantidad: '2' }],
      precioCombo: '5',
      etiqueta: '',
      montoMinimo: '',
      cupon: '',
      limiteUsos: '',
    });
    expect(
      desdePromocion({ ...sinOpcionales, valor: { tipo: 'nxm', lleva: 3, paga: 2 } }),
    ).toMatchObject({ lleva: '3', paga: '2' });
    expect(
      desdePromocion({ ...sinOpcionales, valor: { tipo: 'monto_fijo', centavos: 75 } }).monto,
    ).toBe('0,75');
  });
});

describe('errores de la API → campo del formulario', () => {
  it.each([
    ['nombre', 'porcentaje', 'nombre'],
    ['inicio', 'porcentaje', 'inicio'],
    ['alcance', 'porcentaje', 'alcance'],
    ['alcance.productoIds', 'porcentaje', 'alcance'],
    ['etiquetaFestividad', 'porcentaje', 'etiqueta'],
    ['montoMinimoCentavos', 'porcentaje', 'montoMinimo'],
    ['cupon.codigo', 'porcentaje', 'cupon'],
    ['cupon.limiteUsos', 'porcentaje', 'limiteUsos'],
    ['valor.productos', 'combo', 'combo'],
    ['valor.precioCentavos', 'combo', 'precioCombo'],
    ['valor.lleva', 'nxm', 'lleva'],
    ['valor.paga', 'nxm', 'paga'],
    ['valor', 'porcentaje', 'porcentaje'],
    ['valor', 'monto_fijo', 'monto'],
    ['valor', 'nxm', 'lleva'],
    ['valor.puntosBasicos', 'porcentaje', 'porcentaje'],
    ['prioridad', 'porcentaje', 'prioridad'],
    ['desconocido', 'porcentaje', 'nombre'],
  ] as const)('%s (%s) → %s', (campo, tipo, clave) =>
    expect(claveDeCampoApi(campo, tipo)).toBe(clave),
  );
});

describe('textos', () => {
  const nombres = new Map([
    ['cafe', 'Café americano'],
    ['desayuno', 'Desayunos'],
  ]);

  it('describe cada tipo de descuento en palabras', () => {
    expect(describirValor({ tipo: 'porcentaje', puntosBasicos: 2000 }, nombres)).toBe(
      '20 % de descuento',
    );
    expect(describirValor({ tipo: 'monto_fijo', centavos: 50 }, nombres)).toMatch(
      /0[.,]50 menos por unidad/,
    );
    expect(describirValor({ tipo: 'nxm', lleva: 2, paga: 1 }, nombres)).toBe('Lleva 2 y paga 1');
    expect(
      describirValor(
        {
          tipo: 'combo',
          productos: [
            { productoId: 'cafe', cantidad: 1 },
            { productoId: 'x', cantidad: 2 },
          ],
          precioCentavos: 450,
        },
        nombres,
      ),
    ).toMatch(/^1 × Café americano \+ 2 × producto sin nombre por .*4[.,]50$/);
  });

  it('la fecha local se muestra tal cual, sin cambiar de zona horaria', () => {
    expect(fechaLegible('2026-12-20T08:00')).toMatch(/20 dic.* 2026.* 08:00/);
    expect(fechaLegible('no-es-fecha')).toBe('no-es-fecha');
  });

  it('describe el alcance con nombres', () => {
    expect(describirAlcance(guardada, nombres)).toBe(
      'Se aplica a menús: Desayunos; productos: Café americano.',
    );
    expect(
      describirAlcance({ alcance: { productoIds: [], categoriaIds: ['c'], menuIds: [] } }, nombres),
    ).toBe('Se aplica a categorías: c.');
    expect(
      describirAlcance({ alcance: { productoIds: [], categoriaIds: [], menuIds: [] } }, nombres),
    ).toBe('Sin alcance definido.');
  });

  it('acciones por estado: archivar es definitivo', () => {
    expect(accionesPara('activa')).toEqual(['pausar', 'archivar']);
    expect(accionesPara('pausada')).toEqual(['reanudar', 'archivar']);
    expect(accionesPara('archivada')).toEqual([]);
  });
});
