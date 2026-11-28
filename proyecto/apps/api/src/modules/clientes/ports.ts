import type { PedidoResumen } from '../../../../../packages/contracts/src/clientes.js';

// Interfaces públicas del módulo Clientes (constitución V: los módulos se hablan por interfaces,
// no por tablas ni por clases internas). La PII solo la maneja Clientes; el resto pide aquí lo
// mínimo imprescindible.

/** Datos de contacto de una persona; solo para enviarle un correo, nunca para mostrarlos o guardarlos. */
export interface ContactoDeCuenta {
  contactoDe(personaId: string): Promise<{ nombre: string; correo: string } | null>;
}

export interface ContextoDePeticion {
  ip?: string | undefined;
  agente?: string | undefined;
}

/**
 * Lo que Clientes necesita de la cuenta de acceso. Las credenciales son de Identidad: Clientes no
 * lee sus tablas, le pide cada operación por esta interfaz.
 */
export interface CuentaDeCliente {
  personaDe(cuentaId: string): Promise<string | null>;
  /** Exige la contraseña actual y cierra las demás sesiones. */
  cambiarContrasena(
    cuentaId: string,
    sesionToken: string,
    input: { actual: string; nueva: string },
    ctx: ContextoDePeticion,
  ): Promise<void>;
  /** Envía el enlace al correo nuevo y avisa al anterior; no revela si el nuevo ya está en uso. */
  pedirCambioDeCorreo(
    cuentaId: string,
    correoNuevo: string,
    ctx: ContextoDePeticion,
  ): Promise<void>;
  confirmarCambioDeCorreo(cuentaId: string, token: string, ctx: ContextoDePeticion): Promise<void>;
}

/**
 * Pedidos de un cliente. Lo implementa el módulo Pedidos (Spec #6); Clientes solo lo consume para
 * el historial (FR-011) y para saber si puede completar la eliminación de la cuenta (US4.4).
 */
export interface PedidosPorCliente {
  /** Más reciente primero. */
  listar(personaId: string): Promise<PedidoResumen[]>;
  hayEnCurso(personaId: string): Promise<boolean>;
}
