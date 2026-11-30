import { describe, expect, it } from 'vitest';
import {
  calcularResumenCambios,
  construirInstantanea,
  validarMenuParaPublicacion,
} from '../../apps/api/src/modules/catalogo/version-diff.js';
import type { MenuEditableParaVersion } from '../../apps/api/src/modules/catalogo/version-diff.js';

const baseMenu = (): MenuEditableParaVersion => ({
  id: 'm1',
  nombre: 'Menú mañana [Ensayo]',
  descripcion: 'Descripción de ensayo',
  horarios: [{ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }],
  categorias: [{ id: 'c1', nombre: 'Bebidas', orden: 0 }],
  productos: [
    {
      id: 'p1',
      categoriaId: 'c1',
      nombre: 'Café [Ensayo]',
      descripcion: 'Taza de ensayo',
      precioCentavos: 250,
      imagenId: 'img-1',
      imagenNombre: '11111111-1111-4111-8111-111111111111.png',
      textoAlternativo: 'Taza de café filtrado de ensayo',
      alergenos: [],
      orden: 0,
    },
  ],
});

describe('T006 — validación de publicación, instantáneas y diff de versiones', () => {
  it('bloquea la publicación si faltan imagen, texto alternativo o alérgenos (FR-004)', () => {
    const incompleto = baseMenu();
    incompleto.productos[0] = {
      ...incompleto.productos[0]!,
      imagenId: null,
      imagenNombre: null,
      textoAlternativo: '   ',
      alergenos: null,
    };
    const errores = validarMenuParaPublicacion(incompleto);
    expect(errores).toHaveLength(3);
    expect(errores.map((e) => e.campo)).toEqual([
      'producto.p1.imagenId',
      'producto.p1.textoAlternativo',
      'producto.p1.alergenos',
    ]);
  });

  it('bloquea publicar un menú sin productos y acepta uno completo (incluyendo alergenos = [])', () => {
    const vacio = baseMenu();
    vacio.productos = [];
    expect(validarMenuParaPublicacion(vacio)).toHaveLength(1);
    expect(validarMenuParaPublicacion(baseMenu())).toEqual([]);
  });

  it('ordena los alérgenos para que su orden de captura no cuente como cambio', () => {
    const menu = baseMenu();
    menu.productos[0] = { ...menu.productos[0]!, alergenos: ['leche', 'gluten'] };
    expect(construirInstantanea(menu).categorias[0]!.productos[0]!.alergenos).toEqual([
      'gluten',
      'leche',
    ]);
  });

  it('calcula publicación inicial, cambios de precio/producto y restauraciones', () => {
    const v1 = construirInstantanea(baseMenu());
    expect(calcularResumenCambios(null, v1)).toEqual({
      tipo: 'publicacion_inicial',
      restauradaDesdeVersion: null,
      cambios: [],
    });

    const editado = baseMenu();
    editado.productos[0] = { ...editado.productos[0]!, precioCentavos: 300 };
    const v2 = construirInstantanea(editado);
    const diff = calcularResumenCambios(v1, v2);
    expect(diff.tipo).toBe('actualizacion');
    expect(diff.cambios).toContainEqual({
      entidad: 'producto',
      id: 'p1',
      nombre: 'Café [Ensayo]',
      campo: 'precioCentavos',
      antes: 250,
      despues: 300,
    });

    const restaurado = calcularResumenCambios(v2, v1, 1);
    expect(restaurado.tipo).toBe('restauracion');
    expect(restaurado.restauradaDesdeVersion).toBe(1);
    expect(restaurado.cambios[0]?.despues).toBe(250);
  });
});
