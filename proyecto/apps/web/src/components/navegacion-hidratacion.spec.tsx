// @vitest-environment jsdom
import { act } from 'react';
import { hydrateRoot } from 'react-dom/client';
import { renderToString } from 'react-dom/server';
import { afterEach, describe, expect, it, vi } from 'vitest';
import { construirNav, useRolCacheado } from './navegacion.tsx';

function Enlaces() {
  const rol = useRolCacheado();
  return (
    <nav>
      {construirNav(rol, '/cuenta').map((item) => (
        <a key={item.href} href={item.href}>
          {item.label}
        </a>
      ))}
    </nav>
  );
}

afterEach(() => {
  vi.unstubAllEnvs();
  window.sessionStorage.clear();
  document.body.innerHTML = '';
});

describe('rol guardado e hidratación', () => {
  it('hidrata como el servidor y después muestra los enlaces del rol guardado', async () => {
    vi.stubEnv('NODE_ENV', 'development');
    window.sessionStorage.setItem('cafeteria:rol-nav', 'cliente');
    const contenedor = document.body.appendChild(document.createElement('div'));
    contenedor.innerHTML = renderToString(<Enlaces />);
    expect(contenedor.textContent).toContain('Iniciar sesión');

    const errores = vi.fn();
    await act(async () => {
      hydrateRoot(contenedor, <Enlaces />, { onRecoverableError: errores });
    });

    expect(errores).not.toHaveBeenCalled();
    expect(contenedor.textContent).toContain('Carrito');
    expect(contenedor.textContent).not.toContain('Iniciar sesión');
  });
});
