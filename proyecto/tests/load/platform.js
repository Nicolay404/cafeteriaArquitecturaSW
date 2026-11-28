// T049 / FR-018 — prueba de carga k6 de las rutas que EXISTEN hoy: la página inicial y la salud por
// el proxy web y en la API. El menú y los pedidos no existen todavía: no se evalúan y no se afirma
// nada sobre las metas de 1 000 pedidos/min ni sus latencias.
//   k6 run -e TARGET_ENV=staging -e WEB_URL=http://web:3000 -e API_URL=http://api:3001 platform.js
import http from 'k6/http';
import { check, sleep } from 'k6';
import { assertSafeTarget } from './guard.js';

const web = assertSafeTarget(__ENV.TARGET_ENV, __ENV.WEB_URL);
const api = assertSafeTarget(__ENV.TARGET_ENV, __ENV.API_URL);
const peak = Number(__ENV.VUS || 20);
const hold = __ENV.DURATION || '1m';

export const options = {
  stages: [
    { duration: '15s', target: peak },
    { duration: hold, target: peak },
    { duration: '10s', target: 0 },
  ],
  thresholds: {
    // Umbrales de la superficie actual, no del menú ni del pedido.
    http_req_failed: ['rate<0.01'],
    http_req_duration: ['p(95)<500'],
    checks: ['rate>0.99'],
  },
};

export default function () {
  const page = http.get(`${web}/`, { tags: { ruta: 'inicio' } });
  check(page, { 'inicio 200': (r) => r.status === 200 });
  const proxied = http.get(`${web}/api/health`, { tags: { ruta: 'salud-web' } });
  check(proxied, { 'salud por la web ok': (r) => r.status === 200 && r.json('status') === 'ok' });
  const direct = http.get(`${api}/health/live`, { tags: { ruta: 'salud-api' } });
  check(direct, { 'API viva': (r) => r.status === 200 });
  sleep(1);
}
