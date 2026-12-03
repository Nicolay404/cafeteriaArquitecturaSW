'use client';

import { useState } from 'react';
import { unidadesEnCarrito } from '../../../../../../packages/contracts/src/carrito.ts';
import { avisarCambioCarrito } from '../../../components/carrito-eventos.ts';
import { agregarAlCarrito, leerSesion } from './api-carrito.ts';
import { textoAjuste } from './textos.ts';
import './carrito.css';

// Botón «Agregar» de cada producto del menú (Spec #4, T020). Sin sesión lleva a iniciar sesión
// y vuelve al menú; con sesión de cliente añade una unidad, lo confirma junto al botón sin mover
// el foco y avisa a la cabecera para que actualice su contador (T021).

type Mensaje = { tono: 'ok' | 'error'; texto: string } | null;

export function BotonAgregar({
  productoId,
  nombre,
}: Readonly<{ productoId: string; nombre: string }>) {
  const [ocupado, setOcupado] = useState(false);
  const [mensaje, setMensaje] = useState<Mensaje>(null);

  async function agregar() {
    if (ocupado) return;
    setOcupado(true);
    setMensaje(null);
    const sesion = await leerSesion();
    if (!sesion.ok) {
      setOcupado(false);
      if (sesion.status === 401) {
        window.location.assign('/acceso?volver=/menu');
        return;
      }
      setMensaje({ tono: 'error', texto: sesion.error.mensaje });
      return;
    }
    if (sesion.data.rol !== 'cliente') {
      setOcupado(false);
      setMensaje({ tono: 'error', texto: 'Para pedir, entra con una cuenta de cliente.' });
      return;
    }
    const r = await agregarAlCarrito(sesion.data.csrf, productoId, 1);
    setOcupado(false);
    if (!r.ok) {
      setMensaje({ tono: 'error', texto: r.error.mensaje });
      return;
    }
    const unidades = unidadesEnCarrito(r.data);
    avisarCambioCarrito(unidades);
    const productos = unidades === 1 ? 'producto' : 'productos';
    setMensaje({
      tono: 'ok',
      texto: r.data.ajuste
        ? textoAjuste(r.data.ajuste, nombre)
        : `Añadido. Tienes ${String(unidades)} ${productos} en el carrito.`,
    });
  }

  return (
    <div className="agregar-carrito">
      <button
        type="button"
        className="boton"
        aria-label={`Agregar ${nombre} al carrito`}
        aria-disabled={ocupado || undefined}
        disabled={ocupado}
        onClick={() => void agregar()}
      >
        {ocupado ? 'Agregando…' : 'Agregar'}
      </button>
      {/* <output> tiene el rol «status»: anuncia sin mover el foco. */}
      <output
        className={mensaje?.tono === 'error' ? 'agregar-mensaje agregar-error' : 'agregar-mensaje'}
      >
        {mensaje?.texto}
        {mensaje?.tono === 'ok' && (
          <>
            {' '}
            <a href="/carrito">Ver el carrito</a>
          </>
        )}
      </output>
    </div>
  );
}
