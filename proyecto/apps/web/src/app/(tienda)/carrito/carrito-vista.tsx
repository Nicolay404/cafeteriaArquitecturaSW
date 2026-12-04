'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Badge, Cargando, Icono, SiteFooter, StatusMessage } from '@cafeteria/ui';
import { formatearPrecioUsd } from '../../../../../../packages/contracts/src/catalogo.ts';
import {
  unidadesEnCarrito,
  type CarritoHttp,
  type LineaCarritoHttp,
} from '../../../../../../packages/contracts/src/carrito.ts';
import { avisarCambioCarrito } from '../../../components/carrito-eventos.ts';
import { CabeceraPrincipal } from '../../../components/navegacion.tsx';
import * as api from './api-carrito.ts';
import { nombreDe, textoAjuste, textoAviso, textoCupon } from './textos.ts';
import './carrito.css';

// Página del carrito (Spec #4: T022 y T023; FR-002 a FR-009, US1–US3).
// WCAG 2.2 AAA: cada control tiene nombre accesible, los objetivos miden al menos 44×44 px, los
// cambios y avisos se anuncian en una región polite sin mover el foco (US3.4) y deshacer no tiene
// límite de tiempo. El precio que se muestra es el que calcula el servidor (FR-005).

type Estado =
  | { tipo: 'cargando' }
  | { tipo: 'sin-sesion' }
  | { tipo: 'no-cliente' }
  | { tipo: 'error'; mensaje: string }
  | { tipo: 'listo'; csrf: string; carrito: CarritoHttp };

type EstadoSinCarrito = Exclude<Estado, { tipo: 'listo' }>;

const total = (centavos: number) => formatearPrecioUsd(centavos);

/** Qué mostrar si no se pudo leer el carrito. */
function estadoTrasFallo(r: { status: number; error: { mensaje: string } }): EstadoSinCarrito {
  if (r.status === 401) return { tipo: 'sin-sesion' };
  if (r.status === 404)
    return {
      tipo: 'error',
      mensaje: 'El carrito no está disponible por ahora. Inténtalo más tarde.',
    };
  return { tipo: 'error', mensaje: r.error.mensaje };
}

const plural = (n: number, uno: string, varios: string) => `${String(n)} ${n === 1 ? uno : varios}`;

function Shell({ rol, children }: Readonly<{ rol?: 'cliente'; children: React.ReactNode }>) {
  return (
    <div className="tienda-shell">
      <CabeceraPrincipal rutaActual="/carrito" {...(rol ? { rol } : {})} />
      <main id="contenido" tabIndex={-1} className="tienda-main carrito">
        {children}
      </main>
      <SiteFooter />
    </div>
  );
}

