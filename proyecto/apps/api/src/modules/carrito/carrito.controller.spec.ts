import { NotFoundException, type ArgumentsHost } from '@nestjs/common';
import { beforeEach, describe, expect, it, jest } from '@jest/globals';
import type { GuardedRequest } from '../identidad/index.js';
import type { CarritoService, VistaCarrito } from './aplicacion/carrito.service.js';
import { ConflictoCarrito } from './aplicacion/puertos.js';
import { CarritoController } from './carrito.controller.js';
import {
  CARRITO_DEPS,
  CarritoErrorFilter,
  CarritoHttpError,
  type CarritoDeps,
} from './carrito.deps.js';
import { buildCarritoModule } from './carrito.module.js';
import {
  CuponVacio,
  LimiteCarrito,
  LineaNoEncontrada,
  NadaQueDeshacer,
  ProductoNoDisponible,
} from './dominio/carrito.js';

const VISTA: VistaCarrito = {
  lineas: [],
  subtotalCentavos: 0,
  descuentoCentavos: 0,
  totalCentavos: 0,
  avisos: [],
  confirmable: false,
  puedeDeshacer: false,
  version: 0,
};

type Metodo =
  | 'ver'
  | 'agregar'
  | 'fijarCantidad'
  | 'quitar'
  | 'deshacer'
  | 'vaciar'
  | 'aplicarCupon'
  | 'quitarCupon';

function servicioFalso() {
  const fn = () =>
    jest.fn<(...args: unknown[]) => Promise<VistaCarrito>>(() => Promise.resolve(VISTA));
  const metodos: Record<Metodo, ReturnType<typeof fn>> = {
    ver: fn(),
    agregar: fn(),
    fijarCantidad: fn(),
    quitar: fn(),
    deshacer: fn(),
    vaciar: fn(),
    aplicarCupon: fn(),
    quitarCupon: fn(),
  };
  return metodos;
}

const conSesion = (cuentaId = 'cuenta-1') =>
  ({
    method: 'GET',
    headers: {},
    sesion: { cuentaId, rol: 'cliente' },
  }) as unknown as GuardedRequest;

async function rechazo(promesa: Promise<unknown>): Promise<CarritoHttpError> {
  try {
    await promesa;
  } catch (error) {
    if (error instanceof CarritoHttpError) return error;
    throw error;
  }
  throw new Error('se esperaba un error');
}

