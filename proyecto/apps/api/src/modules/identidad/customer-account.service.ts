import type { DatosDeCuenta } from '../../../../../packages/contracts/src/clientes.js';
import type { Db, TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { CuentaDeCliente, PersonasRepository, PiiCipher } from '../clientes/index.js';
import {
  AuthError,
  hashPassword,
  isUniqueViolation,
  passwordError,
  tooManyAttempts,
  verifyPassword,
} from './auth-support.js';
import type { BackgroundMail, RequestContext } from './auth-support.js';
import { OneTimeTokens } from './one-time-tokens.js';
import type { PasswordPolicy } from './password-policy.js';
import type { RateLimiter } from './rate-limiter.js';
import { linkError } from './registration.service.js';
import type { SecurityEvents } from './security-events.js';
import type { SessionStore } from './sessions.js';

// US3 (FR-010): lo que el cliente cambia de su CUENTA de acceso. Identidad cumple la interfaz que
// pide Clientes; la contraseña y el índice del correo no salen de este módulo.

export interface CustomerAccountDeps {
  db: TransactionalDb;
  personas: PersonasRepository;
  cipher: PiiCipher;
  policy: PasswordPolicy;
  limiter: RateLimiter;
  sessions: SessionStore;
  events: SecurityEvents;
  mail: BackgroundMail;
  webOrigin: string;
}

const PASSWORD_FAILURES = { limit: 5, windowSeconds: 15 * 60 };
const EMAIL_CHANGES = { limit: 3, windowSeconds: 3600 };

const notFound = () => new AuthError(404, 'no_encontrado', 'No encontramos tu cuenta.');

interface AccountRow {
  persona_id: string;
  hash_contrasena: string | null;
  indice_correo: string;
}

export class CustomerAccountService implements CuentaDeCliente {
  constructor(private readonly deps: CustomerAccountDeps) {}

  private async account(cuentaId: string): Promise<AccountRow> {
    const { rows } = await this.deps.db.query<AccountRow>(
      `SELECT persona_id, hash_contrasena, indice_correo FROM identity.cuenta
        WHERE id = $1 AND estado = 'activa'`,
      [cuentaId],
    );
    if (!rows[0]) throw notFound();
    return rows[0];
  }

  async personaDe(cuentaId: string): Promise<string | null> {
    const { rows } = await this.deps.db.query<{ persona_id: string }>(
      'SELECT persona_id FROM identity.cuenta WHERE id = $1',
      [cuentaId],
    );
    return rows[0]?.persona_id ?? null;
  }

  async cuentaDe(personaId: string): Promise<string | null> {
    const { rows } = await this.deps.db.query<{ id: string }>(
      'SELECT id FROM identity.cuenta WHERE persona_id = $1',
      [personaId],
    );
    return rows[0]?.id ?? null;
  }

  async datosDeCuenta(cuentaId: string): Promise<DatosDeCuenta> {
    const { db } = this.deps;
    const account = await db.query<{
      rol: string;
      estado: string;
      creada_en: Date;
      correo_confirmado_en: Date | null;
      mfa: boolean;
    }>(
      `SELECT c.rol, c.estado, c.creada_en, c.correo_confirmado_en,
              (f.activado_en IS NOT NULL) AS mfa
         FROM identity.cuenta c LEFT JOIN identity.segundo_factor f ON f.cuenta_id = c.id
        WHERE c.id = $1`,
      [cuentaId],
    );
    const row = account.rows[0];
    if (!row) throw notFound();
    const events = await db.query<{
      tipo: string;
      creado_en: Date;
      ip_truncada: string | null;
      agente: string | null;
    }>(
      `SELECT tipo, creado_en, ip_truncada, agente FROM identity.evento_seguridad
        WHERE cuenta_id = $1 ORDER BY creado_en, id`,
      [cuentaId],
    );
    return {
      rol: row.rol,
      estado: row.estado,
      creadaEn: row.creada_en.toISOString(),
      correoConfirmadoEn: row.correo_confirmado_en?.toISOString() ?? null,
      segundoFactorActivo: row.mfa,
      eventosDeSeguridad: events.rows.map((event) => ({
        tipo: event.tipo,
        fecha: event.creado_en.toISOString(),
        ipTruncada: event.ip_truncada,
        agente: event.agente,
      })),
    };
  }

  async eliminar(cuentaId: string, tx: Db): Promise<void> {
    // El índice deja de derivarse del correo: no se puede buscar y la dirección queda libre.
    await tx.query(
      `UPDATE identity.cuenta
          SET estado = 'desactivada', hash_contrasena = NULL, indice_correo = 'eliminada:' || id,
              actualizada_en = now()
        WHERE id = $1`,
      [cuentaId],
    );
    for (const table of ['segundo_factor', 'codigo_recuperacion', 'token_un_uso'])
      await tx.query(`DELETE FROM identity.${table} WHERE cuenta_id = $1`, [cuentaId]);
  }

  async trasEliminar(cuentaId: string): Promise<void> {
    await this.deps.sessions.destroyAll(cuentaId);
    // Sin cuenta asociada, como pide el inventario: solo queda constancia de que ocurrió.
    await this.deps.events.record({ tipo: 'cuenta_eliminada' });
  }

  async cambiarContrasena(
    cuentaId: string,
    sesionToken: string,
    input: { actual: string; nueva: string },
    ctx: RequestContext,
  ): Promise<void> {
    const { db, personas, policy, limiter, sessions, events } = this.deps;
    const key = `reautenticar:${cuentaId}`;
    const gate = await limiter.status(key, PASSWORD_FAILURES);
    if (!gate.allowed) throw tooManyAttempts(gate.retryAfterSeconds);

    const cuenta = await this.account(cuentaId);
    if (!cuenta.hash_contrasena || !(await verifyPassword(cuenta.hash_contrasena, input.actual))) {
      await limiter.record(key, PASSWORD_FAILURES);
      throw new AuthError(401, 'contrasena_incorrecta', 'La contraseña actual no es correcta.', {
        campos: [{ campo: 'actual', mensaje: 'La contraseña actual no es correcta.' }],
      });
    }
    const contacto = await personas.contactoDe(cuenta.persona_id);
    const verdict = await policy.check(input.nueva, {
      ...(contacto ? { correo: contacto.correo, nombre: contacto.nombre } : {}),
    });
    if (!verdict.ok) throw passwordError(verdict.motivo, 'nueva');

    await db.query(
      'UPDATE identity.cuenta SET hash_contrasena = $2, actualizada_en = now() WHERE id = $1',
      [cuentaId, await hashPassword(input.nueva)],
    );
    await limiter.reset(key);
    // La sesión que hace el cambio sigue; cualquier otra (quizá robada) termina.
    await sessions.destroyAll(cuentaId, sesionToken);
    await events.record({ tipo: 'cambio_contrasena', cuentaId, ip: ctx.ip, agente: ctx.agente });
  }

  async pedirCambioDeCorreo(
    cuentaId: string,
    correoNuevo: string,
    ctx: RequestContext,
  ): Promise<void> {
    const { db, personas, cipher, limiter, mail, events, webOrigin } = this.deps;
    const gate = await limiter.record(`cambio-correo:${cuentaId}`, EMAIL_CHANGES);
    if (!gate.allowed) throw tooManyAttempts(gate.retryAfterSeconds);

    const cuenta = await this.account(cuentaId);
    const indice = cipher.blindIndex(correoNuevo);
    if (indice === cuenta.indice_correo)
      throw new AuthError(400, 'datos_invalidos', 'Revisa los campos marcados.', {
        campos: [{ campo: 'correoNuevo', mensaje: 'Ese ya es tu correo actual.' }],
      });
    const contacto = await personas.contactoDe(cuenta.persona_id);
    const taken = await db.query('SELECT 1 FROM identity.cuenta WHERE indice_correo = $1', [
      indice,
    ]);
    // FR-006: la respuesta es la misma; solo quien lee ese buzón se entera de que ya tiene cuenta.
    if (taken.rows[0]) mail.send({ to: correoNuevo, kind: 'cuenta_existente' });
    else {
      const token = await db.transaction(async (tx) => {
        await personas.guardarCorreoPendiente(cuenta.persona_id, correoNuevo, tx);
        return new OneTimeTokens(tx).issue(cuentaId, 'cambio_correo');
      });
      mail.send({
        to: correoNuevo,
        kind: 'cambio_correo_confirmar',
        data: {
          ...(contacto ? { nombre: contacto.nombre } : {}),
          enlace: `${webOrigin}/perfil/confirmar-correo?token=${token}`,
        },
      });
    }
    if (contacto) mail.send({ to: contacto.correo, kind: 'cambio_correo_aviso' });
    await events.record({
      tipo: 'cambio_correo',
      cuentaId,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { paso: 'pedido' },
    });
  }

  /** Solo la propia cuenta puede canjear su enlace; el de otra no se consume. */
  async confirmarCambioDeCorreo(
    cuentaId: string,
    token: string,
    ctx: RequestContext,
  ): Promise<void> {
    const { db, personas, cipher, events } = this.deps;
    const cuenta = await this.account(cuentaId);
    try {
      await db.transaction(async (tx) => {
        const result = await new OneTimeTokens(tx).redeem(token, 'cambio_correo');
        if (!result.ok) throw linkError(result.motivo);
        if (result.cuentaId !== cuentaId) throw linkError('invalido');
        const correo = await personas.correoPendiente(cuenta.persona_id, tx);
        if (!correo) throw linkError('invalido');
        await tx.query(
          'UPDATE identity.cuenta SET indice_correo = $2, actualizada_en = now() WHERE id = $1',
          [cuentaId, cipher.blindIndex(correo)],
        );
        await personas.aplicarCorreo(cuenta.persona_id, correo, tx);
      });
    } catch (error) {
      // Alguien registró ese correo entre el pedido y la confirmación.
      if (isUniqueViolation(error))
        throw new AuthError(
          409,
          'correo_no_disponible',
          'No pudimos usar ese correo. Pide el cambio de nuevo con otro.',
        );
      throw error;
    }
    await events.record({
      tipo: 'cambio_correo',
      cuentaId,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { paso: 'confirmado' },
    });
  }
}
