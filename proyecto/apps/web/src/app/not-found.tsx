import type { Metadata } from 'next';
import '@cafeteria/ui/ui.css';
import { SiteFooter } from '@cafeteria/ui';
import { CabeceraPrincipal } from '../components/navegacion.tsx';

export const metadata: Metadata = { title: 'Página no encontrada · Café de tus ojos' };

export default function NoEncontrada() {
  return (
    <div className="portada">
      <CabeceraPrincipal rutaActual="" />
      <main id="contenido" tabIndex={-1} className="portada-main perdida">
        <div className="perdida-texto">
          <h1>Esta taza está vacía</h1>
          <p>No encontramos la página que buscabas. Puede que la dirección haya cambiado.</p>
          <p className="acciones">
            <a className="boton" href="/menu">
              Ver la carta
            </a>
            <a className="boton boton-secundario" href="/">
              Ir al inicio
            </a>
          </p>
        </div>
        <img
          className="perdida-foto"
          src="/images/hero-cafe.jpg"
          alt="Taza oscura de café con crema servida sobre una mesa de madera."
          width={1280}
          height={853}
        />
      </main>
      <SiteFooter />
    </div>
  );
}
