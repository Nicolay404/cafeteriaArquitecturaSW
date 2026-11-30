import { z } from 'zod';

// Spec #3 — contratos HTTP y tipos compartidos del módulo Catálogo.
// Moneda: USD en enteros de centavos (Constitución VI: nunca coma flotante).
// Lista cerrada de alérgenos: pendiente de validación formal por el equipo.

export const MONEDA_CATALOGO = 'USD' as const;

export const ALERGENOS = [
  'gluten',
  'crustaceos',
  'huevos',
  'pescado',
  'mani',
  'soya',
  'leche',
  'frutos_secos',
  'sulfitos',
] as const;

export type Alergeno = (typeof ALERGENOS)[number];

export const ETIQUETAS_ALERGENOS: Readonly<Record<Alergeno, string>> = {
  gluten: 'Gluten (cereales)',
  crustaceos: 'Crustáceos',
  huevos: 'Huevos',
  pescado: 'Pescado',
  mani: 'Maní (cacahuate)',
  soya: 'Soya',
  leche: 'Leche y lácteos',
  frutos_secos: 'Frutos secos',
  sulfitos: 'Sulfitos',
};

export const ESTADOS_MENU = ['borrador', 'publicado', 'retirado'] as const;
export type EstadoMenu = (typeof ESTADOS_MENU)[number];

export const DISPONIBILIDADES = ['disponible', 'agotado'] as const;
export type Disponibilidad = (typeof DISPONIBILIDADES)[number];

export const IMAGEN_TIPOS_PERMITIDOS = ['image/jpeg', 'image/png', 'image/webp'] as const;
export type TipoMimeImagen = (typeof IMAGEN_TIPOS_PERMITIDOS)[number];
export const IMAGEN_MAX_BYTES = 2 * 1024 * 1024; // 2 MiB

const formatoPrecio = new Intl.NumberFormat('es-EC', {
  style: 'currency',
  currency: MONEDA_CATALOGO,
});

/** Formatea un monto en centavos de USD usando Intl.NumberFormat('es-EC'). */
export function formatearPrecioUsd(centavos: number): string {
  return formatoPrecio.format(centavos / 100);
}

const horaRegex = /^([01]\d|2[0-3]):[0-5]\d$/;

export const alergenoSchema = z.enum(ALERGENOS, {
  error: 'Selecciona un alérgeno válido de la lista.',
});

export const listaAlergenosSchema = z
  .array(alergenoSchema)
  .transform((items) => Array.from(new Set(items)));

export const horarioFranjaSchema = z
  .object({
    diaSemana: z
      .number()
      .int({ error: 'El día debe ser un número entero entre 1 (lunes) y 7 (domingo).' })
      .min(1, { error: 'El día debe estar entre 1 (lunes) y 7 (domingo).' })
      .max(7, { error: 'El día debe estar entre 1 (lunes) y 7 (domingo).' }),
    horaInicio: z.string().regex(horaRegex, {
      error: 'Usa formato HH:MM de 24 horas para la hora de inicio (por ejemplo, 07:00).',
    }),
    horaFin: z.string().regex(horaRegex, {
      error: 'Usa formato HH:MM de 24 horas para la hora de fin (por ejemplo, 11:00).',
    }),
  })
  .strict()
  .refine((v) => v.horaInicio < v.horaFin, {
    message: 'La hora de fin debe ser posterior a la hora de inicio.',
    path: ['horaFin'],
  });
export type HorarioFranja = z.infer<typeof horarioFranjaSchema>;

const uuidSchema = z.uuid({ error: 'El identificador no es válido.' });

const revisionEsperadaSchema = z
  .number()
  .int({ error: 'La revisión debe ser un número entero.' })
  .min(1, { error: 'Indica la revisión actual del registro.' });

const precioCentavosSchema = z
  .number()
  .int({ error: 'El precio debe expresarse en centavos enteros.' })
  .min(0, { error: 'El precio no puede ser negativo.' })
  .max(100_000_000, { error: 'El precio supera el máximo permitido.' });

const existenciasSchema = z
  .number()
  .int({ error: 'Las existencias deben ser un número entero.' })
  .min(0, { error: 'Las existencias no pueden ser negativas.' })
  .max(1_000_000, { error: 'Las existencias superan el máximo permitido.' });

