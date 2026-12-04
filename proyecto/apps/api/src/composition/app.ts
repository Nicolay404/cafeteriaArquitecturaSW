import 'reflect-metadata';
import { Module } from '@nestjs/common';
import { NestFactory } from '@nestjs/core';
import { Pool } from 'pg';
import { createClient } from 'redis';
import {
  AlmacenRedisPostgres,
  CarritoService,
  CatalogoParaCarritoAdaptador,
  buildCarritoModule,
} from '../modules/carrito/index.js';
import {
  CatalogoAdminService,
  CatalogoCache,
  CatalogoRepository,
  CatalogoService,
  DisponibilidadService,
  ImagenesService,
  PgAlmacenImagenes,
  buildCatalogoModule,
} from '../modules/catalogo/index.js';
import {
  ConsentsService,
  PersonasRepository,
  PiiCipher,
  RightsService,
  ProfileService,
  buildClientesModule,
} from '../modules/clientes/index.js';
import type { PedidosPorCliente } from '../modules/clientes/index.js';
import {
  BackgroundMail,
  CustomerAccountService,
  HibpChecker,
  LoginService,
  MfaService,
  PasswordPolicy,
  RateLimiter,
  RegistrationService,
  SecurityEvents,
  SessionStore,
  StaffService,
  buildIdentidadModule,
} from '../modules/identidad/index.js';
import { SmtpMail } from '../modules/notificaciones/index.js';
import { PagosModule, readPaymentsConfig } from '../modules/pagos/index.js';
import type { PaymentsConfig } from '../modules/pagos/index.js';
import {
  CarritoNoConectadoAdapter,
  CatalogoPedidosAdapter,
  ConfirmarPedidoService,
  CotizadorPedidosAdapter,
  EstadoPedidoService,
  LimitadorCodigoRetiroRedis,
  PedidosPorClienteAdapter,
  PedidosRepository,
  PublicadorTiempoRealRedis,
  UsosCuponMemoriaAdapter,
  buildPedidosModule,
} from '../modules/pedidos/index.js';
import type { CarritoParaPedidos } from '../modules/pedidos/index.js';
import {
  AdminPromocionesService,
  CatalogoParaPromocionesAdaptador,
  CotizadorPromociones,
  buildPromocionesModule,
  crearPromociones,
} from '../modules/promociones/index.js';
import { ReportesModule } from '../modules/reportes/index.js';
import { FlagsService } from '../platform/flags.service.js';
import { buildPlatformModule } from '../platform/platform.module.js';
import type { PlatformConfig } from '../platform/platform.module.js';
import { PgDatabase } from './pg-database.js';

// Raíz de composición: el único lugar que conoce a la vez `pg`, Redis, SMTP y los módulos de
// dominio. Construye los servicios con sus dependencias y arma la aplicación Nest.
export interface AppConfig extends PlatformConfig {
  appEnv: string;
  webOrigin: string;
  smtpHost: string;
  smtpPort: number;
  piiKeys: Readonly<Record<number, string>>;
  piiIndexKey: string;
  sessionSecret: string;
  hibpEnabled: boolean;
  /** Zona horaria local de la cafetería (IANA); por defecto America/Guayaquil. */
  cafeTimezone?: string;
  /** Pedidos del cliente; por defecto usa el repositorio real de Pedidos (Spec #6). */
  pedidos?: PedidosPorCliente;
  /** Adaptador de carrito para Pedidos (opcional hasta fusionar Spec #4). */
  pedidosCarrito?: CarritoParaPedidos;
  /** Plazo de pago en minutos antes de cancelación automática (por defecto 30). */
  pedidosPlazoPagoMin?: number;
  /** Configuración de pagos (opcional en pruebas; por defecto usa pasarela simulada). */
  payments?: PaymentsConfig;
  /** Reloj de sesiones y reautenticación; solo lo cambian las pruebas. */
  clock?: () => number;
}

