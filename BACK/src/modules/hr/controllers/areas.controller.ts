import { Body, Controller, Get, Param, Patch, Post } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import { Permissions } from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import { CreateAreaDto, UpdateAreaDto } from '../dto/area.dto';
import { CreatePositionDto, UpdatePositionDto } from '../dto/position.dto';
import { AreasService } from '../services/areas.service';
import { PositionsService } from '../services/positions.service';

@ApiTags('HR')
@ApiBearerAuth()
@RequiredModule('hr')
@Controller('hr')
export class AreasController {
  constructor(
    private readonly areasService: AreasService,
    private readonly positionsService: PositionsService,
  ) {}

  @Get('areas')
  @Permissions('hr:read')
  @ApiOperation({ summary: 'List areas/departments' })
  listAreas(@CurrentTenant() tenantId: string) {
    return this.areasService.list(tenantId);
  }

  @Post('areas')
  @Permissions('hr:config:manage')
  @ApiOperation({ summary: 'Create area/department' })
  createArea(@CurrentTenant() tenantId: string, @Body() dto: CreateAreaDto) {
    return this.areasService.create(tenantId, dto);
  }

  @Patch('areas/:id')
  @Permissions('hr:config:manage')
  @ApiOperation({ summary: 'Update area/department' })
  updateArea(
    @CurrentTenant() tenantId: string,
    @Param('id') id: string,
    @Body() dto: UpdateAreaDto,
  ) {
    return this.areasService.update(tenantId, id, dto);
  }

  @Get('positions')
  @Permissions('hr:read')
  @ApiOperation({ summary: 'List positions/job titles' })
  listPositions(@CurrentTenant() tenantId: string) {
    return this.positionsService.list(tenantId);
  }

  @Post('positions')
  @Permissions('hr:config:manage')
  @ApiOperation({ summary: 'Create position/job title' })
  createPosition(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePositionDto,
  ) {
    return this.positionsService.create(tenantId, user.sub, dto);
  }

  @Patch('positions/:id')
  @Permissions('hr:config:manage')
  @ApiOperation({ summary: 'Update position/job title' })
  updatePosition(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id') id: string,
    @Body() dto: UpdatePositionDto,
  ) {
    return this.positionsService.update(tenantId, user.sub, id, dto);
  }
}
