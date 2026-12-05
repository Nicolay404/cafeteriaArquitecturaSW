'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Cargando, SiteFooter, StatusMessage } from '@cafeteria/ui';
import type {
  Alergeno,
  MenuPublicoResponse,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import { CabeceraPrincipal } from '../../../components/navegacion.tsx';
import { TarjetaProducto, idCategoriaSeguro } from './tarjeta-producto.tsx';
import { BotonAgregar } from '../carrito/boton-agregar.tsx';

export function MenuVista({ inicial }: { inicial?: MenuPublicoResponse | null }) {
  const [datos, setDatos] = useState<MenuPublicoResponse | null>(inicial ?? null);
  const [cargando, setCargando] = useState(!inicial);
  const [error, setError] = useState<string | null>(null);
  const [categoriaActiva, setCategoriaActiva] = useState<string>('');
  const [busqueda, setBusqueda] = useState<string>('');
  const [filtrosAbiertos, setFiltrosAbiertos] = useState(false);
  const [alergenosExcluidos, setAlergenosExcluidos] = useState<Alergeno[]>([]);
  const abortRef = useRef<AbortController | null>(null);
  const secuenciaRef = useRef(0);

  const cargar = useCallback(async (excluidos: readonly Alergeno[]) => {
    // Cancelar petición anterior para que una respuesta lenta nunca pise un filtro más reciente (#10).
    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    const seq = ++secuenciaRef.current;

    setCargando(true);
    setError(null);
    try {
      const qs =
        excluidos.length > 0 ? `?excluirAlergenos=${encodeURIComponent(excluidos.join(','))}` : '';
      const res = await fetch(`/api/catalogo/menu${qs}`, {
        cache: 'no-store',
        signal: controller.signal,
      });
      if (seq !== secuenciaRef.current) return;
      if (res.status === 404) {
        setError('El menú en línea todavía no está habilitado.');
        setDatos(null);
        return;
      }
      if (!res.ok) {
        const body = (await res.json().catch(() => ({}))) as { mensaje?: string };
        setError(body.mensaje ?? 'No pudimos cargar el menú. Inténtalo en un momento.');
        // Nunca dejar visibles productos que podrían contener un alérgeno recién excluido (#10).
        setDatos((prev) => (prev ? { ...prev, categorias: [] } : null));
        return;
      }
      const json = (await res.json()) as MenuPublicoResponse;
      if (seq !== secuenciaRef.current) return;
      setDatos(json);
    } catch (err) {
      if (controller.signal.aborted || (err instanceof Error && err.name === 'AbortError')) return;
      if (seq !== secuenciaRef.current) return;
      setError('No pudimos conectar con el servicio. Inténtalo de nuevo en un momento.');
      setDatos((prev) => (prev ? { ...prev, categorias: [] } : null));
    } finally {
      if (seq === secuenciaRef.current) setCargando(false);
    }
  }, []);

  useEffect(() => {
    if (!inicial) void cargar([]);
    return () => {
      abortRef.current?.abort();
    };
  }, [inicial, cargar]);

  function alternarAlergeno(codigo: Alergeno) {
    const siguiente = alergenosExcluidos.includes(codigo)
      ? alergenosExcluidos.filter((item) => item !== codigo)
      : [...alergenosExcluidos, codigo];
    setAlergenosExcluidos(siguiente);
    void cargar(siguiente);
  }

  const categorias = datos?.categorias ?? [];
  const termino = busqueda.trim().toLocaleLowerCase('es-EC');
  const categoriasPorCategoria = categoriaActiva
    ? categorias.filter((c) => c.nombre === categoriaActiva)
    : categorias;
  const categoriasVisibles = termino
    ? categoriasPorCategoria
        .map((c) => ({
          ...c,
          productos: c.productos.filter(
            (p) =>
              p.nombre.toLocaleLowerCase('es-EC').includes(termino) ||
              (p.descripcion ?? '').toLocaleLowerCase('es-EC').includes(termino),
          ),
        }))
        .filter((c) => c.productos.length > 0)
    : categoriasPorCategoria;
  const totalProductos = categoriasVisibles.reduce((acc, c) => acc + c.productos.length, 0);

  const hayFiltrosActivos =
    alergenosExcluidos.length > 0 || categoriaActiva !== '' || termino !== '';
  const mostrarFiltros = categorias.length > 0 || alergenosExcluidos.length > 0;

  return (
    <div className="tienda-shell">
      <CabeceraPrincipal rutaActual="/menu" />
      <main id="contenido" tabIndex={-1} className="tienda-main">
        <header className="tienda-encabezado tienda-encabezado-editorial">
          <div className="tienda-encabezado-texto">
            <h1>Menú de la cafetería</h1>
            <p className="cuenta-intro">
              Consulta los productos vigentes, sus precios en dólares (IVA incluido), alérgenos y
              disponibilidad actualizada en tiempo real.
            </p>
            {datos && (
              <div className="tienda-encabezado-meta">
                {categorias.length > 0 && (
                  <span className="tienda-meta-pildora">
                    {categorias.length}{' '}
                    {categorias.length === 1 ? 'categoría activa' : 'categorías activas'}
                  </span>
                )}
                <span className="tienda-meta-pildora">Precios en USD - IVA incluido</span>
              </div>
            )}
          </div>
          <div className="tienda-encabezado-foto" aria-hidden="true">
            <img src="/images/barra-cafe.jpg" alt="" />
          </div>
        </header>

        {error && <StatusMessage kind="error">{error}</StatusMessage>}

        {cargando && !datos && <Cargando>Cargando el menú…</Cargando>}

        {datos && (
          <div className={mostrarFiltros ? 'tienda-workspace' : 'tienda-contenido'}>
            {mostrarFiltros && (
              <aside className="tienda-lateral" aria-label="Filtros del menú">
                <div className="tienda-busqueda-barra">
                  <div className="tienda-busqueda campo">
                    <label htmlFor="menu-busqueda">Buscar en la carta</label>
                    <input
                      id="menu-busqueda"
                      type="search"
                      value={busqueda}
                      placeholder="Ej. espresso, café, té…"
                      onChange={(e) => setBusqueda(e.target.value)}
                    />
                  </div>
                  <button
                    type="button"
                    className={
                      alergenosExcluidos.length > 0
                        ? 'tienda-filtros-toggle tienda-filtros-toggle-activo'
                        : 'tienda-filtros-toggle'
                    }
                    aria-expanded={filtrosAbiertos}
                    aria-controls="menu-alergenos-panel"
                    onClick={() => setFiltrosAbiertos((prev) => !prev)}
                  >
                    <span>Alérgenos</span>
                    {alergenosExcluidos.length > 0 && (
                      <span className="tienda-filtros-conteo">{alergenosExcluidos.length}</span>
                    )}
                    <span className="tienda-filtros-flecha" aria-hidden="true">
                      {filtrosAbiertos ? '▴' : '▾'}
                    </span>
                  </button>
                </div>

                <fieldset
                  id="menu-alergenos-panel"
                  className={
                    filtrosAbiertos
                      ? 'tienda-alergenos-bloque tienda-alergenos-abierto'
                      : 'tienda-alergenos-bloque'
                  }
                >
                  <legend>Excluir productos que contengan alérgenos</legend>
                  <div className="alergenos-lista alergenos-lista-vertical">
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

                <output aria-live="polite" className="tienda-resumen-conteo">
                  {cargando
                    ? 'Actualizando menú…'
                    : `Mostrando ${totalProductos} ${totalProductos === 1 ? 'producto' : 'productos'}.`}
                </output>
              </aside>
            )}

            <div className="tienda-contenido">
              {categorias.length > 0 && (
                <section className="tienda-barra-categorias" aria-label="Categorías del menú">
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
                </section>
              )}

              {datos.proximosMenus.length > 0 && (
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

              {!cargando && !error && categoriasVisibles.length === 0 && (
                <section
                  className="catalogo-vacio catalogo-vacio-editorial"
                  aria-labelledby="vacio-titulo"
                >
                  <div className="catalogo-vacio-texto">
                    <h2 id="vacio-titulo">
                      {hayFiltrosActivos
                        ? 'No hay productos disponibles con estos criterios'
                        : 'Menú no disponible en este momento'}
                    </h2>
                    <p>
                      {hayFiltrosActivos
                        ? 'Prueba quitando algún filtro de búsqueda, categoría o alérgenos para ver más opciones.'
                        : 'En este momento no hay un menú publicado y vigente. Vuelve a consultar en el próximo horario.'}
                    </p>
                  </div>
                  <div className="catalogo-vacio-foto" aria-hidden="true">
                    <img src="/images/latte-arte.jpg" alt="" />
                  </div>
                </section>
              )}

              {!error &&
                categoriasVisibles.map((categoria, indice) => {
                  const headingId = idCategoriaSeguro(categoria.nombre, indice);
                  return (
                    <section
                      key={categoria.nombre}
                      className="catalogo-categoria"
                      aria-labelledby={headingId}
                    >
                      <h2 id={headingId}>{categoria.nombre}</h2>
                      <div className="catalogo-cuadricula">
                        {categoria.productos.map((producto) => (
                          <TarjetaProducto
                            key={producto.id}
                            producto={producto}
                            accion={
                              producto.disponible ? (
                                <BotonAgregar productoId={producto.id} nombre={producto.nombre} />
                              ) : undefined
                            }
                          />
                        ))}
                      </div>
                    </section>
                  );
                })}
            </div>
          </div>
        )}
      </main>
      <SiteFooter />
    </div>
  );
}
