import {
  Body,
  Controller,
  Get,
  Inject,
  Param,
  Put,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type {
  OperationalConfigDto,
  UpdateOperationalConfigDto,
} from '../../../../../../packages/contracts/src/index.js';
import { Access, type GuardedRequest } from '../../identidad/index.js';
import { AdminGuard } from '../guards/admin.guard.js';
import { AdminConfigService } from '../services/admin-config.service.js';

const SOLO_ADMIN = { roles: ['admin'] as const };

@Controller('api/admin/config')
@Access(SOLO_ADMIN)
@UseGuards(AdminGuard)
export class AdminConfigController {
  constructor(@Inject(AdminConfigService) private readonly configService: AdminConfigService) {}

  @Get()
  async listConfig(): Promise<OperationalConfigDto[]> {
    return this.configService.listConfig();
  }

  @Get(':key')
  async getConfig(@Param('key') key: string): Promise<OperationalConfigDto> {
    return this.configService.getConfigByKey(key);
  }

  @Put(':key')
  async updateConfig(
    @Param('key') key: string,
    @Body() body: UpdateOperationalConfigDto,
    @Req() request: GuardedRequest,
  ): Promise<OperationalConfigDto> {
    const session = request.sesion;
    if (!session) {
      throw new UnauthorizedException(
        'Se requiere una sesión autenticada para modificar la configuración',
      );
    }

    return this.configService.updateConfig(
      key,
      body.value,
      body.description ?? '',
      session.cuentaId,
      session.rol === 'admin' ? 'admin' : 'personal',
    );
  }
}
