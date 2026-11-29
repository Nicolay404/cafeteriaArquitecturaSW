import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Inject,
  Param,
  Patch,
  Post,
  Query,
  Req,
  Res,
  UseFilters,
} from '@nestjs/common';
import type { IncomingMessage } from 'node:http';
import {
  IMAGEN_MAX_BYTES,
  categoriaCreateRequest,
  categoriaPatchRequest,
  menuCreateRequest,
  menuPatchRequest,
  productoCreateRequest,
  productoPatchRequest,
  revisionRequest,
} from '../../../../../packages/contracts/src/catalogo.js';
import { Access, parse } from '../identidad/index.js';
import type { GuardedRequest } from '../identidad/index.js';
import {
  CATALOGO_DEPS,
  CatalogoError,
  CatalogoErrorFilter,
  requireCatalogoEnabled,
} from './catalogo.deps.js';
import type { CatalogoDeps } from './catalogo.deps.js';

interface NoStoreResponse {
  setHeader(name: string, value: string): void;
}

const SOLO_ADMIN = { roles: ['admin'] as const };
const UUID_RE = /^[0-9a-f]{8}(?:-[0-9a-f]{4}){3}-[0-9a-f]{12}$/i;

function assertUuid(id: string): string {
  if (!UUID_RE.test(id)) {
    throw new CatalogoError(400, 'datos_invalidos', 'El identificador no es válido.');
  }
  return id;
}

async function leerCuerpoBinario(req: GuardedRequest & IncomingMessage): Promise<Buffer> {
  const chunks: Buffer[] = [];
  let total = 0;
  for await (const chunk of req) {
    const buf = Buffer.isBuffer(chunk) ? chunk : Buffer.from(chunk);
    total += buf.length;
    if (total > IMAGEN_MAX_BYTES) {
      throw new CatalogoError(
        413,
        'archivo_demasiado_grande',
        'La imagen supera el máximo de 2 MiB. Reduce su tamaño e inténtalo de nuevo.',
      );
    }
    chunks.push(buf);
  }
  return Buffer.concat(chunks);
}

@Controller('api/admin/catalogo')
@UseFilters(CatalogoErrorFilter)
export class CatalogoAdminController {
  constructor(@Inject(CATALOGO_DEPS) private readonly deps: CatalogoDeps) {}

