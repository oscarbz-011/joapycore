import {
  Body,
  Controller,
  Get,
  Param,
  ParseUUIDPipe,
  Patch,
  Post,
  Query,
  Res,
  UploadedFile,
  UseInterceptors,
} from '@nestjs/common';
import { FileInterceptor } from '@nestjs/platform-express';
import {
  ApiBearerAuth,
  ApiConsumes,
  ApiOperation,
  ApiTags,
} from '@nestjs/swagger';
import type { Response } from 'express';
import { memoryStorage } from 'multer';
import { downloadHeaders } from '../../../common/utils/download-headers.util';
import { FilesService } from '../../../files/files.service';
import { CurrentTenant } from '../../../common/decorators/current-tenant.decorator';
import { CurrentUser } from '../../../common/decorators/current-user.decorator';
import {
  AnyPermission,
  Permissions,
} from '../../../common/decorators/permissions.decorator';
import { RequiredModule } from '../../../common/decorators/required-module.decorator';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import {
  CreatePettyCashAdvanceDto,
  CreatePettyCashExpenseDto,
  CreatePettyCashFundDto,
  ExpenseCategoryDto,
  PettyCashAdvancesQueryDto,
  PettyCashCountDto,
  PettyCashExpensesQueryDto,
  PettyCashReasonDto,
  PettyCashSettingsDto,
  PettyCashSettlementsQueryDto,
  ReviewPettyCashSettlementDto,
  SettlePettyCashAdvanceDto,
  UpdateExpenseCategoryDto,
  UpdatePettyCashFundDto,
} from '../dto/petty-cash.dto';
import {
  PettyCashService,
  RECEIPT_MAX_BYTES,
} from '../services/petty-cash.service';

const actor = (user: JwtPayload) => ({
  id: user.sub,
  permissions: user.permissions,
});

const READ = [
  'treasury:read',
  'treasury:petty-cash:operate',
  'treasury:petty-cash:approve',
] as const;
const OPERATE = [
  'treasury:petty-cash:operate',
  'treasury:petty-cash:approve',
] as const;

@ApiTags('Treasury')
@ApiBearerAuth()
@RequiredModule('treasury')
@Controller('treasury/petty-cash')
export class PettyCashController {
  constructor(
    private readonly pettyCash: PettyCashService,
    private readonly files: FilesService,
  ) {}

  @Get('settings')
  @AnyPermission(...READ, 'treasury:manage')
  @ApiOperation({ summary: 'Si la empresa usa caja chica y sus reglas' })
  settings(@CurrentTenant() tenantId: string) {
    return this.pettyCash.getSettings(tenantId);
  }

  @Patch('settings')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Cambiar las reglas de la caja chica' })
  updateSettings(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: PettyCashSettingsDto,
  ) {
    return this.pettyCash.updateSettings(tenantId, user.sub, dto);
  }

  @Get('categories')
  @AnyPermission(...READ, 'treasury:manage')
  @ApiOperation({ summary: 'Categorías de gasto' })
  categories(@CurrentTenant() tenantId: string) {
    return this.pettyCash.categories(tenantId);
  }

  @Post('categories')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Agregar una categoría de gasto' })
  createCategory(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: ExpenseCategoryDto,
  ) {
    return this.pettyCash.createCategory(tenantId, user.sub, dto.name);
  }

  @Patch('categories/:id')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Renombrar o dar de baja una categoría' })
  updateCategory(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdateExpenseCategoryDto,
  ) {
    return this.pettyCash.updateCategory(tenantId, user.sub, id, dto);
  }

  @Get('people')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Usuarios activos que pueden recibir un vale' })
  people(@CurrentTenant() tenantId: string) {
    return this.pettyCash.activePeople(tenantId);
  }

  @Post('receipts')
  @AnyPermission(...OPERATE)
  @UseInterceptors(
    FileInterceptor('file', {
      storage: memoryStorage(),
      limits: { fileSize: RECEIPT_MAX_BYTES },
    }),
  )
  @ApiConsumes('multipart/form-data')
  @ApiOperation({ summary: 'Subir la foto de un comprobante de caja chica' })
  uploadReceipt(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @UploadedFile() file: Express.Multer.File | undefined,
  ) {
    return this.pettyCash.uploadReceipt(tenantId, actor(user), file);
  }

  @Get('expenses/:id/receipt')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Ver la foto del comprobante de un gasto' })
  async receipt(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Res() res: Response,
  ) {
    const record = await this.pettyCash.receipt(tenantId, actor(user), id);
    if (record.bucket !== 'local') {
      return res.redirect(302, await this.files.getSignedDownloadUrl(record));
    }
    const buffer = await this.files.getFileBuffer(record);
    const headers = downloadHeaders(record.mimeType, record.originalName);
    res.setHeader('Content-Disposition', headers.contentDisposition);
    res.setHeader('Content-Type', headers.contentType);
    res.setHeader('X-Content-Type-Options', 'nosniff');
    res.setHeader('Content-Security-Policy', "sandbox; default-src 'none'");
    res.send(buffer);
  }

