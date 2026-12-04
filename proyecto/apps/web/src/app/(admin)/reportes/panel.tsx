'use client';

import { useCallback, useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import type { SesionResponse } from '@cafeteria/contracts/cuenta';
import type {
  AdminOverviewResponseDto,
  ExportReportType,
  PaymentMethodType,
  PromotionsReportResponseDto,
  SalesReportResponseDto,
  TopProductsResponseDto,
} from '@cafeteria/contracts';
import { AccountShell, Badge, Button, StatusMessage } from '@cafeteria/ui';
import { llamar } from '../../(cuenta)/cliente-api.ts';
import { construirNav } from '../../../components/navegacion.tsx';
import {
  CampoFecha,
  ETIQUETA_METODO_PAGO,
  VistaAccesoAdmin,
  formatoDinero,
  rangoUltimosDias,
  resolverFalloAdmin,
  type EstadoAcceso,
} from '../admin-reportes-comun.tsx';

interface DatosReportes {
  overview: AdminOverviewResponseDto;
  sales: SalesReportResponseDto;
  topProducts: TopProductsResponseDto;
  promotions: PromotionsReportResponseDto;
}

type EstadoPanel = EstadoAcceso | { kind: 'ready'; datos: DatosReportes };

const NAV_ADMIN = construirNav('admin', '/reportes');

export function PanelReportes() {
  const [inicial] = useState(() => rangoUltimosDias(7));
  const [from, setFrom] = useState(inicial.from);
  const [to, setTo] = useState(inicial.to);
  const [paymentMethod, setPaymentMethod] = useState<'' | PaymentMethodType>('');
  const [exportType, setExportType] = useState<ExportReportType>('sales');
  const [state, setState] = useState<EstadoPanel>({ kind: 'loading' });
  const [actualizando, setActualizando] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [aviso, setAviso] = useState<{ kind: 'ok' | 'error'; text: string } | null>(null);

  const cargarReportes = useCallback(
    async (desde: string, hasta: string, metodo: '' | PaymentMethodType, esRecarga: boolean) => {
      if (esRecarga) setActualizando(true);
      setAviso(null);

      const salesParams = new URLSearchParams({ from: desde, to: hasta });
      if (metodo) salesParams.set('paymentMethod', metodo);
      const rangeParams = new URLSearchParams({ from: desde, to: hasta });

      const [sesion, overview, sales, topProducts, promotions] = await Promise.all([
        llamar<SesionResponse>('sesion', { method: 'GET' }),
        llamar<AdminOverviewResponseDto>('overview', { method: 'GET', base: 'admin' }),
        llamar<SalesReportResponseDto>(`reports/sales?${salesParams.toString()}`, {
          method: 'GET',
          base: 'admin',
        }),
        llamar<TopProductsResponseDto>(`reports/top-products?${rangeParams.toString()}&limit=10`, {
          method: 'GET',
          base: 'admin',
        }),
        llamar<PromotionsReportResponseDto>(`reports/promotions?${rangeParams.toString()}`, {
          method: 'GET',
          base: 'admin',
        }),
      ]);

      setActualizando(false);

      if (!sesion.ok) {
        setState(
          sesion.status === 401
            ? { kind: 'unauth' }
            : { kind: 'error', rol: null, message: sesion.error.mensaje },
        );
        return;
      }

      const primerFallo = [overview, sales, topProducts, promotions].find((r) => !r.ok);
      if (primerFallo && !primerFallo.ok) {
        if (esRecarga && primerFallo.status === 400) {
          setAviso({ kind: 'error', text: primerFallo.error.mensaje });
          return;
        }
        setState(resolverFalloAdmin(primerFallo.status, primerFallo.error.mensaje, sesion.data));
        return;
      }

      if (overview.ok && sales.ok && topProducts.ok && promotions.ok) {
        setState({
          kind: 'ready',
          datos: {
            overview: overview.data,
            sales: sales.data,
            topProducts: topProducts.data,
            promotions: promotions.data,
          },
        });
        if (esRecarga) {
          setAviso({
            kind: 'ok',
            text: `Reportes actualizados para el periodo ${desde} a ${hasta}.`,
          });
        }
      }
    },
    [],
  );

  useEffect(() => {
    void cargarReportes(inicial.from, inicial.to, '', false);
  }, [cargarReportes, inicial.from, inicial.to]);

  async function aplicarFiltros(event: FormEvent) {
    event.preventDefault();
    if (!from || !to) {
      setAviso({ kind: 'error', text: 'Indica las fechas de inicio y fin para consultar.' });
      return;
    }
    if (from > to) {
      setAviso({
        kind: 'error',
        text: 'La fecha de inicio no puede ser posterior a la fecha de fin.',
      });
      return;
    }
    await cargarReportes(from, to, paymentMethod, true);
  }

  async function exportarCsv() {
    if (!from || !to || from > to) {
      setAviso({ kind: 'error', text: 'Corrige el rango de fechas antes de exportar.' });
      return;
    }
    setExportando(true);
    setAviso(null);
    const params = new URLSearchParams({
      type: exportType,
      from,
      to,
      format: 'csv',
    });
    try {
      const res = await fetch(`/api/admin/reports/export?${params.toString()}`, {
        method: 'GET',
        credentials: 'same-origin',
      });
      if (!res.ok) {
        setAviso({
          kind: 'error',
          text: 'No pudimos generar el archivo CSV. Verifica los filtros e inténtalo otra vez.',
        });
        return;
      }
      const csv = await res.text();
      const blob = new Blob([csv], { type: 'text/csv;charset=utf-8' });
      const url = URL.createObjectURL(blob);
      const link = document.createElement('a');
      link.href = url;
      link.download = `reporte-${exportType}-${from}-${to}.csv`;
      document.body.appendChild(link);
      link.click();
      link.remove();
      URL.revokeObjectURL(url);
      setAviso({
        kind: 'ok',
        text: `Descarga lista: reporte-${exportType}-${from}-${to}.csv.`,
      });
    } catch {
      setAviso({
        kind: 'error',
        text: 'No pudimos conectar con el servicio de exportación. Inténtalo de nuevo.',
      });
    } finally {
      setExportando(false);
    }
  }

  if (state.kind !== 'ready') {
    return (
      <VistaAccesoAdmin
        estado={state}
        ruta="/reportes"
        titulo="Reportes y ventas"
        textoCarga="Cargando métricas y reportes de ventas…"
        textoUnauth="Inicia sesión con una cuenta de administrador para consultar los reportes."
      />
    );
  }

  const { overview, sales, topProducts, promotions } = state.datos;

  return (
    <AccountShell
      title="Reportes y ventas"
      intro="Consulta el pulso diario de Café de tus ojos, ventas por periodo, productos más vendidos y rendimiento de promociones."
      size="wide"
      nav={NAV_ADMIN}
    >
      <div aria-live="polite" aria-atomic="true">
        {aviso ? <StatusMessage kind={aviso.kind}>{aviso.text}</StatusMessage> : null}
      </div>

      <section aria-labelledby="titulo-resumen-hoy" className="panel-bloque">
        <h2 id="titulo-resumen-hoy" style={{ marginTop: 0 }}>
          Operación de hoy
        </h2>
        <div className="resumen-metricas">
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Ventas de hoy</span>
            <span className="metrica-valor">{formatoDinero(overview.todaySalesCents)}</span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Entregados hoy</span>
            <span className="metrica-valor">{overview.todayOrdersDelivered}</span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Pedidos en curso</span>
            <span className="metrica-valor">{overview.ordersInProgress}</span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Transferencias por verificar</span>
            <span className="metrica-valor">{overview.pendingTransferVerifications}</span>
          </div>
        </div>
      </section>

      <section aria-labelledby="titulo-filtros-reportes" className="panel-bloque">
        <h2 id="titulo-filtros-reportes" style={{ marginTop: 0 }}>
          Filtros del periodo y exportación
        </h2>
        <form onSubmit={(event) => void aplicarFiltros(event)} noValidate>
          <div className="cuenta-atajos-grid">
            <CampoFecha
              id="reporte-desde"
              name="from"
              label="Fecha desde"
              required
              value={from}
              onChange={setFrom}
            />
            <CampoFecha
              id="reporte-hasta"
              name="to"
              label="Fecha hasta"
              required
              value={to}
              onChange={setTo}
            />
            <div className="campo">
              <label htmlFor="reporte-metodo">Forma de pago</label>
              <select
                id="reporte-metodo"
                name="paymentMethod"
                value={paymentMethod}
                onChange={(event) => setPaymentMethod(event.target.value as '' | PaymentMethodType)}
                style={{ minHeight: '44px' }}
              >
                <option value="">Todas las formas de pago</option>
                <option value="card">Tarjeta</option>
                <option value="cash">Efectivo</option>
                <option value="transfer">Transferencia</option>
              </select>
            </div>
            <div className="campo">
              <label htmlFor="reporte-tipo-csv">Datos a exportar (CSV)</label>
              <select
                id="reporte-tipo-csv"
                name="exportType"
                value={exportType}
                onChange={(event) => setExportType(event.target.value as ExportReportType)}
                style={{ minHeight: '44px' }}
              >
                <option value="sales">Ventas diarias</option>
                <option value="top-products">Productos más vendidos</option>
                <option value="promotions">Resultados de promociones</option>
              </select>
            </div>
          </div>

          <div className="acciones">
            <Button type="submit" busy={actualizando} busyLabel="Consultando…">
              Aplicar filtros
            </Button>
            <Button
              type="button"
              variant="secondary"
              busy={exportando}
              busyLabel="Generando CSV…"
              onClick={() => void exportarCsv()}
            >
              Exportar CSV
            </Button>
          </div>
        </form>
      </section>

      <section aria-labelledby="titulo-resumen-periodo" className="panel-bloque">
        <h2 id="titulo-resumen-periodo" style={{ marginTop: 0 }}>
          Resumen del periodo ({sales.from} a {sales.to})
        </h2>
        <div className="resumen-metricas">
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Ventas totales</span>
            <span className="metrica-valor">{formatoDinero(sales.totalSalesCents)}</span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Pedidos entregados</span>
            <span className="metrica-valor">{sales.totalOrders}</span>
          </div>
          <div className="metrica-tarjeta">
            <span className="metrica-etiqueta">Ticket promedio</span>
            <span className="metrica-valor">{formatoDinero(sales.averageTicketCents)}</span>
          </div>
        </div>
      </section>

      <section aria-labelledby="titulo-ventas-diarias" className="panel-bloque">
        <h2 id="titulo-ventas-diarias" style={{ marginTop: 0 }}>
          Ventas por día
        </h2>
        {sales.salesByDay.length === 0 ? (
          <p className="vacio-tarjeta">
            No hay ventas entregadas registradas en el periodo seleccionado.
          </p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabla-diaria-caption"
            className="tabla-envoltura"
          >
            <table className="tabla-personal">
              <caption id="tabla-diaria-caption">
                Desglose diario de ventas ({sales.salesByDay.length} días)
              </caption>
              <thead>
                <tr>
                  <th scope="col">Fecha</th>
                  <th scope="col">Pedidos</th>
                  <th scope="col">Total ventas</th>
                  <th scope="col">Ticket promedio</th>
                </tr>
              </thead>
              <tbody>
                {sales.salesByDay.map((dia) => (
                  <tr key={dia.date}>
                    <th scope="row">{dia.date}</th>
                    <td data-etiqueta="Pedidos">{dia.totalOrders}</td>
                    <td data-etiqueta="Total ventas">{formatoDinero(dia.totalCents)}</td>
                    <td data-etiqueta="Ticket promedio">{formatoDinero(dia.averageTicketCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="titulo-ventas-metodo" className="panel-bloque">
        <h2 id="titulo-ventas-metodo" style={{ marginTop: 0 }}>
          Ventas por método de pago
        </h2>
        {sales.salesByPaymentMethod.length === 0 ? (
          <p className="vacio-tarjeta">Sin movimientos por método de pago en este periodo.</p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabla-metodo-caption"
            className="tabla-envoltura"
          >
            <table className="tabla-personal">
              <caption id="tabla-metodo-caption">Distribución de ventas por forma de pago</caption>
              <thead>
                <tr>
                  <th scope="col">Método</th>
                  <th scope="col">Pedidos</th>
                  <th scope="col">Total</th>
                  <th scope="col">Participación</th>
                </tr>
              </thead>
              <tbody>
                {sales.salesByPaymentMethod.map((item) => (
                  <tr key={item.method}>
                    <th scope="row">{ETIQUETA_METODO_PAGO[item.method] ?? item.method}</th>
                    <td data-etiqueta="Pedidos">{item.totalOrders}</td>
                    <td data-etiqueta="Total">{formatoDinero(item.totalCents)}</td>
                    <td data-etiqueta="Participación">
                      <Badge>{item.percentage.toFixed(1)}%</Badge>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="titulo-top-productos" className="panel-bloque">
        <h2 id="titulo-top-productos" style={{ marginTop: 0 }}>
          Productos más vendidos
        </h2>
        {topProducts.products.length === 0 ? (
          <p className="vacio-tarjeta">Todavía no hay productos vendidos en este periodo.</p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabla-top-caption"
            className="tabla-envoltura"
          >
            <table className="tabla-personal">
              <caption id="tabla-top-caption">
                Ranking de productos más vendidos ({topProducts.products.length})
              </caption>
              <thead>
                <tr>
                  <th scope="col">Posición</th>
                  <th scope="col">Producto</th>
                  <th scope="col">Unidades</th>
                  <th scope="col">Ingresos</th>
                </tr>
              </thead>
              <tbody>
                {topProducts.products.map((prod) => (
                  <tr key={prod.productId}>
                    <th scope="row">#{prod.rankingByUnits}</th>
                    <td data-etiqueta="Producto">{prod.productName}</td>
                    <td data-etiqueta="Unidades">{prod.unitsSold}</td>
                    <td data-etiqueta="Ingresos">{formatoDinero(prod.totalCents)}</td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>

      <section aria-labelledby="titulo-promociones-reporte" className="panel-bloque">
        <h2 id="titulo-promociones-reporte" style={{ marginTop: 0 }}>
          Resultados de promociones
        </h2>
        {promotions.promotions.length === 0 ? (
          <p className="vacio-tarjeta">No se aplicaron promociones en el periodo consultado.</p>
        ) : (
          <div
            tabIndex={0}
            role="region"
            aria-labelledby="tabla-promos-caption"
            className="tabla-envoltura"
          >
            <table className="tabla-personal">
              <caption id="tabla-promos-caption">
                Uso de promociones y descuentos ({promotions.promotions.length})
              </caption>
              <thead>
                <tr>
                  <th scope="col">Promoción</th>
                  <th scope="col">Festividad</th>
                  <th scope="col">Usos</th>
                  <th scope="col">Descuento total</th>
                  <th scope="col">Ventas asociadas</th>
                </tr>
              </thead>
              <tbody>
                {promotions.promotions.map((promo) => (
                  <tr key={`${promo.promotionId}-${promo.holidayName}`}>
                    <th scope="row">{promo.promotionName}</th>
                    <td data-etiqueta="Festividad">{promo.holidayName}</td>
                    <td data-etiqueta="Usos">{promo.timesUsed}</td>
                    <td data-etiqueta="Descuento total">
                      {formatoDinero(promo.totalDiscountCents)}
                    </td>
                    <td data-etiqueta="Ventas asociadas">
                      {formatoDinero(promo.associatedSalesCents)}
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        )}
      </section>
    </AccountShell>
  );
}