export function CarritoVista() {
  const [estado, setEstado] = useState<Estado>({ tipo: 'cargando' });
  const [ocupado, setOcupado] = useState(false);
  const [anuncio, setAnuncio] = useState('');
  const [error, setError] = useState<string | null>(null);
  const [nota, setNota] = useState<string | null>(null);
  const [codigo, setCodigo] = useState('');
  const [errorCodigo, setErrorCodigo] = useState<string | null>(null);
  const botonDeshacer = useRef<HTMLButtonElement>(null);
  const tituloLista = useRef<HTMLHeadingElement>(null);
  const foco = useRef<'deshacer' | 'lista' | null>(null);

  // Un texto repetido no se volvería a anunciar: se alterna un carácter invisible.
  const anunciar = (texto: string) =>
    setAnuncio((previo) => (previo === texto ? `${texto}​` : texto));

  const cargar = useCallback(async () => {
    const sesion = await api.leerSesion();
    if (!sesion.ok) {
      setEstado(
        sesion.status === 401
          ? { tipo: 'sin-sesion' }
          : { tipo: 'error', mensaje: sesion.error.mensaje },
      );
      return;
    }
    if (sesion.data.rol !== 'cliente') {
      setEstado({ tipo: 'no-cliente' });
      return;
    }
    const carrito = await api.verCarrito();
    if (!carrito.ok) {
      setEstado(estadoTrasFallo(carrito));
      return;
    }
    setEstado({ tipo: 'listo', csrf: sesion.data.csrf, carrito: carrito.data });
    avisarCambioCarrito(unidadesEnCarrito(carrito.data));
    const avisos = carrito.data.avisos.length;
    if (avisos > 0)
      anunciar(`Tu carrito tiene ${plural(avisos, 'aviso', 'avisos')}. Revísalos antes de pagar.`);
  }, []);

  useEffect(() => {
    void cargar();
  }, [cargar]);

  useEffect(() => {
    if (foco.current === 'deshacer') botonDeshacer.current?.focus();
    if (foco.current === 'lista') tituloLista.current?.focus();
    foco.current = null;
  });

  if (estado.tipo !== 'listo')
    return (
      <PantallaSinCarrito
        estado={estado}
        onReintentar={() => {
          setEstado({ tipo: 'cargando' });
          void cargar();
        }}
      />
    );

  const { carrito, csrf } = estado;

  async function ejecutar(
    accion: () => Promise<api.Resultado<CarritoHttp>>,
    mensaje: (nuevo: CarritoHttp) => string,
    trasExito?: 'deshacer' | 'lista',
  ) {
    if (ocupado) return;
    setOcupado(true);
    setError(null);
    setNota(null);
    const r = await accion();
    setOcupado(false);
    if (r.ok) {
      setEstado({ tipo: 'listo', csrf, carrito: r.data });
      avisarCambioCarrito(unidadesEnCarrito(r.data));
      anunciar(`${mensaje(r.data)} Total: ${total(r.data.totalCentavos)}.`);
      if (r.data.ajuste) {
        const linea = r.data.lineas.find((l) => l.productoId === r.data.ajuste?.productoId);
        setNota(textoAjuste(r.data.ajuste, nombreDe(linea?.nombre)));
      }
      if (trasExito) foco.current = trasExito;
      return;
    }
    if (r.status === 401) {
      setEstado({ tipo: 'sin-sesion' });
      return;
    }
    setError(r.error.mensaje);
  }

  const cambiarCantidad = (linea: LineaCarritoHttp, cantidad: number) => {
    const nombre = nombreDe(linea.nombre);
    void ejecutar(
      () => api.fijarCantidad(csrf, linea.productoId, cantidad),
      () =>
        cantidad === 0 ? `Quitaste ${nombre}.` : `Cantidad de ${nombre}: ${String(cantidad)}.`,
      cantidad === 0 ? 'deshacer' : undefined,
    );
  };

  const quitar = (linea: LineaCarritoHttp) =>
    void ejecutar(
      () => api.quitarDelCarrito(csrf, linea.productoId),
      () => `Quitaste ${nombreDe(linea.nombre)}.`,
      'deshacer',
    );

  const vaciar = () =>
    void ejecutar(
      () => api.vaciarCarrito(csrf),
      () => 'Vaciaste el carrito.',
      'deshacer',
    );

  const deshacer = () =>
    void ejecutar(
      () => api.deshacer(csrf),
      () => 'Se restauró lo que quitaste.',
      'lista',
    );

  const aplicarCupon = () => {
    const limpio = codigo.trim();
    if (limpio === '') {
      setErrorCodigo('Escribe el código del cupón.');
      return;
    }
    setErrorCodigo(null);
    void ejecutar(
      () => api.aplicarCupon(csrf, limpio),
      (nuevo) => (nuevo.cupon ? textoCupon(nuevo.cupon).texto : 'Cupón guardado.'),
    );
  };

  const quitarCupon = () =>
    void ejecutar(
      () => api.quitarCupon(csrf),
      () => 'Quitaste el cupón.',
    );

  const botonDeshacerVisible = carrito.puedeDeshacer && (
    <button
      ref={botonDeshacer}
      type="button"
      className="boton boton-secundario"
      aria-disabled={ocupado || undefined}
      onClick={deshacer}
    >
      Deshacer la última eliminación
    </button>
  );

  const totalUnidades = unidadesEnCarrito(carrito);

  return (
    <Shell rol="cliente">
      <header className="tienda-encabezado tienda-encabezado-editorial carrito-encabezado">
        <div className="tienda-encabezado-texto">
          <h1>Tu carrito</h1>
          <p className="cuenta-intro">
            Revisa cantidades y precios antes de pagar. Los descuentos de las promociones vigentes
            ya están aplicados.
          </p>
          <div className="tienda-encabezado-meta">
            <span className="tienda-meta-pildora">
              {totalUnidades === 0
                ? 'Sin productos todavía'
                : plural(totalUnidades, 'producto en tu pedido', 'productos en tu pedido')}
            </span>
            {carrito.descuentoCentavos > 0 && (
              <span className="tienda-meta-pildora">
                Ahorras {total(carrito.descuentoCentavos)}
              </span>
            )}
            <span className="tienda-meta-pildora">Precios en USD - IVA incluido</span>
          </div>
        </div>
        <div className="tienda-encabezado-foto" aria-hidden="true">
          <img src="/images/hero-cafe.jpg" alt="" />
        </div>
      </header>

      <div className="solo-lectores" aria-live="polite" aria-atomic="true">
        {anuncio}
      </div>
      {error && <StatusMessage kind="error">{error}</StatusMessage>}
      {nota && <StatusMessage kind="warning">{nota}</StatusMessage>}

      {carrito.lineas.length === 0 ? (
        <section className="carrito-vacio-editorial" aria-labelledby="carrito-vacio">
          <div className="carrito-vacio-cuerpo">
            <span className="tarjeta-icono carrito-vacio-icono" aria-hidden="true">
              <Icono nombre="carrito" tamano={24} />
            </span>
            <h2 id="carrito-vacio" ref={tituloLista} tabIndex={-1}>
              Tu carrito está vacío
            </h2>
            <p>
              Elige productos del menú y aparecerán aquí con su precio final, promociones aplicadas
              y opción de cupón.
            </p>
            <p className="acciones">
              <a className="boton" href="/menu">
                Ver el menú
              </a>
              {botonDeshacerVisible}
            </p>
          </div>
          <div className="carrito-vacio-foto" aria-hidden="true">
            <img src="/images/latte-arte.jpg" alt="" />
          </div>
        </section>
      ) : (
        <div className="carrito-rejilla">
          <section className="carrito-productos" aria-labelledby="carrito-productos-titulo">
            <div className="carrito-productos-cabecera">
              <h2 id="carrito-productos-titulo" ref={tituloLista} tabIndex={-1}>
                Productos
              </h2>
              <a className="carrito-seguir" href="/menu">
                Seguir viendo el menú
              </a>
            </div>
            <ul className="carrito-lista" aria-busy={ocupado}>
              {carrito.lineas.map((linea) => (
                <LineaCarrito
                  key={linea.productoId}
                  linea={linea}
                  ocupado={ocupado}
                  onCantidad={cambiarCantidad}
                  onQuitar={quitar}
                />
              ))}
            </ul>
            <p className="acciones carrito-acciones-lista">
              {botonDeshacerVisible}
              <button
                type="button"
                className="boton boton-secundario"
                aria-disabled={ocupado || undefined}
                onClick={vaciar}
              >
                Vaciar el carrito
              </button>
            </p>
          </section>

          <ResumenCarrito
            carrito={carrito}
            ocupado={ocupado}
            codigo={codigo}
            errorCodigo={errorCodigo}
            onCodigo={setCodigo}
            onAplicar={aplicarCupon}
            onQuitarCupon={quitarCupon}
          />
        </div>
      )}
    </Shell>
  );
}

