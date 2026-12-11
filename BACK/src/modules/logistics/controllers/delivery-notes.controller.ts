import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Query,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiQuery,
  ApiTags,
} from '@nestjs/swagger';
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
import { LOGISTICS_READ, LOGISTICS_SCOPE } from '../logistics.row-scopes';
import { DispatchDeliveryDto } from '../dto/dispatch-delivery.dto';
import { DeliveryNotesService } from '../services/delivery-notes.service';

@ApiTags('Logistics')
@ApiBearerAuth()
@RequiredModule('logistics')
@Controller('logistics/deliveries')
export class DeliveryNotesController {
  constructor(private readonly service: DeliveryNotesService) {}

  @Get()
  @AnyPermission(...LOGISTICS_READ)
  @ApiOperation({ summary: 'Listar notas de entrega' })
  @ApiQuery({
    name: 'status',
    required: false,
    enum: ['PENDING', 'DISPATCHED', 'DELIVERED', 'CANCELLED'],
  })
  findAll(
    @CurrentTenant() tenantId: string,
    @ReadScope(LOGISTICS_SCOPE) scope: RowScope,
    @Query('status') status?: string,
  ) {
    return this.service.findAll(tenantId, scope, status);
  }

  @Get(':id')
  @AnyPermission(...LOGISTICS_READ)
  @ApiOperation({ summary: 'Obtener nota de entrega por ID' })
  findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @ReadScope(LOGISTICS_SCOPE) scope: RowScope,
  ) {
    return this.service.findOneInScope(tenantId, id, scope);
  }

  // Con logistics:track solo despacha el repartidor asignado: lo revisa
  // DeliveryNotesService.dispatch().
  @Patch(':id/dispatch')
  @AnyPermission('logistics:manage', 'logistics:track')
  @HttpCode(HttpStatus.OK)
  @ApiOperation({ summary: 'Despachar entrega (PENDING → DISPATCHED)' })
  dispatch(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: DispatchDeliveryDto,
  ) {
    return this.service.dispatch(tenantId, id, dto, user.sub, user.permissions);
  }

  @Patch(':id/deliver')
  @HttpCode(HttpStatus.OK)
  @Permissions('logistics:manage')
  @ApiOperation({ summary: 'Marcar como entregada (DISPATCHED → DELIVERED)' })
  markDelivered(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.service.markDelivered(tenantId, id, user.sub);
  }
}
