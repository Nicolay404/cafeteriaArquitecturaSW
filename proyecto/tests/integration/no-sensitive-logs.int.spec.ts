import { afterAll, beforeAll, describe, expect, jest, test } from '@jest/globals';
import { generateSync } from 'otplib';
import { PASSWORD, startCustomerApp } from './clientes.fixture.js';
import type { CustomerApp } from './clientes.fixture.js';

// T042 — FR-016: tras recorrer todos los flujos, ni la salida del proceso, ni los eventos de
// seguridad, ni los outbox, ni las solicitudes de derechos, ni las respuestas de error contienen
// contraseñas, enlaces, códigos o datos personales en claro.
const NEW_PASSWORD = 'la segunda frase tampoco debe verse';
const WRONG_PASSWORD = 'una equivocada que nadie debe registrar';
const NAME = 'Zacarías Inconfundible';
const PHONE = '+593955512345';
const PREFERENCE = 'sinlactosaunica';

describe('T042 — nada sensible fuera de su sitio', () => {
  let app: CustomerApp;
  const output: string[] = [];

  beforeAll(async () => {
    app = await startCustomerApp('t042');
  });
  afterAll(async () => {
    await app?.stop();
  });

  test('registro, acceso, recuperación, segundo factor, perfil y eliminación', async () => {
    const capture = (...parts: unknown[]) => {
      output.push(parts.map(String).join(' '));
      return true;
    };
    const spies = [
      jest.spyOn(process.stdout, 'write').mockImplementation(capture),
      jest.spyOn(process.stderr, 'write').mockImplementation(capture),
      ...(['log', 'info', 'warn', 'error', 'debug'] as const).map((method) =>
        jest.spyOn(console, method).mockImplementation(capture),
      ),
    ];
    const secrets = [PASSWORD, NEW_PASSWORD, WRONG_PASSWORD, NAME, PHONE, PREFERENCE];
    const failures: string[] = [];
    try {
      // Control: si la captura no funcionara, la búsqueda en la salida no probaría nada.
      console.log('centinela-de-captura');
      const ana = await app.customer(NAME);
      const nuevo = app.email('nuevocorreo');
      secrets.push(ana.correo, nuevo, ana.csrf, ana.cookie.slice(4));
      const keep = async (request: ReturnType<CustomerApp['api']>) => {
        const result = await request;
        if (result.status >= 400) failures.push(result.text);
        return result;
      };

      await keep(
        app.api('/api/auth/acceso', { body: { correo: ana.correo, contrasena: WRONG_PASSWORD } }),
      );
      await keep(
        app.api('/api/auth/registro', {
          body: { nombre: NAME, correo: ana.correo, contrasena: 'corta', aceptaPolitica: true },
        }),
      );
      await app.api('/api/auth/recuperar', { body: { correo: ana.correo } });
      const recovery = await app.tokenFrom(ana.correo, 'Recupera tu contraseña');
      secrets.push(recovery);

      const mfa = await app.api('/api/auth/mfa/activar/iniciar', { actor: ana });
      const secret = mfa.body['secreto'] as string;
      await keep(
        app.api('/api/auth/mfa/activar/confirmar', { actor: ana, body: { codigo: '000000' } }),
      );
      const code = generateSync({ secret });
      const activated = await app.api('/api/auth/mfa/activar/confirmar', {
        actor: ana,
        body: { codigo: code },
      });
      expect(activated.status).toBe(200);
      const recoveryCodes = activated.body['codigosRecuperacion'] as string[];
      secrets.push(secret, ...recoveryCodes);

      await app.api('/api/clientes/yo', {
        method: 'PATCH',
        actor: ana,
        body: { telefono: PHONE, preferencias: { leche: PREFERENCE } },
      });
      await keep(
        app.api('/api/clientes/yo/contrasena', {
          actor: ana,
          body: { actual: WRONG_PASSWORD, nueva: NEW_PASSWORD },
        }),
      );
      await app.api('/api/clientes/yo/correo', { actor: ana, body: { correoNuevo: nuevo } });
      const change = await app.tokenFrom(nuevo, 'Confirma tu nuevo correo');
      secrets.push(change);
      await app.api('/api/clientes/yo/correo/confirmar', { actor: ana, body: { token: change } });
      await keep(
        app.api('/api/clientes/yo/correo/confirmar', { actor: ana, body: { token: change } }),
      );
      await app.api('/api/clientes/yo/contrasena', {
        actor: ana,
        body: { actual: PASSWORD, nueva: NEW_PASSWORD },
      });
      await app.reauthenticate(ana, NEW_PASSWORD);
      const deleted = await app.api('/api/clientes/yo', {
        method: 'DELETE',
        actor: ana,
        body: { confirmacion: 'ELIMINAR' },
      });
      expect(deleted.status).toBe(202);
      await app.mailsTo(nuevo);
    } finally {
      for (const spy of spies) spy.mockRestore();
    }

    const dump = async (table: string) =>
      JSON.stringify((await app.pool.query(`SELECT * FROM ${table}`)).rows);
    const places: Record<string, string> = {
      salida: output.join('\n'),
      respuestas: failures.join('\n'),
    };
    for (const table of [
      'identity.evento_seguridad',
      'identity.outbox_identidad',
      'customers.outbox_clientes',
      'customers.solicitud_derechos',
      'customers.persona',
      'identity.cuenta',
      'identity.token_un_uso',
    ])
      places[table] = await dump(table);

    expect(places['salida']).toContain('centinela-de-captura');
    expect(failures.length).toBeGreaterThanOrEqual(4);
    expect(places['identity.evento_seguridad']).toContain('cambio_contrasena');
    const found = Object.entries(places).flatMap(([place, text]) =>
      secrets
        .filter((value) => text.includes(value))
        .map((value) => `${place}: ${value.slice(0, 12)}`),
    );
    expect(found).toEqual([]);
  });
});
