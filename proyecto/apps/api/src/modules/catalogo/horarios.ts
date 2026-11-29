import {
  ALERGENOS,
  ETIQUETAS_ALERGENOS,
  MONEDA_CATALOGO,
} from '../../../../../packages/contracts/src/catalogo.js';
import type {
  Alergeno,
  CategoriaPublica,
  Disponibilidad,
  HorarioFranja,
  MenuPublicoResponse,
  MenuVigenteResumen,
  ProductoPublico,
  ProximoMenu,
} from '../../../../../packages/contracts/src/catalogo.js';

// Lógica pura de horarios, vigencia y proyección pública del menú (T004).
// Usa Intl.DateTimeFormat nativo (0 dependencias) en la zona horaria local de la cafetería.

const DIAS_POR_NOMBRE: Readonly<Record<string, number>> = {
  Mon: 1,
  Tue: 2,
  Wed: 3,
  Thu: 4,
  Fri: 5,
  Sat: 6,
  Sun: 7,
};

const NOMBRES_DIA_ES: Readonly<Record<number, string>> = {
  1: 'lunes',
  2: 'martes',
  3: 'miércoles',
  4: 'jueves',
  5: 'viernes',
  6: 'sábado',
  7: 'domingo',
};

export interface HoraLocal {
  diaSemana: number;
  horaMinuto: string;
}

export interface InstantaneaProducto {
  id: string;
  nombre: string;
  descripcion: string;
  precioCentavos: number;
  imagenNombre: string | null;
  textoAlternativo: string;
  alergenos: Alergeno[];
  orden: number;
}

export interface InstantaneaCategoria {
  id: string;
  nombre: string;
  orden: number;
  productos: InstantaneaProducto[];
}

export interface InstantaneaMenu {
  menuId: string;
  nombre: string;
  descripcion: string;
  horarios: HorarioFranja[];
  categorias: InstantaneaCategoria[];
}

export interface MenuPublicadoCacheado {
  menuId: string;
  versionNumero: number;
  publicadaEn: string;
  instantanea: InstantaneaMenu;
}

export interface EstadoOperativoProducto {
  disponibilidad: Disponibilidad;
  existencias: number | null;
}

export interface FiltrosMenuPublico {
  categoria?: string | undefined;
  excluirAlergenos?: readonly Alergeno[] | undefined;
}

export function obtenerHoraLocal(fecha: Date, zonaHoraria: string): HoraLocal {
  const parts = new Intl.DateTimeFormat('en-US', {
    timeZone: zonaHoraria,
    weekday: 'short',
    hour: '2-digit',
    minute: '2-digit',
    hourCycle: 'h23',
  }).formatToParts(fecha);

  const weekday = parts.find((p) => p.type === 'weekday')?.value ?? 'Mon';
  const rawHour = parts.find((p) => p.type === 'hour')?.value ?? '00';
  const minute = parts.find((p) => p.type === 'minute')?.value ?? '00';
  const hour = rawHour === '24' ? '00' : rawHour;
  return {
    diaSemana: DIAS_POR_NOMBRE[weekday] ?? 1,
    horaMinuto: `${hour}:${minute}`,
  };
}

export interface ResultadoVigencia {
  vigente: boolean;
  proximo: Omit<ProximoMenu, 'menuId' | 'nombre' | 'descripcion'> | null;
}

export function evaluarVigenciaMenu(
  horarios: readonly HorarioFranja[],
  ahora: Date,
  zonaHoraria: string,
): ResultadoVigencia {
  if (horarios.length === 0) return { vigente: true, proximo: null };

  const local = obtenerHoraLocal(ahora, zonaHoraria);
  const activo = horarios.some(
    (h) =>
      h.diaSemana === local.diaSemana &&
      h.horaInicio <= local.horaMinuto &&
      local.horaMinuto < h.horaFin,
  );
  if (activo) return { vigente: true, proximo: null };

  let mejorDelta = Number.POSITIVE_INFINITY;
  let mejorFranja: HorarioFranja | null = null;

  for (const franja of horarios) {
    let deltaDias = (franja.diaSemana - local.diaSemana + 7) % 7;
    if (deltaDias === 0 && franja.horaInicio <= local.horaMinuto) deltaDias = 7;
    const [hh, mm] = franja.horaInicio.split(':').map(Number);
    const clave = deltaDias * 24 * 60 + (hh ?? 0) * 60 + (mm ?? 0);
    if (clave < mejorDelta) {
      mejorDelta = clave;
      mejorFranja = franja;
    }
  }

  if (!mejorFranja) return { vigente: false, proximo: null };
  const deltaDias = Math.floor(mejorDelta / (24 * 60));
  let cuando: string;
  if (deltaDias === 0) {
    cuando = `Disponible hoy de ${mejorFranja.horaInicio} a ${mejorFranja.horaFin}`;
  } else if (deltaDias === 1) {
    cuando = `Disponible mañana de ${mejorFranja.horaInicio} a ${mejorFranja.horaFin}`;
  } else {
    const nombreDia = NOMBRES_DIA_ES[mejorFranja.diaSemana] ?? 'próximo día';
    cuando = `Disponible el ${nombreDia} de ${mejorFranja.horaInicio} a ${mejorFranja.horaFin}`;
  }

  return {
    vigente: false,
    proximo: {
      proximaDisponibilidadTexto: cuando,
      diaSemana: mejorFranja.diaSemana,
      horaInicio: mejorFranja.horaInicio,
      horaFin: mejorFranja.horaFin,
    },
  };
}

