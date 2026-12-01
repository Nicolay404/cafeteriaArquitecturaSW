import '@cafeteria/ui/ui.css';
import { Icono, SiteFooter } from '@cafeteria/ui';
import { Destacados } from '../components/destacados.tsx';
import { CabeceraPrincipal } from '../components/navegacion.tsx';

export default function Home() {
  return (
    <div className="portada">
      <CabeceraPrincipal rutaActual="/" />
      <main id="contenido" tabIndex={-1} className="portada-main">
        <section className="portada-hero" aria-label="Bienvenida">
          <div className="portada-hero-interior">
            <div className="portada-hero-texto">
              <h1>Café de tus ojos</h1>
              <p className="portada-hero-lema">Café, pan y algo dulce.</p>
              <p className="portada-hero-sub">
                Mira la carta del día con sus precios y alérgenos, y filtra lo que no puedes comer.
              </p>
              <div className="portada-hero-acciones">
                <a className="boton boton-claro" href="/menu">
                  Explorar la carta
                </a>
              </div>
              <p className="portada-hero-aviso">
                Los pedidos y pagos en línea todavía no están disponibles.
              </p>
            </div>

            <div className="portada-hero-visual">
              <figure className="portada-foto-principal">
                <img
                  src="/images/hero-cafe.jpg"
                  alt="Taza oscura de café con crema servida sobre una mesa de madera."
                  width={1280}
                  height={853}
                  fetchPriority="high"
                />
                <svg className="portada-vapor" viewBox="0 0 100 120" aria-hidden="true">
                  <path d="M28 112C10 88 46 72 28 48S36 20 30 8" />
                  <path d="M52 116C36 92 70 74 52 50S62 22 55 6" />
                  <path d="M76 110C60 90 92 72 74 50S84 26 78 14" />
                </svg>
              </figure>
              <figure className="portada-foto-detalle">
                <img
                  src="/images/latte-arte.jpg"
                  alt="Taza blanca de capuchino con arte latte recién servido."
                  width={960}
                  height={540}
                />
              </figure>
            </div>
          </div>
        </section>

        <Destacados />

        <section className="portada-seccion" aria-labelledby="portada-seguridad-titulo">
          <div className="portada-franja">
            <figure className="portada-franja-foto">
              <img
                src="/images/barra-cafe.jpg"
                alt="Vaso de café con leche sobre una barra de madera junto a una ventana."
                width={960}
                height={1440}
                loading="lazy"
              />
            </figure>

            <div>
              <h2 id="portada-seguridad-titulo">Tu cuenta, a tu manera</h2>
              <p className="portada-seccion-intro">
                Créala en un minuto y decide qué guardamos de ti.
              </p>
              <div className="portada-tarjetas">
                <article className="portada-tarjeta">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="persona" />
                  </span>
                  <div>
                    <h3>Tu perfil al día</h3>
                    <p>Cambia tu nombre, teléfono, correo o contraseña cuando quieras.</p>
                    <a href="/acceso">Entrar a mi perfil</a>
                  </div>
                </article>
                <article className="portada-tarjeta">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="candado" />
                  </span>
                  <div>
                    <h3>Entrada protegida</h3>
                    <p>Confirmas tu correo y puedes pedir un segundo paso al entrar.</p>
                    <a href="/registro">Crear mi cuenta</a>
                  </div>
                </article>
                <article className="portada-tarjeta">
                  <span className="tarjeta-icono" aria-hidden="true">
                    <Icono nombre="escudo" />
                  </span>
                  <div>
                    <h3>Tus datos son tuyos</h3>
                    <p>
                      Revisa lo que sabemos de ti, descarga una copia o elimina tu cuenta. Sin
                      rastreadores.
                    </p>
                    <a href="/registro">Empezar con mi cuenta</a>
                  </div>
                </article>
              </div>
            </div>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
