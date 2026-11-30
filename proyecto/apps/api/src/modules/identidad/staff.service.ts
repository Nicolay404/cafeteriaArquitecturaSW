import type { TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { PersonalItem } from '../../../../../packages/contracts/src/identidad.js';
import type { PersonasRepository, PiiCipher } from '../clientes/index.js';
import { AuthError, hashPassword, isUniqueViolation, passwordError } from './auth-support.js';
import type { BackgroundMail, RequestContext } from './auth-support.js';
import { OneTimeTokens } from './one-time-tokens.js';
import type { PasswordPolicy } from './password-policy.js';
import { linkError } from './registration.service.js';
import type { SecurityEvents } from './security-events.js';
import type { SessionStore } from './sessions.js';

// US2 (FR-009): el administrador invita, desactiva y reactiva cuentas de personal. Desactivar corta
// las sesiones al instante y deja el evento `cuenta.desactivada` en el outbox, en la misma transacción.

export interface StaffDeps {
  db: TransactionalDb;
  personas: PersonasRepository;
  cipher: PiiCipher;
  policy: PasswordPolicy;
  sessions: SessionStore;
  events: SecurityEvents;
  mail: BackgroundMail;
  webOrigin: string;
}

const notFound = () =>
  new AuthError(404, 'no_encontrado', 'No encontramos esa cuenta de personal.');

interface StaffRow {
  id: string;
  persona_id: string;
  estado: 'pendiente' | 'activa' | 'desactivada';
  hash_contrasena: string | null;
  correo_confirmado_en: Date | null;
}

export class StaffService {
  constructor(private readonly deps: StaffDeps) {}

  /** Invita a una persona como personal: recibe un enlace de 72 h para elegir su contraseña. */
  async invite(
    input: { nombre: string; correo: string },
    adminId: string,
    ctx: RequestContext,
  ): Promise<{ id: string }> {
    const { db, personas, cipher, mail, events } = this.deps;
    const indice = cipher.blindIndex(input.correo);
    const duplicate = () =>
      new AuthError(409, 'cuenta_existente', 'Ya existe una cuenta con ese correo.');
    if (
      (await db.query('SELECT 1 FROM identity.cuenta WHERE indice_correo = $1', [indice])).rows[0]
    )
      throw duplicate();

    let created: { id: string; token: string };
    try {
      created = await db.transaction(async (tx) => {
        const personaId = await personas.crear(input, tx, { aceptoLaPolitica: false });
        const { rows } = await tx.query<{ id: string }>(
          `INSERT INTO identity.cuenta (persona_id, indice_correo, rol, estado)
           VALUES ($1, $2, 'personal', 'pendiente') RETURNING id`,
          [personaId, indice],
        );
        const id = rows[0]!.id;
        return { id, token: await new OneTimeTokens(tx).issue(id, 'invitacion') };
      });
    } catch (error) {
      if (isUniqueViolation(error)) throw duplicate();
      throw error;
    }
    mail.send({
      to: input.correo,
      kind: 'invitacion',
      data: {
        nombre: input.nombre,
        enlace: `${this.deps.webOrigin}/invitacion?token=${created.token}`,
      },
    });
    await events.record({
      tipo: 'cambio_rol',
      cuentaId: created.id,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { rol: 'personal', por: adminId, accion: 'invitado' },
    });
    return { id: created.id };
  }

  /** La persona invitada elige su contraseña; después inicia sesión y configura su segundo factor. */
  async acceptInvitation(input: { token: string; contrasena: string }): Promise<void> {
    const { db, personas, policy, events } = this.deps;
    const cuentaId = await db.transaction(async (tx) => {
      const result = await new OneTimeTokens(tx).redeem(input.token, 'invitacion');
      if (!result.ok) throw linkError(result.motivo);
      const { rows } = await tx.query<{ persona_id: string; estado: string }>(
        'SELECT persona_id, estado FROM identity.cuenta WHERE id = $1 FOR UPDATE',
        [result.cuentaId],
      );
      const cuenta = rows[0];
      if (!cuenta || cuenta.estado !== 'pendiente') throw linkError('invalido');
      const contacto = await personas.contactoDe(cuenta.persona_id);
      const verdict = await policy.check(input.contrasena, {
        ...(contacto ? { correo: contacto.correo, nombre: contacto.nombre } : {}),
      });
      if (!verdict.ok) throw passwordError(verdict.motivo);
      await tx.query(
        `UPDATE identity.cuenta
            SET hash_contrasena = $2, estado = 'activa', correo_confirmado_en = now(),
                actualizada_en = now()
          WHERE id = $1`,
        [result.cuentaId, await hashPassword(input.contrasena)],
      );
      return result.cuentaId;
    });
    await events.record({
      tipo: 'registro',
      cuentaId,
      detalle: { resultado: 'invitacion_aceptada' },
    });
  }

  async list(): Promise<PersonalItem[]> {
    const { db, personas } = this.deps;
    const { rows } = await db.query<{
      id: string;
      persona_id: string;
      estado: PersonalItem['estado'];
      mfa: boolean;
    }>(
      `SELECT c.id, c.persona_id, c.estado, (f.activado_en IS NOT NULL) AS mfa
         FROM identity.cuenta c LEFT JOIN identity.segundo_factor f ON f.cuenta_id = c.id
        WHERE c.rol = 'personal' ORDER BY c.creada_en, c.id`,
    );
    const items: PersonalItem[] = [];
    for (const row of rows) {
      const contacto = await personas.contactoDe(row.persona_id);
      items.push({
        id: row.id,
        nombre: contacto?.nombre ?? '',
        correo: contacto?.correo ?? '',
        estado: row.estado,
        mfaConfigurado: row.mfa,
      });
    }
    return items;
  }

  private async lockStaff(tx: Pick<TransactionalDb, 'query'>, id: string): Promise<StaffRow> {
    const { rows } = await tx.query<StaffRow>(
      `SELECT id, persona_id, estado, hash_contrasena, correo_confirmado_en
         FROM identity.cuenta WHERE id = $1 AND rol = 'personal' FOR UPDATE`,
      [id],
    );
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  async deactivate(adminId: string, id: string, ctx: RequestContext): Promise<void> {
    const { db, sessions, events } = this.deps;
    if (adminId === id)
      throw new AuthError(403, 'accion_no_permitida', 'No puedes desactivar tu propia cuenta.');
    await db.transaction(async (tx) => {
      const account = await this.lockStaff(tx, id);
      if (account.estado === 'desactivada') return;
      await tx.query(
        `UPDATE identity.cuenta SET estado = 'desactivada', actualizada_en = now() WHERE id = $1`,
        [id],
      );
      await tx.query('INSERT INTO identity.outbox_identidad (tipo, carga) VALUES ($1, $2::jsonb)', [
        'cuenta.desactivada',
        JSON.stringify({ cuentaId: id }),
      ]);
    });
    // Fuera de la transacción pero antes de responder: sus sesiones terminan de inmediato.
    await sessions.destroyAll(id);
    await events.record({
      tipo: 'cuenta_desactivada',
      cuentaId: id,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { por: adminId },
    });
  }

  async reactivate(adminId: string, id: string, ctx: RequestContext): Promise<void> {
    await this.deps.db.transaction(async (tx) => {
      const account = await this.lockStaff(tx, id);
      if (account.estado !== 'desactivada') return;
      // Si nunca aceptó la invitación vuelve a «pendiente»: sigue necesitando su enlace.
      const next = account.hash_contrasena && account.correo_confirmado_en ? 'activa' : 'pendiente';
      await tx.query(
        'UPDATE identity.cuenta SET estado = $2, actualizada_en = now() WHERE id = $1',
        [id, next],
      );
    });
    await this.deps.events.record({
      tipo: 'cuenta_reactivada',
      cuentaId: id,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { por: adminId },
    });
  }
}
