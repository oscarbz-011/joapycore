import { Body, Controller, Get, Post, Query } from '@nestjs/common';
import { ApiBearerAuth, ApiOperation, ApiTags } from '@nestjs/swagger';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import {
  AnyPermission,
  Permissions,
} from '../../../common/decorators/permissions.decorator';
import type { RowScope } from '../../../common/access/row-scope';
import { ReadScope } from '../../../common/access/scope.decorator';
import { MOVEMENTS_READ, MOVEMENTS_SCOPE } from '../inventory.row-scopes';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import { ProductsService } from '../services/products.service';
import { CreateGlobalStockMovementDto } from '../dto/create-stock-movement.dto';
import { FilterStockMovementDto } from '../dto/filter-stock-movement.dto';
import { PageStockMovementsDto } from '../dto/page-stock-movements.dto';

@ApiTags('Inventory')
@ApiBearerAuth()
@RequiredModule('inventory')
@Controller('inventory/movements')
export class MovementsController {
  constructor(private readonly productsService: ProductsService) {}

  @Get()
  @AnyPermission(...MOVEMENTS_READ)
  @ApiOperation({ summary: 'Listar movimientos de stock' })
  findAll(
    @CurrentTenant() tenantId: string,
    @Query() filters: FilterStockMovementDto,
    @ReadScope(MOVEMENTS_SCOPE) scope: RowScope,
  ) {
    return this.productsService.listMovements(tenantId, filters, scope);
  }

  @Get('page')
  @AnyPermission(...MOVEMENTS_READ)
  @ApiOperation({
    summary: 'Historial de movimientos de a una página, con filtros y orden',
  })
  findPage(
    @CurrentTenant() tenantId: string,
    @Query() query: PageStockMovementsDto,
    @ReadScope(MOVEMENTS_SCOPE) scope: RowScope,
  ) {
    return this.productsService.pageMovements(tenantId, query, scope);
  }

  @Post()
  @Permissions('inventory:movements:create')
  @ApiOperation({ summary: 'Registrar movimiento de stock manual' })
  create(
    @CurrentTenant() tenantId: string,
    @Body() dto: CreateGlobalStockMovementDto,
  ) {
    return this.productsService.createGlobalMovement(tenantId, dto);
  }
}