describe('CarritoController (T009)', () => {
  let servicio: ReturnType<typeof servicioFalso>;
  let habilitado: boolean;
  let controlador: CarritoController;

  beforeEach(() => {
    servicio = servicioFalso();
    habilitado = true;
    const deps: CarritoDeps = {
      carrito: servicio as unknown as CarritoService,
      isEnabled: () => Promise.resolve(habilitado),
    };
    controlador = new CarritoController(deps);
  });

  it('con el flag apagado las rutas no existen (404)', async () => {
    habilitado = false;
    await expect(controlador.ver(conSesion())).rejects.toThrow(NotFoundException);
    expect(servicio.ver).not.toHaveBeenCalled();
  });

  it('siempre usa la cuenta de la sesión, nunca una del cuerpo', async () => {
    await controlador.agregar(conSesion('cuenta-7'), {
      productoId: 'cafe',
      cantidad: 2,
      cuentaId: 'otra',
    });
    expect(servicio.agregar).toHaveBeenCalledWith('cuenta-7', 'cafe', 2);
  });

  it('sin sesión responde 401 aunque la ruta se registrara sin el guard', async () => {
    const e = await rechazo(controlador.ver({ method: 'GET', headers: {} } as GuardedRequest));
    expect([e.status, e.codigo]).toEqual([401, 'sesion_requerida']);
  });

  it.each([
    ['sin productoId', { cantidad: 1 }, 'productoId'],
    ['productoId vacío', { productoId: '  ', cantidad: 1 }, 'productoId'],
    ['productoId demasiado largo', { productoId: 'x'.repeat(101), cantidad: 1 }, 'productoId'],
    ['cantidad como texto', { productoId: 'cafe', cantidad: '2' }, 'cantidad'],
    ['cuerpo vacío', null, 'productoId'],
  ])('agregar con %s responde 422 indicando el campo', async (_caso, body, campo) => {
    const e = await rechazo(controlador.agregar(conSesion(), body));
    expect(e.status).toBe(422);
    expect(e.codigo).toBe('datos_invalidos');
    expect(e.campos?.[0]?.campo).toBe(campo);
    expect(servicio.agregar).not.toHaveBeenCalled();
  });

  it('las demás operaciones llaman al servicio con la cuenta de la sesión', async () => {
    const r = conSesion();
    await controlador.ver(r);
    await controlador.fijarCantidad(r, 'cafe', { cantidad: 3 });
    await controlador.quitar(r, 'cafe');
    await controlador.deshacer(r);
    await controlador.vaciar(r);
    await controlador.aplicarCupon(r, { codigo: 'NAVIDAD' });
    await controlador.quitarCupon(r);
    expect(servicio.ver).toHaveBeenCalledWith('cuenta-1');
    expect(servicio.fijarCantidad).toHaveBeenCalledWith('cuenta-1', 'cafe', 3);
    expect(servicio.quitar).toHaveBeenCalledWith('cuenta-1', 'cafe');
    expect(servicio.deshacer).toHaveBeenCalledWith('cuenta-1');
    expect(servicio.vaciar).toHaveBeenCalledWith('cuenta-1');
    expect(servicio.aplicarCupon).toHaveBeenCalledWith('cuenta-1', 'NAVIDAD');
    expect(servicio.quitarCupon).toHaveBeenCalledWith('cuenta-1');
  });

  it('valida el código de cupón', async () => {
    const e = await rechazo(controlador.aplicarCupon(conSesion(), { codigo: 'X'.repeat(65) }));
    expect([e.status, e.campos?.[0]?.campo]).toEqual([422, 'codigo']);
  });

  it.each([
    ['límite del carrito', new LimiteCarrito(50), 422, 'limite_carrito'],
    ['producto no disponible', new ProductoNoDisponible('cafe'), 422, 'producto_no_disponible'],
    ['cupón vacío', new CuponVacio(), 422, 'cupon_vacio'],
    ['línea inexistente', new LineaNoEncontrada('cafe'), 404, 'linea_no_encontrada'],
    ['nada que deshacer', new NadaQueDeshacer(), 409, 'nada_que_deshacer'],
    ['conflicto entre dispositivos', new ConflictoCarrito(), 409, 'carrito_en_conflicto'],
  ])('traduce %s a HTTP %p', async (_caso, error, status, codigo) => {
    servicio.deshacer.mockRejectedValueOnce(error);
    const e = await rechazo(controlador.deshacer(conSesion()));
    expect([e.status, e.codigo]).toEqual([status, codigo]);
    expect(e.message.length).toBeGreaterThan(10);
  });

  it('demasiados intentos de cupón → 429 con Retry-After', async () => {
    const error = Object.assign(new Error('Demasiados intentos con códigos de cupón no válidos.'), {
      name: 'DemasiadosIntentosCupon',
    });
    servicio.aplicarCupon.mockRejectedValueOnce(error);
    const e = await rechazo(controlador.aplicarCupon(conSesion(), { codigo: 'ADIVINA' }));
    expect([e.status, e.codigo, e.retryAfterSegundos]).toEqual([
      429,
      'demasiados_intentos_cupon',
      900,
    ]);
  });

  it('un error desconocido se propaga tal cual (500), sin disfrazarlo', async () => {
    const caido = new Error('base de datos caída');
    servicio.ver.mockRejectedValueOnce(caido);
    await expect(controlador.ver(conSesion())).rejects.toBe(caido);
  });
});

describe('buildCarritoModule', () => {
  it('registra el controlador con sus dependencias', () => {
    const deps = { carrito: {} as CarritoService, isEnabled: () => Promise.resolve(true) };
    const modulo = buildCarritoModule(deps);
    expect(Reflect.getMetadata('controllers', modulo)).toEqual([CarritoController]);
    expect(Reflect.getMetadata('providers', modulo)).toEqual([
      { provide: CARRITO_DEPS, useValue: deps },
    ]);
  });
});

interface RespuestaFalsa {
  status: jest.Mock<(code: number) => RespuestaFalsa>;
  setHeader: jest.Mock<(name: string, value: string) => void>;
  json: jest.Mock<(body: unknown) => void>;
}

describe('CarritoErrorFilter', () => {
  function host() {
    const respuesta: RespuestaFalsa = {
      status: jest.fn<(code: number) => RespuestaFalsa>(() => respuesta),
      setHeader: jest.fn<(name: string, value: string) => void>(),
      json: jest.fn<(body: unknown) => void>(),
    };
    const h = {
      switchToHttp: () => ({ getResponse: () => respuesta }),
    } as unknown as ArgumentsHost;
    return { h, respuesta };
  }

  it('responde con el formato común y sin «campos» si no hay', () => {
    const { h, respuesta } = host();
    new CarritoErrorFilter().catch(new CarritoHttpError(409, 'nada_que_deshacer', 'Nada.'), h);
    expect(respuesta.status).toHaveBeenCalledWith(409);
    expect(respuesta.json).toHaveBeenCalledWith({ codigo: 'nada_que_deshacer', mensaje: 'Nada.' });
    expect(respuesta.setHeader).not.toHaveBeenCalled();
  });

  it('incluye los campos y la cabecera Retry-After cuando corresponde', () => {
    const { h, respuesta } = host();
    const campos = [{ campo: 'codigo', mensaje: 'Escribe el código.' }];
    new CarritoErrorFilter().catch(new CarritoHttpError(429, 'x', 'Espera.', campos, 900), h);
    expect(respuesta.setHeader).toHaveBeenCalledWith('Retry-After', '900');
    expect(respuesta.json).toHaveBeenCalledWith({ codigo: 'x', mensaje: 'Espera.', campos });
  });
});
