// T014 (LOPDP): al eliminarse una cuenta, el carrito de esa cuenta se borra.
// Clientes publica `cliente.eliminado` con la carga `{ personaId }` (rights.service.ts). El carrito
// se guarda por `cuentaId`, así que se traduce con `cuentaDe`, que sigue respondiendo después de la
// eliminación porque Identidad desactiva la cuenta sin borrar su fila. Borrar es idempotente: el
// evento puede llegar más de una vez. Si el borrado falla, el error se propaga para que quien
// consume el evento lo reintente; nunca se da por olvidado un carrito que sigue guardado.

import type { AlmacenCarritos } from './puertos.js';

/** Lo que el Carrito necesita de Identidad/Clientes para encontrar la cuenta de una persona. */
export interface CuentasParaCarrito {
  cuentaDe(personaId: string): Promise<string | null>;
}

export type ResultadoOlvido = 'borrado' | 'sin_cuenta';

const texto = (valor: unknown): string | undefined =>
  typeof valor === 'string' && valor.trim() !== '' ? valor : undefined;

export class OlvidarClienteEliminado {
  constructor(
    private readonly deps: {
      readonly almacen: AlmacenCarritos;
      readonly cuentas: CuentasParaCarrito;
    },
  ) {}

  /** Recibe la carga de `cliente.eliminado`: `{ personaId }`, o `{ cuentaId }` si viene. */
  async manejar(carga: unknown): Promise<ResultadoOlvido> {
    const datos =
      typeof carga === 'object' && carga !== null ? (carga as Record<string, unknown>) : {};
    const cuentaDirecta = texto(datos['cuentaId']);
    const personaId = texto(datos['personaId']);
    if (!cuentaDirecta && !personaId)
      throw new Error('cliente.eliminado sin personaId ni cuentaId: no se puede borrar el carrito');

    const cuentaId = cuentaDirecta ?? (await this.deps.cuentas.cuentaDe(personaId ?? ''));
    if (!cuentaId) return 'sin_cuenta';
    await this.deps.almacen.borrar(cuentaId);
    return 'borrado';
  }
}
