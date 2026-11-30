import type { TransactionalDb } from '../../../../../packages/contracts/src/db.js';
import type { PersonasRepository, PiiCipher } from '../clientes/index.js';
import { AuthError, hashPassword, tooManyAttempts, verifyPassword } from './auth-support.js';
import type { RequestContext } from './auth-support.js';
import {
  generateRecoveryCodes,
  newSecret,
  normalizeRecoveryCode,
  otpauthUri,
  verifyTotp,
} from './mfa.js';
import type { RateLimiter } from './rate-limiter.js';
import type { SecurityEvents } from './security-events.js';
import type { SessionStore } from './sessions.js';

// US2 (FR-008, research D-09): segundo factor TOTP para personal y administradores. El secreto se
// guarda CIFRADO; los códigos de recuperación, con Argon2id y de un solo uso. Cada código TOTP vale
// una vez (se guarda el último paso aceptado) y los fallos se limitan por cuenta.

export interface MfaDeps {
  db: TransactionalDb;
  personas: PersonasRepository;
  cipher: PiiCipher;
  sessions: SessionStore;
  limiter: RateLimiter;
  events: SecurityEvents;
  /** Reloj inyectable para las pruebas. */
  now?: () => number;
}

const SECRET_COLUMN = 'segundo_factor.secreto';
const FAILURES = { limit: 5, windowSeconds: 15 * 60 };

const invalidCode = () =>
  new AuthError(401, 'codigo_invalido', 'El código no es correcto. Inténtalo de nuevo.');

interface FactorRow {
  secreto_cifrado: string;
  activado_en: Date | null;
  ultimo_paso_usado: string | null;
}

export class MfaService {
  constructor(private readonly deps: MfaDeps) {}

  private now() {
    return this.deps.now?.() ?? Date.now();
  }

  private async factor(cuentaId: string): Promise<FactorRow | undefined> {
    const { rows } = await this.deps.db.query<FactorRow>(
      'SELECT secreto_cifrado, activado_en, ultimo_paso_usado FROM identity.segundo_factor WHERE cuenta_id = $1',
      [cuentaId],
    );
    return rows[0];
  }

  /** ¿Tiene la cuenta el segundo factor activo? */
  async isEnabled(cuentaId: string): Promise<boolean> {
    return (await this.factor(cuentaId))?.activado_en != null;
  }

  /** Genera un secreto nuevo y lo devuelve una sola vez para el QR o para escribirlo a mano. */
  async startSetup(cuentaId: string): Promise<{ secreto: string; uri: string }> {
    const { db, personas, cipher } = this.deps;
    if (await this.isEnabled(cuentaId))
      throw new AuthError(409, 'mfa_ya_activo', 'Tu segundo factor ya está activo.');

    const { rows } = await db.query<{ persona_id: string }>(
      'SELECT persona_id FROM identity.cuenta WHERE id = $1',
      [cuentaId],
    );
    const contacto = rows[0] ? await personas.contactoDe(rows[0].persona_id) : null;
    const secreto = newSecret();
    // Solo se reescribe mientras NO esté activado: un secreto activo no se pisa por esta vía.
    await db.query(
      `INSERT INTO identity.segundo_factor (cuenta_id, secreto_cifrado) VALUES ($1, $2)
       ON CONFLICT (cuenta_id) DO UPDATE
          SET secreto_cifrado = EXCLUDED.secreto_cifrado, ultimo_paso_usado = NULL
        WHERE identity.segundo_factor.activado_en IS NULL`,
      [cuentaId, cipher.encrypt(secreto, SECRET_COLUMN)],
    );
    return { secreto, uri: otpauthUri(secreto, contacto?.correo ?? 'cuenta') };
  }

  /** Activa el factor con un primer código válido y entrega los códigos de recuperación UNA vez. */
  async confirmSetup(
    cuentaId: string,
    sessionToken: string,
    code: string,
    ctx: RequestContext,
  ): Promise<{ codigosRecuperacion: string[] }> {
    const { db, cipher, limiter, sessions, events } = this.deps;
    const key = `mfa-activar:${cuentaId}`;
    const gate = await limiter.status(key, FAILURES);
    if (!gate.allowed) throw tooManyAttempts(gate.retryAfterSeconds);

    const factor = await this.factor(cuentaId);
    if (!factor || factor.activado_en)
      throw new AuthError(
        409,
        'mfa_no_iniciado',
        'Primero pide el código QR para configurar tu segundo factor.',
      );
    const result = verifyTotp(
      cipher.decrypt(factor.secreto_cifrado, SECRET_COLUMN),
      code,
      undefined,
      this.now(),
    );
    if (!result.ok) {
      await limiter.record(key, FAILURES);
      throw new AuthError(400, 'datos_invalidos', 'Revisa el código.', {
        campos: [
          {
            campo: 'codigo',
            mensaje:
              'El código no es correcto. Comprueba que la hora de tu teléfono sea la automática y escribe el código vigente.',
          },
        ],
      });
    }

    const codes = generateRecoveryCodes();
    const hashes = await Promise.all(codes.map((item) => hashPassword(item)));
    const activated = await db.transaction(async (tx) => {
      const { rowCount } = await tx.query(
        `UPDATE identity.segundo_factor SET activado_en = now(), ultimo_paso_usado = $2
          WHERE cuenta_id = $1 AND activado_en IS NULL`,
        [cuentaId, result.step],
      );
      if (rowCount !== 1) return false;
      await tx.query('DELETE FROM identity.codigo_recuperacion WHERE cuenta_id = $1', [cuentaId]);
      for (const hash of hashes)
        await tx.query(
          'INSERT INTO identity.codigo_recuperacion (cuenta_id, hash) VALUES ($1, $2)',
          [cuentaId, hash],
        );
      return true;
    });
    if (!activated) throw new AuthError(409, 'mfa_ya_activo', 'Tu segundo factor ya está activo.');

    await limiter.reset(key);
    await sessions.update(sessionToken, { mfaVerificado: true });
    await events.record({ tipo: 'mfa_activado', cuentaId, ip: ctx.ip, agente: ctx.agente });
    return { codigosRecuperacion: codes };
  }

