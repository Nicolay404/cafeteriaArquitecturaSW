// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from '@testing-library/react';
import { afterEach, describe, expect, it } from 'vitest';
import { SiteHeader } from '@cafeteria/ui';

afterEach(() => {
  cleanup();
});

describe('menú de la cabecera', () => {
  it('abre y cierra con el botón, y Escape devuelve el foco', () => {
    render(<SiteHeader nav={[{ href: '/menu', label: 'Menú' }]} />);
    const boton = screen.getByRole('button', { name: 'Secciones' });
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    fireEvent.click(boton);
    expect(boton.getAttribute('aria-expanded')).toBe('true');
    fireEvent.keyDown(screen.getByRole('link', { name: 'Menú' }), { key: 'Escape' });
    expect(boton.getAttribute('aria-expanded')).toBe('false');
    expect(document.activeElement).toBe(boton);
  });
});
