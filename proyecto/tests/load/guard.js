// T049 — guardia de la prueba de carga: SOLO local o staging, y solo contra destinos propios. Es un
// módulo sin dependencias para que lo usen k6 y Vitest.
const ALLOWED_ENVIRONMENTS = ['local', 'staging'];
// Loopback, el anfitrión visto desde Docker y los nombres de servicio de la red de Compose.
const ALLOWED_HOSTS = ['localhost', '127.0.0.1', 'host.docker.internal', 'web', 'api'];

/** Devuelve el origen sin barra final; lanza si el entorno o el destino no están permitidos. */
export function assertSafeTarget(environment, target) {
  if (!ALLOWED_ENVIRONMENTS.includes(environment))
    throw new Error(
      `Carga rechazada: TARGET_ENV debe ser ${ALLOWED_ENVIRONMENTS.join(' o ')}; producción nunca`,
    );
  // k6 no tiene el objeto URL: se analiza con una expresión estricta, sin credenciales ni rutas.
  const match = /^https?:\/\/([a-z0-9.-]+)(?::(\d{1,5}))?\/?$/i.exec(target ?? '');
  if (!match) throw new Error('Carga rechazada: el destino debe ser http(s)://host[:puerto]');
  const host = match[1].toLowerCase();
  if (!ALLOWED_HOSTS.includes(host))
    throw new Error(`Carga rechazada: «${host}» no es un destino local permitido`);
  return target.replace(/\/$/, '');
}
