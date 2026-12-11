import {
  Body,
  Controller,
  Delete,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
  Put,
  Query,
} from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import {
  ExchangeRatesQueryDto,
  SetDefaultAccountDto,
  UpdateTreasurySettingsDto,
  UpsertExchangeRateDto,
} from '../dto/treasury-config.dto';
import { TreasuryConfigService } from '../services/treasury-config.service';

@ApiTags('Treasury')
@ApiBearerAuth()
@RequiredModule('treasury')
@Controller('treasury')
export class TreasuryConfigController {
  constructor(private readonly configService: TreasuryConfigService) {}

  @Get('settings')
  @Permissions('treasury:read')
  @ApiOperation({ summary: 'Moneda base, monedas habilitadas y admitidas' })
  getSettings(@CurrentTenant() tenantId: string) {
    return this.configService.getSettings(tenantId);
  }

  @Patch('settings')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Elegir las monedas habilitadas' })
  updateSettings(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateTreasurySettingsDto,
  ) {
    return this.configService.updateSettings(tenantId, user.sub, dto);
  }

  @Get('exchange-rates')
  @Permissions('treasury:read')
  @ApiOperation({ summary: 'Cotizaciones cargadas' })
  listRates(
    @CurrentTenant() tenantId: string,
    @Query() query: ExchangeRatesQueryDto,
  ) {
    return this.configService.listRates(tenantId, query);
  }

  @Get('exchange-rates/:currency/:date')
  @Permissions('treasury:read')
  @ApiOperation({
    summary: 'Cotización vigente a una fecha (la del día o la última anterior)',
  })
  effectiveRate(
    @CurrentTenant() tenantId: string,
    @Param('currency') currency: string,
    @Param('date') date: string,
  ) {
    return this.configService.effectiveRate(tenantId, currency, date);
  }

  @Post('exchange-rates')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Cargar o corregir la cotización de un día' })
  upsertRate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpsertExchangeRateDto,
  ) {
    return this.configService.upsertRate(tenantId, user.sub, dto);
  }

  @Get('defaults')
  @Permissions('treasury:read')
  @ApiOperation({
    summary: 'Cuenta que se propone por medio de pago y sucursal',
  })
  listDefaults(@CurrentTenant() tenantId: string) {
    return this.configService.listDefaults(tenantId);
  }

  @Put('defaults')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Elegir la cuenta por defecto de un medio de pago' })
  setDefault(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: SetDefaultAccountDto,
  ) {
    return this.configService.setDefault(tenantId, user.sub, dto);
  }

  @Delete('defaults/:id')
  @HttpCode(204)
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Quitar una cuenta por defecto' })
  removeDefault(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.configService.removeDefault(tenantId, user.sub, id);
  }
}
