import { Badge } from '@cafeteria/ui';
import type {
  AccionPromocion,
  EstadoPromocion,
  PromocionHttp,
} from '../../../../../../packages/contracts/src/promociones.ts';
import {
  ESTADO,
  TEXTO_ACCION,
  accionesPara,
  describirAlcance,
  describirValor,
  fechaLegible,
} from './formulario.ts';

// Lista de promociones con su estado en texto (no solo color), su descuento en palabras y su
// ventana de vigencia en hora de la cafetería. Cada acción nombra la promoción a la que afecta.

export type Filtro = EstadoPromocion | 'todas';

const FILTROS: readonly { valor: Filtro; texto: string }[] = [
  { valor: 'todas', texto: 'Todas' },
  { valor: 'activa', texto: 'Activas' },
  { valor: 'pausada', texto: 'Pausadas' },
  { valor: 'archivada', texto: 'Archivadas' },
];

export function FiltroEstado({
  valor,
  onCambio,
}: Readonly<{ valor: Filtro; onCambio: (f: Filtro) => void }>) {
  return (
    <fieldset className="promo-filtro">
      <legend>Mostrar</legend>
      {FILTROS.map((f) => (
        <div key={f.valor} className="campo-casilla">
          <input
            id={`promo-filtro-${f.valor}`}
            type="radio"
            name="filtro"
            checked={valor === f.valor}
            onChange={() => onCambio(f.valor)}
          />
          <label htmlFor={`promo-filtro-${f.valor}`}>{f.texto}</label>
        </div>
      ))}
    </fieldset>
  );
}

function usosDelCupon(p: PromocionHttp): string {
  if (!p.cupon) return '';
  const limite =
    p.cupon.limiteUsos === undefined ? 'sin límite' : `de ${String(p.cupon.limiteUsos)}`;
  return `Cupón ${p.cupon.codigo}: ${String(p.usos)} usos ${limite}.`;
}

export function ListaPromociones({
  promociones,
  nombres,
  ocupado,
  onEditar,
  onDetalle,
  onAccion,
}: Readonly<{
  promociones: readonly PromocionHttp[];
  nombres: ReadonlyMap<string, string>;
  ocupado: boolean;
  onEditar: (p: PromocionHttp) => void;
  onDetalle: (p: PromocionHttp) => void;
  onAccion: (p: PromocionHttp, accion: AccionPromocion) => void;
}>) {
  if (promociones.length === 0)
    return (
      <p className="cuenta-intro">
        No hay promociones con este filtro. Crea una con «Nueva promoción».
      </p>
    );
  return (
    <ul className="promo-lista">
      {promociones.map((p) => {
        const estado = ESTADO[p.estado];
        return (
          <li key={p.id} className="promo-item">
            <div className="promo-item-cabecera">
              <h3 id={`promo-${p.id}`}>{p.nombre}</h3>
              <Badge tone={estado.tono}>{estado.texto}</Badge>
              {p.etiquetaFestividad && <Badge>{p.etiquetaFestividad}</Badge>}
            </div>
            <p className="promo-item-valor">{describirValor(p.valor, nombres)}</p>
            <p className="promo-item-ventana">
              Del {fechaLegible(p.inicioLocal)} al {fechaLegible(p.finLocal)}
            </p>
            <p className="promo-item-detalle">{describirAlcance(p, nombres)}</p>
            {p.cupon && <p className="promo-item-detalle">{usosDelCupon(p)}</p>}
            <p className="acciones promo-item-acciones">
              {p.estado !== 'archivada' && (
                <button
                  type="button"
                  className="boton boton-secundario"
                  aria-describedby={`promo-${p.id}`}
                  disabled={ocupado}
                  onClick={() => onEditar(p)}
                >
                  Editar
                </button>
              )}
              {accionesPara(p.estado).map((accion) => (
                <button
                  key={accion}
                  type="button"
                  className={
                    accion === 'archivar' ? 'boton boton-peligro' : 'boton boton-secundario'
                  }
                  aria-describedby={`promo-${p.id}`}
                  disabled={ocupado}
                  onClick={() => onAccion(p, accion)}
                >
                  {TEXTO_ACCION[accion]}
                </button>
              ))}
              <button
                type="button"
                className="boton boton-secundario"
                aria-describedby={`promo-${p.id}`}
                disabled={ocupado}
                onClick={() => onDetalle(p)}
              >
                Ver historial
              </button>
            </p>
          </li>
        );
      })}
    </ul>
  );
}
