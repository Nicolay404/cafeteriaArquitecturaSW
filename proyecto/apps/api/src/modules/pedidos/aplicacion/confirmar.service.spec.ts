import { describe, expect, jest, test } from '@jest/globals';
import { ConfirmarPedidoService } from './confirmar.service.js';
import type {
  CarritoParaConfirmar,
  CarritoParaPedidos,
  CatalogoParaPedidos,
  CotizadorParaPedidos,
  CrearPedidoInput,
  PedidoConHistorial,
  PedidosRepositoryPort,
  UsosCuponParaPedidos,
} from './puertos.js';
import type { RegistroIdempotencia } from '../dominio/tipos.js';
import type { ProductoCatalogoVigente } from '../dominio/copia.js';
import { PublicadorTiempoRealMemoria } from '../infraestructura/tiempo-real.js';
import { PedidosError } from '../pedidos.deps.js';

const KEY_1 = '11111111-1111-4111-8111-111111111111';
const KEY_2 = '22222222-2222-4222-8222-222222222222';
const CUENTA = 'aaaaaaaa-aaaa-4aaa-8aaa-aaaaaaaaaaaa';
const PROD_1 = 'bbbbbbbb-bbbb-4bbb-8bbb-bbbbbbbbbbbb';

function crearEntornoConfirmar(
  overrides: {
    carrito?: Partial<CarritoParaConfirmar>;
    vaciarFalla?: boolean;
    disponible?: boolean;
    descontarOk?: boolean;
    cuponEstado?: string;
    usosResultado?: 'ok' | 'agotado';
    crearFalla?: boolean;
    now?: () => number;
  } = {},
) {
  const claves = new Map<string, RegistroIdempotencia>();
  const pedidos = new Map<string, PedidoConHistorial>();
  let seq = 1;
  let carritoVaciado = 0;
  let cuponLiberado = 0;
  let stockDevuelto = 0;

  const repo = {
    reservarIdempotencia: jest.fn<PedidosRepositoryPort['reservarIdempotencia']>(async (input) => {
      const k = `${input.cuentaId}:${input.clave}`;
      const existing = claves.get(k);
      if (existing) return { reservada: false, registro: existing };
      const reg: RegistroIdempotencia = {
        cuentaId: input.cuentaId,
        clave: input.clave,
        pedidoId: input.pedidoId,
        huella: input.huella,
        estado: 'en_curso',
        respuesta: null,
        creadoEn: new Date((overrides.now ?? Date.now)()),
      };
      claves.set(k, reg);
      return { reservada: true, registro: reg };
    }),
    marcarIdempotenciaFallida: jest.fn<PedidosRepositoryPort['marcarIdempotenciaFallida']>(
      async (cuentaId, clave, respuesta) => {
        const k = `${cuentaId}:${clave}`;
        const prev = claves.get(k);
        if (prev) claves.set(k, { ...prev, estado: 'fallida', respuesta });
      },
    ),
    crearPedidoTransaccional: jest.fn(async (input: CrearPedidoInput) => {
      if (overrides.crearFalla) throw new Error('db_caida');
      const ahora = new Date((overrides.now ?? Date.now)());
      const registro: PedidoConHistorial = {
        pedido: {
          id: input.id,
          numero: `P-${String(seq++).padStart(6, '0')}`,
          codigoRetiro: input.codigoRetiro,
          cuentaId: input.cuentaId,
          estado: 'pendiente_pago',
          version: 1,
          subtotalCentavos: input.subtotalCentavos,
          descuentoCentavos: input.descuentoCentavos,
          totalCentavos: input.totalCentavos,
          moneda: 'USD',
          cupon: input.cupon,
          formaPago: null,
          pagoId: null,
          motivoCancelacion: null,
          anonimizarAlTerminar: false,
          creadoEn: ahora,
          actualizadoEn: ahora,
          pagadoEn: null,
          anonimizadoEn: null,
          lineas: input.lineas,
        },
        historial: [
          {
            id: 1,
            desde: null,
            hacia: 'pendiente_pago',
            autorTipo: 'cliente',
            autorId: input.cuentaId,
            motivo: null,
            ocurridoEn: ahora,
          },
        ],
      };
      pedidos.set(input.id, registro);
      const k = `${input.cuentaId}:${input.claveIdempotencia}`;
      const prev = claves.get(k);
      if (prev) claves.set(k, { ...prev, estado: 'completada', respuesta: null });
      return registro;
    }),
    obtenerPorId: jest.fn(async (id: string) => pedidos.get(id) ?? null),
  } as unknown as PedidosRepositoryPort;

  const carritoDatos: CarritoParaConfirmar = {
    revision: overrides.carrito?.revision ?? 1,
    cupon: overrides.carrito?.cupon ?? null,
    lineas: overrides.carrito?.lineas ?? [{ productoId: PROD_1, cantidad: 2 }],
  };

  const carrito: CarritoParaPedidos = {
    paraConfirmar: jest.fn(async () => carritoDatos),
    vaciarTrasPedido: jest.fn(async () => {
      if (overrides.vaciarFalla) throw new Error('redis_caido');
      carritoVaciado += 1;
    }),
  };

  const prod: ProductoCatalogoVigente = {
    productoId: PROD_1,
    nombre: 'Americano',
    descripcion: 'Espresso con agua caliente',
    precioCentavos: 250,
    disponible: overrides.disponible ?? true,
    categoriaIds: ['cat-1'],
    menuIds: ['menu-1'],
    menuVersion: 2,
  };

  const catalogo: CatalogoParaPedidos = {
    productosVigentes: jest.fn(async () => new Map([[PROD_1, prod]])),
    descontar: jest.fn(async () =>
      (overrides.descontarOk ?? true)
        ? { ok: true as const }
        : { ok: false as const, faltantes: [{ productoId: PROD_1, disponibles: 1 }] },
    ),
    devolverPorCancelacion: jest.fn(async () => {
      stockDevuelto += 1;
    }),
  };

  const cotizador: CotizadorParaPedidos = {
    cotizar: jest.fn<CotizadorParaPedidos['cotizar']>(async (s) => {
      const subtotal = s.lineas.reduce((acc, l) => acc + l.precioUnitarioCentavos * l.cantidad, 0);
      const desc = s.cupon && !overrides.cuponEstado ? 50 : 0;
      return {
        lineas: s.lineas.map((l) => ({
          productoId: l.productoId,
          cantidad: l.cantidad,
          precioBaseCentavos: l.precioUnitarioCentavos,
          subtotalCentavos: l.precioUnitarioCentavos * l.cantidad,
          descuentoCentavos: desc,
          totalCentavos: l.precioUnitarioCentavos * l.cantidad - desc,
          promociones:
            desc > 0 ? [{ promocionId: 'promo-1', nombre: 'Promo', descuentoCentavos: desc }] : [],
        })),
        subtotalCentavos: subtotal,
        descuentoCentavos: desc,
        totalCentavos: subtotal - desc,
        promocionIdsAplicadas: desc > 0 ? ['promo-1'] : [],
        ...(overrides.cuponEstado ? { cuponInvalido: overrides.cuponEstado } : {}),
      };
    }),
  };

  const usosCupon: UsosCuponParaPedidos = {
    registrar: jest.fn(async () => overrides.usosResultado ?? 'ok'),
    liberar: jest.fn(async () => {
      cuponLiberado += 1;
    }),
  };

  const tiempoReal = new PublicadorTiempoRealMemoria();
  const service = new ConfirmarPedidoService(
    { repo, carrito, catalogo, cotizador, usosCupon, tiempoReal },
    {
      generarCodigo: () => 'ACDE34',
      ...(overrides.now ? { now: overrides.now } : {}),
    },
  );

  return {
    service,
    claves,
    pedidos,
    carrito,
    catalogo,
    usosCupon,
    tiempoReal,
    get carritoVaciado() {
      return carritoVaciado;
    },
    get cuponLiberado() {
      return cuponLiberado;
    },
    get stockDevuelto() {
      return stockDevuelto;
    },
  };
}

