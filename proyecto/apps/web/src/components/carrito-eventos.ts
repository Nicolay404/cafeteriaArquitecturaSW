// Aviso entre componentes de que el carrito cambió (Spec #4, T021): la página del carrito y el
// botón «Agregar» del menú lo emiten; la cabecera lo escucha para actualizar su contador sin
// volver a pedir el carrito. Es un evento del navegador: no acopla los componentes entre sí.

export const EVENTO_CARRITO = 'carrito:cambio';

export function avisarCambioCarrito(unidades: number): void {
  window.dispatchEvent(
    new CustomEvent<{ unidades: number }>(EVENTO_CARRITO, { detail: { unidades } }),
  );
}

/** Llama a `alCambiar` con las unidades nuevas; devuelve la función para dejar de escuchar. */
export function escucharCambioCarrito(alCambiar: (unidades: number) => void): () => void {
  const oyente = (evento: Event) => {
    const unidades = (evento as CustomEvent<{ unidades?: unknown }>).detail?.unidades;
    if (typeof unidades === 'number' && Number.isInteger(unidades) && unidades >= 0)
      alCambiar(unidades);
  };
  window.addEventListener(EVENTO_CARRITO, oyente);
  return () => window.removeEventListener(EVENTO_CARRITO, oyente);
}
