import type {
  DatosDeCuenta,
  PedidoResumen,
} from '../../../../../packages/contracts/src/clientes.js';
import type { Db } from '../../../../../packages/contracts/src/db.js';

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
  cuentaDe(personaId: string): Promise<string | null>;
  /** Datos de la cuenta de acceso para la copia que pide su dueño (nunca contraseñas ni secretos). */
  datosDeCuenta(cuentaId: string): Promise<DatosDeCuenta>;
  /** Dentro de la transacción de quien elimina: borra credenciales y libera el correo. */
  eliminar(cuentaId: string, tx: Db): Promise<void>;
  /** Una vez confirmada la eliminación: corta las sesiones y registra el evento. */
  trasEliminar(cuentaId: string): Promise<void>;
}

/** Correos que Clientes envía a su titular. */
export interface AvisosAlCliente {
  cuentaEliminada(correo: string): void;
  eliminacionPendiente(correo: string): void;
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