function LineaCarrito({
  linea,
  ocupado,
  onCantidad,
  onQuitar,
}: Readonly<{
  linea: LineaCarritoHttp;
  ocupado: boolean;
  onCantidad: (linea: LineaCarritoHttp, cantidad: number) => void;
  onQuitar: (linea: LineaCarritoHttp) => void;
}>) {
  const nombre = nombreDe(linea.nombre);
  const retirado = linea.precioBaseCentavos === undefined;
  return (
    <li className="carrito-linea">
      <div className="carrito-linea-texto">
        <h3>{linea.nombre ?? 'Producto que ya no está en el menú'}</h3>
        {!retirado && (
          <p className="carrito-unitario">{total(linea.precioBaseCentavos ?? 0)} cada uno</p>
        )}
        {linea.promociones.map((promo) => (
          <p key={promo.promocionId} className="carrito-promo">
            <Badge tone="ok">Promo</Badge> {promo.nombre}: −{total(promo.descuentoCentavos)}
          </p>
        ))}
        {linea.avisos.length > 0 && (
          <ul className="carrito-avisos">
            {linea.avisos.map((aviso) => (
              <li
                key={`${aviso.tipo}-${aviso.promocionId ?? ''}`}
                className={aviso.bloquea ? 'carrito-aviso carrito-aviso-bloquea' : 'carrito-aviso'}
              >
                <span aria-hidden="true">⚠ </span>
                {textoAviso(aviso)}
              </li>
            ))}
          </ul>
        )}
      </div>

      <fieldset className="carrito-linea-cantidad">
        <legend className="solo-lectores">Cantidad de {nombre}</legend>
        <button
          type="button"
          className="carrito-paso"
          aria-label={`Quitar una unidad de ${nombre}`}
          aria-disabled={ocupado || undefined}
          onClick={() => onCantidad(linea, linea.cantidad - 1)}
        >
          −
        </button>
        <span className="carrito-cantidad-valor">{linea.cantidad}</span>
        <button
          type="button"
          className="carrito-paso"
          aria-label={`Añadir una unidad de ${nombre}`}
          disabled={retirado}
          aria-disabled={ocupado || undefined}
          onClick={() => onCantidad(linea, linea.cantidad + 1)}
        >
          +
        </button>
      </fieldset>

      <p className="carrito-linea-precio">
        {retirado ? (
          <span>Sin precio</span>
        ) : (
          <>
            {linea.descuentoCentavos > 0 && (
              <del>
                <span className="solo-lectores">Precio sin descuento: </span>
                {total(linea.subtotalCentavos)}
              </del>
            )}
            <strong>
              <span className="solo-lectores">Precio: </span>
              {total(linea.totalCentavos)}
            </strong>
          </>
        )}
      </p>

      <button
        type="button"
        className="carrito-quitar"
        aria-label={`Quitar ${nombre} del carrito`}
        aria-disabled={ocupado || undefined}
        onClick={() => onQuitar(linea)}
      >
        Quitar
      </button>
    </li>
  );
}

