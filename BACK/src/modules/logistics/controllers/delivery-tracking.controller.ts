import {
  Body,
  Controller,
  Get,
  Param,
  Patch,
  Post,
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
import { ReadScope } from '../../../common/access/scope.decorator';
import { LOGISTICS_READ, LOGISTICS_SCOPE } from '../logistics.row-scopes';
import { DeliveryTrackingService } from '../services/delivery-tracking.service';
import { AssignDeliveryDto } from '../dto/assign-delivery.dto';
import { RecordTrackingEventDto } from '../dto/record-tracking-event.dto';

@ApiTags('Logistics')
@ApiBearerAuth()
@RequiredModule('logistics')
@Controller('logistics')
export class DeliveryTrackingController {
  constructor(private readonly service: DeliveryTrackingService) {}

  @Get('couriers')
  @Permissions('logistics:assign')
  @ApiOperation({
    summary: 'Listar empleados disponibles para asignar entregas',
  })
  listCouriers(@CurrentTenant() tenantId: string) {
    return this.service.listCouriers(tenantId);
  }

  @Patch('deliveries/:id/assign')
  @Permissions('logistics:assign')
  @ApiOperation({
    summary: 'Asignar una entrega a un empleado, repartidor externo o courier',
  })
  assign(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AssignDeliveryDto,
  ) {
    return this.service.assign(tenantId, id, dto, user.sub);
  }

  @Get('deliveries/mine')
  @Permissions('logistics:track')
  @ApiOperation({
    summary: 'Listar mis entregas asignadas (vista del repartidor)',
  })
  findMine(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Query('status') status?: string,
  ) {
    return this.service.findMine(tenantId, user.sub, status);
  }

  // Con logistics:track solo registra el repartidor asignado: lo revisa
  // DeliveryTrackingService.
  @Post('deliveries/:id/tracking-events')
  @AnyPermission('logistics:manage', 'logistics:track')
  @ApiOperation({
    summary:
      'Registrar un checkpoint del recorrido — también marca "entregado"',
  })
  recordTrackingEvent(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RecordTrackingEventDto,
  ) {
    return this.service.recordTrackingEvent(
      tenantId,
      id,
      dto,
      user.sub,
      user.permissions,
    );
  }

  @Get('deliveries/:id/tracking-events')
  @AnyPermission(...LOGISTICS_READ)
  @ApiOperation({ summary: 'Listar el recorrido registrado de una entrega' })
  listTrackingEvents(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @ReadScope(LOGISTICS_SCOPE) scope: RowScope,
  ) {
    return this.service.listTrackingEvents(tenantId, id, scope);
  }
}
