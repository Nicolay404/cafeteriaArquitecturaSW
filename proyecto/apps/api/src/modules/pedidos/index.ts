export { PedidosModule, buildPedidosModule } from './pedidos.module.js';
export {
  CONTACTO_CAFETERIA_DEFAULT,
  PEDIDOS_DEPS,
  PedidosError,
  PedidosErrorFilter,
  aPedidoCola,
  aPedidoDetalle,
  aPedidoResumen,
  construirSobreEvento,
  requirePedidosEnabled,
  traducirEstadoAClientes,
} from './pedidos.deps.js';
export type { CampoError, PedidosDeps } from './pedidos.deps.js';
export { ESTADOS_PEDIDO, DominioPedidoError } from './dominio/tipos.js';
export type {
  Actor,
  CambioEstado,
  EstadoIdempotencia,
  EstadoPedido,
  LineaPedido,
  MotivoSistema,
  NombreEventoPedido,
  Pedido,
  PedidoColaDto,
  PedidoDetalleDto,
  PedidoResumenDto,
  PromocionEnLinea,
  RegistroIdempotencia,
  SobreEventoPedido,
} from './dominio/tipos.js';
export {
  ETIQUETAS_ESTADO,
  esCancelablePorCliente,
  esFinal,
  textoEstado,
  validarTransicion,
} from './dominio/estados.js';
export { calcularHuellaConfirmacion, construirCopiaInmutable } from './dominio/copia.js';
export type {
  CopiaInmutablePedido,
  CotizacionEntrada,
  LineaCotizadaEntrada,
  ProductoCatalogoVigente,
} from './dominio/copia.js';
export {
  ALFABETO_CODIGO_RETIRO,
  LONGITUD_CODIGO_RETIRO,
  compararCodigoRetiro,
  formatoNumeroPedido,
  generarCodigoRetiro,
  normalizarCodigoRetiro,
} from './dominio/codigo-retiro.js';
export { ConfirmarPedidoService } from './aplicacion/confirmar.service.js';
export type {
  ConfirmarPedidoConfig,
  ResultadoConfirmacion,
} from './aplicacion/confirmar.service.js';
export { ESTADOS_COLA_DEFAULT, EstadoPedidoService } from './aplicacion/estado.service.js';
export type { EstadoPedidoConfig } from './aplicacion/estado.service.js';
export type {
  CarritoParaConfirmar,
  CarritoParaPedidos,
  CatalogoParaPedidos,
  CotizacionConPromociones,
  CotizadorParaPedidos,
  CrearPedidoInput,
  EventoOutboxEntrada,
  EventoTiempoReal,
  FaltanteProducto,
  LimitadorCodigoRetiro,
  ListaPedidosPaginada,
  PedidoConHistorial,
  PedidosParaPagos,
  PedidosRepositoryPort,
  PedidosWorkerApi,
  PublicadorTiempoReal,
  ResultadoDescuentoCatalogo,
  ResultadoIntentoCodigo,
  ResultadoReservaIdempotencia,
  TransicionPersistenciaInput,
  UsosCuponParaPedidos,
} from './aplicacion/puertos.js';
export { PedidosRepository } from './infraestructura/pedidos.repository.js';
export {
  CarritoNoConectadoAdapter,
  CatalogoPedidosAdapter,
  CotizadorPedidosAdapter,
  PedidosPorClienteAdapter,
  UsosCuponMemoriaAdapter,
} from './infraestructura/adaptadores.js';
export {
  LimitadorCodigoRetiroMemoria,
  LimitadorCodigoRetiroRedis,
  MAX_INTENTOS_CODIGO_RETIRO,
  PublicadorTiempoRealMemoria,
  PublicadorTiempoRealRedis,
  VENTANA_CODIGO_RETIRO_SEG,
} from './infraestructura/tiempo-real.js';
