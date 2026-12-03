import { describe, expect, it } from '@jest/globals';
import { OlvidarClienteEliminado, type CuentasParaCarrito } from './olvidar-cliente.js';
import type { AlmacenCarritos } from './puertos.js';
import type { Carrito } from '../dominio/tipos.js';

const T0 = new Date('2026-12-01T15:00:00.000Z');

function almacenCon(...cuentas: string[]) {
  const datos = new Map<string, Carrito>(
    cuentas.map((cuentaId) => [
      cuentaId,
      { cuentaId, lineas: [], ultimaActividad: T0, version: 1 },
    ]),
  );
  const borrados: string[] = [];
  const almacen: AlmacenCarritos = {
    obtener: (id) => Promise.resolve(datos.get(id)),
    guardar: (c) => Promise.resolve(c),
    borrar: (id) => {
      borrados.push(id);
      datos.delete(id);
      return Promise.resolve();
    },
  };
  return { almacen, datos, borrados };
}

const cuentas: CuentasParaCarrito = {
  cuentaDe: (personaId) => Promise.resolve(personaId === 'persona-1' ? 'cuenta-1' : null),
};

describe('OlvidarClienteEliminado (T014, LOPDP)', () => {
  it('con la carga real de Clientes ({ personaId }) borra el carrito de su cuenta', async () => {
    const { almacen, datos, borrados } = almacenCon('cuenta-1', 'cuenta-2');
    const caso = new OlvidarClienteEliminado({ almacen, cuentas });
    expect(await caso.manejar({ personaId: 'persona-1' })).toBe('borrado');
    expect(borrados).toEqual(['cuenta-1']);
    expect(datos.has('cuenta-2')).toBe(true);
  });

  it('también acepta el cuentaId directamente, sin consultar a Clientes', async () => {
    const { almacen, borrados } = almacenCon('cuenta-9');
    const caso = new OlvidarClienteEliminado({
      almacen,
      cuentas: { cuentaDe: () => Promise.reject(new Error('no se debe consultar')) },
    });
    expect(await caso.manejar({ cuentaId: 'cuenta-9', personaId: 'persona-9' })).toBe('borrado');
    expect(borrados).toEqual(['cuenta-9']);
  });

  it('es idempotente: repetir el evento no falla', async () => {
    const { almacen, borrados } = almacenCon('cuenta-1');
    const caso = new OlvidarClienteEliminado({ almacen, cuentas });
    await caso.manejar({ personaId: 'persona-1' });
    expect(await caso.manejar({ personaId: 'persona-1' })).toBe('borrado');
    expect(borrados).toEqual(['cuenta-1', 'cuenta-1']);
  });

  it('si la persona no tiene cuenta no hay carrito que borrar', async () => {
    const { almacen, borrados } = almacenCon('cuenta-1');
    const caso = new OlvidarClienteEliminado({ almacen, cuentas });
    expect(await caso.manejar({ personaId: 'otra' })).toBe('sin_cuenta');
    expect(borrados).toEqual([]);
  });

  it.each([null, 'texto', {}, { personaId: '' }, { personaId: 7 }, { cuentaId: '  ' }])(
    'rechaza una carga sin identificador válido: %p',
    async (carga) => {
      const caso = new OlvidarClienteEliminado({ almacen: almacenCon().almacen, cuentas });
      await expect(caso.manejar(carga)).rejects.toThrow('cliente.eliminado');
    },
  );

  it('un fallo al borrar se propaga para que el evento se reintente', async () => {
    const { almacen } = almacenCon('cuenta-1');
    const caso = new OlvidarClienteEliminado({
      almacen: { ...almacen, borrar: () => Promise.reject(new Error('Redis caído')) },
      cuentas,
    });
    await expect(caso.manejar({ personaId: 'persona-1' })).rejects.toThrow('Redis caído');
  });
});