  @Get('menus')
  @Access(SOLO_ADMIN)
  async listarMenus(@Res({ passthrough: true }) response: NoStoreResponse) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return { menus: await this.deps.admin.listarMenus() };
  }

  @Post('menus')
  @HttpCode(201)
  @Access(SOLO_ADMIN)
  async crearMenu(
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.admin.crearMenu(parse(menuCreateRequest, body), request.sesion!.cuentaId);
  }

  @Get('menus/:id')
  @Access(SOLO_ADMIN)
  async obtenerMenu(
    @Param('id') id: string,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.admin.obtenerMenu(assertUuid(id));
  }

  @Patch('menus/:id')
  @Access(SOLO_ADMIN)
  async editarMenu(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.admin.editarMenu(
      assertUuid(id),
      parse(menuPatchRequest, body),
      request.sesion!.cuentaId,
    );
  }

  @Get('menus/:id/previsualizacion')
  @Access(SOLO_ADMIN)
  async previsualizar(
    @Param('id') id: string,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.admin.previsualizarMenu(assertUuid(id));
  }

  @Post('menus/:id/publicar')
  @HttpCode(200)
  @Access(SOLO_ADMIN)
  async publicar(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const { revisionEsperada } = parse(revisionRequest, body);
    return this.deps.admin.publicarMenu(assertUuid(id), revisionEsperada, request.sesion!.cuentaId);
  }

  @Post('menus/:id/retirar')
  @HttpCode(200)
  @Access(SOLO_ADMIN)
  async retirar(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const { revisionEsperada } = parse(revisionRequest, body);
    const menu = await this.deps.admin.retirarMenu(
      assertUuid(id),
      revisionEsperada,
      request.sesion!.cuentaId,
    );
    return { menu };
  }

  @Get('menus/:id/versiones')
  @Access(SOLO_ADMIN)
  async listarVersiones(
    @Param('id') id: string,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return { versiones: await this.deps.admin.listarVersiones(assertUuid(id)) };
  }

  @Post('menus/:id/versiones/:numero/restaurar')
  @HttpCode(200)
  @Access(SOLO_ADMIN)
  async restaurarVersion(
    @Param('id') id: string,
    @Param('numero') numeroRaw: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const numero = Number(numeroRaw);
    if (!Number.isInteger(numero) || numero < 1) {
      throw new CatalogoError(400, 'datos_invalidos', 'El número de versión no es válido.');
    }
    const { revisionEsperada } = parse(revisionRequest, body);
    return this.deps.admin.restaurarVersion(
      assertUuid(id),
      numero,
      revisionEsperada,
      request.sesion!.cuentaId,
    );
  }

  @Post('menus/:id/categorias')
  @HttpCode(201)
  @Access(SOLO_ADMIN)
  async crearCategoria(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.admin.crearCategoria(
      assertUuid(id),
      parse(categoriaCreateRequest, body),
      request.sesion!.cuentaId,
    );
  }

  @Patch('categorias/:id')
  @Access(SOLO_ADMIN)
  async editarCategoria(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    return this.deps.admin.editarCategoria(
      assertUuid(id),
      parse(categoriaPatchRequest, body),
      request.sesion!.cuentaId,
    );
  }

  @Delete('categorias/:id')
  @HttpCode(204)
  @Access(SOLO_ADMIN)
  async eliminarCategoria(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
  ) {
    await requireCatalogoEnabled(this.deps);
    const { revisionEsperada } = parse(revisionRequest, body);
    await this.deps.admin.eliminarCategoria(
      assertUuid(id),
      revisionEsperada,
      request.sesion!.cuentaId,
    );
  }

  @Post('menus/:id/productos')
  @HttpCode(201)
  @Access(SOLO_ADMIN)
  async crearProducto(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const producto = await this.deps.admin.crearProducto(
      assertUuid(id),
      parse(productoCreateRequest, body),
      request.sesion!.cuentaId,
    );
    return { producto };
  }

  @Patch('productos/:id')
  @Access(SOLO_ADMIN)
  async editarProducto(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const producto = await this.deps.admin.editarProducto(
      assertUuid(id),
      parse(productoPatchRequest, body),
      request.sesion!.cuentaId,
    );
    return { producto };
  }

  @Delete('productos/:id')
  @HttpCode(204)
  @Access(SOLO_ADMIN)
  async eliminarProducto(
    @Param('id') id: string,
    @Body() body: unknown,
    @Req() request: GuardedRequest,
  ) {
    await requireCatalogoEnabled(this.deps);
    const { revisionEsperada } = parse(revisionRequest, body);
    await this.deps.admin.eliminarProducto(
      assertUuid(id),
      revisionEsperada,
      request.sesion!.cuentaId,
    );
  }

  @Post('imagenes')
  @HttpCode(201)
  @Access(SOLO_ADMIN)
  async subirImagen(
    @Req() request: GuardedRequest & IncomingMessage,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const ctHeader = request.headers['content-type'];
    const contentType = Array.isArray(ctHeader) ? ctHeader[0] : ctHeader;
    const buffer = await leerCuerpoBinario(request);
    return this.deps.imagenes.subir(buffer, contentType, request.sesion!.cuentaId);
  }

  @Get('auditoria')
  @Access(SOLO_ADMIN)
  async listarAuditoria(
    @Query('entidad') entidad: string | undefined,
    @Query('entidadId') entidadId: string | undefined,
    @Query('limite') limiteRaw: string | undefined,
    @Res({ passthrough: true }) response: NoStoreResponse,
  ) {
    await requireCatalogoEnabled(this.deps);
    response.setHeader('Cache-Control', 'no-store');
    const limite = limiteRaw ? Number(limiteRaw) : undefined;
    return {
      registros: await this.deps.admin.listarAuditoria({
        entidad: entidad?.trim() || undefined,
        entidadId: entidadId ? assertUuid(entidadId) : undefined,
        limite: Number.isFinite(limite) ? limite : undefined,
      }),
    };
  }
}
