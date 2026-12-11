import {
  Body,
  Controller,
  Get,
  Param,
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
import type { RowScope } from '../../../common/access/row-scope';
import { ActScope, ReadScope } from '../../../common/access/scope.decorator';
import { HR_READ, HR_SCOPE } from '../hr.row-scopes';
import { EmployeesService } from '../services/employees.service';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import {
  CreateLeaveDto,
  FilterLeavesDto,
  LeaveBalanceQueryDto,
  RejectLeaveDto,
  UpsertLeaveBalanceDto,
} from '../dto/create-leave.dto';
import { LeavesService } from '../services/leaves.service';

@ApiTags('HR')
@ApiBearerAuth()
@RequiredModule('hr')
@Controller('hr')
export class LeavesController {
  constructor(
    private readonly leavesService: LeavesService,
    private readonly employeesService: EmployeesService,
  ) {}

  @Get('leaves')
  @AnyPermission(...HR_READ)
  @ApiOperation({ summary: 'Listar licencias y vacaciones' })
  list(
    @CurrentTenant() tenantId: string,
    @Query() filters: FilterLeavesDto,
    @ReadScope(HR_SCOPE) scope: RowScope,
  ) {
    return this.leavesService.list(tenantId, scope, filters);
  }

  @Post('leaves')
  @Permissions('hr:leaves:manage')
  @ApiOperation({ summary: 'Registrar una solicitud de licencia' })
  async request(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateLeaveDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, dto.employeeId, scope);
    return this.leavesService.request(tenantId, dto, user.sub);
  }

  @Patch('leaves/:id/approve')
  @Permissions('hr:leaves:manage')
  @ApiOperation({ summary: 'Aprobar una licencia pendiente' })
  async approve(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.leavesService.findInScope(tenantId, id, scope);
    return this.leavesService.approve(tenantId, id, user.sub);
  }

  @Patch('leaves/:id/reject')
  @Permissions('hr:leaves:manage')
  @ApiOperation({ summary: 'Rechazar una licencia pendiente' })
  async reject(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RejectLeaveDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.leavesService.findInScope(tenantId, id, scope);
    return this.leavesService.reject(tenantId, id, dto.reason, user.sub);
  }

  @Patch('leaves/:id/cancel')
  @Permissions('hr:leaves:manage')
  @ApiOperation({ summary: 'Cancelar una licencia pendiente o aprobada' })
  async cancel(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.leavesService.findInScope(tenantId, id, scope);
    return this.leavesService.cancel(tenantId, id, user.sub);
  }

  @Get('employees/:id/leave-balance')
  @AnyPermission(...HR_READ)
  @ApiOperation({ summary: 'Saldo de vacaciones del empleado para un año' })
  async getBalance(
    @CurrentTenant() tenantId: string,
    @Param('id') employeeId: string,
    @Query() query: LeaveBalanceQueryDto,
    @ReadScope(HR_SCOPE) scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, employeeId, scope);
    return this.leavesService.getBalance(tenantId, employeeId, query.year);
  }

  @Put('employees/:id/leave-balance')
  @Permissions('hr:leaves:manage')
  @ApiOperation({ summary: 'Ajustar los días de vacaciones de un año' })
  async setBalance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') employeeId: string,
    @Body() dto: UpsertLeaveBalanceDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, employeeId, scope);
    return this.leavesService.setEntitlement(
      tenantId,
      employeeId,
      dto,
      user.sub,
    );
  }
}
