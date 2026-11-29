'use client';

import { useCallback, useEffect, useState } from 'react';
import { Badge, Cargando, SiteFooter, SiteHeader, StatusMessage } from '@cafeteria/ui';
import {
  ETIQUETAS_ALERGENOS,
  formatearPrecioUsd,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import type {
  Alergeno,
  MenuPublicoResponse,
} from '../../../../../../packages/contracts/src/catalogo.ts';

const TIENDA_NAV = [
  { href: '/menu', label: 'Menú', current: true },
  { href: '/acceso', label: 'Iniciar sesión' },
  { href: '/registro', label: 'Crear cuenta', cta: true },
] as const;

export function MenuVista({ inicial }: { inicial?: MenuPublicoResponse | null }) {
  const [datos, setDatos] = useState<MenuPublicoResponse | null>(inicial ?? null);
  const [cargando, setCargando] = useState(!inicial);
  const [error, setError] = useState<string | null>(null);
  const [categoriaActiva, setCategoriaActiva] = useState<string>('');
  const [alergenosExcluidos, setAlergenosExcluidos] = useState<Alergeno[]>([]);

  const cargar = useCallback(async (excluidos: readonly Alergeno[]) => {
    setCargando(true);
    setError(null);
    try {
      const qs =
        excluidos.length > 0 ? `?excluirAlergenos=${encodeURIComponent(excluidos.join(','))}` : '';
      const res = await fetch(`/api/catalogo/menu${qs}`, { cache: 'no-store' });
      if (res.status === 404) {
        setError('El menú en línea todavía no está habilitado.');
        setDatos(null);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { mensaje?: string };
        setError(body.mensaje ?? 'No pudimos cargar el menú. Inténtalo en un momento.');
        return;
      }
      const json = (await res.json()) as MenuPublicoResponse;
      setDatos(json);
    } catch {
      setError('No pudimos conectar con el servicio. Inténtalo de nuevo en un momento.');
    } finally {
      setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (!inicial) void cargar([]);
  }, [inicial, cargar]);

  function alternarAlergeno(codigo: Alergeno) {
    const siguiente = alergenosExcluidos.includes(codigo)
      ? alergenosExcluidos.filter((item) => item !== codigo)
      : [...alergenosExcluidos, codigo];
    setAlergenosExcluidos(siguiente);
    void cargar(siguiente);
  }

  const categorias = datos?.categorias ?? [];
  const categoriasVisibles = categoriaActiva
    ? categorias.filter((c) => c.nombre === categoriaActiva)
    : categorias;
  const totalProductos = categoriasVisibles.reduce((acc, c) => acc + c.productos.length, 0);

  return (
    <div className="tienda-shell">
      <SiteHeader nav={TIENDA_NAV} />
      <main id="contenido" tabIndex={-1} className="tienda-main">
        <header className="tienda-encabezado">
          <h1>Menú de la cafetería</h1>
          <p className="cuenta-intro">
            Consulta los productos vigentes, sus precios en dólares (IVA incluido), alérgenos y
            disponibilidad actualizada.
          </p>
        </header>

        {error && <StatusMessage kind="error">{error}</StatusMessage>}

        {datos && (
          <section className="tienda-filtros" aria-label="Filtros del menú">
            {categorias.length > 0 && (
              <fieldset>
                <legend>Filtrar por categoría</legend>
                <div className="pildoras-grupo">
                  <button
                    type="button"
                    className="pildora-filtro"
                    aria-pressed={categoriaActiva === ''}
                    onClick={() => setCategoriaActiva('')}
                  >
                    Todas
                  </button>
                  {categorias.map((cat) => (
                    <button
                      key={cat.nombre}
                      type="button"
                      className="pildora-filtro"
                      aria-pressed={categoriaActiva === cat.nombre}
                      onClick={() => setCategoriaActiva(cat.nombre)}
                    >
                      {cat.nombre}
                    </button>
                  ))}
                </div>
              </fieldset>
            )}

            <fieldset>
              <legend>Excluir productos que contengan alérgenos</legend>
              <div className="alergenos-lista">
                {datos.alergenosDisponibles.map((alergeno) => {
                  const marcado = alergenosExcluidos.includes(alergeno.codigo);
                  return (
                    <label key={alergeno.codigo} className="alergeno-opcion">
                      <input
                        type="checkbox"
                        checked={marcado}
                        onChange={() => alternarAlergeno(alergeno.codigo)}
                      />
                      <span>Sin {alergeno.etiqueta.toLocaleLowerCase('es-EC')}</span>
                    </label>
                  );
                })}
              </div>
            </fieldset>

            <output aria-live="polite">
              {cargando
                ? 'Actualizando menú…'
                : `Mostrando ${totalProductos} ${totalProductos === 1 ? 'producto' : 'productos'}.`}
            </output>
          </section>
        )}

        {cargando && !datos && <Cargando>Cargando el menú…</Cargando>}

        {datos && datos.proximosMenus.length > 0 && (
          <section className="proximos-horarios" aria-labelledby="proximos-titulo">
            <h2 id="proximos-titulo">Menús disponibles en otro horario</h2>
            <ul>
              {datos.proximosMenus.map((menu) => (
                <li key={menu.menuId}>
                  <strong>{menu.nombre}:</strong> {menu.proximaDisponibilidadTexto}.
                </li>
              ))}
            </ul>
          </section>
        )}

        {datos && !cargando && categoriasVisibles.length === 0 && (
          <section className="catalogo-vacio" aria-labelledby="vacio-titulo">
            <h2 id="vacio-titulo">No hay productos disponibles con estos criterios</h2>
            <p>
              {alergenosExcluidos.length > 0 || categoriaActiva
                ? 'Prueba quitando algún filtro de categoría o alérgenos para ver más opciones.'
                : 'En este momento no hay un menú publicado y vigente. Vuelve a consultar en el próximo horario.'}
            </p>
          </section>
        )}

        {categoriasVisibles.map((categoria) => (
          <section
            key={categoria.nombre}
            className="catalogo-categoria"
            aria-labelledby={`cat-${categoria.nombre}`}
          >
            <h2 id={`cat-${categoria.nombre}`}>{categoria.nombre}</h2>
            <div className="catalogo-cuadricula">
              {categoria.productos.map((producto) => (
                <article
                  key={producto.id}
                  className={
                    producto.disponible
                      ? 'producto-tarjeta'
                      : 'producto-tarjeta producto-tarjeta-agotado'
                  }
                >
                  {producto.imagenUrl && (
                    <img
                      className="producto-foto"
                      src={producto.imagenUrl}
                      alt={producto.textoAlternativo}
                      loading="lazy"
                    />
                  )}
                  <div className="producto-cuerpo">
                    <div className="producto-cabecera">
                      <h3>{producto.nombre}</h3>
                      <span className="producto-precio">
                        {formatearPrecioUsd(producto.precioCentavos)}
                      </span>
                    </div>
                    {producto.descripcion && (
                      <p className="producto-descripcion">{producto.descripcion}</p>
                    )}
                    <p className="producto-alergenos">
                      <strong>Alérgenos:</strong>{' '}
                      {producto.alergenos.length > 0
                        ? producto.alergenos.map((a) => ETIQUETAS_ALERGENOS[a]).join(', ')
                        : 'Sin alérgenos declarados'}
                    </p>
                    <div className="producto-estado-fila">
                      <Badge tone={producto.disponible ? 'ok' : 'error'}>
                        {producto.estadoTexto}
                      </Badge>
                      {!producto.disponible && (
                        <span className="producto-alergenos">No se puede añadir al carrito</span>
                      )}
                    </div>
                  </div>
                </article>
              ))}
            </div>
          </section>
        ))}
      </main>
      <SiteFooter />
    </div>
  );
}
