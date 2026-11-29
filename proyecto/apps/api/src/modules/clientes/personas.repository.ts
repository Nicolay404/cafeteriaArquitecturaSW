import type { Db } from '../../../../../packages/contracts/src/db.js';
import { PiiCipher } from './pii-cipher.js';
import type { ContactoDeCuenta } from './ports.js';

// T018 — la persona (nombre, correo, teléfono) vive SOLO aquí y siempre cifrada por columna
// (constitución III). Identidad solo conoce el id y el índice ciego del correo. Esta clase es la
// implementación interna; el resto de módulos usa la interfaz pública `ContactoDeCuenta`.

export const POLITICA_VERSION = '2026-11';
const NOMBRE = 'persona.nombre';
const CORREO = 'persona.correo';
const TELEFONO = 'persona.telefono';
const PREFERENCIAS = 'persona.preferencias';
const PENDIENTE = 'persona.correo_pendiente';

export interface Perfil {
  nombre: string;
  correo: string;
  telefono: string | null;
  preferencias: Record<string, string>;
  correoPendiente: string | null;
}

export class PersonasRepository implements ContactoDeCuenta {
  constructor(
    private readonly db: Db,
    private readonly cipher: PiiCipher,
  ) {}

  /**
   * Crea la persona y deja constancia de que aceptó la política de privacidad (FR-001). Recibe la
   * transacción de quien llama para no dejar PII huérfana si falla la cuenta.
   */
  async crear(
    input: { nombre: string; correo: string },
    tx: Db = this.db,
    options: { aceptoLaPolitica: boolean } = { aceptoLaPolitica: true },
  ): Promise<string> {
    const { rows } = await tx.query<{ id: string }>(
      `INSERT INTO customers.persona (nombre_cifrado, correo_cifrado)
       VALUES ($1, $2) RETURNING id`,
      [this.cipher.encrypt(input.nombre, NOMBRE), this.cipher.encrypt(input.correo, CORREO)],
    );
    const id = rows[0]!.id;
    // Una persona invitada por un administrador todavía NO aceptó la política: no se registra por ella.
    if (options.aceptoLaPolitica) {
      await tx.query(
        `INSERT INTO customers.consentimiento (persona_id, finalidad, estado, version_politica)
         VALUES ($1, 'politica_privacidad', 'otorgado', $2)`,
        [id, POLITICA_VERSION],
      );
    }
    return id;
  }

  async perfilDe(personaId: string): Promise<Perfil | null> {
    const { rows } = await this.db.query<{
      nombre_cifrado: string;
      correo_cifrado: string;
      telefono_cifrado: string | null;
      preferencias_cifradas: string | null;
      correo_pendiente_cifrado: string | null;
    }>(
      `SELECT nombre_cifrado, correo_cifrado, telefono_cifrado, preferencias_cifradas,
              correo_pendiente_cifrado
         FROM customers.persona WHERE id = $1 AND eliminada_en IS NULL`,
      [personaId],
    );
    const row = rows[0];
    if (!row) return null;
    const open = (value: string | null, column: string) =>
      value === null ? null : this.cipher.decrypt(value, column);
    const preferences = open(row.preferencias_cifradas, PREFERENCIAS);
    return {
      nombre: this.cipher.decrypt(row.nombre_cifrado, NOMBRE),
      correo: this.cipher.decrypt(row.correo_cifrado, CORREO),
      telefono: open(row.telefono_cifrado, TELEFONO),
      preferencias: preferences ? (JSON.parse(preferences) as Record<string, string>) : {},
      correoPendiente: open(row.correo_pendiente_cifrado, PENDIENTE),
    };
  }

