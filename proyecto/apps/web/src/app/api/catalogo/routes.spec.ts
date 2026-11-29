import { describe, expect, it, vi } from 'vitest';
import { GET as publicGet } from './[...ruta]/route.ts';
import {
  DELETE as adminDelete,
  GET as adminGet,
  PATCH as adminPatch,
  POST as adminPost,
} from '../admin/catalogo/[...ruta]/route.ts';
import {
  GET as personalGet,
  PATCH as personalPatch,
} from '../personal/catalogo/[...ruta]/route.ts';

describe('rutas puente web→API de Catálogo', () => {
  it('delegan en el proxy devolviendo 404 ante rutas desconocidas', async () => {
    vi.stubEnv('API_BASE_URL', 'http://127.0.0.1:3001');
    vi.stubEnv('WEB_ORIGIN', 'http://localhost:3000');
    vi.stubEnv('WEB_PORT', '3000');
    vi.stubEnv('NODE_ENV', 'test');
    vi.stubEnv('APP_ENV', 'local');
    vi.stubEnv('APP_VERSION', 'test');

    const ctx = { params: Promise.resolve({ ruta: ['desconocida'] }) };
    const req = new Request('http://localhost:3000/api/catalogo/desconocida');
    expect((await publicGet(req, ctx)).status).toBe(404);
    expect((await adminGet(req, ctx)).status).toBe(404);
    expect((await adminPost(req, ctx)).status).toBe(404);
    expect((await adminPatch(req, ctx)).status).toBe(404);
    expect((await adminDelete(req, ctx)).status).toBe(404);
    expect((await personalGet(req, ctx)).status).toBe(404);
    expect((await personalPatch(req, ctx)).status).toBe(404);
  });
});
