import { describe, expect, it } from 'vitest';
import { renderToStaticMarkup } from 'react-dom/server';
import Home from './page.js';
import Layout, { metadata } from './layout.js';

describe('portada', () => {
  it('ofrece español, título, h1, landmark y enlace de salto a contenido enfocable', () => {
    const html = renderToStaticMarkup(
      <Layout>
        <Home />
      </Layout>,
    );
    expect(html).toContain('lang="es"');
    expect(metadata.title).toBe('Café de tus ojos');
    expect(html).toContain('href="#contenido"');
    expect(html).toContain('<main id="contenido" tabindex="-1"');
    expect(html).toContain('<h1>Café de tus ojos</h1>');
    expect(html).toContain('todavía no están disponibles');
    const principal = html.slice(html.indexOf('<main'), html.indexOf('</main>'));
    expect(principal).not.toMatch(/<form|<button/);
    expect(html).not.toMatch(/href="\/(login|carrito)/);
  });

  it('solo enlaza a las pantallas públicas para clientes y sin texto técnico', () => {
    const html = renderToStaticMarkup(<Home />);
    const destinos = [...html.matchAll(/<a [^>]*href="([^"]+)"/g)].map((match) => match[1]);
    expect(new Set(destinos)).toEqual(new Set(['/', '/menu', '/acceso', '/registro']));
    expect(html).not.toMatch(/Spec #1|\/api\/health|\bMFA\b|infraestructura/i);
  });

  it('sirve sus propias fotografías, todas con texto alternativo', () => {
    const html = renderToStaticMarkup(<Home />);
    const fotos = html.match(/<img[^>]*>/g) ?? [];
    expect(fotos).toHaveLength(3);
    for (const foto of fotos) {
      expect(foto).toMatch(/src="\/images\/[a-z-]+\.jpg"/);
      expect(foto).toMatch(/alt="[^"]{20,}"/);
    }
  });
});
