import { EXPORT_FORMAT } from '../../../../../packages/contracts/src/clientes.js';
import type {
  Exportacion,
  SolicitudDeDerechos,
} from '../../../../../packages/contracts/src/clientes.js';
import type { Db, TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { ConsentsService } from './consents.service.js';
import type { PersonasRepository } from './personas.repository.js';
import type { AvisosAlCliente, CuentaDeCliente, PedidosPorCliente } from './ports.js';

// US4 (FR-014, FR-015; research D-13 y D-14): copia de todos los datos y eliminación de la cuenta.
// La eliminación borra la PII en una sola transacción y deja una persona anónima, para que los
// pedidos sigan contando sin saber de quién fueron. La solicitud queda registrada SIN datos
// personales, como prueba de que se cumplió el plazo.

export interface RightsDeps {
  db: TransactionalDb;
  personas: PersonasRepository;
  consents: ConsentsService;
  pedidos: PedidosPorCliente;
  cuentas: CuentaDeCliente;
  avisos: AvisosAlCliente;
}

export type EstadoEliminacion = 'completada' | 'pendiente_de_pedidos';

export class RightsService {
  constructor(private readonly deps: RightsDeps) {}

  private async requests(personaId: string): Promise<SolicitudDeDerechos[]> {
    const { rows } = await this.deps.db.query<{
      tipo: SolicitudDeDerechos['tipo'];
      estado: SolicitudDeDerechos['estado'];
      solicitada_en: Date;
      completada_en: Date | null;
      vence_en: Date;
    }>(
      `SELECT tipo, estado, solicitada_en, completada_en, vence_en
         FROM customers.solicitud_derechos WHERE persona_ref = $1 ORDER BY solicitada_en, id`,
      [personaId],
    );
    return rows.map((row) => ({
      tipo: row.tipo,
      estado: row.estado,
      solicitadaEn: row.solicitada_en.toISOString(),
      completadaEn: row.completada_en?.toISOString() ?? null,
      venceEn: row.vence_en.toISOString(),
    }));
  }

  /** Se genera al pedirla y no se guarda ni se envía por correo. */
  async export(cuentaId: string, personaId: string): Promise<Exportacion> {
    const { db, personas, consents, pedidos, cuentas } = this.deps;
    await db.query(
      `INSERT INTO customers.solicitud_derechos (persona_ref, tipo, estado, completada_en)
       VALUES ($1, 'portabilidad', 'completada', now())`,
      [personaId],
    );
    const [perfil, historial, solicitudes, orders, cuenta] = await Promise.all([
      personas.perfilDe(personaId),
      consents.history(personaId),
      this.requests(personaId),
      pedidos.listar(personaId),
      cuentas.datosDeCuenta(cuentaId),
    ]);
    return {
      formato: EXPORT_FORMAT,
      generadoEn: new Date().toISOString(),
      perfil,
      consentimientos: historial,
      solicitudes,
      pedidos: orders,
      cuenta,
    };
  }

  /** Inmediata, salvo que haya un pedido en curso (US4.4). */
  async requestDeletion(cuentaId: string, personaId: string): Promise<EstadoEliminacion> {
    const { db, personas, pedidos, avisos } = this.deps;
    if (!(await pedidos.hayEnCurso(personaId))) {
      await this.erase(cuentaId, personaId);
      return 'completada';
    }
    const { rowCount } = await db.query(
      `INSERT INTO customers.solicitud_derechos (persona_ref, tipo, estado)
       SELECT $1, 'eliminacion', 'pendiente_de_pedidos'
        WHERE NOT EXISTS (
          SELECT 1 FROM customers.solicitud_derechos
           WHERE persona_ref = $1 AND tipo = 'eliminacion' AND estado <> 'completada'
        )`,
      [personaId],
    );
    const contacto = await personas.contactoDe(personaId);
    if (rowCount === 1 && contacto) avisos.eliminacionPendiente(contacto.correo);
    return 'pendiente_de_pedidos';
  }

  /**
   * Completa una eliminación que esperaba a que terminaran los pedidos. La llamará el módulo
   * Pedidos (Spec #6) al cerrar el último. Devuelve `false` si no había nada que completar.
   */
  async completePending(personaId: string): Promise<boolean> {
    const { db, pedidos, cuentas } = this.deps;
    const { rows } = await db.query(
      `SELECT 1 FROM customers.solicitud_derechos
        WHERE persona_ref = $1 AND tipo = 'eliminacion' AND estado = 'pendiente_de_pedidos'`,
      [personaId],
    );
    if (!rows[0] || (await pedidos.hayEnCurso(personaId))) return false;
    const cuentaId = await cuentas.cuentaDe(personaId);
    if (!cuentaId) return false;
    await this.erase(cuentaId, personaId);
    return true;
  }

  private async erase(cuentaId: string, personaId: string): Promise<void> {
    const { db, personas, cuentas, avisos } = this.deps;
    const contacto = await personas.contactoDe(personaId);
    await db.transaction(async (tx) => {
      await personas.anonimizar(personaId, tx);
      await this.closeRequest(personaId, tx);
      await cuentas.eliminar(cuentaId, tx);
      await tx.query('INSERT INTO customers.outbox_clientes (tipo, carga) VALUES ($1, $2::jsonb)', [
        'cliente.eliminado',
        JSON.stringify({ personaId }),
      ]);
    });
    await cuentas.trasEliminar(cuentaId);
    // La dirección ya no está guardada: este es el último correo que recibe.
    if (contacto) avisos.cuentaEliminada(contacto.correo);
  }

  private async closeRequest(personaId: string, tx: Db): Promise<void> {
    const { rowCount } = await tx.query(
      `UPDATE customers.solicitud_derechos SET estado = 'completada', completada_en = now()
        WHERE persona_ref = $1 AND tipo = 'eliminacion' AND estado <> 'completada'`,
      [personaId],
    );
    if (rowCount) return;
    await tx.query(
      `INSERT INTO customers.solicitud_derechos (persona_ref, tipo, estado, completada_en)
       VALUES ($1, 'eliminacion', 'completada', now())`,
      [personaId],
    );
  }
}