  /** Completa el acceso con un código TOTP o un código de recuperación. */
  async verify(
    cuentaId: string,
    sessionToken: string,
    input: { codigo?: string; codigoRecuperacion?: string },
    ctx: RequestContext,
  ): Promise<void> {
    const { limiter, sessions, events } = this.deps;
    const key = `mfa:${cuentaId}`;
    const gate = await limiter.status(key, FAILURES);
    if (!gate.allowed) throw tooManyAttempts(gate.retryAfterSeconds);

    const factor = await this.factor(cuentaId);
    if (!factor?.activado_en)
      throw new AuthError(
        403,
        'mfa_no_configurado',
        'Todavía no configuraste tu segundo factor. Configúralo para continuar.',
      );

    const method = input.codigo !== undefined ? 'totp' : 'recuperacion';
    const ok =
      method === 'totp'
        ? await this.checkTotp(cuentaId, factor, input.codigo ?? '')
        : await this.checkRecovery(cuentaId, input.codigoRecuperacion ?? '');
    if (!ok) {
      await limiter.record(key, FAILURES);
      await events.record({
        tipo: 'acceso_fallido',
        cuentaId,
        ip: ctx.ip,
        agente: ctx.agente,
        detalle: { factor: method },
      });
      throw invalidCode();
    }
    await limiter.reset(key);
    await sessions.update(sessionToken, { mfaVerificado: true });
    await events.record({
      tipo: 'acceso_ok',
      cuentaId,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { factor: method },
    });
  }

  private async checkTotp(cuentaId: string, factor: FactorRow, code: string): Promise<boolean> {
    const last = factor.ultimo_paso_usado === null ? undefined : Number(factor.ultimo_paso_usado);
    const result = verifyTotp(
      this.deps.cipher.decrypt(factor.secreto_cifrado, SECRET_COLUMN),
      code,
      last,
      this.now(),
    );
    if (!result.ok) return false;
    // Atómico: dos peticiones con el mismo código no pasan las dos.
    const { rowCount } = await this.deps.db.query(
      `UPDATE identity.segundo_factor SET ultimo_paso_usado = $2
        WHERE cuenta_id = $1 AND (ultimo_paso_usado IS NULL OR ultimo_paso_usado < $2)`,
      [cuentaId, result.step],
    );
    return rowCount === 1;
  }

  private async checkRecovery(cuentaId: string, raw: string): Promise<boolean> {
    const code = normalizeRecoveryCode(raw);
    if (!code) return false;
    const { rows } = await this.deps.db.query<{ id: string; hash: string }>(
      'SELECT id, hash FROM identity.codigo_recuperacion WHERE cuenta_id = $1 AND usado_en IS NULL',
      [cuentaId],
    );
    for (const row of rows) {
      if (!(await verifyPassword(row.hash, code))) continue;
      const { rowCount } = await this.deps.db.query(
        'UPDATE identity.codigo_recuperacion SET usado_en = now() WHERE id = $1 AND usado_en IS NULL',
        [row.id],
      );
      return rowCount === 1;
    }
    return false;
  }

  /** Cuántos códigos de recuperación le quedan a la cuenta. */
  async remainingRecoveryCodes(cuentaId: string): Promise<number> {
    const { rows } = await this.deps.db.query<{ total: string }>(
      'SELECT count(*) AS total FROM identity.codigo_recuperacion WHERE cuenta_id = $1 AND usado_en IS NULL',
      [cuentaId],
    );
    return Number(rows[0]?.total ?? 0);
  }

  /** Un administrador restablece el segundo factor de otra persona: pierde sus sesiones y lo configura de nuevo. */
  async reset(adminId: string, targetId: string, ctx: RequestContext): Promise<void> {
    const { db, sessions, events } = this.deps;
    if (adminId === targetId)
      throw new AuthError(
        403,
        'accion_no_permitida',
        'No puedes restablecer tu propio segundo factor: pide a otro administrador que lo haga.',
      );
    const { rows } = await db.query<{ rol: string }>(
      'SELECT rol FROM identity.cuenta WHERE id = $1',
      [targetId],
    );
    if (!rows[0] || rows[0].rol === 'cliente')
      throw new AuthError(404, 'no_encontrado', 'No encontramos esa cuenta de personal.');
    await db.transaction(async (tx) => {
      await tx.query('DELETE FROM identity.codigo_recuperacion WHERE cuenta_id = $1', [targetId]);
      await tx.query('DELETE FROM identity.segundo_factor WHERE cuenta_id = $1', [targetId]);
    });
    await sessions.destroyAll(targetId);
    await events.record({
      tipo: 'mfa_restablecido',
      cuentaId: targetId,
      ip: ctx.ip,
      agente: ctx.agente,
      detalle: { por: adminId },
    });
  }
}
