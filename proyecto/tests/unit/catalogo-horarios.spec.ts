import { describe, expect, it } from 'vitest';
import {
  evaluarVigenciaMenu,
  obtenerHoraLocal,
  proyectarMenuPublico,
} from '../../apps/api/src/modules/catalogo/horarios.js';
import type { MenuPublicadoCacheado } from '../../apps/api/src/modules/catalogo/horarios.js';

const TZ = 'America/Guayaquil';

describe('T004 — horarios y proyección pública del menú', () => {
  it('interpreta la hora local en America/Guayaquil (UTC-5)', () => {
    // 2026-11-30 es lunes; 13:30 UTC = 08:30 en Guayaquil.
    const local = obtenerHoraLocal(new Date('2026-11-30T13:30:00.000Z'), TZ);
    expect(local).toEqual({ diaSemana: 1, horaMinuto: '08:30' });
  });

  it('un menú sin horarios está vigente todo el día', () => {
    const res = evaluarVigenciaMenu([], new Date('2026-11-30T13:30:00.000Z'), TZ);
    expect(res).toEqual({ vigente: true, proximo: null });
  });

  it('indica cuándo estará disponible un menú fuera de horario (hoy, mañana u otro día)', () => {
    const desayuno = [{ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }];
    // Lunes 08:30 local -> vigente
    expect(evaluarVigenciaMenu(desayuno, new Date('2026-11-30T13:30:00.000Z'), TZ).vigente).toBe(
      true,
    );
    // Lunes 06:15 local -> hoy de 07:00 a 11:00
    const antes = evaluarVigenciaMenu(desayuno, new Date('2026-11-30T11:15:00.000Z'), TZ);
    expect(antes.vigente).toBe(false);
    expect(antes.proximo?.proximaDisponibilidadTexto).toBe('Disponible hoy de 07:00 a 11:00');
    // Lunes 12:00 local -> próximo lunes
    const despues = evaluarVigenciaMenu(desayuno, new Date('2026-11-30T17:00:00.000Z'), TZ);
    expect(despues.vigente).toBe(false);
    expect(despues.proximo?.proximaDisponibilidadTexto).toBe(
      'Disponible el lunes de 07:00 a 11:00',
    );
    // Domingo 10:00 local -> mañana de 07:00 a 11:00
    const domingo = evaluarVigenciaMenu(desayuno, new Date('2026-11-29T15:00:00.000Z'), TZ);
    expect(domingo.vigente).toBe(false);
    expect(domingo.proximo?.proximaDisponibilidadTexto).toBe('Disponible mañana de 07:00 a 11:00');
  });

  it('deduplica productos repetidos por categoría cuando dos menús se solapan, filtra alérgenos y marca agotados con texto', () => {
    const menu1: MenuPublicadoCacheado = {
      menuId: 'm1',
      versionNumero: 1,
      publicadaEn: '2026-11-29T10:00:00.000Z',
      instantanea: {
        menuId: 'm1',
        nombre: 'Desayuno [Ensayo]',
        descripcion: '',
        horarios: [{ diaSemana: 1, horaInicio: '07:00', horaFin: '11:00' }],
        categorias: [
          {
            id: 'c1',
            nombre: 'Bebidas',
            orden: 0,
            productos: [
              {
                id: 'p1',
                nombre: 'Café [Ensayo]',
                descripcion: 'Antiguo',
                precioCentavos: 200,
                imagenNombre: '11111111-1111-4111-8111-111111111111.png',
                textoAlternativo: 'Taza de ensayo',
                alergenos: [],
                orden: 0,
              },
              {
                id: 'p2',
                nombre: 'Latte [Ensayo]',
                descripcion: 'Con leche',
                precioCentavos: 300,
                imagenNombre: null,
                textoAlternativo: 'Vaso de ensayo',
                alergenos: ['leche'],
                orden: 1,
              },
            ],
          },
        ],
      },
    };
    const menu2: MenuPublicadoCacheado = {
      menuId: 'm2',
      versionNumero: 2,
      publicadaEn: '2026-11-30T10:00:00.000Z',
      instantanea: {
        menuId: 'm2',
        nombre: 'Carta general [Ensayo]',
        descripcion: '',
        horarios: [],
        categorias: [
          {
            id: 'c2',
            nombre: 'bebidas',
            orden: 0,
            productos: [
              {
                id: 'p3',
                nombre: 'café [ensayo]',
                descripcion: 'Más reciente',
                precioCentavos: 250,
                imagenNombre: null,
                textoAlternativo: 'Taza nueva',
                alergenos: [],
                orden: 0,
              },
            ],
          },
        ],
      },
    };

    const proyeccion = proyectarMenuPublico({
      menus: [menu1, menu2],
      disponibilidadPorProducto: {
        p3: { disponibilidad: 'agotado', existencias: 0 },
      },
      ahora: new Date('2026-11-30T13:30:00.000Z'),
      zonaHoraria: TZ,
      filtros: { excluirAlergenos: ['leche'] },
    });

    expect(proyeccion.menusVigentes).toHaveLength(2);
    expect(proyeccion.categorias).toHaveLength(1);
    expect(proyeccion.categorias[0]!.productos).toHaveLength(1);
    const unico = proyeccion.categorias[0]!.productos[0]!;
    expect(unico.id).toBe('p3');
    expect(unico.precioCentavos).toBe(250);
    expect(unico.disponible).toBe(false);
    expect(unico.estadoTexto).toBe('Agotado — no disponible');
  });
});