const normalizarClave = (texto: string) => texto.trim().toLocaleLowerCase('es-EC');

export function proyectarMenuPublico(input: {
  menus: readonly MenuPublicadoCacheado[];
  disponibilidadPorProducto: Readonly<Record<string, EstadoOperativoProducto>>;
  ahora: Date;
  zonaHoraria: string;
  filtros?: FiltrosMenuPublico;
}): MenuPublicoResponse {
  const { menus, disponibilidadPorProducto, ahora, zonaHoraria, filtros } = input;
  const menusOrdenados = [...menus].sort((a, b) => b.publicadaEn.localeCompare(a.publicadaEn));

  const menusVigentes: MenuVigenteResumen[] = [];
  const proximosMenus: ProximoMenu[] = [];
  const categoriasMap = new Map<
    string,
    { nombre: string; orden: number; productos: ProductoPublico[]; vistos: Set<string> }
  >();

  const categoriaFiltro = filtros?.categoria ? normalizarClave(filtros.categoria) : undefined;
  const excluir = new Set<Alergeno>(filtros?.excluirAlergenos ?? []);

  for (const menu of menusOrdenados) {
    const { instantanea } = menu;
    const vigencia = evaluarVigenciaMenu(instantanea.horarios, ahora, zonaHoraria);
    if (!vigencia.vigente) {
      if (vigencia.proximo) {
        proximosMenus.push({
          menuId: menu.menuId,
          nombre: instantanea.nombre,
          descripcion: instantanea.descripcion,
          ...vigencia.proximo,
        });
      }
      continue;
    }

    menusVigentes.push({
      menuId: menu.menuId,
      nombre: instantanea.nombre,
      descripcion: instantanea.descripcion,
      versionNumero: menu.versionNumero,
    });

    for (const cat of instantanea.categorias) {
      const catClave = normalizarClave(cat.nombre);
      if (categoriaFiltro && catClave !== categoriaFiltro) continue;

      let grupo = categoriasMap.get(catClave);
      if (!grupo) {
        grupo = { nombre: cat.nombre, orden: cat.orden, productos: [], vistos: new Set() };
        categoriasMap.set(catClave, grupo);
      }

      for (const prod of cat.productos) {
        if (excluir.size > 0 && prod.alergenos.some((a) => excluir.has(a))) continue;
        // Solapamiento de menús: un producto repetido en la misma categoría aparece una sola vez.
        const prodClave = normalizarClave(prod.nombre);
        if (grupo.vistos.has(prodClave)) continue;
        grupo.vistos.add(prodClave);

        const op = disponibilidadPorProducto[prod.id];
        const disponibilidad: Disponibilidad = op?.disponibilidad ?? 'disponible';
        const existencias = op?.existencias ?? null;
        const disponible =
          disponibilidad === 'disponible' && (existencias === null || existencias > 0);

        grupo.productos.push({
          id: prod.id,
          menuId: menu.menuId,
          menuNombre: instantanea.nombre,
          categoriaNombre: cat.nombre,
          nombre: prod.nombre,
          descripcion: prod.descripcion,
          precioCentavos: prod.precioCentavos,
          imagenUrl: prod.imagenNombre ? `/api/catalogo/imagenes/${prod.imagenNombre}` : null,
          textoAlternativo: prod.textoAlternativo,
          alergenos: [...prod.alergenos],
          disponible,
          estadoTexto: disponible ? 'Disponible' : 'Agotado — no disponible',
          existencias,
          orden: prod.orden,
        });
      }
    }
  }

  const categorias: CategoriaPublica[] = [...categoriasMap.values()]
    .filter((c) => c.productos.length > 0)
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es-EC'))
    .map((c) => ({
      nombre: c.nombre,
      orden: c.orden,
      productos: [...c.productos].sort(
        (a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es-EC'),
      ),
    }));

  return {
    generadoEn: ahora.toISOString(),
    zonaHoraria,
    moneda: MONEDA_CATALOGO,
    menusVigentes,
    proximosMenus,
    categorias,
    alergenosDisponibles: ALERGENOS.map((codigo) => ({
      codigo,
      etiqueta: ETIQUETAS_ALERGENOS[codigo],
    })),
  };
}
