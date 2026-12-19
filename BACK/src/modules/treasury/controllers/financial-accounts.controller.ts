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
import {
  CreateFinancialAccountDto,
  MovementsQueryDto,
  UpdateFinancialAccountDto,
} from '../dto/financial-account.dto';
import { PayableAccountsQueryDto } from '../dto/treasury-config.dto';
import { FinancialAccountsService } from '../services/financial-accounts.service';
import { TreasuryConfigService } from '../services/treasury-config.service';

@ApiTags('Treasury')
@ApiBearerAuth()
@RequiredModule('treasury')
@Controller('treasury/accounts')
export class FinancialAccountsController {
  constructor(
    private readonly accountsService: FinancialAccountsService,
    private readonly configService: TreasuryConfigService,
  ) {}

  @Get()
  @Permissions('treasury:read')
  @ApiOperation({ summary: 'Cuentas de Tesorería con su saldo' })
  findAll(@CurrentTenant() tenantId: string) {
    return this.accountsService.findAll(tenantId);
  }

  // Lo usan los formularios de cobro y pago: quien cobra o paga elige la cuenta.
  @Get('payable')
  @AnyPermission(
    'treasury:read',
    'sales:update',
    'pos:sell',
    'pos:terminals:manage',
    'payments:register',
    'finance:installments:pay',
    'finance:payments:apply',
    'finance:advance:manage',
    'procurement:payables:register',
    'billing:cancel',
    'hr:payroll:pay',
  )
  @ApiOperation({
    summary:
      'Cuentas activas en la moneda base y la que se propone para ese medio de pago',
  })
  payable(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: PayableAccountsQueryDto,
  ) {
    return this.configService.payableAccounts(tenantId, user.sub, query);
  }

  @Get(':id')
  @Permissions('treasury:read')
  @ApiOperation({ summary: 'Detalle de una cuenta' })
  findOne(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.accountsService.findOne(tenantId, id);
  }

  @Get(':id/movements')
  @Permissions('treasury:read')
  @ApiOperation({
    summary: 'Movimientos de una cuenta, del más nuevo al más viejo',
  })
  findMovements(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Query() query: MovementsQueryDto,
  ) {
    return this.accountsService.findMovements(tenantId, id, query);
  }

  @Post()
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Crear una cuenta con su saldo inicial' })
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateFinancialAccountDto,
  ) {
    return this.accountsService.create(tenantId, user.sub, dto);
  }

  @Patch(':id')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Editar los datos de una cuenta o desactivarla' })
  update(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateFinancialAccountDto,
  ) {
    return this.accountsService.update(tenantId, user.sub, id, dto);
  }
}
