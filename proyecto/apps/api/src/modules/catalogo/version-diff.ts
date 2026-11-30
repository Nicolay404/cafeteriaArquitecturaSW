import type {
  Alergeno,
  CambioVersion,
  HorarioFranja,
  ResumenCambiosVersion,
} from '../../../../../packages/contracts/src/catalogo.js';
import type { InstantaneaCategoria, InstantaneaMenu, InstantaneaProducto } from './horarios.js';

// Validación previa a publicación (FR-004), construcción de instantánea inmutable y cálculo de diff (T006).

export interface ProductoEditableParaVersion {
  id: string;
  categoriaId: string;
  nombre: string;
  descripcion: string;
  precioCentavos: number;
  imagenId: string | null;
  imagenNombre: string | null;
  textoAlternativo: string | null;
  alergenos: Alergeno[] | null;
  orden: number;
}

export interface CategoriaEditableParaVersion {
  id: string;
  nombre: string;
  orden: number;
}

export interface MenuEditableParaVersion {
  id: string;
  nombre: string;
  descripcion: string;
  horarios: HorarioFranja[];
  categorias: CategoriaEditableParaVersion[];
  productos: ProductoEditableParaVersion[];
}

export interface ErrorPublicacion {
  campo: string;
  mensaje: string;
}

export function validarMenuParaPublicacion(menu: MenuEditableParaVersion): ErrorPublicacion[] {
  const errores: ErrorPublicacion[] = [];
  if (menu.productos.length === 0) {
    errores.push({
      campo: 'productos',
      mensaje: 'Añade al menos un producto al menú antes de publicarlo.',
    });
    return errores;
  }

  for (const prod of menu.productos) {
    if (!prod.imagenId || !prod.imagenNombre) {
      errores.push({
        campo: `producto.${prod.id}.imagenId`,
        mensaje: `El producto «${prod.nombre}» necesita una imagen antes de publicar.`,
      });
    }
    if (!prod.textoAlternativo || prod.textoAlternativo.trim().length === 0) {
      errores.push({
        campo: `producto.${prod.id}.textoAlternativo`,
        mensaje: `El producto «${prod.nombre}» necesita texto alternativo para su imagen.`,
      });
    }
    if (prod.alergenos === null) {
      errores.push({
        campo: `producto.${prod.id}.alergenos`,
        mensaje: `El producto «${prod.nombre}» necesita información de alérgenos (o indicar que no contiene).`,
      });
    }
  }
  return errores;
}

export function construirInstantanea(menu: MenuEditableParaVersion): InstantaneaMenu {
  const productosPorCategoria = new Map<string, InstantaneaProducto[]>();
  for (const prod of menu.productos) {
    const lista = productosPorCategoria.get(prod.categoriaId) ?? [];
    lista.push({
      id: prod.id,
      nombre: prod.nombre,
      descripcion: prod.descripcion,
      precioCentavos: prod.precioCentavos,
      imagenNombre: prod.imagenNombre,
      textoAlternativo: (prod.textoAlternativo ?? '').trim(),
      alergenos: [...(prod.alergenos ?? [])].sort((a, b) => a.localeCompare(b)),
      orden: prod.orden,
    });
    productosPorCategoria.set(prod.categoriaId, lista);
  }

  const categorias: InstantaneaCategoria[] = [...menu.categorias]
    .sort((a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es-EC'))
    .map((cat) => ({
      id: cat.id,
      nombre: cat.nombre,
      orden: cat.orden,
      productos: (productosPorCategoria.get(cat.id) ?? []).sort(
        (a, b) => a.orden - b.orden || a.nombre.localeCompare(b.nombre, 'es-EC'),
      ),
    }));

  const horarios = [...menu.horarios].sort(
    (a, b) => a.diaSemana - b.diaSemana || a.horaInicio.localeCompare(b.horaInicio),
  );

  return {
    menuId: menu.id,
    nombre: menu.nombre,
    descripcion: menu.descripcion,
    horarios,
    categorias,
  };
}

function indexarProductos(inst: InstantaneaMenu): Map<string, InstantaneaProducto> {
  const mapa = new Map<string, InstantaneaProducto>();
  for (const cat of inst.categorias) {
    for (const prod of cat.productos) mapa.set(prod.id, prod);
  }
  return mapa;
}

export function calcularResumenCambios(
  anterior: InstantaneaMenu | null,
  nueva: InstantaneaMenu,
  restauradaDesdeVersion: number | null = null,
): ResumenCambiosVersion {
  if (!anterior) {
    return { tipo: 'publicacion_inicial', restauradaDesdeVersion: null, cambios: [] };
  }

  const cambios: CambioVersion[] = [];
  if (anterior.nombre !== nueva.nombre) {
    cambios.push({
      entidad: 'menu',
      id: nueva.menuId,
      nombre: nueva.nombre,
      campo: 'nombre',
      antes: anterior.nombre,
      despues: nueva.nombre,
    });
  }
  if (anterior.descripcion !== nueva.descripcion) {
    cambios.push({
      entidad: 'menu',
      id: nueva.menuId,
      nombre: nueva.nombre,
      campo: 'descripcion',
      antes: anterior.descripcion,
      despues: nueva.descripcion,
    });
  }
  if (JSON.stringify(anterior.horarios) !== JSON.stringify(nueva.horarios)) {
    cambios.push({
      entidad: 'horario',
      id: nueva.menuId,
      nombre: nueva.nombre,
      campo: 'horarios',
      antes: anterior.horarios,
      despues: nueva.horarios,
    });
  }

  const prevProds = indexarProductos(anterior);
  const nextProds = indexarProductos(nueva);
  const camposProducto: Array<keyof InstantaneaProducto> = [
    'nombre',
    'descripcion',
    'precioCentavos',
    'imagenNombre',
    'textoAlternativo',
    'alergenos',
  ];

  for (const [id, prod] of nextProds) {
    const previo = prevProds.get(id);
    if (!previo) {
      cambios.push({
        entidad: 'producto',
        id,
        nombre: prod.nombre,
        campo: 'agregado',
        antes: null,
        despues: { nombre: prod.nombre, precioCentavos: prod.precioCentavos },
      });
      continue;
    }
    for (const campo of camposProducto) {
      if (JSON.stringify(previo[campo]) !== JSON.stringify(prod[campo])) {
        cambios.push({
          entidad: 'producto',
          id,
          nombre: prod.nombre,
          campo,
          antes: previo[campo],
          despues: prod[campo],
        });
      }
    }
  }

  for (const [id, previo] of prevProds) {
    if (!nextProds.has(id)) {
      cambios.push({
        entidad: 'producto',
        id,
        nombre: previo.nombre,
        campo: 'retirado',
        antes: { nombre: previo.nombre, precioCentavos: previo.precioCentavos },
        despues: null,
      });
    }
  }

  return {
    tipo: restauradaDesdeVersion !== null ? 'restauracion' : 'actualizacion',
    restauradaDesdeVersion,
    cambios,
  };
}
