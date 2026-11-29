import { z } from 'zod';
import { contrasenaNueva, correo, nombre } from './identidad.ts';

// Spec #2 — contrato HTTP de Clientes. Solo datos del propio cliente: el id sale de la sesión.

/** Teléfono opcional en formato E.164. */
export const telefono = z
  .string()
  .trim()
  .regex(/^\+[1-9]\d{7,14}$/, {
    error: 'Escribe el teléfono con el prefijo del país, por ejemplo +593991234567.',
  });

export const perfilPatch = z
  .object({
    nombre: nombre.optional(),
    telefono: telefono.nullable().optional(),
    preferencias: z.record(z.string().max(40), z.string().max(200)).optional(),
  })
  .strict();

export const cambioCorreoRequest = z.object({ correoNuevo: correo });
export const cambioContrasenaRequest = z.object({
  actual: z.string().min(1, { error: 'Escribe tu contraseña actual.' }),
  nueva: contrasenaNueva,
});

export const FINALIDADES_OPCIONALES = ['marketing', 'personalizacion'] as const;
export const consentimientoRequest = z.object({ estado: z.enum(['otorgado', 'retirado']) });

export const ESTADOS_PEDIDO_VISIBLES = [
  'pendiente',
  'en_preparacion',
  'listo',
  'entregado',
  'cancelado',
] as const;
export const pedidoResumen = z.object({
  id: z.string(),
  fecha: z.iso.datetime(),
  /** Total en centavos: nunca coma flotante (constitución VI). */
  totalCentavos: z.number().int().nonnegative(),
  estado: z.enum(ESTADOS_PEDIDO_VISIBLES),
});

export const eliminacionRequest = z.object({
  confirmacion: z.literal('ELIMINAR', { error: 'Escribe ELIMINAR para confirmar.' }),
});

export const EXPORT_FORMAT = 'cafeteria-export/1' as const;

/** `GET /clientes/yo/datos`: el inventario de lo que se guarda (FR-012). */
export const datoPersonal = z.object({
  dato: z.string(),
  finalidad: z.string(),
  base: z.string(),
  retencion: z.string(),
});
export type DatoPersonal = z.infer<typeof datoPersonal>;
export const datosResponse = z.object({ datos: z.array(datoPersonal) });
export type DatosResponse = z.infer<typeof datosResponse>;

export const consentimiento = z.object({
  finalidad: z.string(),
  /** `false`: se muestra pero no se puede cambiar (la política de privacidad). */
  opcional: z.boolean(),
  estado: z.enum(['otorgado', 'retirado']),
  cambiadoEn: z.iso.datetime().nullable(),
});
export type Consentimiento = z.infer<typeof consentimiento>;
export const consentimientoCambio = z.object({
  finalidad: z.string(),
  estado: z.enum(['otorgado', 'retirado']),
  versionPolitica: z.string(),
  cambiadoEn: z.iso.datetime(),
});
export type ConsentimientoCambio = z.infer<typeof consentimientoCambio>;
/** `GET` y `PUT /clientes/yo/consentimientos`. */
export const consentimientosResponse = z.object({
  consentimientos: z.array(consentimiento),
  historial: z.array(consentimientoCambio),
});
export type ConsentimientosResponse = z.infer<typeof consentimientosResponse>;

export const solicitudDeDerechos = z.object({
  tipo: z.enum(['acceso', 'rectificacion', 'eliminacion', 'oposicion', 'portabilidad']),
  estado: z.enum(['recibida', 'en_curso', 'pendiente_de_pedidos', 'completada']),
  solicitadaEn: z.iso.datetime(),
  completadaEn: z.iso.datetime().nullable(),
  venceEn: z.iso.datetime(),
});
export type SolicitudDeDerechos = z.infer<typeof solicitudDeDerechos>;

export const datosDeCuenta = z.object({
  rol: z.string(),
  estado: z.string(),
  creadaEn: z.iso.datetime(),
  correoConfirmadoEn: z.iso.datetime().nullable(),
  segundoFactorActivo: z.boolean(),
  eventosDeSeguridad: z.array(
    z.object({
      tipo: z.string(),
      fecha: z.iso.datetime(),
      ipTruncada: z.string().nullable(),
      agente: z.string().nullable(),
    }),
  ),
});
export type DatosDeCuenta = z.infer<typeof datosDeCuenta>;

/** `DELETE /clientes/yo`. */
export const eliminacionResponse = z.object({
  estado: z.enum(['completada', 'pendiente_de_pedidos']),
});
export type EliminacionResponse = z.infer<typeof eliminacionResponse>;

/** `GET /clientes/yo`. */
export const perfilResponse = z.object({
  nombre: z.string(),
  correo: z.string(),
  telefono: z.string().nullable(),
  preferencias: z.record(z.string(), z.string()),
  /** Hay un cambio de correo esperando confirmación. */
  correoPendiente: z.string().nullable(),
});
export type PerfilResponse = z.infer<typeof perfilResponse>;

/** `GET /clientes/yo/pedidos`: del más reciente al más antiguo. */
export const pedidosResponse = z.object({ pedidos: z.array(pedidoResumen) });
export type PedidosResponse = z.infer<typeof pedidosResponse>;

/** `GET /clientes/yo/exportacion`: el archivo `cafeteria-export/1`. */
export const exportacion = z.object({
  formato: z.literal(EXPORT_FORMAT),
  generadoEn: z.iso.datetime(),
  perfil: perfilResponse.nullable(),
  consentimientos: z.array(consentimientoCambio),
  solicitudes: z.array(solicitudDeDerechos),
  pedidos: z.array(pedidoResumen),
  cuenta: datosDeCuenta,
});
export type Exportacion = z.infer<typeof exportacion>;

export type PerfilPatch = z.infer<typeof perfilPatch>;
export type PedidoResumen = z.infer<typeof pedidoResumen>;
