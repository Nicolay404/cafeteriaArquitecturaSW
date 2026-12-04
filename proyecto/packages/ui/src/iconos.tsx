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
  etiqueta:
    'M3.5 11.2V5.5a2 2 0 0 1 2-2h5.7a2 2 0 0 1 1.4.6l7.3 7.3a2 2 0 0 1 0 2.8l-5.7 5.7a2 2 0 0 1-2.8 0l-7.3-7.3a2 2 0 0 1-.6-1.4ZM8 8h.01',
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

/**
 * Isotipo oficial de Café de tus ojos: ojo en forma de taza con grano de café dorado y vapor.
 * Decorativo junto al nombre visible de la marca (aria-hidden).
 */
export function Isotipo({
  tamano = 38,
  variante = 'oscuro',
}: Readonly<{ tamano?: number; variante?: 'oscuro' | 'claro' }>) {
  const taza = variante === 'oscuro' ? '#FFF5E8' : '#2B150C';
  const hendidura = variante === 'oscuro' ? '#2B150C' : '#35190D';
  const alto = Math.round((tamano * 56) / 64);

  return (
    <svg
      width={tamano}
      height={alto}
      viewBox="0 4 64 56"
      fill="none"
      aria-hidden="true"
      className="isotipo-marca"
    >
      <path
        d="M25.5 22.5 C22.5 19.2 26.8 15.2 28.8 11.8 C29.6 14.5 27.6 18.2 28.3 21.6 Z"
        fill="#FFC747"
      />
      <path
        d="M32.5 21.8 C29.8 17.2 34.5 12.6 35.8 7.8 C38.6 11.6 36.3 16.8 34.8 21.4 Z"
        fill="#FFC747"
      />
      <path
        d="M7.5 36.5 C16.2 24.8 33.2 22 46.5 30.8 C46.8 32 45.8 33.4 44.3 33.2 C33.5 26.4 18.8 28 7.5 36.5 Z"
        fill={taza}
      />
      <path
        d="M12.2 39 C19.5 50.2 37.8 50.6 46.2 36 C47.3 34 45.3 32.5 43.9 34 C36.5 44.4 22.4 45.1 13.8 38.3 Z"
        fill={taza}
      />
      <path
        d="M44.5 31.8 C51.6 27.8 57.6 31.4 55.6 37.8 C54.1 42.6 48.6 44.4 43 43.8 C42 43.7 42 41.4 43.2 41.3 C47.6 41.1 51.3 39.8 52.4 36.8 C53.5 33.8 50.1 31.8 45.5 34.1 Z"
        fill={taza}
      />
      <path
        d="M19 51.4 C25.5 54.4 34.5 54.4 41 51.4 C42 50.9 42.6 52.4 41.5 53.1 C34.5 56.6 25.5 56.6 18.5 53.1 C17.4 52.4 18 50.9 19 51.4 Z"
        fill={taza}
      />
      <ellipse
        cx="29.5"
        cy="36.8"
        rx="6.2"
        ry="8.2"
        transform="rotate(24 29.5 36.8)"
        fill="#FFC747"
      />
      <path
        d="M32.4 29.6 C29.5 33.1 30.8 36.5 28.4 39.8 C27.5 41.1 26.8 42.5 26.6 44"
        stroke={hendidura}
        strokeWidth="2.2"
        strokeLinecap="round"
      />
    </svg>
  );
}
