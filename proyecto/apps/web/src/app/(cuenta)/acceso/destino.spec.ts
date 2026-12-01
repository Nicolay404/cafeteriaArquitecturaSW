import { describe, expect, it } from 'vitest';
import { destinoTrasAcceso } from './formulario.tsx';

describe('regreso tras iniciar sesión', () => {
  it('solo acepta destinos conocidos del propio sitio', () => {
    expect(destinoTrasAcceso('?volver=/pedidos')).toBe('/pedidos');
    for (const malo of ['//otro.example', 'https://otro.example', '/\\otro.example', '/catalogo'])
      expect(destinoTrasAcceso(`?volver=${encodeURIComponent(malo)}`)).toBe('/cuenta');
    expect(destinoTrasAcceso(undefined)).toBe('/cuenta');
  });
});
