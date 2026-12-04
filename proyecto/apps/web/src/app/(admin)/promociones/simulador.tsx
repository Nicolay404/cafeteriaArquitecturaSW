'use client';

import { useState, type FormEvent } from 'react';
import { Button, ErrorSummary, StatusMessage } from '@cafeteria/ui';
import type { FormError } from '@cafeteria/ui';
import { formatearPrecioUsd } from '../../../../../../packages/contracts/src/catalogo.ts';
import type {
  CotizacionHttp,
  EstadoCuponHttp,
} from '../../../../../../packages/contracts/src/promociones.ts';
import * as api from './api-promociones.ts';
import { fechaLegible } from './formulario.ts';

// Simular un carrito en un instante futuro antes de que empiece la promoción (FR-013, US4).
// Usa los precios reales del catálogo y no consume cupones.

interface Linea {
  productoId: string;
  cantidad: string;
}

const TEXTO_CUPON: Record<EstadoCuponHttp['estado'], string> = {
  aplicado: 'El cupón se aplicó.',
  monto_minimo: 'Al carrito le falta para la compra mínima del cupón.',
  agotado: 'El cupón ya no tiene usos disponibles.',
  no_vigente: 'El cupón no está vigente en ese momento.',
  no_valido: 'Ese código no existe.',
  sin_efecto: 'El cupón es válido, pero no mejora el precio de este carrito.',
};

function textoCupon(cupon: EstadoCuponHttp): string {
  if (cupon.estado === 'monto_minimo')
    return `Al carrito le faltan ${formatearPrecioUsd(cupon.faltanteCentavos)} para la compra mínima del cupón.`;
  return TEXTO_CUPON[cupon.estado];
}

function Resultado({
  cotizacion,
  nombres,
}: Readonly<{ cotizacion: CotizacionHttp; nombres: ReadonlyMap<string, string> }>) {
  return (
    <section className="promo-resultado" aria-labelledby="promo-resultado-titulo">
      <h3 id="promo-resultado-titulo">Resultado de la simulación</h3>
      {/* Desplazable con teclado cuando no cabe (WCAG 2.1.1). Se nombra con el título de la
          tabla: si repitiera el de la sección habría dos regiones iguales (axe landmark-unique). */}
      <div
        className="promo-tabla-marco"
        tabIndex={0}
        role="region"
        aria-labelledby="promo-resultado-tabla"
      >
        <table className="promo-tabla">
          <caption id="promo-resultado-tabla" className="solo-lectores">
            Precio de cada producto con las promociones
          </caption>
          <thead>
            <tr>
              <th scope="col">Producto</th>
              <th scope="col">Cantidad</th>
              <th scope="col">Sin descuento</th>
              <th scope="col">Descuento</th>
              <th scope="col">Total</th>
            </tr>
          </thead>
          <tbody>
            {cotizacion.lineas.map((l) => (
              <tr key={l.productoId}>
                <th scope="row">
                  {nombres.get(l.productoId) ?? l.productoId}
                  {l.promociones.map((p) => (
                    <span key={p.promocionId} className="promo-tabla-promo">
                      {p.nombre}
                    </span>
                  ))}
                </th>
                <td>{l.cantidad}</td>
                <td>{formatearPrecioUsd(l.subtotalCentavos)}</td>
                <td>
                  {l.descuentoCentavos > 0 ? `−${formatearPrecioUsd(l.descuentoCentavos)}` : '—'}
                </td>
                <td>{formatearPrecioUsd(l.totalCentavos)}</td>
              </tr>
            ))}
          </tbody>
          <tfoot>
            <tr>
              <th scope="row" colSpan={4}>
                Total del carrito
              </th>
              <td>
                <strong>{formatearPrecioUsd(cotizacion.totalCentavos)}</strong>
              </td>
            </tr>
          </tfoot>
        </table>
      </div>
      {cotizacion.cupon && <p>{textoCupon(cotizacion.cupon)}</p>}
      {cotizacion.promocionesAplicadas.length === 0 && (
        <p>Ninguna promoción se aplica a este carrito en ese momento.</p>
      )}
    </section>
  );
}

