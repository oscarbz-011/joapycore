import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import {
  CreatePosPaymentMethodDto,
  UpdatePosPaymentMethodDto,
} from '../dto/pos-payment-method.dto';
import { PosPaymentMethodsService } from '../services/pos-payment-methods.service';

@ApiTags('POS')
@ApiBearerAuth()
@RequiredModule('pos')
@Controller('pos/payment-methods')
export class PosPaymentMethodsController {
  constructor(private readonly methods: PosPaymentMethodsService) {}

  @Get()
  @Permissions('pos:sell')
  @ApiOperation({ summary: 'Medios de pago del POS, activos y dados de baja' })
  list(@CurrentTenant() tenantId: string) {
    return this.methods.list(tenantId);
  }

  @Post()
  @Permissions('pos:terminals:manage')
  @ApiOperation({ summary: 'Crear un medio de pago del POS' })
  create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreatePosPaymentMethodDto,
  ) {
    return this.methods.create(tenantId, dto);
  }

  @Patch(':id')
  @Permissions('pos:terminals:manage')
  @ApiOperation({
    summary: 'Renombrar, cambiar el tipo o dar de baja un medio de pago',
  })
  update(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdatePosPaymentMethodDto,
  ) {
    return this.methods.update(tenantId, id, dto);
  }
}
