import {
  Controller,
  Get,
  Post,
  Body,
  Param,
  ParseUUIDPipe,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  AnyPermission,
  Permissions,
} from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import type { RowScope } from '../../../common/access/row-scope';
import { ActScope, ReadScope } from '../../../common/access/scope.decorator';
import { POS_SESSIONS_READ, POS_SESSIONS_SCOPE } from '../pos.row-scopes';
import { CreatePosSaleDto } from '../dto/create-pos-sale.dto';
import { PosSalesService } from '../services/pos-sales.service';

@ApiTags('POS')
@ApiBearerAuth()
@RequiredModule('pos')
@Controller('pos/sales')
export class PosSalesController {
  constructor(private readonly posSalesService: PosSalesService) {}

  @Post()
  @Permissions('pos:sell')
  @ApiOperation({
    summary:
      'Venta rápida de mostrador (crea, cobra, descuenta stock y factura en un solo paso)',
  })
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePosSaleDto,
  ) {
    return this.posSalesService.create(tenantId, dto, user.sub);
  }

  @Get()
  @Permissions('pos:sell')
  @ApiOperation({ summary: 'Ventas de una sesión de caja' })
  listBySession(
    @CurrentTenant() tenantId: string,
    @Query('sessionId') sessionId: string,
    @ActScope(POS_SESSIONS_SCOPE, 'own') scope: RowScope,
  ) {
    return this.posSalesService.listBySession(tenantId, sessionId, scope);
  }

  @Get(':saleOrderId/receipt')
  @Permissions('pos:sell')
  @ApiOperation({
    summary: 'Reimprimir la factura de una venta de caja (sale como COPIA)',
  })
  receipt(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('saleOrderId', ParseUUIDPipe) saleOrderId: string,
    @ActScope(POS_SESSIONS_SCOPE, 'own') scope: RowScope,
  ) {
    return this.posSalesService.reprint(tenantId, saleOrderId, scope, user.sub);
  }

  @Get('history')
  @AnyPermission(...POS_SESSIONS_READ)
  @ApiOperation({ summary: 'Histórico de ventas POS' })
  history(
    @CurrentTenant() tenantId: string,
    @ReadScope(POS_SESSIONS_SCOPE) scope: RowScope,
    @Query('terminalId') terminalId?: string,
    @Query('from') from?: string,
    @Query('to') to?: string,
  ) {
    return this.posSalesService.listHistory(tenantId, scope, {
      terminalId,
      from: from ? new Date(from) : undefined,
      to: to ? new Date(to) : undefined,
    });
  }
}
