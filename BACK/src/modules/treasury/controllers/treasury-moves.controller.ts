import { Body, Controller, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import { AdjustmentDto, TransferDto } from '../dto/treasury-moves.dto';
import { FinancialAccountsService } from '../services/financial-accounts.service';

@ApiTags('Treasury')
@ApiBearerAuth()
@RequiredModule('treasury')
@Controller('treasury')
export class TreasuryMovesController {
  constructor(private readonly accountsService: FinancialAccountsService) {}

  @Post('transfers')
  @Permissions('treasury:move')
  @ApiOperation({
    summary: 'Pasar dinero de una cuenta a otra, en la misma o en otra moneda',
  })
  transfer(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: TransferDto,
  ) {
    return this.accountsService.transfer(tenantId, user.sub, dto);
  }

  @Post('adjustments')
  @Permissions('treasury:move')
  @ApiOperation({ summary: 'Corregir el saldo de una cuenta, con su motivo' })
  adjust(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: AdjustmentDto,
  ) {
    return this.accountsService.adjust(tenantId, user.sub, dto);
  }
}
