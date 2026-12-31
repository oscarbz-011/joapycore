import {
  Body,
  Controller,
  Delete,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Put,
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
  AssignCashierDto,
  CashDepositsQueryDto,
  CashOutflowDto,
  ConfirmCashDepositDto,
  RejectCashDepositDto,
  CashSessionsQueryDto,
  CloseCashSessionDto,
  DecideCashOutflowDto,
  OpenCashSessionDto,
  UpdateCashSettingsDto,
} from '../dto/cash-sessions.dto';
import { CashDepositsService } from '../services/cash-deposits.service';
import { CashSessionsService } from '../services/cash-sessions.service';
import { CashierAssignmentsService } from '../services/cashier-assignments.service';

const actor = (user: JwtPayload) => ({
  id: user.sub,
  permissions: user.permissions,
});

@ApiTags('Treasury')
@ApiBearerAuth()
@RequiredModule('treasury')
@Controller('treasury/cash')
export class CashSessionsController {
  constructor(
    private readonly cash: CashSessionsService,
    private readonly deposits: CashDepositsService,
    private readonly cashiers: CashierAssignmentsService,
  ) {}

  @Get('cashiers')
  @Permissions('treasury:cash:assign')
  @ApiOperation({ summary: 'Los cajeros y la caja en la que opera cada uno' })
  cashierList(@CurrentTenant() tenantId: string) {
    return this.cashiers.list(tenantId);
  }

  @Get('cashiers/me')
  @AnyPermission('treasury:read', 'treasury:cash:operate')
  @ApiOperation({ summary: 'La caja que tiene asignada el usuario' })
  myRegister(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
  ) {
    return this.cashiers.mine(tenantId, user.sub);
  }

  @Put('cashiers/:userId')
  @Permissions('treasury:cash:assign')
  @ApiOperation({
    summary: 'Asignar o cambiar la caja de un cajero (con su caja cerrada)',
  })
  assignCashier(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
    @Body() dto: AssignCashierDto,
  ) {
    return this.cashiers.assign(tenantId, user.sub, userId, dto.accountId);
  }

  @Delete('cashiers/:userId')
  @Permissions('treasury:cash:assign')
  @ApiOperation({ summary: 'Quitarle la caja a un cajero' })
  unassignCashier(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('userId', ParseUUIDPipe) userId: string,
  ) {
    return this.cashiers.unassign(tenantId, user.sub, userId);
  }

  @Get('settings')
  @AnyPermission('treasury:read', 'treasury:cash:operate')
  @ApiOperation({
    summary:
      'Si cobrar en efectivo pide caja abierta y cómo se autorizan los egresos',
  })
  settings(@CurrentTenant() tenantId: string) {
    return this.cash.getSettings(tenantId);
  }

  @Patch('settings')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Cambiar la configuración de las cajas' })
  updateSettings(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: UpdateCashSettingsDto,
  ) {
    return this.cash.updateSettings(tenantId, user.sub, dto);
  }

  @Get('registers')
  @AnyPermission('treasury:read', 'treasury:cash:operate')
  @ApiOperation({ summary: 'Las cajas y quién tiene abierta cada una' })
  registers(@CurrentTenant() tenantId: string) {
    return this.cash.registers(tenantId);
  }

  @Get('registers/:id/counterparts')
  @AnyPermission('treasury:read', 'treasury:cash:operate')
  @ApiOperation({
    summary:
      'Cuentas de donde puede salir el fondo de la caja o adonde se deposita',
  })
  counterparts(
    @CurrentTenant() tenantId: string,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cash.counterparts(tenantId, id);
  }

  @Get('sessions/mine')
  @AnyPermission('treasury:read', 'treasury:cash:operate')
  @ApiOperation({ summary: 'La caja que tiene abierta el usuario, si tiene' })
  mine(@CurrentTenant() tenantId: string, @CurrentUser() user: JwtPayload) {
    return this.cash.mine(tenantId, user.sub);
  }

  @Get('sessions')
  @AnyPermission(
    'treasury:read',
    'treasury:cash:operate',
    'treasury:cash:approve',
  )
  @ApiOperation({
    summary: 'Historial de sesiones; quien solo opera ve las suyas',
  })
  list(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: CashSessionsQueryDto,
  ) {
    return this.cash.list(tenantId, actor(user), query);
  }

  @Get('sessions/:id')
  @AnyPermission(
    'treasury:read',
    'treasury:cash:operate',
    'treasury:cash:approve',
  )
  @ApiOperation({ summary: 'Una sesión con sus movimientos y egresos' })
  detail(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.cash.detail(tenantId, actor(user), id);
  }

  @Post('sessions')
  @Permissions('treasury:cash:operate')
  @ApiOperation({ summary: 'Abrir una caja declarando el efectivo contado' })
  open(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: OpenCashSessionDto,
  ) {
    return this.cash.open(tenantId, user.sub, dto);
  }

  @Post('sessions/:id/close')
  @AnyPermission('treasury:cash:operate', 'treasury:cash:approve')
  @ApiOperation({ summary: 'Cerrar la caja con el efectivo contado' })
  close(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CloseCashSessionDto,
  ) {
    return this.cash.close(tenantId, actor(user), id, dto);
  }

  @Post('sessions/:id/outflows')
  @AnyPermission('treasury:cash:operate', 'treasury:cash:approve')
  @ApiOperation({ summary: 'Registrar o pedir un retiro o gasto de la caja' })
  outflow(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CashOutflowDto,
  ) {
    return this.cash.registerOutflow(tenantId, actor(user), id, dto);
  }

  @Get('outflows/pending')
  @Permissions('treasury:cash:approve')
  @ApiOperation({ summary: 'Egresos que esperan aprobación' })
  pending(@CurrentTenant() tenantId: string) {
    return this.cash.pendingOutflows(tenantId);
  }

  @Post('outflows/:id/approve')
  @Permissions('treasury:cash:approve')
  @ApiOperation({ summary: 'Aprobar un egreso: el dinero sale de la caja' })
  approve(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideCashOutflowDto,
  ) {
    return this.cash.decideOutflow(tenantId, actor(user), id, true, dto.note);
  }

  @Post('outflows/:id/reject')
  @Permissions('treasury:cash:approve')
  @ApiOperation({ summary: 'Rechazar un egreso' })
  reject(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: DecideCashOutflowDto,
  ) {
    return this.cash.decideOutflow(tenantId, actor(user), id, false, dto.note);
  }

  @Get('deposits')
  @AnyPermission('treasury:read', 'treasury:move')
  @ApiOperation({ summary: 'Depósitos de cierre de caja, por estado' })
  depositList(
    @CurrentTenant() tenantId: string,
    @Query() query: CashDepositsQueryDto,
  ) {
    return this.deposits.list(tenantId, query.status);
  }

  @Post('deposits/:id/confirm')
  @Permissions('treasury:move')
  @ApiOperation({
    summary: 'Confirmar que llegó un depósito: entra a la cuenta de destino',
  })
  confirmDeposit(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ConfirmCashDepositDto,
  ) {
    return this.deposits.confirm(tenantId, actor(user), id, dto);
  }

  @Post('deposits/:id/reject')
  @Permissions('treasury:move')
  @ApiOperation({
    summary: 'Rechazar un depósito: el efectivo vuelve a la caja',
  })
  rejectDeposit(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: RejectCashDepositDto,
  ) {
    return this.deposits.reject(tenantId, actor(user), id, dto.note);
  }
}
