// Esquemas de entrada de la administración de promociones (contracts/admin-http.md).
// Solo validan la forma; las reglas de negocio (fechas, valores, alcance) las aplica
// validarPromocion en el dominio, con mensajes que dicen cómo corregir.

import { z } from 'zod';

const entero = (mensaje: string) => z.number({ error: mensaje }).int({ error: mensaje });
const texto = (maximo: number, mensaje: string) =>
  z.string({ error: mensaje }).max(maximo, { error: mensaje });
const ids = z.array(texto(100, 'Cada identificador debe ser un texto corto.')).max(200, {
  error: 'Como máximo 200 elementos en el alcance.',
});

const FECHA_LOCAL = /^\d{4}-\d{2}-\d{2}T\d{2}:\d{2}$/;
const fechaLocal = z
  .string({ error: 'Indica la fecha y hora en formato AAAA-MM-DDTHH:mm.' })
  .regex(FECHA_LOCAL, { error: 'Usa el formato AAAA-MM-DDTHH:mm, p. ej. 2026-12-20T08:00.' });

export const valorEsquema = z.discriminatedUnion(
  'tipo',
  [
    z
      .object({
        tipo: z.literal('porcentaje'),
        puntosBasicos: entero('El porcentaje va en puntos básicos enteros (2000 = 20 %).'),
      })
      .strict(),
    z
      .object({
        tipo: z.literal('monto_fijo'),
        centavos: entero('El monto va en centavos enteros.'),
      })
      .strict(),
    z
      .object({
        tipo: z.literal('nxm'),
        lleva: entero('«lleva» debe ser un entero.'),
        paga: entero('«paga» debe ser un entero.'),
      })
      .strict(),
    z
      .object({
        tipo: z.literal('combo'),
        productos: z
          .array(
            z
              .object({
                productoId: texto(100, 'Indica el producto.'),
                cantidad: entero('La cantidad debe ser un entero.'),
              })
              .strict(),
          )
          .max(20, { error: 'Un combo admite como máximo 20 productos distintos.' }),
        precioCentavos: entero('El precio del combo va en centavos enteros.'),
      })
      .strict(),
  ],
  { error: 'Elige el tipo de promoción: porcentaje, monto_fijo, nxm o combo.' },
);

export const promocionEsquema = z
  .object({
    nombre: texto(200, 'Escribe un nombre de hasta 80 caracteres.'),
    valor: valorEsquema,
    alcance: z
      .object({
        productoIds: ids.default([]),
        categoriaIds: ids.default([]),
        menuIds: ids.default([]),
      })
      .strict()
      .default({ productoIds: [], categoriaIds: [], menuIds: [] }),
    inicio: fechaLocal,
    fin: fechaLocal,
    etiquetaFestividad: texto(100, 'La etiqueta admite como máximo 40 caracteres.').optional(),
    prioridad: entero('La prioridad debe ser un entero entre 0 y 1000.').optional(),
    acumulable: z.boolean({ error: 'Indica si es acumulable con sí o no.' }).optional(),
    montoMinimoCentavos: entero('El monto mínimo va en centavos enteros.').optional(),
    cupon: z
      .object({
        codigo: texto(64, 'El código de cupón admite de 4 a 32 caracteres.'),
        limiteUsos: entero('El límite de usos debe ser un entero.').optional(),
      })
      .strict()
      .optional(),
  })
  .strict();

const revisionEsperada = entero('Indica la revisión actual de la promoción.').min(1, {
  error: 'Indica la revisión actual de la promoción.',
});

export const edicionEsquema = promocionEsquema.extend({ revisionEsperada }).strict();
export const revisionEsquema = z.object({ revisionEsperada }).strict();

export const simulacionEsquema = z
  .object({
    instante: fechaLocal,
    codigoCupon: texto(64, 'El código de cupón es demasiado largo.').optional(),
    lineas: z
      .array(
        z
          .object({
            productoId: texto(100, 'Indica el producto.'),
            cantidad: entero('La cantidad debe ser un entero.').min(1, {
              error: 'La cantidad debe ser al menos 1.',
            }),
          })
          .strict(),
      )
      .min(1, { error: 'Añade al menos un producto al carrito de ejemplo.' })
      .max(50, { error: 'El carrito de ejemplo admite como máximo 50 líneas.' }),
  })
  .strict();

export type EntradaPromocion = z.infer<typeof promocionEsquema>;
export type EntradaSimulacion = z.infer<typeof simulacionEsquema>;
