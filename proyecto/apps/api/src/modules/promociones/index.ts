export { PromocionesModule, buildPromocionesModule } from './promociones.module.js';
export type { PromocionesDeps } from './promociones.deps.js';
export {
  AdminPromocionesService,
  type CatalogoParaPromociones,
  type DependenciasAdmin,
  type ProductoParaPromociones,
  type PromocionRespuesta,
} from './aplicacion/administracion.service.js';
export { CatalogoParaPromocionesAdaptador } from './infraestructura/catalogo.adaptador.js';
export {
  crearPromociones,
  type AdministracionPromociones,
  type DependenciasPromociones,
  type ModuloPromociones,
  type UsosDeCupon,
} from './composicion.js';
export {
  CotizadorPromociones,
  DemasiadosIntentosCupon,
  type FuentePromociones,
  type Reloj,
} from './aplicacion/cotizador.service.js';
export { SolicitudInvalida } from './dominio/motor-precios.js';
export {
  TransicionNoPermitida,
  validarPromocion,
  type AccionEstado,
  type BorradorPromocion,
  type DatosPromocion,
  type ErrorCampo,
} from './dominio/promocion.js';
export {
  ConflictoVersion,
  CuponDuplicado,
  PromocionArchivada,
  PromocionNoEncontrada,
  type CambioPromocion,
} from './infraestructura/promociones.repository.js';
export type {
  Cotizacion,
  EstadoCupon,
  LineaACotizar,
  LineaCotizada,
  Promocion,
  PromocionAplicada,
  PromocionesApi,
  ResultadoUsos,
  SolicitudCotizacion,
} from './dominio/tipos.js';
