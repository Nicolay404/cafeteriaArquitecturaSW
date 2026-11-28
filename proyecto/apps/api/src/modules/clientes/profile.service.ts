import type { PedidoResumen, PerfilPatch } from '../../../../../packages/contracts/src/clientes.js';
import type { Perfil, PersonasRepository } from './personas.repository.js';
import type { PedidosPorCliente } from './ports.js';

// US3 (FR-010, FR-011): el perfil y el historial del propio cliente. Quién es sale de la sesión;
// aquí nunca llega un identificador enviado por el navegador.

export interface ProfileDeps {
  personas: PersonasRepository;
  pedidos: PedidosPorCliente;
}

export class ProfileService {
  constructor(private readonly deps: ProfileDeps) {}

  async get(personaId: string): Promise<Perfil | null> {
    return this.deps.personas.perfilDe(personaId);
  }

  async update(personaId: string, cambios: PerfilPatch): Promise<Perfil | null> {
    await this.deps.personas.actualizarPerfil(personaId, cambios);
    return this.get(personaId);
  }

  /** Del más reciente al más antiguo, aunque el proveedor no lo garantice. */
  async history(personaId: string): Promise<PedidoResumen[]> {
    const orders = await this.deps.pedidos.listar(personaId);
    return [...orders].sort((a, b) => b.fecha.localeCompare(a.fecha));
  }
}

/** Hasta que exista el módulo Pedidos (Spec #6) nadie tiene pedidos. */
export class SinPedidos implements PedidosPorCliente {
  listar(): Promise<PedidoResumen[]> {
    return Promise.resolve([]);
  }

  hayEnCurso(): Promise<boolean> {
    return Promise.resolve(false);
  }
}
