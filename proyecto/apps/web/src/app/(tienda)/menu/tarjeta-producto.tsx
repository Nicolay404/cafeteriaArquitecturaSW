'use client';

import type { ReactNode } from 'react';
import { Badge } from '@cafeteria/ui';
import {
  ETIQUETAS_ALERGENOS,
  formatearPrecioUsd,
} from '../../../../../../packages/contracts/src/catalogo.ts';
import type { ProductoPublico } from '../../../../../../packages/contracts/src/catalogo.ts';

/** Genera un id HTML válido (sin espacios ni tildes) para vincular secciones con aria-labelledby. */
export function idCategoriaSeguro(nombre: string, indice: number): string {
  const slug = nombre
    .normalize('NFD')
    .replaceAll(/[\u0300-\u036f]/g, '')
    .toLocaleLowerCase('es-EC')
    .replaceAll(/[^a-z0-9]+/g, '-')
    .replaceAll(/^-|-$/g, '');
  return `cat-${indice}-${slug || 'grupo'}`;
}

/**
 * Tarjeta compartida entre la tienda pública (/menu) y la previsualización del borrador (US2.4).
 * `accion` es opcional: la tienda pasa el botón «Agregar» del carrito (Spec #4, T020) y la
 * previsualización no pasa nada.
 */
export function TarjetaProducto({
  producto,
  accion,
}: Readonly<{ producto: ProductoPublico; accion?: ReactNode }>) {
  return (
    <article
      className={
        producto.disponible ? 'producto-tarjeta' : 'producto-tarjeta producto-tarjeta-agotado'
      }
    >
      {producto.imagenUrl && (
        <div className="producto-foto-marco">
          <img
            className="producto-foto"
            src={producto.imagenUrl}
            alt={producto.textoAlternativo}
            loading="lazy"
          />
        </div>
      )}
      <div className="producto-cuerpo">
        <div className="producto-cabecera">
          <h3>{producto.nombre}</h3>
          <span className="producto-precio">{formatearPrecioUsd(producto.precioCentavos)}</span>
        </div>
        {producto.descripcion && <p className="producto-descripcion">{producto.descripcion}</p>}
        <p className="producto-alergenos">
          <strong>Alérgenos:</strong>{' '}
          {producto.alergenos.length > 0
            ? producto.alergenos.map((a) => ETIQUETAS_ALERGENOS[a]).join(', ')
            : 'Sin alérgenos declarados'}
        </p>
        <div className="producto-pie">
          <div className="producto-estado-fila">
            <Badge tone={producto.disponible ? 'ok' : 'error'}>{producto.estadoTexto}</Badge>
            {!producto.disponible && (
              <span className="producto-alergenos">No se puede añadir al carrito</span>
            )}
          </div>
          {accion}
        </div>
      </div>
    </article>
  );
}
