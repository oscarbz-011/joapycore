import { Body, Controller, Get, Param, Post } from '@nestjs/common';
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
import { PURCHASES_READ, PURCHASES_SCOPE } from '../procurement.row-scopes';
import { PurchaseOrdersService } from '../services/purchase-orders.service';
import { PurchaseReceiptsService } from '../services/purchase-receipts.service';
import { CreatePurchaseReceiptDto } from '../dto/create-purchase-receipt.dto';

@ApiTags('Procurement')
@ApiBearerAuth()
@RequiredModule('procurement')
@Controller('procurement')
export class PurchaseReceiptsController {
  constructor(
    private readonly purchaseReceiptsService: PurchaseReceiptsService,
    private readonly purchaseOrdersService: PurchaseOrdersService,
  ) {}

  @Post('purchase-orders/:id/receipts')
  @Permissions('procurement:receive')
  @ApiOperation({
    summary: 'Registrar una recepción de mercadería sobre una orden de compra',
  })
  async create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CreatePurchaseReceiptDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.purchaseReceiptsService.create(tenantId, id, dto, user.sub);
  }

  @Get('purchase-orders/:id/receipts')
  @AnyPermission(...PURCHASES_READ)
  @ApiOperation({ summary: 'Listar recepciones de una orden de compra' })
  async findByOrder(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @ReadScope(PURCHASES_SCOPE) scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.purchaseReceiptsService.findByOrder(tenantId, id);
  }

  @Get('purchase-receipts/:id')
  @AnyPermission(...PURCHASES_READ)
  @ApiOperation({ summary: 'Obtener una recepción por ID' })
  findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @ReadScope(PURCHASES_SCOPE) scope: RowScope,
  ) {
    return this.purchaseReceiptsService.findOneInScope(tenantId, id, scope);
  }
}
