import {
  Body,
  Controller,
  Get,
  HttpCode,
  HttpStatus,
  Param,
  Patch,
  Post,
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
import { ActScope } from '../../../common/access/scope.decorator';
import { SALE_ORDERS_SCOPE, SALES_READ } from '../sales.row-scopes';
import { AdjustOrderDto } from '../dto/adjust-order.dto';
import { CollectPaymentDto } from '../dto/collect-payment.dto';
import { CreateGuarantorDto } from '../dto/create-guarantor.dto';
import {
  ConvertQuoteDto,
  CreateSaleOrderDto,
} from '../dto/create-sale-order.dto';
import { RegisterDownPaymentDto } from '../dto/register-down-payment.dto';
import { RejectCreditDto } from '../dto/reject-credit.dto';
import { RequestAdjustmentDto } from '../dto/request-adjustment.dto';
import { SaleOrdersService } from '../services/sale-orders.service';

@ApiTags('Sales')
@ApiBearerAuth()
@RequiredModule('sales')
@Controller('sales/orders')
export class SaleOrdersController {
  constructor(private readonly saleOrdersService: SaleOrdersService) {}

  // Con solo sales:quotes:read se listan únicamente los presupuestos.
  @Get()
  @AnyPermission(...SALES_READ, 'sales:quotes:read')
  @ApiOperation({ summary: 'Listar órdenes de venta' })
  findAll(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    return this.saleOrdersService.findAll(
      tenantId,
      scope,
      this.saleOrdersService.readableTypes(user.permissions),
    );
  }

  @Get('pending-approvals')
  @Permissions('sales:credit:evaluate')
  @ApiOperation({
    summary: 'Listar pedidos pendientes de aprobación de crédito',
  })
  findPendingApprovals(@CurrentTenant() tenantId: string) {
    return this.saleOrdersService.findPendingApprovals(tenantId);
  }

  @Get(':id')
  @AnyPermission(...SALES_READ, 'sales:quotes:read')
  @ApiOperation({ summary: 'Obtener orden de venta por ID' })
  findOne(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    return this.saleOrdersService.findOneForReader(
      tenantId,
      id,
      this.saleOrdersService.readableTypes(user.permissions),
      scope,
    );
  }

  // Crea pedidos y presupuestos, que piden permisos distintos: la ruta exige
  // uno de los dos y el servicio, el que corresponde a dto.orderType.
  @Post()
  @AnyPermission('sales:create', 'sales:quotes:manage')
  @ApiOperation({ summary: 'Crear orden de venta' })
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateSaleOrderDto,
  ) {
    const canManage = user.permissions.includes('sales:manage');
    return this.saleOrdersService.create(
      tenantId,
      dto,
      user.sub,
      canManage,
      user.permissions,
    );
  }

  @Post(':id/confirm')
  @Permissions('sales:update')
  @ApiOperation({
    summary: 'Confirmar orden de venta (ajusta stock y genera factura)',
  })
  async confirm(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.confirm(tenantId, id, user.sub);
  }

  @Post(':id/cancel')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:cancel')
  @ApiOperation({ summary: 'Cancelar orden de venta' })
  async cancel(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.cancel(tenantId, id, user.sub);
  }

  @Post(':id/approve')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:credit:evaluate')
  @ApiOperation({ summary: 'Aprobar crédito de un pedido' })
  approveCredit(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.saleOrdersService.approveCredit(tenantId, id, user.sub);
  }

  @Get(':id/credit-evaluation')
  @Permissions('sales:credit:evaluate')
  @ApiOperation({
    summary:
      'Historial crediticio, capacidad de pago y estado de buró del cliente para este pedido',
  })
  getCreditEvaluation(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
  ) {
    return this.saleOrdersService.getCreditEvaluation(tenantId, id);
  }

  @Post(':id/credit-evaluation/viewed')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:credit:evaluate')
  @ApiOperation({
    summary: 'Marcar la solicitud de crédito como revisada por un analista',
  })
  markCreditViewed(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.saleOrdersService.markCreditViewed(tenantId, id, user.sub);
  }

  @Post(':id/request-adjustment')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:credit:evaluate')
  @ApiOperation({
    summary:
      'Enviar pedido de crédito al vendedor pidiendo ajustes en vez de rechazarlo',
  })
  requestAdjustment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RequestAdjustmentDto,
  ) {
    return this.saleOrdersService.requestAdjustment(
      tenantId,
      id,
      dto,
      user.sub,
    );
  }

  @Post(':id/guarantors')
  @HttpCode(HttpStatus.CREATED)
  @Permissions('sales:update')
  @ApiOperation({
    summary: 'Agregar un garante a un pedido que necesita ajustes',
  })
  async addGuarantor(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CreateGuarantorDto,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.addGuarantor(tenantId, id, dto, user.sub);
  }

  @Patch(':id/adjust')
  @Permissions('sales:update')
  @ApiOperation({
    summary:
      'Cambiar ítems y/o plan de cuotas de un pedido que necesita ajustes',
  })
  async adjust(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AdjustOrderDto,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.adjustOrder(tenantId, id, dto, user.sub);
  }

  @Post(':id/resubmit')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:update')
  @ApiOperation({
    summary:
      'Reenviar a evaluación un pedido que necesitaba ajustes, una vez resueltos',
  })
  async resubmit(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.resubmitForApproval(tenantId, id, user.sub);
  }

  @Post(':id/reject')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:credit:evaluate')
  @ApiOperation({ summary: 'Rechazar crédito de un pedido' })
  rejectCredit(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RejectCreditDto,
  ) {
    return this.saleOrdersService.rejectCredit(
      tenantId,
      id,
      dto.reason,
      user.sub,
    );
  }

  @Post(':id/quote-pdf/retry')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:quotes:manage')
  @ApiOperation({ summary: 'Regenerar el PDF faltante de un presupuesto' })
  async retryQuotePdf(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.retryQuotePdf(tenantId, id, user.sub);
  }

  @Post(':id/convert')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:quotes:manage')
  @ApiOperation({ summary: 'Convertir presupuesto (QUOTE) en pedido real' })
  async convertQuote(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: ConvertQuoteDto,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.convertQuoteToOrder(
      tenantId,
      id,
      user.sub,
      dto.customerId,
    );
  }

  @Post(':id/deliver')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:update')
  @ApiOperation({
    summary: 'Marcar pedido como entregado (CONFIRMED → DELIVERED)',
  })
  async deliver(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.deliver(tenantId, id, user.sub);
  }

  @Post(':id/collect-payment')
  @HttpCode(HttpStatus.OK)
  @Permissions('sales:update')
  @ApiOperation({
    summary:
      'Registrar cobro de una venta al contado (PENDING → PAYMENT_RECEIVED)',
  })
  async collectPayment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CollectPaymentDto,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.collectPayment(tenantId, id, dto, user.sub);
  }

  @Post(':id/down-payment')
  @HttpCode(HttpStatus.CREATED)
  @Permissions('sales:update')
  @ApiOperation({
    summary: 'Registrar entrega inicial (pie) de una venta a crédito aprobada',
  })
  async registerDownPayment(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RegisterDownPaymentDto,
    @ActScope(SALE_ORDERS_SCOPE, 'all') scope: RowScope,
  ) {
    await this.saleOrdersService.findOneInScope(tenantId, id, scope);
    return this.saleOrdersService.registerDownPayment(
      tenantId,
      id,
      dto,
      user.sub,
    );
  }
}
