const TRAZOS = {
  persona: 'M12 12a4 4 0 1 0 0-8 4 4 0 0 0 0 8Zm-7 8a7 7 0 0 1 14 0',
  recibo: 'M6 4h12v16l-3-2-3 2-3-2-3 2V4Zm3 5h6m-6 4h4',
  escudo: 'M12 3 5 6v6c0 4.5 3 7.8 7 9 4-1.2 7-4.5 7-9V6l-7-3Zm-2.5 9.2 1.8 1.8 3.7-3.8',
  taza: 'M5 9h11v6a5 5 0 0 1-5 5h-1a5 5 0 0 1-5-5V9Zm11 1h2a2.5 2.5 0 0 1 0 5h-2M7 6c0-1 .8-1.5.8-2.5M11 6c0-1 .8-1.5.8-2.5',
  candado: 'M7 11V8a5 5 0 0 1 10 0v3m-11 0h12v9H6v-9Z',
  descarga: 'M12 4v16m-7-7 7 7 7-7',
  sinRastreo: 'M4 12h16M12 4a8 8 0 1 0 0 16 8 8 0 0 0 0-16Z',
  carrito:
    'M3 4h2l2.2 10.5a1 1 0 0 0 1 .8h8.9a1 1 0 0 0 1-.8L20 8H6.1M9.5 20a1 1 0 1 0 0-2 1 1 0 0 0 0 2Zm7 0a1 1 0 1 0 0-2 1 1 0 0 0 0 2Z',
} as const;

export type NombreIcono = keyof typeof TRAZOS;

/** Icono decorativo de línea: siempre acompaña a un texto, por eso se oculta a la lectura. */
export function Icono({ nombre, tamano = 24 }: Readonly<{ nombre: NombreIcono; tamano?: number }>) {
  return (
    <svg width={tamano} height={tamano} viewBox="0 0 24 24" fill="none" aria-hidden="true">
      <path
        d={TRAZOS[nombre]}
        stroke="currentColor"
        strokeWidth="2"
        strokeLinecap="round"
        strokeLinejoin="round"
      />
    </svg>
  );
}