const ordenSchema = z.number().int().min(0).max(10_000);

export const menuCreateRequest = z
  .object({
    nombre: z
      .string()
      .trim()
      .min(1, { error: 'Escribe el nombre del menú.' })
      .max(120, { error: 'El nombre del menú no puede superar 120 caracteres.' }),
    descripcion: z
      .string()
      .trim()
      .max(500, { error: 'La descripción no puede superar 500 caracteres.' })
      .default(''),
    horarios: z.array(horarioFranjaSchema).max(35).default([]),
  })
  .strict();
export type MenuCreateRequest = z.infer<typeof menuCreateRequest>;

export const menuPatchRequest = z
  .object({
    revisionEsperada: revisionEsperadaSchema,
    nombre: z
      .string()
      .trim()
      .min(1, { error: 'Escribe el nombre del menú.' })
      .max(120, { error: 'El nombre del menú no puede superar 120 caracteres.' })
      .optional(),
    descripcion: z
      .string()
      .trim()
      .max(500, { error: 'La descripción no puede superar 500 caracteres.' })
      .optional(),
    horarios: z.array(horarioFranjaSchema).max(35).optional(),
  })
  .strict();
export type MenuPatchRequest = z.infer<typeof menuPatchRequest>;

export const revisionRequest = z
  .object({
    revisionEsperada: revisionEsperadaSchema,
  })
  .strict();
export type RevisionRequest = z.infer<typeof revisionRequest>;

export const categoriaCreateRequest = z
  .object({
    nombre: z
      .string()
      .trim()
      .min(1, { error: 'Escribe el nombre de la categoría.' })
      .max(80, { error: 'El nombre de la categoría no puede superar 80 caracteres.' }),
    orden: ordenSchema.default(0),
    revisionEsperada: revisionEsperadaSchema,
  })
  .strict();
export type CategoriaCreateRequest = z.infer<typeof categoriaCreateRequest>;

export const categoriaPatchRequest = z
  .object({
    nombre: z
      .string()
      .trim()
      .min(1, { error: 'Escribe el nombre de la categoría.' })
      .max(80, { error: 'El nombre de la categoría no puede superar 80 caracteres.' })
      .optional(),
    orden: ordenSchema.optional(),
    revisionEsperada: revisionEsperadaSchema,
  })
  .strict();
export type CategoriaPatchRequest = z.infer<typeof categoriaPatchRequest>;

export const productoCreateRequest = z
  .object({
    categoriaId: uuidSchema,
    nombre: z
      .string()
      .trim()
      .min(1, { error: 'Escribe el nombre del producto.' })
      .max(120, { error: 'El nombre del producto no puede superar 120 caracteres.' }),
    descripcion: z
      .string()
      .trim()
      .max(600, { error: 'La descripción no puede superar 600 caracteres.' })
      .default(''),
    precioCentavos: precioCentavosSchema,
    imagenId: uuidSchema.nullable().optional(),
    textoAlternativo: z
      .string()
      .trim()
      .max(300, { error: 'El texto alternativo no puede superar 300 caracteres.' })
      .nullable()
      .optional(),
    alergenos: listaAlergenosSchema.nullable().optional(),
    disponibilidad: z.enum(DISPONIBILIDADES).default('disponible'),
    existencias: existenciasSchema.nullable().optional(),
    orden: ordenSchema.default(0),
  })
  .strict();
export type ProductoCreateRequest = z.infer<typeof productoCreateRequest>;

export const productoPatchRequest = z
  .object({
    revisionEsperada: revisionEsperadaSchema,
    categoriaId: uuidSchema.optional(),
    nombre: z
      .string()
      .trim()
      .min(1, { error: 'Escribe el nombre del producto.' })
      .max(120, { error: 'El nombre del producto no puede superar 120 caracteres.' })
      .optional(),
    descripcion: z
      .string()
      .trim()
      .max(600, { error: 'La descripción no puede superar 600 caracteres.' })
      .optional(),
    precioCentavos: precioCentavosSchema.optional(),
    imagenId: uuidSchema.nullable().optional(),
    textoAlternativo: z
      .string()
      .trim()
      .max(300, { error: 'El texto alternativo no puede superar 300 caracteres.' })
      .nullable()
      .optional(),
    alergenos: listaAlergenosSchema.nullable().optional(),
    orden: ordenSchema.optional(),
  })
  .strict();
