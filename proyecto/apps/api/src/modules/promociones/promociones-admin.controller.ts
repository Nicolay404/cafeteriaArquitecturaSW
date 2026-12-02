// Endpoints de administración de promociones (T010, T022; contracts/admin-http.md).
// Solo administradores con segundo factor verificado (`@Access` de Identidad, que también
// exige CSRF en los cambios). El actor de la auditoría es la cuenta de la sesión.

import {
  Body,
  Controller,
  Get,
  Inject,
  NotFoundException,
  Param,
  Post,
  Put,
  Query,
  Req,
  UseFilters,
} from '@nestjs/common';
import {
  Access,
  AuthError,
  AuthErrorFilter,
  parse,
  type GuardedRequest,
} from '../identidad/index.js';
import {
  edicionEsquema,
  promocionEsquema,
  revisionEsquema,
  simulacionEsquema,
} from './admin.esquemas.js';
import type { AccionEstado } from './dominio/promocion.js';
import type { EstadoPromocion } from './dominio/tipos.js';
import { PROMOCIONES_DEPS, type PromocionesDeps } from './promociones.deps.js';

const SOLO_ADMIN = { roles: ['admin'] } as const;
const UUID = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;
const ESTADOS: readonly string[] = ['activa', 'pausada', 'archivada'];
const ACCIONES: readonly string[] = ['pausar', 'reanudar', 'archivar'];

function actor(request: GuardedRequest): string {
  const cuentaId = request.sesion?.cuentaId;
  if (!cuentaId) throw new AuthError(401, 'sesion_requerida', 'Inicia sesión como administrador.');
  return cuentaId;
}

/** Un id que no es UUID no puede existir: 404 sin llegar a la base de datos. */
function idValido(id: string): string {
  if (!UUID.test(id)) throw new NotFoundException();
  return id;
}

@Controller('api/admin/promociones')
@UseFilters(AuthErrorFilter)
export class PromocionesAdminController {
  constructor(@Inject(PROMOCIONES_DEPS) private readonly deps: PromocionesDeps) {}

  private async habilitado(): Promise<void> {
    if (!(await this.deps.isEnabled())) throw new NotFoundException();
  }

  @Get()
  @Access(SOLO_ADMIN)
  async listar(
    @Query('estado') estado: string | undefined,
    @Query('etiqueta') etiqueta: string | undefined,
  ) {
    await this.habilitado();
    if (estado !== undefined && !ESTADOS.includes(estado))
      throw new AuthError(400, 'datos_invalidos', 'Filtra por un estado válido.', {
        campos: [{ campo: 'estado', mensaje: 'Usa activa, pausada o archivada.' }],
      });
    return this.deps.admin.listar({
      ...(estado === undefined ? {} : { estado: estado as EstadoPromocion }),
      ...(etiqueta?.trim() ? { etiquetaFestividad: etiqueta.trim() } : {}),
    });
  }

  @Post()
  @Access(SOLO_ADMIN)
  async crear(@Req() request: GuardedRequest, @Body() body: unknown) {
    await this.habilitado();
    return this.deps.admin.crear(parse(promocionEsquema, body), actor(request));
  }

  @Post('simular')
  @Access(SOLO_ADMIN)
  async simular(@Req() request: GuardedRequest, @Body() body: unknown) {
    await this.habilitado();
    return this.deps.admin.simular(parse(simulacionEsquema, body), actor(request));
  }

  @Get(':id')
  @Access(SOLO_ADMIN)
  async detalle(@Param('id') id: string) {
    await this.habilitado();
    return this.deps.admin.detalle(idValido(id));
  }

  @Put(':id')
  @Access(SOLO_ADMIN)
  async actualizar(@Req() request: GuardedRequest, @Param('id') id: string, @Body() body: unknown) {
    await this.habilitado();
    return this.deps.admin.actualizar(idValido(id), parse(edicionEsquema, body), actor(request));
  }

  @Post(':id/:accion')
  @Access(SOLO_ADMIN)
  async cambiarEstado(
    @Req() request: GuardedRequest,
    @Param('id') id: string,
    @Param('accion') accion: string,
    @Body() body: unknown,
  ) {
    await this.habilitado();
    if (!ACCIONES.includes(accion)) throw new NotFoundException();
    const { revisionEsperada } = parse(revisionEsquema, body);
    return this.deps.admin.cambiarEstado(
      idValido(id),
      accion as AccionEstado,
      revisionEsperada,
      actor(request),
    );
  }
}
