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
import { Permissions } from '../../../common/decorators/permissions.decorator';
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
  @Permissions('hr:read')
  @ApiOperation({ summary: 'List all employees' })
  list(@CurrentTenant() tenantId: string) {
    return this.employeesService.list(tenantId);
  }

  @Get(':id')
  @Permissions('hr:read')
  @ApiOperation({ summary: 'Get employee by id' })
  getById(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.employeesService.getById(tenantId, id);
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
  ) {
    return this.employeesService.create(tenantId, user.sub, dto);
  }

  @Patch(':id')
  @Permissions('hr:employees:update')
  @ApiOperation({ summary: 'Update employee data' })
  update(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateEmployeeDto,
  ) {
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
  terminate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: TerminateEmployeeDto,
  ) {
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
  cancelTermination(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.employeesService.cancelTermination(tenantId, user.sub, id);
  }

  @Post(':id/rehire')
  @HttpCode(200)
  @Permissions('hr:employees:create')
  @ApiOperation({
    summary: 'Reingresar a quien fue dado de baja, en el mismo legajo',
  })
  @ApiResponse({ status: 422, description: 'El empleado sigue activo' })
  rehire(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RehireEmployeeDto,
  ) {
    return this.employeesService.rehire(tenantId, user.sub, id, dto);
  }

  @Post(':id/access-request')
  @Permissions('hr:employees:update')
  @ApiOperation({ summary: 'Pedir acceso al sistema para el empleado' })
  requestAccess(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: RequestAccessDto,
  ) {
    return this.employeesService.requestAccess(tenantId, user.sub, id, dto);
  }

  @Post(':id/access-request/cancel')
  @HttpCode(200)
  @Permissions('hr:employees:update')
  @ApiOperation({ summary: 'Cancelar la solicitud de acceso pendiente' })
  cancelAccessRequest(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.employeesService.cancelAccessRequest(tenantId, user.sub, id);
  }
}