  /** Cambia solo lo que llega; `telefono: null` o unas preferencias vacías borran el dato. */
  async actualizarPerfil(
    personaId: string,
    cambios: {
      nombre?: string | undefined;
      telefono?: string | null | undefined;
      preferencias?: Record<string, string> | undefined;
    },
  ): Promise<void> {
    const values: unknown[] = [personaId];
    const sets: string[] = [];
    const set = (column: string, value: string | null) => {
      values.push(value);
      sets.push(`${column} = $${values.length}`);
    };
    const { nombre, telefono, preferencias } = cambios;
    if (nombre !== undefined) set('nombre_cifrado', this.cipher.encrypt(nombre, NOMBRE));
    if (telefono !== undefined)
      set('telefono_cifrado', telefono && this.cipher.encrypt(telefono, TELEFONO));
    if (preferencias !== undefined)
      set(
        'preferencias_cifradas',
        Object.keys(preferencias).length > 0
          ? this.cipher.encrypt(JSON.stringify(preferencias), PREFERENCIAS)
          : null,
      );
    if (sets.length === 0) return;
    await this.db.query(
      `UPDATE customers.persona SET ${sets.join(', ')}, actualizada_en = now()
        WHERE id = $1 AND eliminada_en IS NULL`,
      values,
    );
  }

  async guardarCorreoPendiente(personaId: string, correo: string, tx: Db = this.db): Promise<void> {
    await tx.query(
      `UPDATE customers.persona SET correo_pendiente_cifrado = $2, actualizada_en = now()
        WHERE id = $1 AND eliminada_en IS NULL`,
      [personaId, this.cipher.encrypt(correo, PENDIENTE)],
    );
  }

  async correoPendiente(personaId: string, tx: Db = this.db): Promise<string | null> {
    const { rows } = await tx.query<{ correo_pendiente_cifrado: string | null }>(
      `SELECT correo_pendiente_cifrado FROM customers.persona
        WHERE id = $1 AND eliminada_en IS NULL FOR UPDATE`,
      [personaId],
    );
    const sealed = rows[0]?.correo_pendiente_cifrado;
    return sealed ? this.cipher.decrypt(sealed, PENDIENTE) : null;
  }

  /** El correo confirmado pasa a ser el vigente y se avisa a quien escuche el outbox. */
  async aplicarCorreo(personaId: string, correo: string, tx: Db): Promise<void> {
    await tx.query(
      `UPDATE customers.persona
          SET correo_cifrado = $2, correo_pendiente_cifrado = NULL, actualizada_en = now()
        WHERE id = $1`,
      [personaId, this.cipher.encrypt(correo, CORREO)],
    );
    await tx.query('INSERT INTO customers.outbox_clientes (tipo, carga) VALUES ($1, $2::jsonb)', [
      'cliente.correo_cambiado',
      JSON.stringify({ personaId }),
    ]);
  }

  /**
   * Eliminación LOPDP: las columnas obligatorias quedan con marcadores sin significado, las demás
   * vacías y los consentimientos se borran. La fila sobrevive para que los pedidos sigan contando.
   */
  async anonimizar(personaId: string, tx: Db): Promise<void> {
    await tx.query(
      `UPDATE customers.persona
          SET nombre_cifrado = $2, correo_cifrado = $3, telefono_cifrado = NULL,
              preferencias_cifradas = NULL, correo_pendiente_cifrado = NULL,
              eliminada_en = now(), actualizada_en = now()
        WHERE id = $1 AND eliminada_en IS NULL`,
      [
        personaId,
        this.cipher.encrypt('Cuenta eliminada', NOMBRE),
        this.cipher.encrypt('eliminada', CORREO),
      ],
    );
    await tx.query('DELETE FROM customers.consentimiento WHERE persona_id = $1', [personaId]);
  }

  async contactoDe(personaId: string): Promise<{ nombre: string; correo: string } | null> {
    const { rows } = await this.db.query<{ nombre_cifrado: string; correo_cifrado: string }>(
      `SELECT nombre_cifrado, correo_cifrado FROM customers.persona
        WHERE id = $1 AND eliminada_en IS NULL`,
      [personaId],
    );
    const row = rows[0];
    if (!row) return null;
    return {
      nombre: this.cipher.decrypt(row.nombre_cifrado, NOMBRE),
      correo: this.cipher.decrypt(row.correo_cifrado, CORREO),
    };
  }
}
