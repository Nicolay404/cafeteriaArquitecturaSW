'use client';

import { useEffect } from 'react';

/** Bloques que entran al desplazarse, en la portada y en la carta. */
const SELECTORES = [
  '.destacados-cabeza',
  '.destacados-lista li',
  '.portada-franja-foto',
  '.portada-franja h2',
  '.portada-seccion-intro',
  '.portada-tarjeta',
  '.catalogo-categoria > h2',
  '.producto-tarjeta',
  '.pie-marca',
  '.pie-enlaces',
].join(', ');

const ESCALON_MS = 90;

/**
 * Entrada «de borroso a nítido» al desplazarse, en cascada. Solo afecta a lo que está por debajo de
 * la primera pantalla, ocurre una vez y dura menos de un segundo. Con movimiento reducido, o sin
 * soporte del navegador, no hace nada y todo se ve desde el principio. El foco del teclado revela
 * el bloque al instante.
 */
export function RevelarScroll() {
  useEffect(() => {
    if (
      !window.matchMedia ||
      window.matchMedia('(prefers-reduced-motion: reduce)').matches ||
      !('IntersectionObserver' in window) ||
      !('animate' in Element.prototype)
    )
      return;

    const vistos = new WeakSet<Element>();

    const mostrar = (el: Element, retraso: number) => {
      if (!el.classList.contains('por-revelar')) return;
      el.classList.remove('por-revelar');
      el.animate(
        [
          { opacity: 0, transform: 'translateY(48px) scale(0.95)', filter: 'blur(12px)' },
          { opacity: 1, transform: 'none', filter: 'blur(0)' },
        ],
        {
          duration: 720,
          delay: retraso,
          easing: 'cubic-bezier(0.22, 1, 0.36, 1)',
          fill: 'backwards',
        },
      );
    };

    const observador = new IntersectionObserver(
      (entradas) => {
        let turno = 0;
        for (const entrada of entradas) {
          if (!entrada.isIntersecting) continue;
          observador.unobserve(entrada.target);
          mostrar(entrada.target, Math.min(turno, 4) * ESCALON_MS);
          turno += 1;
        }
      },
      { rootMargin: '0px 0px -8% 0px' },
    );

    const registrar = () => {
      for (const el of document.querySelectorAll(SELECTORES)) {
        if (vistos.has(el)) continue;
        vistos.add(el);
        if (el.getBoundingClientRect().top < window.innerHeight) continue;
        el.classList.add('por-revelar');
        observador.observe(el);
      }
    };

    const alEnfocar = (evento: FocusEvent) => {
      const bloque = (evento.target as Element | null)?.closest?.('.por-revelar');
      if (bloque) mostrar(bloque, 0);
    };

    registrar();
    // La carta y los destacados llegan después, al responder la API.
    const cambios = new MutationObserver(registrar);
    cambios.observe(document.body, { childList: true, subtree: true });
    document.addEventListener('focusin', alEnfocar);

    // Profundidad suave en la portada: las fotos suben un poco más despacio que el texto.
    const visual = document.querySelector<HTMLElement>('.portada-hero-visual');
    const detalle = document.querySelector<HTMLElement>('.portada-foto-detalle');
    let cuadro = 0;
    const desplazar = () => {
      cuadro = 0;
      const avance = Math.min(window.scrollY, 640) / 640;
      visual?.style.setProperty('--hero-scroll-y', `${(-26 * avance).toFixed(1)}px`);
      detalle?.style.setProperty('--detalle-scroll-y', `${(-42 * avance).toFixed(1)}px`);
    };
    const alDesplazar = () => {
      cuadro ||= window.requestAnimationFrame(desplazar);
    };
    window.addEventListener('scroll', alDesplazar, { passive: true });

    return () => {
      window.removeEventListener('scroll', alDesplazar);
      if (cuadro) window.cancelAnimationFrame(cuadro);
      document.removeEventListener('focusin', alEnfocar);
      cambios.disconnect();
      observador.disconnect();
      for (const el of document.querySelectorAll('.por-revelar'))
        el.classList.remove('por-revelar');
    };
  }, []);

  return null;
}
