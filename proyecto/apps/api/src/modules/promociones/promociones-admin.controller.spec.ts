import { NotFoundException } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import { AuthError, type GuardedRequest } from '../identidad/index.js';
import type { AdminPromocionesService } from './aplicacion/administracion.service.js';
import { PromocionesAdminController } from './promociones-admin.controller.js';
import { PROMOCIONES_DEPS } from './promociones.deps.js';
import { buildPromocionesModule } from './promociones.module.js';

const ID = '11111111-1111-4111-8111-111111111111';
const valido = {
  nombre: 'Navidad',
  valor: { tipo: 'porcentaje', puntosBasicos: 2000 },
  alcance: { categoriaIds: ['calientes'] },
  inicio: '2026-12-20T00:00',
  fin: '2026-12-26T00:00',
};

const admin = () =>
  ({
    method: 'POST',
    headers: {},
    sesion: { cuentaId: 'admin-1', rol: 'admin' },
  }) as unknown as GuardedRequest;

function servicioFalso() {
  const ok = () =>
    jest.fn<(...args: unknown[]) => Promise<unknown>>(() => Promise.resolve({ ok: true }));
  return {
    listar: ok(),
    crear: ok(),
    simular: ok(),
    detalle: ok(),
    actualizar: ok(),
    cambiarEstado: ok(),
  };
}

async function authError(promesa: Promise<unknown>): Promise<AuthError> {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof AuthError) return error;
    throw error;
  }
  throw new Error('se esperaba AuthError');
}

describe('PromocionesAdminController (T010, T022)', () => {
  let servicio: ReturnType<typeof servicioFalso>;
  let habilitado: boolean;
  let c: PromocionesAdminController;

  beforeEach(() => {
    servicio = servicioFalso();
    habilitado = true;
    c = new PromocionesAdminController({
      admin: servicio as unknown as AdminPromocionesService,
      isEnabled: () => Promise.resolve(habilitado),
    });
  });

  it('con el flag apagado ninguna ruta existe (404)', async () => {
    habilitado = false;
    await expect(c.listar(undefined, undefined)).rejects.toThrow(NotFoundException);
    await expect(c.crear(admin(), valido)).rejects.toThrow(NotFoundException);
    await expect(c.simular(admin(), {})).rejects.toThrow(NotFoundException);
    await expect(c.detalle(ID)).rejects.toThrow(NotFoundException);
    await expect(c.actualizar(admin(), ID, {})).rejects.toThrow(NotFoundException);
    await expect(c.cambiarEstado(admin(), ID, 'pausar', {})).rejects.toThrow(NotFoundException);
    expect(servicio.crear).not.toHaveBeenCalled();
  });

  it('listar filtra por estado y etiqueta; un estado inválido → 400', async () => {
    await c.listar('pausada', ' Navidad ');
    expect(servicio.listar).toHaveBeenCalledWith({
      estado: 'pausada',
      etiquetaFestividad: 'Navidad',
    });
    await c.listar(undefined, '  ');
    expect(servicio.listar).toHaveBeenLastCalledWith({});
    const e = await authError(c.listar('borrada', undefined));
    expect([e.status, e.options.campos?.[0]?.campo]).toEqual([400, 'estado']);
  });

  it('crear valida la forma y registra como actor la cuenta de la sesión', async () => {
    await c.crear(admin(), valido);
    expect(servicio.crear).toHaveBeenCalledWith(
      { ...valido, alcance: { productoIds: [], categoriaIds: ['calientes'], menuIds: [] } },
      'admin-1',
    );
  });

  it.each([
    ['sin nombre', { ...valido, nombre: undefined }],
    ['tipo desconocido', { ...valido, valor: { tipo: 'regalo' } }],
    ['fecha con otro formato', { ...valido, inicio: '20/12/2026' }],
    ['campo inesperado', { ...valido, cuentaId: 'otra' }],
  ])('crear con %s → 400 datos_invalidos', async (_caso, body) => {
    const e = await authError(c.crear(admin(), body));
    expect([e.status, e.codigo]).toEqual([400, 'datos_invalidos']);
    expect(servicio.crear).not.toHaveBeenCalled();
  });

  it('sin sesión → 401 aunque la ruta se registrara sin el guard', async () => {
    const e = await authError(c.crear({ method: 'POST', headers: {} } as GuardedRequest, valido));
    expect(e.status).toBe(401);
  });

  it('simular pasa el carrito de ejemplo y el actor', async () => {
    const body = { instante: '2026-12-24T09:00', lineas: [{ productoId: 'cafe', cantidad: 2 }] };
    await c.simular(admin(), body);
    expect(servicio.simular).toHaveBeenCalledWith(body, 'admin-1');
    expect(
      (await authError(c.simular(admin(), { instante: '2026-12-24T09:00', lineas: [] }))).status,
    ).toBe(400);
  });

  it('un id que no es UUID → 404 sin llegar al servicio', async () => {
    await expect(c.detalle('1; DROP TABLE')).rejects.toThrow(NotFoundException);
    await expect(c.actualizar(admin(), 'abc', { ...valido, revisionEsperada: 1 })).rejects.toThrow(
      NotFoundException,
    );
    expect(servicio.detalle).not.toHaveBeenCalled();
    await c.detalle(ID);
    expect(servicio.detalle).toHaveBeenCalledWith(ID);
  });

  it('editar exige la revisión esperada', async () => {
    expect((await authError(c.actualizar(admin(), ID, valido))).status).toBe(400);
    await c.actualizar(admin(), ID, { ...valido, revisionEsperada: 2 });
    expect(servicio.actualizar.mock.calls[0]?.[0]).toBe(ID);
    expect(servicio.actualizar.mock.calls[0]?.[2]).toBe('admin-1');
  });

  it('cambiar de estado: acción válida con revisión; otra acción → 404', async () => {
    await c.cambiarEstado(admin(), ID, 'archivar', { revisionEsperada: 4 });
    expect(servicio.cambiarEstado).toHaveBeenCalledWith(ID, 'archivar', 4, 'admin-1');
    await expect(c.cambiarEstado(admin(), ID, 'borrar', { revisionEsperada: 4 })).rejects.toThrow(
      NotFoundException,
    );
    expect((await authError(c.cambiarEstado(admin(), ID, 'pausar', {}))).status).toBe(400);
  });
});

describe('buildPromocionesModule', () => {
  it('registra el controlador de administración con sus dependencias', () => {
    const deps = { admin: {} as AdminPromocionesService, isEnabled: () => Promise.resolve(true) };
    const modulo = buildPromocionesModule(deps);
    expect(Reflect.getMetadata('controllers', modulo)).toEqual([PromocionesAdminController]);
    expect(Reflect.getMetadata('providers', modulo)).toEqual([
      { provide: PROMOCIONES_DEPS, useValue: deps },
    ]);
  });
});
