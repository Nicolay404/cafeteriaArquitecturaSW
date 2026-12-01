// @vitest-environment jsdom
import { cleanup, fireEvent, render } from '@testing-library/react';
import { afterEach, beforeEach, describe, expect, it, vi } from 'vitest';
import { RevelarScroll } from './revelar-scroll.tsx';

type Entrada = { target: Element; isIntersecting: boolean };
let avisar: (entradas: Entrada[]) => void = () => {};
const animar = vi.fn();
const dejarDeObservar = vi.fn();
let reducido = false;

class ObservadorFalso {
  constructor(callback: (entradas: Entrada[]) => void) {
    avisar = callback;
  }
  observe() {}
  unobserve = dejarDeObservar;
  disconnect() {}
}

/** Coloca un bloque a la altura indicada respecto de la ventana. */
function bloque(altura: number, clase = 'producto-tarjeta') {
  const el = document.createElement('article');
  el.className = clase;
  el.getBoundingClientRect = () => ({ top: altura }) as DOMRect;
  el.innerHTML = '<a href="#x">Ver</a>';
  document.body.append(el);
  return el;
}

beforeEach(() => {
  reducido = false;
  vi.stubGlobal('IntersectionObserver', ObservadorFalso);
  vi.stubGlobal('matchMedia', () => ({ matches: reducido }));
  vi.stubGlobal('requestAnimationFrame', (paso: () => void) => {
    paso();
    return 0;
  });
  Element.prototype.animate = animar;
});

afterEach(() => {
  cleanup();
  document.body.innerHTML = '';
  animar.mockClear();
  dejarDeObservar.mockClear();
  vi.unstubAllGlobals();
});

describe('entrada al desplazarse', () => {
  it('solo oculta lo que está bajo la primera pantalla y lo revela en cascada, una vez', () => {
    const visible = bloque(10);
    const primero = bloque(window.innerHeight + 100);
    const segundo = bloque(window.innerHeight + 200);
    render(<RevelarScroll />);

    expect(visible.classList.contains('por-revelar')).toBe(false);
    expect(primero.classList.contains('por-revelar')).toBe(true);

    avisar([
      { target: visible, isIntersecting: false },
      { target: primero, isIntersecting: true },
      { target: segundo, isIntersecting: true },
    ]);
    expect(primero.classList.contains('por-revelar')).toBe(false);
    expect(animar.mock.calls.map((llamada) => llamada[1].delay)).toEqual([0, 90]);
    expect(dejarDeObservar).toHaveBeenCalledTimes(2);

    avisar([{ target: primero, isIntersecting: true }]);
    expect(animar).toHaveBeenCalledTimes(2);
  });

  it('el foco del teclado revela el bloque al instante', () => {
    const oculto = bloque(window.innerHeight + 100);
    render(<RevelarScroll />);
    fireEvent.focusIn(oculto.querySelector('a')!);
    expect(oculto.classList.contains('por-revelar')).toBe(false);
    expect(animar.mock.calls[0]![1].delay).toBe(0);
  });

  it('registra los bloques que llegan después y al desmontarse no deja nada oculto', async () => {
    const vista = render(<RevelarScroll />);
    const tardio = bloque(window.innerHeight + 100);
    await vi.waitFor(() => expect(tardio.classList.contains('por-revelar')).toBe(true));
    vista.unmount();
    expect(tardio.classList.contains('por-revelar')).toBe(false);
  });

  it('desplaza suavemente las fotos de la portada', () => {
    const foto = bloque(0, 'portada-hero-visual');
    const detalle = bloque(0, 'portada-foto-detalle');
    render(<RevelarScroll />);
    vi.stubGlobal('scrollY', 640);
    fireEvent.scroll(window);
    expect(foto.style.getPropertyValue('--hero-scroll-y')).toBe('-26.0px');
    expect(detalle.style.getPropertyValue('--detalle-scroll-y')).toBe('-42.0px');
  });

  it('con movimiento reducido no oculta nada', () => {
    reducido = true;
    const abajo = bloque(window.innerHeight + 100);
    render(<RevelarScroll />);
    expect(abajo.classList.contains('por-revelar')).toBe(false);
  });
});