export function Simulador({
  csrf,
  menus,
  nombres,
}: Readonly<{
  csrf: string;
  menus: readonly api.MenuParaElegir[];
  nombres: ReadonlyMap<string, string>;
}>) {
  const [instante, setInstante] = useState('');
  const [cupon, setCupon] = useState('');
  const [lineas, setLineas] = useState<Linea[]>([{ productoId: '', cantidad: '1' }]);
  const [cotizacion, setCotizacion] = useState<CotizacionHttp | null>(null);
  const [errores, setErrores] = useState<FormError[]>([]);
  const [intento, setIntento] = useState(0);
  const [fallo, setFallo] = useState<string | null>(null);
  const [enviando, setEnviando] = useState(false);
  const productos = menus.flatMap((m) => m.categorias.flatMap((c) => c.productos));

  const enviar = async (e: FormEvent) => {
    e.preventDefault();
    const elegidas = lineas
      .filter((l) => l.productoId !== '')
      .map((l) => ({ productoId: l.productoId, cantidad: Number(l.cantidad) }));
    const propios: FormError[] = [];
    if (!instante)
      propios.push({ fieldId: 'sim-instante', message: 'Elige la fecha y hora a simular.' });
    if (elegidas.length === 0)
      propios.push({ fieldId: 'sim-linea-0-producto', message: 'Elige al menos un producto.' });
    if (elegidas.some((l) => !Number.isInteger(l.cantidad) || l.cantidad < 1))
      propios.push({
        fieldId: 'sim-linea-0-cantidad',
        message: 'Cada cantidad debe ser un entero desde 1.',
      });
    setIntento((n) => n + 1);
    setErrores(propios);
    setFallo(null);
    if (propios.length > 0) return;
    setEnviando(true);
    const r = await api.simular(csrf, {
      instante,
      lineas: elegidas,
      ...(cupon.trim() ? { codigoCupon: cupon.trim() } : {}),
    });
    setEnviando(false);
    if (r.ok) setCotizacion(r.data);
    else {
      setCotizacion(null);
      setFallo(r.error.campos?.map((c) => c.mensaje).join(' ') || r.error.mensaje);
    }
  };

  return (
    <section className="catalogo-tarjeta-panel promo-simulador" aria-labelledby="promo-sim-titulo">
      <h2 id="promo-sim-titulo">Probar un carrito</h2>
      <p className="cuenta-intro">
        Comprueba cuánto pagaría un cliente en una fecha concreta, antes de que empiece la
        promoción. No se usa ningún cupón de verdad.
      </p>
      <ErrorSummary errors={errores} attempt={intento} />
      {fallo && <StatusMessage kind="error">{fallo}</StatusMessage>}
      <form noValidate onSubmit={(e) => void enviar(e)}>
        <div className="promo-fila-campos">
          <div className="campo">
            <label htmlFor="sim-instante">Fecha y hora</label>
            <input
              id="sim-instante"
              type="datetime-local"
              value={instante}
              onChange={(e) => setInstante(e.target.value)}
            />
          </div>
          <div className="campo">
            <label htmlFor="sim-cupon">Código de cupón (opcional)</label>
            <input
              id="sim-cupon"
              maxLength={32}
              autoCapitalize="characters"
              value={cupon}
              onChange={(e) => setCupon(e.target.value)}
            />
          </div>
        </div>
        <fieldset className="promo-grupo">
          <legend>Productos del carrito de prueba</legend>
          <ul className="promo-combo-lista">
            {lineas.map((linea, i) => (
              <li key={`sim-${String(i)}`} className="promo-combo-linea">
                <div className="campo">
                  <label htmlFor={`sim-linea-${String(i)}-producto`}>Producto {i + 1}</label>
                  <select
                    id={`sim-linea-${String(i)}-producto`}
                    value={linea.productoId}
                    onChange={(e) =>
                      setLineas(
                        lineas.map((l, j) => (j === i ? { ...l, productoId: e.target.value } : l)),
                      )
                    }
                  >
                    <option value="">Elige un producto</option>
                    {productos.map((p) => (
                      <option key={p.id} value={p.id}>
                        {p.nombre} — {formatearPrecioUsd(p.precioCentavos)}
                      </option>
                    ))}
                  </select>
                </div>
                <div className="campo promo-campo-corto">
                  <label htmlFor={`sim-linea-${String(i)}-cantidad`}>Cantidad</label>
                  <input
                    id={`sim-linea-${String(i)}-cantidad`}
                    inputMode="numeric"
                    value={linea.cantidad}
                    onChange={(e) =>
                      setLineas(
                        lineas.map((l, j) => (j === i ? { ...l, cantidad: e.target.value } : l)),
                      )
                    }
                  />
                </div>
              </li>
            ))}
          </ul>
          <p className="acciones">
            <button
              type="button"
              className="boton boton-secundario"
              onClick={() => setLineas([...lineas, { productoId: '', cantidad: '1' }])}
            >
              Añadir otro producto
            </button>
          </p>
        </fieldset>
        <Button type="submit" busy={enviando} busyLabel="Calculando…">
          Calcular precio
        </Button>
      </form>
      <div aria-live="polite">
        {cotizacion && (
          <>
            <p className="solo-lectores">
              Total para el {fechaLegible(instante)}: {formatearPrecioUsd(cotizacion.totalCentavos)}
              .
            </p>
            <Resultado cotizacion={cotizacion} nombres={nombres} />
          </>
        )}
      </div>
    </section>
  );
}
