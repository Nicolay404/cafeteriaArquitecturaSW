import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Inject,
  Post,
  Query,
  Req,
  UnauthorizedException,
  UseGuards,
} from '@nestjs/common';
import type {
  AuditResponseDto,
  CreateAuditEntryDto,
} from '../../../../../../packages/contracts/src/index.js';
import { Access, type GuardedRequest } from '../../identidad/index.js';
import { AdminGuard } from '../guards/admin.guard.js';
import { AuditService } from '../services/audit.service.js';

export type RecordAuditRequestDto = Omit<CreateAuditEntryDto, 'actorId' | 'actorRole'> &
  Partial<Pick<CreateAuditEntryDto, 'actorId' | 'actorRole'>>;

const SOLO_ADMIN = { roles: ['admin'] as const };

@Controller('api/admin/audit')
@Access(SOLO_ADMIN)
@UseGuards(AdminGuard)
export class AuditController {
  constructor(@Inject(AuditService) private readonly auditService: AuditService) {}

  @Get()
  async queryAudit(
    @Query('from') from?: string,
    @Query('to') to?: string,
    @Query('actorId') actorId?: string,
    @Query('entityType') entityType?: string,
    @Query('action') action?: string,
    @Query('limit') limitStr?: string,
    @Query('offset') offsetStr?: string,
  ): Promise<AuditResponseDto> {
    const limit = limitStr ? parseInt(limitStr, 10) : undefined;
    const offset = offsetStr ? parseInt(offsetStr, 10) : undefined;

    return this.auditService.queryAuditLogs({
      from,
      to,
      actorId,
      entityType,
      action,
      limit,
      offset,
    });
  }

  @Post()
  @HttpCode(HttpStatus.CREATED)
  async recordAudit(
    @Body() body: RecordAuditRequestDto,
    @Req() request: GuardedRequest,
  ): Promise<{ id: string }> {
    const session = request.sesion;
    if (!session) {
      throw new UnauthorizedException(
        'Se requiere una sesión autenticada para registrar auditoría',
      );
    }

    const id = await this.auditService.recordEvent({
      ...body,
      actorId: session.cuentaId,
      actorRole: session.rol === 'admin' ? 'admin' : 'personal',
    });
    return { id };
  }
}
