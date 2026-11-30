import { Controller, Get, Inject, Param, Query, Res, UseFilters } from '@nestjs/common';
import { ALERGENOS } from '../../../../../packages/contracts/src/catalogo.js';
import type { Alergeno } from '../../../../../packages/contracts/src/catalogo.js';
import {
  CATALOGO_DEPS,
  CatalogoError,
  CatalogoErrorFilter,
  requireCatalogoEnabled,
} from './catalogo.deps.js';
import type { CatalogoDeps } from './catalogo.deps.js';

interface HttpResponse {
  setHeader(name: string, value: string): void;
  send(body: Buffer): void;
}

const SET_ALERGENOS = new Set<string>(ALERGENOS);

function parsearAlergenosExcluidos(raw: string | undefined): Alergeno[] {
  if (!raw || !raw.trim()) return [];
  const lista = raw
    .split(',')
    .map((item) => item.trim())
    .filter(Boolean);
  for (const item of lista) {
    if (!SET_ALERGENOS.has(item)) {
      throw new CatalogoError(400, 'datos_invalidos', `El alérgeno «${item}» no es válido.`, [
        { campo: 'excluirAlergenos', mensaje: 'Usa únicamente códigos de la lista de alérgenos.' },
      ]);
    }
  }
  return lista as Alergeno[];
}

@Controller('api/catalogo')
@UseFilters(CatalogoErrorFilter)
export class CatalogoPublicoController {
  constructor(@Inject(CATALOGO_DEPS) private readonly deps: CatalogoDeps) {}

  @Get('menu')
  async menu(
    @Query('categoria') categoria: string | undefined,
    @Query('excluirAlergenos') excluirAlergenos: string | undefined,
    @Res({ passthrough: true }) response: HttpResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    const excluidos = parsearAlergenosExcluidos(excluirAlergenos);
    response.setHeader('Cache-Control', 'public, max-age=5, stale-while-revalidate=5');
    return this.deps.catalogo.consultarMenuPublico({
      categoria: categoria?.trim() || undefined,
      excluirAlergenos: excluidos,
    });
  }

  @Get('imagenes/:nombre')
  async imagen(@Param('nombre') nombre: string, @Res() response: HttpResponse) {
    await requireCatalogoEnabled(this.deps);
    const img = await this.deps.imagenes.obtener(nombre);
    response.setHeader('Content-Type', img.tipoMime);
    response.setHeader('X-Content-Type-Options', 'nosniff');
    response.setHeader('Content-Security-Policy', "default-src 'none'");
    response.setHeader('Cache-Control', 'public, max-age=31536000, immutable');
    response.setHeader('ETag', `"${img.sha256}"`);
    response.send(img.contenido);
  }
}
