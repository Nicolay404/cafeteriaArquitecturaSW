import { NotFoundException } from '@nestjs/common';
import { AuthError } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import type { ConsentsService } from './consents.service.js';
import type { CuentaDeCliente } from './ports.js';
import type { ProfileService } from './profile.service.js';
import type { RightsService } from './rights.service.js';

// Dependencias de las rutas de Clientes y lo que todas comprueban antes de hacer nada.

export const CLIENTES_DEPS = Symbol('CLIENTES_DEPS');

export interface ClientesDeps {
  cuentas: CuentaDeCliente;
  profile: ProfileService;
  consents: ConsentsService;
  rights: RightsService;
  isEnabled: () => Promise<boolean>;
}

/** Las rutas no existen con el flag apagado; la persona sale SIEMPRE de la sesión (research D-10). */
export async function currentCustomer(
  deps: ClientesDeps,
  request: GuardedRequest,
): Promise<{ cuentaId: string; personaId: string }> {
  if (!(await deps.isEnabled())) throw new NotFoundException();
  const cuentaId = request.sesion!.cuentaId;
  const personaId = await deps.cuentas.personaDe(cuentaId);
  if (!personaId) throw new AuthError(404, 'no_encontrado', 'No encontramos tu cuenta.');
  return { cuentaId, personaId };
}
