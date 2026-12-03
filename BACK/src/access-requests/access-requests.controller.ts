import { Body, Controller, Get, HttpCode, Param, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../common/decorators/current-user.decorator';
import { Permissions } from '../common/decorators/permissions.decorator';
import type { JwtPayload } from '../common/types/jwt-payload.interface';
import { AccessRequestsService } from './access-requests.service';
import {
  ApproveAccessRequestDto,
  RejectAccessRequestDto,
} from './dto/access-request.dto';

// Resolver es crear la cuenta y darle roles: hace falta poder las dos cosas.
@ApiTags('Access requests')
@ApiBearerAuth()
@Controller('access-requests')
export class AccessRequestsController {
  constructor(private readonly service: AccessRequestsService) {}

  @Get()
  @Permissions('users:create', 'users:update', 'roles:manage')
  @ApiOperation({ summary: 'Solicitudes de acceso al sistema' })
  list(@CurrentTenant() tenantId: string) {
    return this.service.list(tenantId);
  }

  @Get('count')
  @Permissions('users:create', 'users:update', 'roles:manage')
  @ApiOperation({ summary: 'Cantidad de solicitudes pendientes' })
  count(@CurrentTenant() tenantId: string) {
    return this.service.countPending(tenantId);
  }

  @Get(':id')
  @Permissions('users:create', 'users:update', 'roles:manage')
  @ApiOperation({ summary: 'Una solicitud de acceso' })
  getById(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.service.getById(tenantId, id);
  }

  @Post(':id/approve')
  @HttpCode(200)
  @Permissions('users:create', 'users:update', 'roles:manage')
  @ApiOperation({ summary: 'Crear la cuenta con sus roles y permisos' })
  approve(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: ApproveAccessRequestDto,
  ) {
    return this.service.approve(tenantId, user.sub, id, dto);
  }

  @Post(':id/reject')
  @HttpCode(200)
  @Permissions('users:create', 'users:update', 'roles:manage')
  @ApiOperation({ summary: 'Rechazar la solicitud con un motivo' })
  reject(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RejectAccessRequestDto,
  ) {
    return this.service.reject(tenantId, user.sub, id, dto.reason);
  }

  @Post(':id/acknowledge')
  @HttpCode(200)
  @Permissions('users:create', 'users:update', 'roles:manage')
  @ApiOperation({ summary: 'Marcar como visto un aviso de baja' })
  acknowledge(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.service.acknowledge(tenantId, user.sub, id);
  }
}
