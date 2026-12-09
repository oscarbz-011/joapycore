import { Body, Controller, Get, Param, Patch, Post, Put } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../common/decorators/current-user.decorator';
import {
  Authenticated,
  Permissions,
} from '../../common/decorators/permissions.decorator';
import type { JwtPayload } from '../../common/types/jwt-payload.interface';
import { AssignBranchesDto } from '../dto/assign-branches.dto';
import { AssignPermissionsDto } from '../dto/assign-permissions.dto';
import { AssignUserRolesDto } from '../dto/assign-user-roles.dto';
import { ChangeEmailDto } from '../dto/change-email.dto';
import { ChangePasswordDto } from '../dto/change-password.dto';
import { CorrectEmailDto } from '../dto/correct-email.dto';
import { CreateUserDto } from '../dto/create-user.dto';
import { UpdateUserDto } from '../dto/update-user.dto';
import { UsersService } from '../services/users.service';

@ApiTags('Users')
@ApiBearerAuth()
@Controller('users')
export class UsersController {
  constructor(private readonly usersService: UsersService) {}

  // ── Self-service (all authenticated users) ─────────────────────────────────

  @Get('me')
  @Authenticated()
  @ApiOperation({ summary: 'Get own profile' })
  getMe(@CurrentUser() user: JwtPayload, @CurrentTenant() tenantId: string) {
    return this.usersService.getById(tenantId, user.sub);
  }

  @Patch('me')
  @Authenticated()
  @ApiOperation({ summary: 'Update own profile (firstName, lastName)' })
  updateMe(
    @CurrentUser() user: JwtPayload,
    @CurrentTenant() tenantId: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.update(tenantId, user.sub, user.sub, dto);
  }

  @Post('me/change-email')
  @Authenticated()
  @ApiOperation({ summary: 'Change own login email' })
  changeEmail(
    @CurrentUser() user: JwtPayload,
    @CurrentTenant() tenantId: string,
    @Body() dto: ChangeEmailDto,
  ) {
    return this.usersService.changeEmail(tenantId, user.sub, dto);
  }

  @Post('me/change-password')
  @Authenticated()
  @ApiOperation({ summary: 'Change own password' })
  changePassword(
    @CurrentUser() user: JwtPayload,
    @Body() dto: ChangePasswordDto,
  ) {
    return this.usersService.changePassword(user.sub, dto);
  }

  // ── Admin operations ────────────────────────────────────────────────────────

  @Get()
  @Permissions('users:read')
  @ApiOperation({ summary: 'List users in the current tenant' })
  list(@CurrentTenant() tenantId: string) {
    return this.usersService.list(tenantId);
  }

  @Get(':id')
  @Permissions('users:read')
  @ApiOperation({ summary: 'Get a user by id' })
  getById(@CurrentTenant() tenantId: string, @Param('id') id: string) {
    return this.usersService.getById(tenantId, id);
  }

  @Post()
  @Permissions('users:create')
  @ApiOperation({ summary: 'Create a teammate user in the current tenant' })
  create(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreateUserDto,
  ) {
    return this.usersService.create(tenantId, user.sub, dto);
  }

  @Patch(':id')
  @Permissions('users:update')
  @ApiOperation({ summary: 'Update a user' })
  update(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdateUserDto,
  ) {
    return this.usersService.update(tenantId, user.sub, id, dto);
  }

  @Patch(':id/deactivate')
  @Permissions('users:deactivate')
  @ApiOperation({ summary: 'Deactivate a user' })
  deactivate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.usersService.deactivate(tenantId, user.sub, id);
  }

  @Patch(':id/reactivate')
  @Permissions('users:deactivate')
  @ApiOperation({ summary: 'Reactivate a user' })
  reactivate(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.usersService.reactivate(tenantId, user.sub, id);
  }

  @Post(':id/reset-password')
  @Permissions('users:update')
  @ApiOperation({
    summary: 'Email a new temporary password to a user (admin)',
  })
  resetPassword(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
  ) {
    return this.usersService.resetPassword(tenantId, user.sub, id);
  }

  @Post(':id/correct-email')
  @Permissions('users:update')
  @ApiOperation({
    summary: 'Fix the email of an account nobody has used yet (admin)',
  })
  correctEmail(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: CorrectEmailDto,
  ) {
    return this.usersService.correctEmail(tenantId, user.sub, id, dto);
  }

  @Patch(':id/roles')
  @Permissions('users:update')
  @ApiOperation({ summary: 'Assign roles to a user' })
  assignRoles(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AssignUserRolesDto,
  ) {
    return this.usersService.assignRoles(tenantId, user.sub, id, dto);
  }

  @Put(':id/permissions')
  @Permissions('roles:manage')
  @ApiOperation({
    summary: 'Set extra permissions for a user (on top of their roles)',
  })
  setExtraPermissions(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AssignPermissionsDto,
  ) {
    return this.usersService.setExtraPermissions(
      tenantId,
      user.sub,
      id,
      dto.permissions,
    );
  }

  @Put(':id/branches')
  @Permissions('users:update')
  @ApiOperation({
    summary: 'Sucursales que el usuario ve con un alcance "mi sucursal"',
  })
  setVisibleBranches(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: AssignBranchesDto,
  ) {
    return this.usersService.setVisibleBranches(
      tenantId,
      user.sub,
      id,
      dto.branchIds,
    );
  }
}