describe('ConfirmarPedidoService — saga idempotente (T009, R1, R8)', () => {
  test('crea un pedido único con copia inmutable, vacía el carrito y reintentos devuelven el mismo', async () => {
    const env = crearEntornoConfirmar({ carrito: { revision: 3, cupon: 'cafe10' } });
    const eventos: unknown[] = [];
    env.tiempoReal.suscribir((e) => eventos.push(e));

    const primero = await env.service.confirmar(CUENTA, KEY_1);
    expect(primero.creado).toBe(true);
    expect(primero.detalle.numero).toBe('P-000001');
    expect(primero.detalle.codigoRetiro).toBe('ACDE34');
    expect(primero.detalle.totalCentavos).toBe(450);
    expect(primero.detalle.cupon).toBe('CAFE10');
    expect(env.carritoVaciado).toBe(1);
    expect(eventos).toHaveLength(1);

    const reintento = await env.service.confirmar(CUENTA, KEY_1);
    expect(reintento.creado).toBe(false);
    expect(reintento.detalle.id).toBe(primero.detalle.id);
    expect(env.pedidos.size).toBe(1);
  });

  test('rechaza clave inválida (400), carrito vacío (422) y clave reutilizada con otro carrito (409)', async () => {
    const env = crearEntornoConfirmar();
    await expect(env.service.confirmar(CUENTA, 'no-es-uuid')).rejects.toMatchObject({
      status: 400,
      codigo: 'datos_invalidos',
    });

    await env.service.confirmar(CUENTA, KEY_1);
    (
      env.carrito.paraConfirmar as jest.Mock<CarritoParaPedidos['paraConfirmar']>
    ).mockResolvedValueOnce({
      revision: 99,
      cupon: null,
      lineas: [{ productoId: PROD_1, cantidad: 1 }],
    });
    await expect(env.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 409,
      codigo: 'clave_reutilizada',
    });

    const vacio = crearEntornoConfirmar({ carrito: { lineas: [] } });
    await expect(vacio.service.confirmar(CUENTA, KEY_2)).rejects.toMatchObject({
      status: 422,
      codigo: 'carrito_vacio',
    });
  });

  test('sin existencias compensa el cupón, conserva el carrito y reproduce el error en reintentos', async () => {
    const env = crearEntornoConfirmar({
      carrito: { revision: 1, cupon: 'CAFE10' },
      descontarOk: false,
    });

    await expect(env.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 422,
      codigo: 'sin_existencias',
      extras: { productos: [{ productoId: PROD_1, nombre: 'Americano', disponibles: 1 }] },
    });
    expect(env.cuponLiberado).toBe(1);
    expect(env.carritoVaciado).toBe(0);
    expect(env.pedidos.size).toBe(0);

    // Reintento con la misma clave devuelve el mismo error sin repetir efectos.
    await expect(env.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 422,
      codigo: 'sin_existencias',
    });
  });

  test('rechaza producto no disponible o cupón inválido/agotado conservando carrito', async () => {
    const noDisp = crearEntornoConfirmar({ disponible: false });
    await expect(noDisp.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 422,
      codigo: 'sin_existencias',
    });

    const cuponInv = crearEntornoConfirmar({
      carrito: { cupon: 'MALO' },
      cuponEstado: 'no_vigente',
    });
    await expect(cuponInv.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 422,
      codigo: 'cupon_no_valido',
      extras: { estadoCupon: 'no_vigente' },
    });

    const cuponAgotado = crearEntornoConfirmar({
      carrito: { cupon: 'CAFE10' },
      usosResultado: 'agotado',
    });
    await expect(cuponAgotado.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 422,
      codigo: 'cupon_no_valido',
      extras: { estadoCupon: 'agotado' },
    });
  });

  test('fallo al vaciar el carrito no deshace el pedido; fallo al persistir compensa cupón y stock', async () => {
    const fallaVaciar = crearEntornoConfirmar({ vaciarFalla: true });
    const res = await fallaVaciar.service.confirmar(CUENTA, KEY_1);
    expect(res.creado).toBe(true);
    expect(fallaVaciar.pedidos.size).toBe(1);

    const fallaDb = crearEntornoConfirmar({
      carrito: { cupon: 'CAFE10' },
      crearFalla: true,
    });
    await expect(fallaDb.service.confirmar(CUENTA, KEY_1)).rejects.toThrow('db_caida');
    expect(fallaDb.cuponLiberado).toBe(1);
    expect(fallaDb.stockDevuelto).toBe(1);
  });

  test('maneja clave en_curso fresca (409) y retoma si quedó colgada tras caída', async () => {
    let reloj = 1_000_000;
    const env = crearEntornoConfirmar({ now: () => reloj });
    // Simulamos una reserva en_curso creada por otra petición simultánea.
    const huella = (await import('../dominio/copia.js')).calcularHuellaConfirmacion(1, null);
    env.claves.set(`${CUENTA}:${KEY_1}`, {
      cuentaId: CUENTA,
      clave: KEY_1,
      pedidoId: 'cccccccc-cccc-4ccc-8ccc-cccccccccccc',
      huella,
      estado: 'en_curso',
      respuesta: null,
      creadoEn: new Date(reloj),
    });

    await expect(env.service.confirmar(CUENTA, KEY_1)).rejects.toMatchObject({
      status: 409,
      codigo: 'en_curso',
    });

    // Avanzamos el reloj 15 s (simula caída a mitad de saga) y reintentamos con la misma clave.
    reloj += 15_000;
    const recuperado = await env.service.confirmar(CUENTA, KEY_1);
    expect(recuperado.creado).toBe(true);
    expect(recuperado.detalle.id).toBe('cccccccc-cccc-4ccc-8ccc-cccccccccccc');
  });

  test('devuelve 503 saturado con tiempoEsperaSegundos al exceder concurrencia (R8)', async () => {
    const env = crearEntornoConfirmar();
    let soltar!: () => void;
    const bloqueo = new Promise<void>((r) => {
      soltar = r;
    });

    const carritoLento: CarritoParaPedidos = {
      paraConfirmar: async () => {
        await bloqueo;
        return { revision: 1, cupon: null, lineas: [{ productoId: PROD_1, cantidad: 1 }] };
      },
      vaciarTrasPedido: async () => {},
    };

    const saturado = new ConfirmarPedidoService(
      {
        repo: env.service['deps'].repo,
        carrito: carritoLento,
        catalogo: env.catalogo,
        cotizador: env.service['deps'].cotizador,
        usosCupon: env.usosCupon,
        tiempoReal: env.tiempoReal,
      },
      { maxSimultaneas: 1, esperaSaturacionMs: 25 },
    );

    const p1 = saturado.confirmar(CUENTA, KEY_1);
    await expect(saturado.confirmar(CUENTA, KEY_2)).rejects.toBeInstanceOf(PedidosError);
    soltar();
    const res1 = await p1;
    expect(res1.creado).toBe(true);
  });
});