export type ProductoPatchRequest = z.infer<typeof productoPatchRequest>;

/** Solo para personal y admin (US4 / FR-009): rechaza cualquier campo de precio o contenido. */
export const disponibilidadPatchRequest = z
  .object({
    disponibilidad: z.enum(DISPONIBILIDADES, {
      error: 'Indica si el producto está disponible o agotado.',
    }),
    existencias: existenciasSchema.nullable().optional(),
    revisionEsperada: revisionEsperadaSchema.optional(),
  })
  .strict();
export type DisponibilidadPatchRequest = z.infer<typeof disponibilidadPatchRequest>;

export interface ProductoPublico {
  id: string;
  menuId: string;
  menuNombre: string;
  categoriaNombre: string;
  nombre: string;
  descripcion: string;
  precioCentavos: number;
  imagenUrl: string | null;
  textoAlternativo: string;
  alergenos: Alergeno[];
  disponible: boolean;
  estadoTexto: string;
  existencias: number | null;
  orden: number;
}

export interface CategoriaPublica {
  nombre: string;
  orden: number;
  productos: ProductoPublico[];
}

export interface ProximoMenu {
  menuId: string;
  nombre: string;
  descripcion: string;
  proximaDisponibilidadTexto: string;
  diaSemana: number;
  horaInicio: string;
  horaFin: string;
}

export interface MenuVigenteResumen {
  menuId: string;
  nombre: string;
  descripcion: string;
  versionNumero: number;
}

export interface MenuPublicoResponse {
  generadoEn: string;
  zonaHoraria: string;
  moneda: typeof MONEDA_CATALOGO;
  menusVigentes: MenuVigenteResumen[];
  proximosMenus: ProximoMenu[];
  categorias: CategoriaPublica[];
  alergenosDisponibles: ReadonlyArray<{ codigo: Alergeno; etiqueta: string }>;
}

export interface CambioVersion {
  entidad: 'menu' | 'horario' | 'categoria' | 'producto';
  id: string;
  nombre: string;
  campo: string;
  antes: unknown;
  despues: unknown;
}

export interface ResumenCambiosVersion {
  tipo: 'publicacion_inicial' | 'actualizacion' | 'restauracion';
  restauradaDesdeVersion: number | null;
  cambios: CambioVersion[];
}

export interface MenuResumenAdmin {
  id: string;
  nombre: string;
  descripcion: string;
  estado: EstadoMenu;
  versionActualNumero: number | null;
  revision: number;
  actualizadoEn: string;
}

export interface CategoriaAdmin {
  id: string;
  menuId: string;
  nombre: string;
  orden: number;
}

export interface ProductoAdmin {
  id: string;
  menuId: string;
  categoriaId: string;
  nombre: string;
  descripcion: string;
  precioCentavos: number;
  imagenId: string | null;
  imagenNombre: string | null;
  imagenUrl: string | null;
  textoAlternativo: string | null;
  alergenos: Alergeno[] | null;
  disponibilidad: Disponibilidad;
  existencias: number | null;
  orden: number;
  revision: number;
}

export interface MenuDetalleAdmin {
  menu: MenuResumenAdmin;
  horarios: HorarioFranja[];
  categorias: CategoriaAdmin[];
  productos: ProductoAdmin[];
}

export interface VersionResumenAdmin {
  id: string;
  numero: number;
  publicadaPor: string;
  publicadaEn: string;
  restauradaDesdeVersion: number | null;
  resumenCambios: ResumenCambiosVersion;
}

export interface AuditoriaRegistroAdmin {
  id: string;
  entidad: string;
  entidadId: string;
  accion: string;
  actorId: string;
  actorRol: string;
  antes: unknown;
  despues: unknown;
  creadoEn: string;
}

export interface ImagenSubidaResponse {
  id: string;
  nombreArchivo: string;
  tipoMime: TipoMimeImagen;
  tamanoBytes: number;
  url: string;
}

export interface ProductoDisponibilidadPersonal {
  id: string;
  menuId: string;
  menuNombre: string;
  categoriaNombre: string;
  nombre: string;
  disponibilidad: Disponibilidad;
  existencias: number | null;
  revision: number;
}
