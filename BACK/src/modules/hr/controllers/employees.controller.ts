import {
  Body,
  Controller,
  Get,
  HttpCode,
  Param,
  Patch,
  Post,
} from '@nestjs/common';
import {
  ApiBearerAuth,
  ApiOperation,
  ApiParam,
  ApiResponse,
  ApiTags,
} from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  AnyPermission,
  Permissions,
} from '../../../common/decorators/permissions.decorator';
import type { RowScope } from '../../../common/access/row-scope';
import { ActScope, ReadScope } from '../../../common/access/scope.decorator';
import { HR_READ, HR_SCOPE } from '../hr.row-scopes';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import { CreateEmployeeDto } from '../dto/create-employee.dto';
import { RehireEmployeeDto, TerminateEmployeeDto } from '../dto/employment.dto';
import { RequestAccessDto } from '../dto/request-access.dto';
import { UpdateEmployeeDto } from '../dto/update-employee.dto';
import { EmployeesService } from '../services/employees.service';

@ApiTags('HR')
@ApiBearerAuth()
@RequiredModule('hr')
@Controller('hr/employees')
export class EmployeesController {
  constructor(private readonly employeesService: EmployeesService) {}

  @Get()
  @AnyPermission(...HR_READ)
  @ApiOperation({ summary: 'List all employees' })
  list(
    @CurrentTenant() tenantId: string,
    @ReadScope(HR_SCOPE) scope: RowScope,
  ) {
    return this.employeesService.list(tenantId, scope);
  }

  @Get(':id')
  @AnyPermission(...HR_READ)
  @ApiOperation({ summary: 'Get employee by id' })
  getById(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @ReadScope(HR_SCOPE) scope: RowScope,
  ) {
    return this.employeesService.getByIdInScope(tenantId, id, scope);
  }

  @Post()
  @Permissions('hr:employees:create')
  @ApiOperation({
    summary: 'Create employee (optionally requests access to the system)',
  })
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateEmployeeDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    const branchId = this.employeesService.branchFor(scope, dto.branchId);
    return this.employeesService.create(tenantId, user.sub, {
      ...dto,
      branchId,
    });
  }

  @Patch(':id')
  @Permissions('hr:employees:update')
  @ApiOperation({ summary: 'Update employee data' })
  async update(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, id, scope);
    if (dto.branchId !== undefined) {
      this.employeesService.branchFor(scope, dto.branchId);
    }
    return this.employeesService.update(tenantId, user.sub, id, dto);
  }

  @Post(':id/terminate')
  @Permissions('hr:employees:terminate')
  @ApiOperation({
    summary:
      'Dar de baja a un empleado. Con fecha futura queda programada y la cuenta se desactiva ese día',
  })
  @ApiParam({ name: 'id', description: 'Employee UUID' })
  @ApiResponse({ status: 200, description: 'Empleado dado de baja' })
  @ApiResponse({ status: 422, description: 'El empleado ya fue dado de baja' })
  async terminate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: TerminateEmployeeDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, id, scope);
    return this.employeesService.terminate(
      tenantId,
      user.sub,
      id,
      dto.terminationDate,
    );
  }

  @Post(':id/cancel-termination')
  @HttpCode(200)
  @Permissions('hr:employees:terminate')
  @ApiOperation({
    summary: 'Cancelar una baja programada que no llegó a su fecha',
  })
  @ApiParam({ name: 'id', description: 'Employee UUID' })
  async cancelTermination(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, id, scope);
    return this.employeesService.cancelTermination(tenantId, user.sub, id);
  }

  @Post(':id/rehire')
  @HttpCode(200)
  @Permissions('hr:employees:create')
  @ApiOperation({
    summary: 'Reingresar a quien fue dado de baja, en el mismo legajo',
  })
  @ApiResponse({ status: 422, description: 'El empleado sigue activo' })
  async rehire(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RehireEmployeeDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, id, scope);
    if (dto.branchId !== undefined) {
      this.employeesService.branchFor(scope, dto.branchId);
    }
    return this.employeesService.rehire(tenantId, user.sub, id, dto);
  }

  @Post(':id/access-request')
  @Permissions('hr:employees:update')
  @ApiOperation({ summary: 'Pedir acceso al sistema para el empleado' })
  async requestAccess(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RequestAccessDto,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, id, scope);
    return this.employeesService.requestAccess(tenantId, user.sub, id, dto);
  }

  @Post(':id/access-request/cancel')
  @HttpCode(200)
  @Permissions('hr:employees:update')
  @ApiOperation({ summary: 'Cancelar la solicitud de acceso pendiente' })
  async cancelAccessRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @ActScope(HR_SCOPE, 'all') scope: RowScope,
  ) {
    await this.employeesService.findInScope(tenantId, id, scope);
    return this.employeesService.cancelAccessRequest(tenantId, user.sub, id);
  }
}