  @Get('approvals')
  @Permissions('treasury:petty-cash:approve')
  @ApiOperation({ summary: 'Gastos que esperan aprobación' })
  approvals(@CurrentTenant() tenantId: string) {
    return this.pettyCash.pendingApprovals(tenantId);
  }

  @Get('advances')
  @AnyPermission('treasury:read', 'treasury:petty-cash:approve')
  @ApiOperation({ summary: 'Vales abiertos de todas las cajas chicas' })
  openAdvances(@CurrentTenant() tenantId: string) {
    return this.pettyCash.openAdvancesOverview(tenantId);
  }

  @Get('settlements')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Rendiciones' })
  settlements(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Query() query: PettyCashSettlementsQueryDto,
  ) {
    return this.pettyCash.settlements(tenantId, actor(user), {
      fundId: query.fundId,
      status: query.status,
    });
  }

  @Get('settlements/:id')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Una rendición con sus comprobantes' })
  settlement(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.settlement(tenantId, actor(user), id);
  }

  @Post('settlements/:id/review')
  @Permissions('treasury:petty-cash:approve')
  @ApiOperation({ summary: 'Aceptar o rechazar cada comprobante y reponer' })
  reviewSettlement(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: ReviewPettyCashSettlementDto,
  ) {
    return this.pettyCash.reviewSettlement(tenantId, actor(user), id, dto);
  }

  @Post('expenses/:id/approve')
  @Permissions('treasury:petty-cash:approve')
  @ApiOperation({ summary: 'Aprobar un gasto sin comprobante o sobre el tope' })
  approveExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.approveExpense(tenantId, actor(user), id);
  }

  @Post('expenses/:id/reject')
  @Permissions('treasury:petty-cash:approve')
  @ApiOperation({ summary: 'Rechazar un gasto que esperaba aprobación' })
  rejectExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PettyCashReasonDto,
  ) {
    return this.pettyCash.rejectExpense(tenantId, actor(user), id, dto.note);
  }

  @Post('expenses/:id/return')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Devolver a la caja chica un gasto rechazado' })
  returnExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.returnExpense(tenantId, actor(user), id);
  }

  @Get('advances/:id')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Un vale con sus comprobantes' })
  advance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.advance(tenantId, actor(user), id);
  }

  @Post('advances/:id/settle')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Rendir un vale con el vuelto' })
  settleAdvance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: SettlePettyCashAdvanceDto,
  ) {
    return this.pettyCash.settleAdvance(tenantId, actor(user), id, dto);
  }

  @Get()
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Cajas chicas, con dónde está su fondo' })
  funds(@CurrentTenant() tenantId: string, @CurrentUser() user: JwtPayload) {
    return this.pettyCash.funds(tenantId, actor(user));
  }

  @Post()
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Crear una caja chica con su fondo fijo' })
  createFund(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Body() dto: CreatePettyCashFundDto,
  ) {
    return this.pettyCash.createFund(tenantId, user.sub, dto);
  }

  @Get(':id')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Una caja chica' })
  fund(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.fund(tenantId, actor(user), id);
  }

  @Patch(':id')
  @Permissions('treasury:manage')
  @ApiOperation({ summary: 'Cambiar el responsable o el tope por gasto' })
  updateFund(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: UpdatePettyCashFundDto,
  ) {
    return this.pettyCash.updateFund(tenantId, user.sub, id, dto);
  }

  @Get(':id/expenses')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Gastos de una caja chica' })
  expenses(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PettyCashExpensesQueryDto,
  ) {
    return this.pettyCash.expenses(tenantId, actor(user), id, query.status);
  }

  @Post(':id/expenses')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Cargar un gasto con su comprobante' })
  createExpense(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePettyCashExpenseDto,
  ) {
    return this.pettyCash.createExpense(tenantId, actor(user), id, dto);
  }

  @Get(':id/advances')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Vales de una caja chica' })
  advances(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Query() query: PettyCashAdvancesQueryDto,
  ) {
    return this.pettyCash.advances(tenantId, actor(user), id, query.status);
  }

  @Post(':id/advances')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Entregar un vale a rendir' })
  createAdvance(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: CreatePettyCashAdvanceDto,
  ) {
    return this.pettyCash.createAdvance(tenantId, actor(user), id, dto);
  }

  @Post(':id/settlements')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Presentar la rendición de los gastos sin rendir' })
  submitSettlement(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.submitSettlement(tenantId, actor(user), id);
  }

  @Get(':id/sources')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Cuentas desde donde se repone el fondo' })
  sources(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.replenishSources(tenantId, actor(user), id);
  }

  @Get(':id/counts')
  @AnyPermission(...READ)
  @ApiOperation({ summary: 'Arqueos de una caja chica' })
  counts(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
  ) {
    return this.pettyCash.counts(tenantId, actor(user), id);
  }

  @Post(':id/counts')
  @AnyPermission(...OPERATE)
  @ApiOperation({ summary: 'Arquear la caja chica' })
  count(
    @CurrentTenant() tenantId: string,
    @CurrentUser() user: JwtPayload,
    @Param('id', ParseUUIDPipe) id: string,
    @Body() dto: PettyCashCountDto,
  ) {
    return this.pettyCash.count(tenantId, actor(user), id, dto);
  }
}