export async function createApp(config: AppConfig) {
  const pool = new Pool({ connectionString: config.databaseUrl, max: 10 });
  pool.on('error', () => {});
  const db = new PgDatabase(pool);
  const prefix = config.flagsPrefix.replace(/:flags$/, '');

  const cipher = new PiiCipher({ keys: config.piiKeys, indexKey: config.piiIndexKey });
  const personas = new PersonasRepository(db, cipher);
  const limiter = new RateLimiter({ redisUrl: config.redisUrl, prefix: `${prefix}:limite` });
  const sessions = new SessionStore({
    redisUrl: config.redisUrl,
    prefix: `${prefix}:sesiones`,
    secret: config.sessionSecret,
    ...(config.clock ? { now: config.clock } : {}),
  });
  const events = new SecurityEvents(db);
  const smtp = new SmtpMail({ host: config.smtpHost, port: config.smtpPort });
  const mail = new BackgroundMail(smtp);
  const policy = new PasswordPolicy(config.hibpEnabled ? new HibpChecker() : undefined);
  const flags = new FlagsService(config);

  const shared = {
    db,
    personas,
    cipher,
    policy,
    limiter,
    events,
    mail,
    webOrigin: config.webOrigin,
  };
  const identidad = buildIdentidadModule({
    registration: new RegistrationService(shared),
    login: new LoginService({
      ...shared,
      sessions,
      ...(config.clock ? { now: config.clock } : {}),
    }),
    mfa: new MfaService({ ...shared, sessions }),
    staff: new StaffService({ ...shared, sessions }),
    sessions,
    events,
    ...(config.clock ? { now: config.clock } : {}),
    isEnabled: () => flags.isEnabled('identidad-habilitada'),
    cookieSecure: config.appEnv !== 'local',
  });

  const cuentas = new CustomerAccountService({ ...shared, sessions });
  const pedidosRepo = new PedidosRepository(db);
  const pedidosPorCliente = new PedidosPorClienteAdapter(pedidosRepo, (personaId) =>
    cuentas.cuentaDe(personaId),
  );
  const pedidos = config.pedidos ?? pedidosPorCliente;
  const consents = new ConsentsService(db);
  const rights = new RightsService({
    db,
    personas,
    consents,
    pedidos,
    cuentas,
    avisos: {
      cuentaEliminada: (to) => mail.send({ to, kind: 'cuenta_eliminada' }),
      eliminacionPendiente: (to) => mail.send({ to, kind: 'eliminacion_pendiente' }),
    },
  });
  const clientes = buildClientesModule({
    cuentas,
    profile: new ProfileService({ personas, pedidos }),
    consents,
    rights,
    isEnabled: () => flags.isEnabled('identidad-habilitada'),
  });

  const catalogoCache = new CatalogoCache({
    redisUrl: config.redisUrl,
    prefix: `${prefix}:catalogo`,
  });
  const catalogoRepo = new CatalogoRepository(db);
  const catalogoService = new CatalogoService({
    repo: catalogoRepo,
    cache: catalogoCache,
    zonaHoraria: config.cafeTimezone ?? 'America/Guayaquil',
    ...(config.clock ? { now: config.clock } : {}),
  });
  const catalogoAdmin = new CatalogoAdminService({
    db,
    cache: catalogoCache,
    zonaHoraria: config.cafeTimezone ?? 'America/Guayaquil',
    ...(config.clock ? { now: config.clock } : {}),
  });
  const disponibilidadService = new DisponibilidadService({ db, cache: catalogoCache });
  const imagenesService = new ImagenesService(new PgAlmacenImagenes(db));
  const catalogo = buildCatalogoModule({
    catalogo: catalogoService,
    admin: catalogoAdmin,
    disponibilidad: disponibilidadService,
    imagenes: imagenesService,
    isEnabled: () => flags.isEnabled('catalogo-habilitado'),
  });

  // Promociones (Spec #5), detrás de `promociones-habilitado` (apagado por defecto): sin el flag no
  // existen las rutas de administración y el carrito cotiza a precio base, sin promociones ni
  // cupones. Usa un cliente Redis propio (caché de vigentes y límite de intentos de cupón) que se
  // cierra al apagar la app.
  const { clock } = config;
  const reloj = clock ? { reloj: () => new Date(clock()) } : {};
  const promocionesRedis: ReturnType<typeof createClient> = createClient({ url: config.redisUrl });
  promocionesRedis.on('error', () => {});
  await promocionesRedis.connect();
  const promocionesModulo = crearPromociones({
    pool,
    redis: promocionesRedis,
    prefijo: prefix,
    ...reloj,
  });
  const promociones = buildPromocionesModule({
    admin: new AdminPromocionesService({
      administrar: promocionesModulo.administrar,
      cotizador: promocionesModulo.cotizador,
      catalogo: new CatalogoParaPromocionesAdaptador(catalogoService),
      zonaHoraria: config.cafeTimezone ?? 'America/Guayaquil',
    }),
    isEnabled: () => flags.isEnabled('promociones-habilitado'),
  });
  const preciosSinPromociones = new CotizadorPromociones(
    { candidatas: async () => [] },
    {
      limitador: { estaBloqueado: async () => false, registrarFallo: async () => {} },
      ...reloj,
    },
  );

  // Carrito (Spec #4), detrás de `carrito-habilitado` (apagado por defecto). Aplica promociones y
  // cupones solo con `promociones-habilitado` encendido; si no, precio base.
  const carritoRedis: ReturnType<typeof createClient> = createClient({ url: config.redisUrl });
  carritoRedis.on('error', () => {});
  await carritoRedis.connect();
  const carritoService = new CarritoService({
    almacen: new AlmacenRedisPostgres(pool, carritoRedis, { prefijo: prefix }),
    catalogo: new CatalogoParaCarritoAdaptador(catalogoService),
    precios: {
      cotizar: async (solicitud) =>
        (await flags.isEnabled('promociones-habilitado'))
          ? promocionesModulo.cotizador.cotizar(solicitud)
          : preciosSinPromociones.cotizar(solicitud),
    },
    ...reloj,
  });
  const carrito = buildCarritoModule({
    carrito: carritoService,
    isEnabled: () => flags.isEnabled('carrito-habilitado'),
  });

  const pedidosTiempoReal = new PublicadorTiempoRealRedis({
    redisUrl: config.redisUrl,
    channel: `${prefix}:pedidos:cambios`,
  });
  const pedidosLimitador = new LimitadorCodigoRetiroRedis({
    redisUrl: config.redisUrl,
    prefix: `${prefix}:pedidos`,
  });
  const catalogoParaPedidos = new CatalogoPedidosAdapter(catalogoService, disponibilidadService);
  const cotizadorParaPedidos = new CotizadorPedidosAdapter();
  const usosCuponParaPedidos = new UsosCuponMemoriaAdapter();
  const carritoParaPedidos = config.pedidosCarrito ?? new CarritoNoConectadoAdapter();
  const plazoPagoMinutos =
    config.pedidosPlazoPagoMin ?? (Number(process.env['PEDIDOS_PLAZO_PAGO_MIN']) || 30);
  const maxConfirmaciones = Number(process.env['PEDIDOS_CONFIRMACIONES_SIMULTANEAS']) || 50;

  const confirmarPedidoService = new ConfirmarPedidoService(
    {
      repo: pedidosRepo,
      carrito: carritoParaPedidos,
      catalogo: catalogoParaPedidos,
      cotizador: cotizadorParaPedidos,
      usosCupon: usosCuponParaPedidos,
      tiempoReal: pedidosTiempoReal,
    },
    {
      maxSimultaneas: maxConfirmaciones,
      ...(config.clock ? { now: config.clock } : {}),
    },
  );
  const estadoPedidoService = new EstadoPedidoService(
    {
      repo: pedidosRepo,
      catalogo: catalogoParaPedidos,
      usosCupon: usosCuponParaPedidos,
      tiempoReal: pedidosTiempoReal,
      limitadorCodigo: pedidosLimitador,
    },
    {
      plazoPagoMinutos,
      ...(config.clock ? { now: config.clock } : {}),
    },
  );
  const pedidosModulo = buildPedidosModule({
    confirmar: confirmarPedidoService,
    estado: estadoPedidoService,
    tiempoReal: pedidosTiempoReal,
    isEnabled: () => flags.isEnabled('pedidos-habilitado'),
  });

  const pagos = PagosModule.register({
    db,
    config:
      config.payments ??
      (process.env['PAYMENT_GATEWAY_PROVIDER']
        ? readPaymentsConfig()
        : {
            gatewayProvider: 'mock',
            webhookSecret: 'mock_secret',
            maxPendingCashOrders: 2,
          }),
  });

  const reportes = ReportesModule.register({ db });

  // Al cerrar la aplicación (app.close o una señal) se liberan las conexiones propias.
  const cleanup = {
    async onModuleDestroy() {
      await mail.idle();
      smtp.close();
      await Promise.allSettled([
        limiter.close(),
        sessions.close(),
        catalogoCache.close(),
        carritoRedis.close(),
        promocionesRedis.close(),
        pedidosTiempoReal.close(),
        pedidosLimitador.close(),
        pool.end(),
      ]);
    },
  };

  @Module({
    imports: [
      buildPlatformModule(config),
      identidad,
      clientes,
      catalogo,
      carrito,
      promociones,
      pedidosModulo,
      pagos,
      reportes,
    ],
    providers: [{ provide: 'LIMPIEZA', useValue: cleanup }],
  })
  class AppModule {}

  const app = await NestFactory.create(AppModule, { logger: false });
  // La web (otro contenedor de la red privada) reenvía la IP del visitante en X-Forwarded-For: solo
  // se confía en esa cabecera si llega desde una dirección privada, nunca desde Internet.
  app.getHttpAdapter().getInstance().set('trust proxy', 'loopback, linklocal, uniquelocal');
  app.enableShutdownHooks();
  return {
    app,
    mail,
    rights,
    catalogo: catalogoService,
    disponibilidad: disponibilidadService,
    imagenes: imagenesService,
    catalogoCache,
    carrito: carritoService,
    promociones: promocionesModulo,
    pedidosConfirmar: confirmarPedidoService,
    pedidosEstado: estadoPedidoService,
    pedidosRepo,
    pedidosTiempoReal,
  };
}
