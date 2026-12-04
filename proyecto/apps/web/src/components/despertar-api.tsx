'use client';

import { useEffect, useState } from 'react';
import './despertar-api.css';

// En el plan gratuito la API se duerme sin tráfico y tarda cerca de un minuto en volver. Al abrir
// cualquier página se consulta su estado para despertarla y, si aún no responde, se avisa.
const REINTENTO_MS = 5000;
const INTENTOS = 24;
const LISTO_VISIBLE_MS = 6000;

export const AVISOS = {
  preparando:
    'Estamos preparando el servicio. Puede tardar alrededor de un minuto; si algo falla, inténtalo de nuevo en unos segundos.',
  listo: 'El servicio ya está listo. Puedes continuar.',
  caido: 'El servicio no responde. Vuelve a cargar la página en unos minutos.',
} as const;

export function DespertarApi() {
  const [aviso, setAviso] = useState<keyof typeof AVISOS | null>(null);

  useEffect(() => {
    let activo = true;
    let intentos = 0;
    let temporizador: ReturnType<typeof setTimeout> | undefined;

    const consultar = async () => {
      intentos += 1;
      let responde = false;
      try {
        responde = (await fetch('/api/health', { cache: 'no-store' })).ok;
      } catch {
        // Sin red o petición cortada: cuenta como «todavía no».
      }
      if (!activo) return;
      if (responde) {
        // Si respondió a la primera no se muestra nada.
        if (intentos === 1) return;
        setAviso('listo');
        temporizador = setTimeout(() => setAviso(null), LISTO_VISIBLE_MS);
      } else if (intentos < INTENTOS) {
        setAviso('preparando');
        temporizador = setTimeout(() => void consultar(), REINTENTO_MS);
      } else {
        setAviso('caido');
      }
    };

    void consultar();
    return () => {
      activo = false;
      clearTimeout(temporizador);
    };
  }, []);

  // La región existe siempre para que los lectores de pantalla anuncien los cambios.
  return (
    <div role="status" className="despertar-api">
      {aviso && <p>{AVISOS[aviso]}</p>}
    </div>
  );
}
