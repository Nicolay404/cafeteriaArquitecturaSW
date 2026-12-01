'use client';

import { useEffect, useState } from 'react';
import {
  formatearPrecioUsd,
  type MenuPublicoResponse,
  type ProductoPublico,
} from '../../../../packages/contracts/src/catalogo.ts';

const MAXIMO = 4;

/** Un producto disponible y con foto por categoría, hasta cuatro. */
export function elegirDestacados(menu: MenuPublicoResponse): ProductoPublico[] {
  return (menu.categorias ?? [])
    .flatMap((categoria) => {
      const primero = categoria.productos.find((p) => p.disponible && p.imagenUrl);
      return primero ? [primero] : [];
    })
    .slice(0, MAXIMO);
}

/**
 * Muestra productos reales de la carta vigente. Si no hay carta o el servicio falla no pinta nada:
 * la portada nunca inventa productos.
 */
export function Destacados() {
  const [productos, setProductos] = useState<ProductoPublico[]>([]);

  useEffect(() => {
    const control = new AbortController();
    void fetch('/api/catalogo/menu', { cache: 'no-store', signal: control.signal })
      .then((res) => (res.ok ? (res.json() as Promise<MenuPublicoResponse>) : null))
      .then((menu) => {
        if (menu) setProductos(elegirDestacados(menu));
      })
      .catch(() => {});
    return () => control.abort();
  }, []);

  if (productos.length === 0) return null;

  return (
    <section className="portada-seccion destacados" aria-labelledby="destacados-titulo">
      <div className="destacados-cabeza">
        <h2 id="destacados-titulo">De la carta de hoy</h2>
        <a className="boton boton-secundario" href="/menu">
          Ver la carta completa
        </a>
      </div>
      <ul className="destacados-lista">
        {productos.map((producto) => (
          <li key={producto.id}>
            <img src={producto.imagenUrl!} alt={producto.textoAlternativo} loading="lazy" />
            <h3>{producto.nombre}</h3>
            <p>{producto.categoriaNombre}</p>
            <span className="producto-precio">{formatearPrecioUsd(producto.precioCentavos)}</span>
          </li>
        ))}
      </ul>
    </section>
  );
}
