import { readFileSync } from 'node:fs';
import { describe, expect, it } from 'vitest';

const css = readFileSync(new URL('./ui.css', import.meta.url), 'utf8');

describe('ui.css — integridad de estilos de portada (Spec #2) y catálogo (Spec #3)', () => {
  it('conserva intactas las reglas y animaciones de la portada del Spec #2', () => {
    expect(css).toContain('.portada-main');
    expect(css).toContain('.portada-vapor');
    expect(css).toContain('@keyframes portada-subir');
    expect(css).toContain('@keyframes portada-vapor');
    expect(css).toContain('object-position:');
    expect(css).toContain('justify-content:');
  });

  it('incluye las reglas del catálogo dinámico y respeta prefers-reduced-motion', () => {
    expect(css).toContain('.tienda-shell');
    expect(css).toContain('.producto-tarjeta');
    expect(css).toContain('.pildora-filtro');
    expect(css).toContain('@media (prefers-reduced-motion: reduce)');
  });
});
