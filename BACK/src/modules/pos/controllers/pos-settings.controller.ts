import { Body, Controller, Get, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import { UpdatePosSettingsDto } from '../dto/update-pos-settings.dto';
import { PosSettingsService } from '../services/pos-settings.service';

@ApiTags('POS')
@ApiBearerAuth()
@RequiredModule('pos')
@Controller('pos/settings')
export class PosSettingsController {
  constructor(private readonly settings: PosSettingsService) {}

  @Get()
  @Permissions('pos:sell')
  @ApiOperation({ summary: 'Medios de pago que ofrece el POS' })
  get(@CurrentTenant() tenantId: string) {
    return this.settings.get(tenantId);
  }

  @Put()
  @Permissions('pos:terminals:manage')
  @ApiOperation({ summary: 'Elegir los medios de pago del POS' })
  update(@CurrentTenant() tenantId: string, @Body() dto: UpdatePosSettingsDto) {
    return this.settings.update(tenantId, dto.paymentMethods);
  }
}
