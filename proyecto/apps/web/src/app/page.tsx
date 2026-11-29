import '@cafeteria/ui/ui.css';
import { Icono, SiteFooter, SiteHeader } from '@cafeteria/ui';

const PORTADA_NAV = [
  { href: '/acceso', label: 'Iniciar sesión' },
  { href: '/registro', label: 'Crear cuenta', cta: true },
] as const;

export default function Home() {
  return (
    <div className="portada">
      <SiteHeader nav={PORTADA_NAV} />
      <main id="contenido" tabIndex={-1} className="portada-main">
        <section className="portada-hero" aria-label="Bienvenida">
          <div className="portada-hero-interior">
            <div className="portada-hero-texto">
              <span className="portada-etiqueta">Cuenta digital y privacidad</span>
              <h1>Cafetería</h1>
              <p className="portada-hero-sub">
                Prepara tu cuenta desde hoy para gestionar tu perfil, consultar tus futuros pedidos
                y decidir en todo momento sobre tus datos personales.
              </p>
              <p className="portada-hero-aviso">
                El menú y los pedidos en línea todavía no están disponibles.
              </p>
              <div className="portada-hero-acciones">
                <a className="boton boton-claro" href="/acceso">
                  Iniciar sesión
                </a>
                <a className="boton boton-contorno-claro" href="/registro">
                  Crear cuenta
                </a>
              </div>
            </div>

            <div className="portada-hero-visual">
              <figure className="portada-foto-principal">
                <img
                  src="/images/hero-cafe.jpg"
                  alt="Taza oscura de café con crema servida sobre una mesa de madera."
                  width={1280}
                  height={853}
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

          <svg
            className="portada-onda"
            viewBox="0 0 1440 96"
            preserveAspectRatio="none"
            aria-hidden="true"
          >
            <path
              fill="currentColor"
              d="M0,32 C320,104 680,8 1040,56 C1220,80 1350,64 1440,42 L1440,96 L0,96 Z"
            />
          </svg>
        </section>

        <section className="portada-seccion" aria-labelledby="portada-cuenta-titulo">
          <div className="portada-seccion-cabeza">
            <h2 id="portada-cuenta-titulo">Qué puedes hacer ya con tu cuenta</h2>
            <p className="portada-seccion-intro">
              Mientras construimos el menú y los pedidos en línea, tu espacio personal ya está listo
              con acceso seguro y control completo de tus datos.
            </p>
          </div>

          <div className="portada-tarjetas">
            <article className="portada-tarjeta portada-tarjeta-destacada">
              <div>
                <span className="tarjeta-icono" aria-hidden="true">
                  <Icono nombre="persona" />
                </span>
                <h3>Tu perfil siempre al día</h3>
                <p>
                  Actualiza tu nombre y teléfono, cambia tu correo con enlace de confirmación y
                  renueva tu contraseña cuando lo necesites.
                </p>
              </div>
              <p>
                <a href="/acceso">Entrar a mi perfil</a>
              </p>
            </article>

            <article className="portada-tarjeta">
              <div>
                <span className="tarjeta-icono" aria-hidden="true">
                  <Icono nombre="recibo" />
                </span>
                <h3>Historial de pedidos</h3>
                <p>
                  Consulta tus pedidos del más reciente al más antiguo con su fecha, total y estado
                  en cuanto habilitemos las compras en línea.
                </p>
              </div>
              <p>
                <a href="/registro">Crear cuenta para empezar</a>
              </p>
            </article>

            <article className="portada-tarjeta">
              <div>
                <span className="tarjeta-icono" aria-hidden="true">
                  <Icono nombre="escudo" />
                </span>
                <h3>Control de tus datos</h3>
                <p>
                  Revisa qué información guardamos, gestiona tus consentimientos opcionales,
                  descarga una copia en JSON o elimina tu cuenta.
                </p>
              </div>
              <p>
                <a href="/acceso">Gestionar privacidad</a>
              </p>
            </article>
          </div>
        </section>

        <section className="portada-seccion" aria-labelledby="portada-seguridad-titulo">
          <div className="portada-franja">
            <div>
              <h2 id="portada-seguridad-titulo">Seguridad y claridad desde el primer acceso</h2>
              <p className="portada-seccion-intro">
                Pensada para usarse con comodidad desde distintas pantallas y también solo con
                teclado.
              </p>
              <ul className="portada-lista-pilas">
                <li>
                  <span className="portada-pila-icono" aria-hidden="true">
                    <Icono nombre="candado" tamano={20} />
                  </span>
                  <span>Confirmación de correo y verificación en dos pasos disponible.</span>
                </li>
                <li>
                  <span className="portada-pila-icono" aria-hidden="true">
                    <Icono nombre="descarga" tamano={20} />
                  </span>
                  <span>Descarga tus datos personales en formato legible por máquina.</span>
                </li>
                <li>
                  <span className="portada-pila-icono" aria-hidden="true">
                    <Icono nombre="sinRastreo" tamano={20} />
                  </span>
                  <span>Sin fuentes externas ni rastreadores de terceros en la página.</span>
                </li>
              </ul>
            </div>

            <figure className="portada-franja-foto">
              <img
                src="/images/barra-cafe.jpg"
                alt="Vaso de café con leche sobre una barra de madera junto a una ventana."
                width={960}
                height={1440}
              />
            </figure>
          </div>
        </section>
      </main>
      <SiteFooter />
    </div>
  );
}