/** Pantallas cuando todavía no hay un carrito que mostrar. */
function PantallaSinCarrito({
  estado,
  onReintentar,
}: Readonly<{ estado: EstadoSinCarrito; onReintentar: () => void }>) {
  if (estado.tipo === 'cargando')
    return (
      <Shell>
        <h1>Tu carrito</h1>
        <Cargando>Cargando tu carrito…</Cargando>
      </Shell>
    );

  if (estado.tipo === 'sin-sesion')
    return (
      <Shell>
        <section className="vacio-tarjeta carrito-mensaje" aria-labelledby="carrito-titulo">
          <h1 id="carrito-titulo">Inicia sesión para ver tu carrito</h1>
          <p>Tu carrito se guarda en tu cuenta y lo ves igual en todos tus dispositivos.</p>
          <p className="acciones">
            <a className="boton" href="/acceso?volver=/carrito">
              Iniciar sesión
            </a>
            <a className="boton boton-secundario" href="/menu">
              Ver el menú
            </a>
          </p>
        </section>
      </Shell>
    );

  if (estado.tipo === 'no-cliente')
    return (
      <Shell>
        <section className="vacio-tarjeta carrito-mensaje" aria-labelledby="carrito-titulo">
          <h1 id="carrito-titulo">El carrito es para cuentas de cliente</h1>
          <p>Con una cuenta de personal o de administración no se pueden hacer pedidos.</p>
          <p className="acciones">
            <a className="boton boton-secundario" href="/cuenta">
              Volver a mi cuenta
            </a>
          </p>
        </section>
      </Shell>
    );

  return (
    <Shell>
      <h1>Tu carrito</h1>
      <StatusMessage kind="error">{estado.mensaje}</StatusMessage>
      <p className="acciones">
        <button type="button" className="boton boton-secundario" onClick={onReintentar}>
          Volver a intentarlo
        </button>
      </p>
    </Shell>
  );
}

