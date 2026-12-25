import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Post,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { PosSessionStatus } from '@prisma/client';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  AnyPermission,
  Permissions,
} from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import type { RowScope } from '../../../common/access/row-scope';
import { ReadScope } from '../../../common/access/scope.decorator';
import { POS_SESSIONS_READ, POS_SESSIONS_SCOPE } from '../pos.row-scopes';
import { ClosePosSessionDto } from '../dto/close-pos-session.dto';
import { OpenPosSessionDto } from '../dto/open-pos-session.dto';
import { PosSessionsService } from '../services/pos-sessions.service';

@ApiTags('POS')
@ApiBearerAuth()
@RequiredModule('pos')
@Controller('pos/sessions')
export class PosSessionsController {
  constructor(private readonly posSessionsService: PosSessionsService) {}

  @Get('active')
  @Permissions('pos:sell')
  @ApiOperation({
    summary: 'Obtener la sesión de caja abierta del usuario actual (o null)',
  })
  getActive(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.posSessionsService.getActive(tenantId, user.sub);
  }

  @Get()
  @AnyPermission(...POS_SESSIONS_READ)
  @ApiOperation({ summary: 'Listar sesiones de caja (histórico)' })
  findAll(
    @CurrentTenant() tenantId: string,
    @ReadScope(POS_SESSIONS_SCOPE) scope: RowScope,
    @Query('terminalId') terminalId?: string,
    @Query('status') status?: PosSessionStatus,
  ) {
    return this.posSessionsService.findAll(tenantId, scope, {
      terminalId,
      status,
    });
  }

  @Post()
  @Permissions('pos:session:open')
  @ApiOperation({ summary: 'Abrir sesión de caja' })
  open(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: OpenPosSessionDto,
  ) {
    return this.posSessionsService.open(tenantId, dto, user.sub);
  }

  @Get(':id/closing')
  @Permissions('pos:session:close')
  @ApiOperation({
    summary: 'Lo esperado en la caja antes del arqueo de cierre',
  })
  closingPreview(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.posSessionsService.closingPreview(tenantId, id);
  }

  @Post(':id/close')
  @HttpCode(HttpStatus.OK)
  @Permissions('pos:session:close')
  @ApiOperation({
    summary: 'Cerrar sesión de caja (calcula diferencia de efectivo)',
  })
  close(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: ClosePosSessionDto,
  ) {
    return this.posSessionsService.close(tenantId, id, dto, user.sub);
  }
}
