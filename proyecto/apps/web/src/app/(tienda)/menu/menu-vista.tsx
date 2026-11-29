'use client';

import { useCallback, useEffect, useRef, useState } from 'react';
import { Cargando, SiteFooter, SiteHeader, StatusMessage } from '@cafeteria/ui';
import type {
  Alergeno,
  MenuPublicoResponse,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import { TarjetaProducto, idCategoriaSeguro } from './tarjeta-producto.tsx';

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

        {datos && !cargando && !error && categoriasVisibles.length === 0 && (
          <section className="catalogo-vacio" aria-labelledby="vacio-titulo">
            <h2 id="vacio-titulo">No hay productos disponibles con estos criterios</h2>
            <p>
              {alergenosExcluidos.length > 0 || categoriaActiva
                ? 'Prueba quitando algún filtro de categoría o alérgenos para ver más opciones.'
                : 'En este momento no hay un menú publicado y vigente. Vuelve a consultar en el próximo horario.'}
            </p>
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
                    <TarjetaProducto key={producto.id} producto={producto} />
                  ))}
                </div>
              </section>
            );
          })}
      </main>
      <SiteFooter />
    </div>
  );
}