/** Ids que describen el campo del cupón: el error y el estado del cupón, si los hay. */
function describirCupon(conError: boolean, conEstado: boolean): string | undefined {
  const ids = [conError ? 'codigo-cupon-error' : '', conEstado ? 'estado-cupon' : ''].filter(
    Boolean,
  );
  return ids.length > 0 ? ids.join(' ') : undefined;
}

function ResumenCarrito({
  carrito,
  ocupado,
  codigo,
  errorCodigo,
  onCodigo,
  onAplicar,
  onQuitarCupon,
}: Readonly<{
  carrito: CarritoHttp;
  ocupado: boolean;
  codigo: string;
  errorCodigo: string | null;
  onCodigo: (codigo: string) => void;
  onAplicar: () => void;
  onQuitarCupon: () => void;
}>) {
  return (
    <aside className="carrito-resumen" aria-labelledby="carrito-resumen-titulo">
      <div className="carrito-resumen-cabecera">
        <span className="tarjeta-icono carrito-resumen-icono" aria-hidden="true">
          <Icono nombre="recibo" tamano={20} />
        </span>
        <h2 id="carrito-resumen-titulo">Resumen</h2>
      </div>
      <dl className="carrito-totales">
        <div>
          <dt>Subtotal</dt>
          <dd>{total(carrito.subtotalCentavos)}</dd>
        </div>
        <div>
          <dt>Descuentos</dt>
          <dd>
            {carrito.descuentoCentavos > 0 ? `−${total(carrito.descuentoCentavos)}` : total(0)}
          </dd>
        </div>
        <div className="carrito-total">
          <dt>Total</dt>
          <dd>{total(carrito.totalCentavos)}</dd>
        </div>
      </dl>

      <form
        className="carrito-cupon"
        noValidate
        onSubmit={(evento) => {
          evento.preventDefault();
          onAplicar();
        }}
      >
        <div className="campo">
          <label htmlFor="codigo-cupon">Código de cupón</label>
          {errorCodigo && (
            <p id="codigo-cupon-error" className="campo-error">
              {errorCodigo}
            </p>
          )}
          <div className="campo-con-boton">
            <input
              id="codigo-cupon"
              name="codigo"
              autoComplete="off"
              maxLength={32}
              value={codigo}
              aria-invalid={errorCodigo ? true : undefined}
              aria-describedby={describirCupon(errorCodigo !== null, carrito.cupon !== undefined)}
              onChange={(evento) => onCodigo(evento.target.value)}
            />
            <button
              type="submit"
              className="boton boton-secundario"
              aria-disabled={ocupado || undefined}
            >
              Aplicar cupón
            </button>
          </div>
        </div>
        {carrito.codigoCupon && (
          <div className="carrito-cupon-estado">
            <p id="estado-cupon">
              <Badge tone={carrito.cupon?.estado === 'aplicado' ? 'ok' : 'warning'}>
                {carrito.codigoCupon}
              </Badge>{' '}
              {carrito.cupon ? textoCupon(carrito.cupon).texto : ''}
            </p>
            <button
              type="button"
              className="boton boton-secundario"
              aria-disabled={ocupado || undefined}
              onClick={onQuitarCupon}
            >
              Quitar cupón
            </button>
          </div>
        )}
      </form>

      {carrito.confirmable ? (
        <a className="boton boton-bloque" href="/pedido">
          Continuar al pago
        </a>
      ) : (
        <>
          <p id="motivo-pago" className="carrito-motivo">
            Resuelve los avisos marcados en tu carrito para continuar al pago.
          </p>
          <button
            type="button"
            className="boton boton-bloque"
            disabled
            aria-describedby="motivo-pago"
          >
            Continuar al pago
          </button>
        </>
      )}
    </aside>
  );
}
