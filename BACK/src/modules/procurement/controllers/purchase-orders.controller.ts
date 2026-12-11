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
import { CreatePurchaseOrderDto } from '../dto/create-purchase-order.dto';
import { CancelPurchaseOrderDto } from '../dto/cancel-purchase-order.dto';
import { ConfirmPurchaseOrderDto } from '../dto/confirm-purchase-order.dto';
import { EmailPurchaseOrderDto } from '../dto/email-purchase-order.dto';
import { RegisterSupplierPaymentDto } from '../dto/register-supplier-payment.dto';
import { SetExpectedDateDto } from '../dto/set-expected-date.dto';
import { SetOrderAdvanceDto } from '../dto/set-order-advance.dto';
import { PurchaseOrderAdvancesService } from '../services/purchase-order-advances.service';
import { PurchaseOrderDocumentService } from '../services/purchase-order-document.service';

@ApiTags('Procurement')
@ApiBearerAuth()
@RequiredModule('procurement')
@Controller('procurement/purchase-orders')
export class PurchaseOrdersController {
  constructor(
    private readonly purchaseOrdersService: PurchaseOrdersService,
    private readonly documentService: PurchaseOrderDocumentService,
    private readonly advancesService: PurchaseOrderAdvancesService,
  ) {}

  @Get()
  @AnyPermission(...PURCHASES_READ)
  @ApiOperation({ summary: 'Listar órdenes de compra' })
  findAll(
    @CurrentTenant() tenantId: string,
    @ReadScope(PURCHASES_SCOPE) scope: RowScope,
  ) {
    return this.purchaseOrdersService.findAll(tenantId, scope);
  }

  @Get(':id')
  @AnyPermission(...PURCHASES_READ)
  @ApiOperation({ summary: 'Obtener orden de compra por ID' })
  findOne(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @ReadScope(PURCHASES_SCOPE) scope: RowScope,
  ) {
    return this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
  }

  @Post()
  @Permissions('procurement:create')
  @ApiOperation({ summary: 'Crear orden de compra' })
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePurchaseOrderDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    return this.purchaseOrdersService.create(tenantId, user.sub, dto, scope);
  }

  @Post(':id/advance')
  @Permissions('procurement:update')
  @ApiOperation({ summary: 'Cambiar el anticipo que pide la orden' })
  async setAdvance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: SetOrderAdvanceDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.advancesService.setRequired(tenantId, id, dto.amount, user.sub);
  }

  @Post(':id/advance-payments')
  @Permissions('procurement:payables:register')
  @ApiOperation({
    summary: 'Registrar un anticipo pagado al proveedor, antes de recibir',
  })
  async payAdvance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RegisterSupplierPaymentDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.advancesService.registerPayment(tenantId, id, dto, user.sub);
  }

  @Post(':id/advance-refunds')
  @Permissions('procurement:payables:register')
  @ApiOperation({ summary: 'Registrar la devolución de un anticipo' })
  async refundAdvance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RegisterSupplierPaymentDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.advancesService.registerRefund(tenantId, id, dto, user.sub);
  }

  @Post(':id/pdf')
  @AnyPermission(...PURCHASES_READ)
  @ApiOperation({ summary: 'Obtener el PDF de la orden, generándolo si falta' })
  async pdf(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ReadScope(PURCHASES_SCOPE) scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.documentService.ensurePdf(tenantId, id, user.sub);
  }

  @Post(':id/email')
  @Permissions('procurement:update')
  @ApiOperation({ summary: 'Enviar el PDF de la orden al proveedor por email' })
  async email(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: EmailPurchaseOrderDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.documentService.emailToSupplier(tenantId, id, dto.to, user.sub);
  }

  @Post(':id/send')
  @Permissions('procurement:update')
  @ApiOperation({ summary: 'Marcar la orden como enviada al proveedor' })
  async send(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.purchaseOrdersService.send(tenantId, id, user.sub);
  }

  @Post(':id/cancel')
  @Permissions('procurement:update')
  @ApiOperation({ summary: 'Cancelar una orden sin mercadería recibida' })
  async cancel(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CancelPurchaseOrderDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.purchaseOrdersService.cancel(
      tenantId,
      id,
      dto.reason,
      user.sub,
    );
  }

  @Post(':id/expected-date')
  @Permissions('procurement:update')
  @ApiOperation({
    summary: 'Cambiar la entrega estimada de la orden (control interno)',
  })
  async setExpectedDate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: SetExpectedDateDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.purchaseOrdersService.setExpectedDate(
      tenantId,
      id,
      dto.expectedDate,
      user.sub,
    );
  }

  @Post(':id/confirm')
  @Permissions('procurement:update')
  @ApiOperation({ summary: 'Confirmar orden de compra' })
  async confirm(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: ConfirmPurchaseOrderDto,
    @ActScope(PURCHASES_SCOPE, 'all') scope: RowScope,
  ) {
    await this.purchaseOrdersService.findOneInScope(tenantId, id, scope);
    return this.purchaseOrdersService.confirm(
      tenantId,
      id,
      user.sub,
      dto.expectedDate,
    );
  }
}
