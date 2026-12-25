import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type {
  PettyCashAdvanceStatus,
  PettyCashExpenseStatus,
  PettyCashSettlementStatus,
  Prisma,
  TreasurySource,
} from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import { EventBus } from '../../../common/events/event-bus';
import {
  countCash,
  InvalidCashCount,
} from '../../../common/money/cash-denominations';
import { money, sumMoney, type Money } from '../../../common/money/money';
import { startOfBusinessDay } from '../../../common/utils/business-date.util';
import { rucProblem } from '../../../common/utils/ruc.util';
import {
  FilesService,
  type UploadableFile,
} from '../../../files/files.service';
import { PrismaService } from '../../../prisma/prisma.service';
import { roundIn } from '../currencies';
import { dateOnly } from '../dates';
import type {
  CreatePettyCashAdvanceDto,
  CreatePettyCashExpenseDto,
  CreatePettyCashFundDto,
  PettyCashCountDto,
  PettyCashSettingsDto,
  ReviewPettyCashSettlementDto,
  SettlePettyCashAdvanceDto,
  UpdateExpenseCategoryDto,
  UpdatePettyCashFundDto,
} from '../dto/petty-cash.dto';
import { CashSessionsRepository } from '../repositories/cash-sessions.repository';
import {
  COUNTED,
  PettyCashRepository,
  UNREIMBURSED,
} from '../repositories/petty-cash.repository';
import { TreasurySettingsRepository } from '../repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';
import type { Person } from './cash-sessions.service';
import { FinancialAccountsService } from './financial-accounts.service';
import { TreasuryLedgerService } from './treasury-ledger.service';

export interface PettyCashActor {
  id: string;
  permissions: string[];
}

export const DEFAULT_EXPENSE_CATEGORIES = [
  'Combustible',
  'Limpieza',
  'Viáticos',
  'Papelería',
  'Mantenimiento',
  'Envíos',
  'Otros',
];
/** Faltantes de vales y arqueos: entran a la rendición para que se decida si se reponen. */
export const SHORTAGE_CATEGORY = 'Faltantes';

const HOUR_MS = 60 * 60 * 1000;
export const RECEIPT_ENTITY = 'petty-cash-receipt';
export const RECEIPT_MAX_BYTES = 10 * 1024 * 1024;
const RECEIPT_MIME = /^(image\/(jpeg|png|webp|heic|heif)|application\/pdf)$/;

const canApprove = (actor: PettyCashActor) =>
  actor.permissions.includes('treasury:petty-cash:approve');
const seesAll = (actor: PettyCashActor) =>
  canApprove(actor) || actor.permissions.includes('treasury:read');

type Fund = NonNullable<Awaited<ReturnType<PettyCashRepository['findFund']>>>;
type Expense = NonNullable<
  Awaited<ReturnType<PettyCashRepository['findExpense']>>
>;
type LockedAccount = NonNullable<
  Awaited<ReturnType<CashSessionsRepository['lockAccount']>>
>;

@Injectable()
export class PettyCashService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly repo: PettyCashRepository,
    private readonly sessions: CashSessionsRepository,
    private readonly settingsRepo: TreasurySettingsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly ledger: TreasuryLedgerService,
    private readonly accounts: FinancialAccountsService,
    private readonly files: FilesService,
    private readonly events: EventBus,
  ) {}

  // ── Configuración ──────────────────────────────────────────────────────────

  async getSettings(tenantId: string) {
    const row = await this.settingsRepo.find(tenantId);
    return {
      enabled: row?.pettyCashEnabled ?? false,
      maxPerBranch: row?.pettyCashMaxPerBranch ?? 1,
      photoRequired: row?.pettyCashPhotoRequired ?? false,
      advanceHours: row?.pettyCashAdvanceHours ?? 48,
    };
  }

  async updateSettings(
    tenantId: string,
    userId: string,
    dto: PettyCashSettingsDto,
  ) {
    await this.settingsRepo.savePettyCash(tenantId, {
      pettyCashEnabled: dto.enabled,
      pettyCashMaxPerBranch: dto.maxPerBranch,
      pettyCashPhotoRequired: dto.photoRequired,
      pettyCashAdvanceHours: dto.advanceHours,
    });
    this.audit(tenantId, userId, 'treasury.petty-cash.settings', tenantId, {
      ...dto,
    });
    return this.getSettings(tenantId);
  }

  // ── Categorías ─────────────────────────────────────────────────────────────

  async categories(tenantId: string) {
    let rows = await this.repo.findCategories(tenantId);
    if (rows.length === 0) {
      await this.repo.createCategories(tenantId, DEFAULT_EXPENSE_CATEGORIES);
      rows = await this.repo.findCategories(tenantId);
    }
    return rows.map((c) => ({ id: c.id, name: c.name, isActive: c.isActive }));
  }

  async createCategory(tenantId: string, userId: string, rawName: string) {
    const name = rawName.trim();
    if (await this.repo.findCategoryByName(tenantId, name)) {
      throw new ConflictException('Ya hay una categoría con ese nombre');
    }
    const created = await this.repo.createCategory(tenantId, name);
    this.audit(
      tenantId,
      userId,
      'treasury.expense-category.created',
      created.id,
      {
        name,
      },
    );
    return { id: created.id, name: created.name, isActive: created.isActive };
  }

  async updateCategory(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdateExpenseCategoryDto,
  ) {
    const current = await this.repo.findCategory(tenantId, id);
    if (!current) throw new NotFoundException('Categoría no encontrada');
    const name = dto.name?.trim();
    if (name && name.toLowerCase() !== current.name.toLowerCase()) {
      const other = await this.repo.findCategoryByName(tenantId, name);
      if (other && other.id !== id) {
        throw new ConflictException('Ya hay una categoría con ese nombre');
      }
    }
    const updated = await this.repo.updateCategory(tenantId, id, {
      name,
      isActive: dto.isActive,
    });
    this.audit(tenantId, userId, 'treasury.expense-category.updated', id, {
      ...dto,
    });
    return { id: updated.id, name: updated.name, isActive: updated.isActive };
  }

  // ── Cajas chicas ───────────────────────────────────────────────────────────

  async createFund(
    tenantId: string,
    userId: string,
    dto: CreatePettyCashFundDto,
  ) {
    const settings = await this.getSettings(tenantId);
    if (!settings.enabled) {
      throw new UnprocessableEntityException(
        'Activá la caja chica en Tesorería → Configuración',
      );
    }
    const base = await this.sources.baseCurrency(tenantId);
    const name = dto.name.trim();
    const branchId = dto.branchId ?? null;
    if (branchId && !(await this.sources.findBranch(tenantId, branchId))) {
      throw new NotFoundException('Sucursal no encontrada');
    }
    await this.assertUser(tenantId, dto.custodianId, 'El responsable');
    const fixedAmount = roundIn(base, dto.fixedAmount);
    const expenseCap =
      dto.expenseCap === undefined ? null : roundIn(base, dto.expenseCap);
    if (expenseCap && expenseCap.gt(fixedAmount)) {
      throw new UnprocessableEntityException(
        'El tope por gasto no puede superar el fondo fijo',
      );
    }

    const fund = await this.prisma.$transaction(async (tx) => {
      const existing = await this.repo.countActiveFunds(tx, tenantId, branchId);
      if (existing >= settings.maxPerBranch) {
        throw new UnprocessableEntityException(
          settings.maxPerBranch === 1
            ? 'Ya hay una caja chica en esta sucursal'
            : `Ya hay ${settings.maxPerBranch} cajas chicas en esta sucursal, el máximo configurado`,
        );
      }
      if (await this.repo.accountNameTaken(tx, tenantId, branchId, name)) {
        throw new ConflictException('Ya hay una cuenta con ese nombre');
      }
      const source = await this.sessions.lockAccount(
        tx,
        tenantId,
        dto.fromAccountId,
      );
      this.assertSource(source, base, fixedAmount);
      const created = await this.repo.createFund(tx, tenantId, {
        name,
        branchId,
        currency: base,
        openingDate: startOfBusinessDay(new Date()),
        custodianId: dto.custodianId,
        fixedAmount,
        expenseCap,
      });
      await this.accounts.transferIn(tx, tenantId, userId, {
        fromAccountId: dto.fromAccountId,
        toAccountId: created.accountId,
        amount: fixedAmount.toNumber(),
        transferId: randomUUID(),
        date: startOfBusinessDay(new Date()),
        description: `Fondo fijo de ${name}`,
      });
      return created;
    });
    this.audit(tenantId, userId, 'treasury.petty-cash.created', fund.id, {
      name,
      fixedAmount: fixedAmount.toString(),
      custodianId: dto.custodianId,
    });
    return this.summary(tenantId, fund.id);
  }

  async updateFund(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdatePettyCashFundDto,
  ) {
    const fund = await this.repo.findFund(tenantId, id);
    if (!fund) throw new NotFoundException('Caja chica no encontrada');
    if (dto.custodianId) {
      await this.assertUser(tenantId, dto.custodianId, 'El responsable');
    }
    let expenseCap: Money | null | undefined;
    if (dto.expenseCap === null || dto.expenseCap === 0) expenseCap = null;
    else if (dto.expenseCap !== undefined) {
      expenseCap = roundIn(fund.account.currency, dto.expenseCap);
      if (expenseCap.gt(fund.fixedAmount)) {
        throw new UnprocessableEntityException(
          'El tope por gasto no puede superar el fondo fijo',
        );
      }
    }
    await this.repo.updateFund(tenantId, id, {
      custodianId: dto.custodianId,
      expenseCap,
    });
    this.audit(tenantId, userId, 'treasury.petty-cash.updated', id, {
      ...dto,
    });
    return this.summary(tenantId, id);
  }

  async funds(tenantId: string, actor: PettyCashActor) {
    const rows = await this.repo.findFunds(
      tenantId,
      seesAll(actor) ? undefined : actor.id,
    );
    const people = await this.people(
      tenantId,
      rows.map((f) => f.custodianId),
    );
    return Promise.all(
      rows.map(async (f) =>
        this.shapeFund(f, await this.position(tenantId, f), people),
      ),
    );
  }

  async fund(tenantId: string, actor: PettyCashActor, id: string) {
    const fund = await this.visibleFund(tenantId, actor, id);
    return this.summary(tenantId, fund.id);
  }

  private async summary(tenantId: string, id: string) {
    const fund = await this.repo.findFund(tenantId, id);
    if (!fund) throw new NotFoundException('Caja chica no encontrada');
    const people = await this.people(tenantId, [fund.custodianId]);
    return this.shapeFund(fund, await this.position(tenantId, fund), people);
  }

  /**
   * Dónde está el fondo fijo: en efectivo, en gastos que esperan reposición y
   * en vales abiertos. Si no suma el fondo, la diferencia queda a la vista.
   */
  private async position(
    tenantId: string,
    fund: Fund,
    db: Prisma.TransactionClient | PrismaService = this.prisma,
  ) {
    const totals = await this.repo.expenseTotals(tenantId, fund.id, db);
    const sum = (statuses: PettyCashExpenseStatus[]) =>
      sumMoney(
        totals
          .filter((t) => statuses.includes(t.status))
          .map((t) => money(t.total)),
      );
    const advances = await this.repo.openAdvances(tenantId, fund.id, db);
    const advancesOutstanding = sumMoney(
      advances.map((a) =>
        money(a.amount).minus(sumMoney(a.expenses.map((e) => money(e.amount)))),
      ),
    );
    const balance = money(fund.account.balance);
    const unreimbursed = sum(UNREIMBURSED);
    const accounted = balance.plus(unreimbursed).plus(advancesOutstanding);
    const count = (s: PettyCashExpenseStatus) =>
      totals.find((t) => t.status === s)?.count ?? 0;
    return {
      balance,
      recorded: sum(['RECORDED']),
      submitted: sum(['SUBMITTED']),
      refused: sum(['REFUSED']),
      pendingApproval: sum(['PENDING_APPROVAL']),
      pendingApprovalCount: count('PENDING_APPROVAL'),
      advancesOutstanding,
      openAdvances: advances.length,
      gap: accounted.minus(money(fund.fixedAmount)),
    };
  }

  // ── Gastos ─────────────────────────────────────────────────────────────────

  async expenses(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
    status?: PettyCashExpenseStatus,
  ) {
    await this.visibleFund(tenantId, actor, fundId);
    const rows = await this.repo.findExpenses(tenantId, { fundId, status });
    return this.shapeExpenses(tenantId, rows);
  }

  async createExpense(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
    dto: CreatePettyCashExpenseDto,
  ) {
    const fund = await this.operableFund(tenantId, actor, fundId);
    const settings = await this.getSettings(tenantId);
    const currency = fund.account.currency;
    const amount = roundIn(currency, dto.amount);
    const fiscal = this.fiscal(currency, amount, dto, settings.photoRequired);
    if (dto.receiptFileId) {
      const file = await this.files.getById(tenantId, dto.receiptFileId);
      if (file.entityType !== RECEIPT_ENTITY) {
        throw new UnprocessableEntityException(
          'La foto del comprobante se sube desde la caja chica',
        );
      }
    }
    const date = dateOnly(dto.date);
    if (date > startOfBusinessDay(new Date())) {
      throw new UnprocessableEntityException(
        'La fecha del gasto no puede ser futura',
      );
    }
    const category = await this.repo.findCategory(tenantId, dto.categoryId);
    if (!category?.isActive) {
      throw new UnprocessableEntityException(
        'La categoría no existe o está dada de baja',
      );
    }
    const needsApproval =
      dto.receiptType === 'NONE' ||
      (fund.expenseCap !== null && amount.gt(money(fund.expenseCap)));
    const immediate = !needsApproval || canApprove(actor);

    const expense = await this.prisma.$transaction(async (tx) => {
      const account = await this.lockFundAccount(tx, tenantId, fund);
      if (dto.advanceId) {
        await this.assertAdvanceRoom(tx, tenantId, fund, dto.advanceId, amount);
      } else if (immediate && amount.gt(account.balance)) {
        throw this.notEnoughCash();
      }
      const created = await this.repo.createExpense(tx, tenantId, {
        fundId: fund.id,
        advanceId: dto.advanceId ?? null,
        categoryId: category.id,
        date,
        amount,
        description: dto.description.trim(),
        ...fiscal,
        receiptFileId: dto.receiptFileId ?? null,
        status: immediate ? 'RECORDED' : 'PENDING_APPROVAL',
        createdById: actor.id,
        decidedById: immediate && needsApproval ? actor.id : null,
        decidedAt: immediate && needsApproval ? new Date() : null,
      });
      if (!immediate || dto.advanceId) return created;
      return this.payExpense(tx, tenantId, account, created, actor.id);
    });

    this.audit(
      tenantId,
      actor.id,
      'treasury.petty-cash.expense.created',
      expense.id,
      {
        fundId,
        amount: amount.toString(),
        status: expense.status,
      },
    );
    return (await this.shapeExpenses(tenantId, [expense]))[0];
  }

  async approveExpense(tenantId: string, actor: PettyCashActor, id: string) {
    const expense = await this.prisma.$transaction(async (tx) => {
      const found = await this.pendingExpense(tx, tenantId, actor, id);
      const fund = await this.repo.findFund(tenantId, found.fundId, tx);
      if (!fund) throw new NotFoundException('Caja chica no encontrada');
      const account = await this.lockFundAccount(tx, tenantId, fund);
      if (!found.advanceId && money(found.amount).gt(account.balance)) {
        throw this.notEnoughCash();
      }
      const claimed = await this.repo.claimExpense(
        tx,
        tenantId,
        id,
        'PENDING_APPROVAL',
        { status: 'RECORDED', decidedById: actor.id, decidedAt: new Date() },
      );
      if (!claimed) throw this.alreadyDecided();
      const approved = { ...found, status: 'RECORDED' as const };
      if (found.advanceId) return approved;
      return this.payExpense(tx, tenantId, account, approved, actor.id);
    });
    this.audit(tenantId, actor.id, 'treasury.petty-cash.expense.approved', id, {
      amount: expense.amount.toString(),
    });
    return (await this.shapeExpenses(tenantId, [expense]))[0];
  }

  async rejectExpense(
    tenantId: string,
    actor: PettyCashActor,
    id: string,
    note: string,
  ) {
    const reason = note.trim();
    await this.prisma.$transaction(async (tx) => {
      await this.pendingExpense(tx, tenantId, actor, id);
      const claimed = await this.repo.claimExpense(
        tx,
        tenantId,
        id,
        'PENDING_APPROVAL',
        {
          status: 'REJECTED',
          decidedById: actor.id,
          decidedAt: new Date(),
          decisionNote: reason,
        },
      );
      if (!claimed) throw this.alreadyDecided();
    });
    this.audit(tenantId, actor.id, 'treasury.petty-cash.expense.rejected', id, {
      note: reason,
    });
    const found = await this.repo.findExpense(tenantId, id);
    return (await this.shapeExpenses(tenantId, found ? [found] : []))[0];
  }

  /** El responsable devuelve a la caja chica lo que la rendición no aceptó. */
  async returnExpense(tenantId: string, actor: PettyCashActor, id: string) {
    const expense = await this.prisma.$transaction(async (tx) => {
      const found = await this.repo.findExpense(tenantId, id, tx);
      if (!found) throw new NotFoundException('Gasto no encontrado');
      const fund = await this.operableFund(tenantId, actor, found.fundId, tx);
      if (found.status !== 'REFUSED') {
        throw new UnprocessableEntityException(
          'Solo se devuelve un gasto rechazado en la rendición',
        );
      }
      const account = await this.lockFundAccount(tx, tenantId, fund);
      const claimed = await this.repo.claimExpense(
        tx,
        tenantId,
        id,
        'REFUSED',
        {
          status: 'RETURNED',
        },
      );
      if (!claimed) throw this.alreadyDecided();
      const movement = await this.post(tx, tenantId, account, {
        direction: 'IN',
        amount: money(found.amount),
        sourceType: 'PETTY_CASH_RETURN',
        sourceId: found.id,
        description: `Devolución de gasto rechazado: ${found.description}`,
        userId: actor.id,
      });
      return this.repo.linkExpenseMovement(tx, tenantId, id, {
        returnMovementId: movement.id,
      });
    });
    this.audit(tenantId, actor.id, 'treasury.petty-cash.expense.returned', id, {
      amount: expense.amount.toString(),
    });
    return (await this.shapeExpenses(tenantId, [expense]))[0];
  }

  /** La foto del comprobante, antes de guardar el gasto. */
  async uploadReceipt(
    tenantId: string,
    actor: PettyCashActor,
    file: UploadableFile | undefined,
  ) {
    if (!file) {
      throw new UnprocessableEntityException('Elegí la foto del comprobante');
    }
    if (!RECEIPT_MIME.test(file.mimetype)) {
      throw new UnprocessableEntityException(
        'El comprobante va como foto (JPG, PNG, WEBP o HEIC) o PDF',
      );
    }
    if (file.size > RECEIPT_MAX_BYTES) {
      throw new UnprocessableEntityException(
        'La foto del comprobante no puede pasar de 10 MB',
      );
    }
    const record = await this.files.upload(tenantId, actor.id, file, {
      module: 'treasury',
      entityType: RECEIPT_ENTITY,
    });
    return { id: record.id, originalName: record.originalName };
  }

  /** El archivo del comprobante de un gasto que la persona puede ver. */
  async receipt(tenantId: string, actor: PettyCashActor, expenseId: string) {
    const expense = await this.repo.findExpense(tenantId, expenseId);
    if (!expense) throw new NotFoundException('Gasto no encontrado');
    await this.visibleFund(tenantId, actor, expense.fundId);
    if (!expense.receiptFileId) {
      throw new NotFoundException('Este gasto no tiene foto del comprobante');
    }
    return this.files.getById(tenantId, expense.receiptFileId);
  }

  /** Cuentas desde donde se puede reponer el fondo. */
  async replenishSources(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
  ) {
    const fund = await this.visibleFund(tenantId, actor, fundId);
    const rows = await this.sessions.counterparts(
      tenantId,
      fund.accountId,
      fund.account.currency,
    );
    return rows.filter((a) => a.type !== 'PETTY_CASH');
  }

  /** A quién se le puede dar un vale o confiar una caja chica. */
  activePeople(tenantId: string) {
    return this.sources.activePeople(tenantId);
  }

  async pendingApprovals(tenantId: string) {
    const rows = await this.repo.findExpenses(tenantId, {
      status: 'PENDING_APPROVAL',
    });
    return this.shapeExpenses(tenantId, rows);
  }

  // ── Vales ──────────────────────────────────────────────────────────────────

  async advances(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
    status?: PettyCashAdvanceStatus,
  ) {
    await this.visibleFund(tenantId, actor, fundId);
    const rows = await this.repo.findAdvances(tenantId, { fundId, status });
    return this.shapeAdvances(tenantId, rows);
  }

  /** Todos los vales abiertos de la empresa, con los vencidos primero. */
  async openAdvancesOverview(tenantId: string) {
    const rows = await this.repo.findAdvances(tenantId, { status: 'OPEN' });
    return this.shapeAdvances(tenantId, rows);
  }

  async createAdvance(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
    dto: CreatePettyCashAdvanceDto,
  ) {
    const fund = await this.operableFund(tenantId, actor, fundId);
    await this.assertUser(tenantId, dto.recipientId, 'Quien recibe el vale');
    const settings = await this.getSettings(tenantId);
    const amount = roundIn(fund.account.currency, dto.amount);
    const now = new Date();

    const advance = await this.prisma.$transaction(async (tx) => {
      const account = await this.lockFundAccount(tx, tenantId, fund);
      if (amount.gt(account.balance)) throw this.notEnoughCash();
      if (
        await this.repo.findOverdueAdvance(tx, tenantId, dto.recipientId, now)
      ) {
        throw new UnprocessableEntityException(
          'Esta persona tiene un vale vencido sin rendir: que lo rinda antes de recibir otro',
        );
      }
      const created = await this.repo.createAdvance(tx, tenantId, {
        fundId: fund.id,
        recipientId: dto.recipientId,
        amount,
        purpose: dto.purpose.trim(),
        dueAt: new Date(now.getTime() + settings.advanceHours * HOUR_MS),
        createdById: actor.id,
      });
      const movement = await this.post(tx, tenantId, account, {
        direction: 'OUT',
        amount,
        sourceType: 'PETTY_CASH_ADVANCE',
        sourceId: created.id,
        description: `Vale a rendir: ${created.purpose}`,
        userId: actor.id,
      });
      return this.repo.linkAdvance(tx, tenantId, created.id, {
        movementId: movement.id,
      });
    });
    this.audit(
      tenantId,
      actor.id,
      'treasury.petty-cash.advance.created',
      advance.id,
      {
        fundId,
        recipientId: dto.recipientId,
        amount: amount.toString(),
      },
    );
    return this.advance(tenantId, actor, advance.id);
  }

  async advance(tenantId: string, actor: PettyCashActor, id: string) {
    const found = await this.repo.findAdvance(tenantId, id);
    if (!found) throw new NotFoundException('Vale no encontrado');
    await this.visibleFund(tenantId, actor, found.fundId);
    const [shaped] = await this.shapeAdvances(tenantId, [
      {
        ...found,
        fund: { id: found.fund.id, account: { name: found.fund.account.name } },
      },
    ]);
    const expenses = await this.repo.findExpenses(tenantId, { advanceId: id });
    return {
      ...shaped,
      expenses: await this.shapeExpenses(tenantId, expenses),
    };
  }

  /**
   * Se rinde con los comprobantes ya cargados y el vuelto. Si falta plata, la
   * diferencia queda como un gasto "Faltantes" que la rendición acepta o rechaza.
   */
  async settleAdvance(
    tenantId: string,
    actor: PettyCashActor,
    id: string,
    dto: SettlePettyCashAdvanceDto,
  ) {
    const note = dto.note?.trim() || null;
    await this.prisma.$transaction(async (tx) => {
      const found = await this.repo.findAdvance(tenantId, id, tx);
      if (!found) throw new NotFoundException('Vale no encontrado');
      const fund = await this.operableFund(tenantId, actor, found.fundId, tx);
      if (found.status !== 'OPEN') {
        throw new UnprocessableEntityException('Este vale ya se rindió');
      }
      if (
        await this.repo.countAdvanceExpenses(
          tx,
          tenantId,
          id,
          'PENDING_APPROVAL',
        )
      ) {
        throw new UnprocessableEntityException(
          'Hay gastos de este vale esperando aprobación',
        );
      }
      const account = await this.lockFundAccount(tx, tenantId, fund);
      const amount = money(found.amount);
      const returned = roundIn(account.currency, dto.returnedAmount);
      const spent = money(
        await this.repo.advanceExpensesTotal(tx, tenantId, id, COUNTED),
      );
      const accounted = spent.plus(returned);
      if (accounted.gt(amount)) {
        throw new UnprocessableEntityException(
          'Los comprobantes y el vuelto superan lo entregado',
        );
      }
      const difference = accounted.minus(amount);
      if (!difference.isZero()) {
        if (!note) {
          throw new UnprocessableEntityException(
            'Falta plata: explicá la diferencia',
          );
        }
        if (!canApprove(actor)) {
          throw new ForbiddenException(
            'Un vale con faltante lo cierra quien aprueba la caja chica',
          );
        }
      }
      const claimed = await this.repo.claimAdvance(tx, tenantId, id, {
        status: difference.isZero() ? 'SETTLED' : 'CLOSED_WITH_DIFFERENCE',
        returnedAmount: returned,
        difference,
        settledById: actor.id,
        settledAt: new Date(),
        settleNote: note,
      });
      if (!claimed) {
        throw new UnprocessableEntityException('Este vale ya se rindió');
      }
      if (returned.gt(0)) {
        const movement = await this.post(tx, tenantId, account, {
          direction: 'IN',
          amount: returned,
          sourceType: 'PETTY_CASH_RETURN',
          sourceId: id,
          description: `Vuelto del vale: ${found.purpose}`,
          userId: actor.id,
        });
        await this.repo.linkAdvance(tx, tenantId, id, {
          returnMovementId: movement.id,
        });
      }
      if (difference.lt(0)) {
        const category = await this.shortageCategory(tx, tenantId);
        await this.repo.createExpense(tx, tenantId, {
          fundId: fund.id,
          advanceId: id,
          categoryId: category.id,
          date: startOfBusinessDay(new Date()),
          amount: difference.abs(),
          description: `Faltante del vale: ${note}`,
          receiptType: 'NONE',
          status: 'RECORDED',
          createdById: actor.id,
          decidedById: actor.id,
          decidedAt: new Date(),
        });
      }
    });
    this.audit(tenantId, actor.id, 'treasury.petty-cash.advance.settled', id, {
      returnedAmount: dto.returnedAmount,
    });
    return this.advance(tenantId, actor, id);
  }

  // ── Rendiciones ────────────────────────────────────────────────────────────

  async submitSettlement(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
  ) {
    const fund = await this.operableFund(tenantId, actor, fundId);
    const settlement = await this.prisma.$transaction(async (tx) => {
      await this.lockFundAccount(tx, tenantId, fund);
      const open = await this.repo.findOpenSettlement(tx, tenantId, fund.id);
      if (open) {
        throw new UnprocessableEntityException(
          `La rendición ${open.number} todavía no se revisó`,
        );
      }
      const number = await this.repo.nextSettlementNumber(
        tx,
        tenantId,
        fund.id,
      );
      const created = await this.repo.createSettlement(tx, tenantId, {
        fundId: fund.id,
        number,
        submittedById: actor.id,
        total: money(0),
      });
      const { count } = await this.repo.submitExpenses(
        tx,
        tenantId,
        fund.id,
        created.id,
      );
      if (count === 0) {
        throw new UnprocessableEntityException('No hay gastos sin rendir');
      }
      const included = await this.repo.findExpenses(
        tenantId,
        { settlementId: created.id },
        tx,
      );
      return this.repo.updateSettlementTotal(
        tx,
        tenantId,
        created.id,
        sumMoney(included.map((e) => money(e.amount))),
      );
    });
    this.audit(
      tenantId,
      actor.id,
      'treasury.petty-cash.settlement.submitted',
      settlement.id,
      {
        fundId,
        total: settlement.total.toString(),
      },
    );
    return this.settlement(tenantId, actor, settlement.id);
  }

  async settlements(
    tenantId: string,
    actor: PettyCashActor,
    query: { fundId?: string; status?: PettyCashSettlementStatus },
  ) {
    if (query.fundId) await this.visibleFund(tenantId, actor, query.fundId);
    else if (!seesAll(actor)) {
      throw new ForbiddenException('Elegí una caja chica');
    }
    const rows = await this.repo.findSettlements(tenantId, query);
    const people = await this.people(
      tenantId,
      rows.flatMap((r) => [r.submittedById, r.reviewedById ?? '']),
    );
    return rows.map((r) => ({
      id: r.id,
      fund: { id: r.fund.id, name: r.fund.account.name },
      number: r.number,
      status: r.status,
      total: r.total.toString(),
      acceptedTotal: r.acceptedTotal?.toString() ?? null,
      refusedTotal: r.refusedTotal?.toString() ?? null,
      submittedAt: r.submittedAt,
      submittedBy: people.get(r.submittedById) ?? null,
      reviewedAt: r.reviewedAt,
      reviewedBy: r.reviewedById ? (people.get(r.reviewedById) ?? null) : null,
    }));
  }

  async settlement(tenantId: string, actor: PettyCashActor, id: string) {
    const found = await this.repo.findSettlement(tenantId, id);
    if (!found) throw new NotFoundException('Rendición no encontrada');
    await this.visibleFund(tenantId, actor, found.fundId);
    const people = await this.people(tenantId, [
      found.submittedById,
      found.reviewedById ?? '',
    ]);
    return {
      id: found.id,
      fund: { id: found.fund.id, name: found.fund.account.name },
      number: found.number,
      status: found.status,
      total: found.total.toString(),
      acceptedTotal: found.acceptedTotal?.toString() ?? null,
      refusedTotal: found.refusedTotal?.toString() ?? null,
      submittedAt: found.submittedAt,
      submittedBy: people.get(found.submittedById) ?? null,
      reviewedAt: found.reviewedAt,
      reviewedBy: found.reviewedById
        ? (people.get(found.reviewedById) ?? null)
        : null,
      reviewNote: found.reviewNote,
      replenishAccountId: found.replenishAccountId,
      expenses: await this.shapeExpenses(tenantId, found.expenses),
    };
  }

  /**
   * Se decide cada comprobante; lo aceptado se repone desde la cuenta elegida
   * y el fondo vuelve a su monto fijo.
   */
  async reviewSettlement(
    tenantId: string,
    actor: PettyCashActor,
    id: string,
    dto: ReviewPettyCashSettlementDto,
  ) {
    const reviewed = await this.prisma.$transaction(async (tx) => {
      const found = await this.repo.findSettlement(tenantId, id, tx);
      if (!found) throw new NotFoundException('Rendición no encontrada');
      if (found.status !== 'SUBMITTED') throw this.alreadyReviewed();
      if (found.submittedById === actor.id) {
        throw new ForbiddenException(
          'Otra persona tiene que revisar la rendición que presentaste',
        );
      }
      const decisions = new Map(dto.decisions.map((d) => [d.expenseId, d]));
      const missing = found.expenses.filter((e) => !decisions.has(e.id));
      if (missing.length > 0 || decisions.size !== found.expenses.length) {
        throw new UnprocessableEntityException(
          'Decidí cada comprobante de la rendición, y solo esos',
        );
      }
      for (const d of dto.decisions) {
        if (!d.accept && !d.note?.trim()) {
          throw new UnprocessableEntityException(
            'Indicá por qué rechazás cada comprobante',
          );
        }
      }
      const account = await this.lockFundAccount(tx, tenantId, found.fund);
      const accepted = found.expenses.filter(
        (e) => decisions.get(e.id)?.accept,
      );
      const acceptedTotal = sumMoney(accepted.map((e) => money(e.amount)));
      const refusedTotal = money(found.total).minus(acceptedTotal);
      if (acceptedTotal.gt(0) && !dto.fromAccountId) {
        throw new UnprocessableEntityException(
          'Elegí de qué cuenta sale la reposición',
        );
      }
      const claimed = await this.repo.claimSettlement(tx, tenantId, id, {
        status: 'REVIEWED',
        acceptedTotal,
        refusedTotal,
        reviewedById: actor.id,
        reviewedAt: new Date(),
        reviewNote: dto.note?.trim() || null,
        replenishAccountId: acceptedTotal.gt(0) ? dto.fromAccountId : null,
      });
      if (!claimed) throw this.alreadyReviewed();
      for (const e of found.expenses) {
        const d = decisions.get(e.id);
        const done = await this.repo.claimExpense(
          tx,
          tenantId,
          e.id,
          'SUBMITTED',
          {
            status: d?.accept ? 'ACCEPTED' : 'REFUSED',
            reviewNote: d?.note?.trim() || null,
          },
        );
        if (!done) throw this.alreadyReviewed();
      }
      if (acceptedTotal.gt(0) && dto.fromAccountId) {
        const base = await this.sources.baseCurrency(tenantId, tx);
        const source = await this.sessions.lockAccount(
          tx,
          tenantId,
          dto.fromAccountId,
        );
        this.assertSource(source, base, acceptedTotal, account.id);
        const transferId = randomUUID();
        await this.accounts.transferIn(tx, tenantId, actor.id, {
          fromAccountId: dto.fromAccountId,
          toAccountId: account.id,
          amount: acceptedTotal.toNumber(),
          transferId,
          date: startOfBusinessDay(new Date()),
          description: `Reposición de ${account.name}, rendición ${found.number}`,
        });
        await tx.pettyCashSettlement.update({
          where: { id, tenantId },
          data: { replenishTransferId: transferId },
        });
      }
      return { acceptedTotal, refusedTotal };
    });
    this.audit(
      tenantId,
      actor.id,
      'treasury.petty-cash.settlement.reviewed',
      id,
      {
        acceptedTotal: reviewed.acceptedTotal.toString(),
        refusedTotal: reviewed.refusedTotal.toString(),
      },
    );
    return this.settlement(tenantId, actor, id);
  }

  // ── Arqueos ────────────────────────────────────────────────────────────────

  async counts(tenantId: string, actor: PettyCashActor, fundId: string) {
    await this.visibleFund(tenantId, actor, fundId);
    const rows = await this.repo.findCounts(tenantId, fundId);
    const people = await this.people(
      tenantId,
      rows.map((r) => r.countedById),
    );
    return rows.map((r) => ({
      id: r.id,
      count: r.count,
      counted: r.counted.toString(),
      expected: r.expected.toString(),
      difference: r.difference.toString(),
      pendingTotal: r.pendingTotal.toString(),
      advancesTotal: r.advancesTotal.toString(),
      note: r.note,
      countedAt: r.createdAt,
      countedBy: people.get(r.countedById) ?? null,
    }));
  }

  /**
   * Lo contado contra el saldo. Un sobrante entra a la caja chica; un faltante
   * sale y queda como gasto "Faltantes" para la próxima rendición.
   */
  async count(
    tenantId: string,
    actor: PettyCashActor,
    fundId: string,
    dto: PettyCashCountDto,
  ) {
    const fund = await this.operableFund(tenantId, actor, fundId);
    const note = dto.note?.trim() || null;
    const created = await this.prisma.$transaction(async (tx) => {
      const account = await this.lockFundAccount(tx, tenantId, fund);
      let counted: Money;
      let lines: unknown;
      try {
        const result = countCash(account.currency, dto.count);
        counted = result.total;
        lines = result.lines;
      } catch (error) {
        if (error instanceof InvalidCashCount) {
          throw new UnprocessableEntityException(error.message);
        }
        throw error;
      }
      const expected = account.balance;
      const difference = counted.minus(expected);
      if (!difference.isZero() && !note) {
        throw new UnprocessableEntityException(
          'Lo contado no coincide con el saldo: explicá la diferencia',
        );
      }
      const position = await this.position(tenantId, fund, tx);
      const row = await this.repo.createCount(tx, tenantId, {
        fundId: fund.id,
        count: lines as Prisma.InputJsonValue,
        counted,
        expected,
        difference,
        pendingTotal: position.recorded
          .plus(position.submitted)
          .plus(position.refused),
        advancesTotal: position.advancesOutstanding,
        note,
        countedById: actor.id,
      });
      if (difference.isZero()) return row;
      const movement = await this.post(tx, tenantId, account, {
        direction: difference.gt(0) ? 'IN' : 'OUT',
        amount: difference.abs(),
        sourceType: 'PETTY_CASH_COUNT',
        sourceId: row.id,
        description: `${difference.gt(0) ? 'Sobrante' : 'Faltante'} de arqueo: ${note}`,
        userId: actor.id,
      });
      await tx.pettyCashCount.update({
        where: { id: row.id, tenantId },
        data: { movementId: movement.id },
      });
      if (difference.lt(0)) {
        const category = await this.shortageCategory(tx, tenantId);
        await this.repo.createExpense(tx, tenantId, {
          fundId: fund.id,
          categoryId: category.id,
          date: startOfBusinessDay(new Date()),
          amount: difference.abs(),
          description: `Faltante de arqueo: ${note}`,
          receiptType: 'NONE',
          status: 'RECORDED',
          createdById: actor.id,
          decidedById: actor.id,
          decidedAt: new Date(),
          movementId: movement.id,
        });
      }
      return row;
    });
    this.audit(tenantId, actor.id, 'treasury.petty-cash.counted', created.id, {
      fundId,
      difference: created.difference.toString(),
    });
    return (await this.counts(tenantId, actor, fundId)).find(
      (c) => c.id === created.id,
    );
  }

  // ── Ayudas ─────────────────────────────────────────────────────────────────

  /** Factura: RUC, número, timbrado y el IVA desglosado. Sin comprobante: nada. */
  private fiscal(
    currency: string,
    amount: Money,
    dto: CreatePettyCashExpenseDto,
    photoRequired: boolean,
  ) {
    const supplierName = dto.supplierName?.trim() || null;
    const supplierRuc = dto.supplierRuc?.trim() || null;
    const receiptNumber = dto.receiptNumber?.trim() || null;
    const timbrado = dto.timbrado?.trim() || null;
    const taxed10 = roundIn(currency, dto.taxed10 ?? 0);
    const taxed5 = roundIn(currency, dto.taxed5 ?? 0);
    const exempt = roundIn(currency, dto.exempt ?? 0);
    if (supplierRuc) {
      const problem = rucProblem(supplierRuc);
      if (problem) throw new UnprocessableEntityException(problem);
    }
    if (dto.receiptType === 'INVOICE') {
      if (!supplierName || !supplierRuc || !receiptNumber || !timbrado) {
        throw new UnprocessableEntityException(
          'Una factura lleva proveedor, RUC, número y timbrado',
        );
      }
      if (!/^\d{3}-\d{3}-\d{7}$/.test(receiptNumber)) {
        throw new UnprocessableEntityException(
          'El número de factura va así: 001-001-0001234',
        );
      }
      if (!/^\d{8}$/.test(timbrado)) {
        throw new UnprocessableEntityException('El timbrado tiene 8 dígitos');
      }
      if (!taxed10.plus(taxed5).plus(exempt).equals(amount)) {
        throw new UnprocessableEntityException(
          'Gravado 10 %, gravado 5 % y exento tienen que sumar el total',
        );
      }
    }
    if (dto.receiptType !== 'NONE' && photoRequired && !dto.receiptFileId) {
      throw new UnprocessableEntityException('Adjuntá la foto del comprobante');
    }
    if (dto.receiptType === 'NONE') {
      return {
        supplierName,
        supplierRuc,
        receiptType: dto.receiptType,
        receiptNumber: null,
        timbrado: null,
        taxed10: money(0),
        taxed5: money(0),
        exempt: money(0),
      };
    }
    return {
      supplierName,
      supplierRuc,
      receiptType: dto.receiptType,
      receiptNumber,
      timbrado,
      taxed10,
      taxed5,
      exempt,
    };
  }

  private async payExpense(
    tx: Prisma.TransactionClient,
    tenantId: string,
    account: LockedAccount,
    expense: Expense,
    userId: string,
  ) {
    const movement = await this.post(tx, tenantId, account, {
      direction: 'OUT',
      amount: money(expense.amount),
      sourceType: 'PETTY_CASH_EXPENSE',
      sourceId: expense.id,
      description: `${expense.category.name}: ${expense.description}`,
      userId,
    });
    return this.repo.linkExpenseMovement(tx, tenantId, expense.id, {
      movementId: movement.id,
    });
  }

  private post(
    tx: Prisma.TransactionClient,
    tenantId: string,
    account: LockedAccount,
    input: {
      direction: 'IN' | 'OUT';
      amount: Money;
      sourceType: TreasurySource;
      sourceId: string;
      description: string;
      userId: string;
    },
  ) {
    return this.ledger.post(tx, tenantId, {
      accountId: account.id,
      direction: input.direction,
      amount: input.amount,
      exchangeRate: money(1),
      baseAmount: input.amount,
      valueDate: startOfBusinessDay(new Date()),
      sourceType: input.sourceType,
      sourceId: input.sourceId,
      description: input.description,
      createdById: input.userId,
      cashSessionId: null,
    });
  }

  private async lockFundAccount(
    tx: Prisma.TransactionClient,
    tenantId: string,
    fund: Fund,
  ) {
    const account = await this.sessions.lockAccount(
      tx,
      tenantId,
      fund.accountId,
    );
    if (!account?.isActive) {
      throw new UnprocessableEntityException('La caja chica está dada de baja');
    }
    return account;
  }

  /** La cuenta de donde sale el fondo o la reposición. */
  private assertSource(
    source: LockedAccount | null,
    base: string,
    amount: Money,
    pettyAccountId?: string,
  ): asserts source is LockedAccount {
    if (!source?.isActive) {
      throw new UnprocessableEntityException(
        'La cuenta de origen no existe o está inactiva',
      );
    }
    if (source.type === 'PETTY_CASH' || source.id === pettyAccountId) {
      throw new UnprocessableEntityException(
        'El fondo sale de una caja, un banco u otra cuenta que no sea una caja chica',
      );
    }
    if (source.currency !== base) {
      throw new UnprocessableEntityException(
        `La caja chica es en ${base}: el fondo sale de una cuenta en esa moneda`,
      );
    }
    if (source.type === 'CASH' && amount.gt(source.balance)) {
      throw new UnprocessableEntityException(
        `No hay suficiente efectivo en ${source.name}`,
      );
    }
  }

  private async assertAdvanceRoom(
    tx: Prisma.TransactionClient,
    tenantId: string,
    fund: Fund,
    advanceId: string,
    amount: Money,
  ) {
    const advance = await this.repo.findAdvance(tenantId, advanceId, tx);
    if (!advance || advance.fundId !== fund.id) {
      throw new NotFoundException('Vale no encontrado');
    }
    if (advance.status !== 'OPEN') {
      throw new UnprocessableEntityException('Este vale ya se rindió');
    }
    const used = money(
      await this.repo.advanceExpensesTotal(tx, tenantId, advanceId, [
        ...COUNTED,
        'PENDING_APPROVAL',
      ]),
    );
    if (used.plus(amount).gt(money(advance.amount))) {
      throw new UnprocessableEntityException(
        'Los comprobantes superan lo entregado en el vale',
      );
    }
  }

  private async pendingExpense(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actor: PettyCashActor,
    id: string,
  ) {
    const found = await this.repo.findExpense(tenantId, id, tx);
    if (!found) throw new NotFoundException('Gasto no encontrado');
    if (found.status !== 'PENDING_APPROVAL') throw this.alreadyDecided();
    if (found.createdById === actor.id) {
      throw new ForbiddenException('No podés aprobar tu propio gasto');
    }
    return found;
  }

  private async shortageCategory(
    tx: Prisma.TransactionClient,
    tenantId: string,
  ) {
    const found = await this.repo.findCategoryByName(
      tenantId,
      SHORTAGE_CATEGORY,
      tx,
    );
    return found ?? this.repo.createCategory(tenantId, SHORTAGE_CATEGORY, tx);
  }

  /** La ve quien tiene Tesorería o aprueba; el responsable ve solo la suya. */
  private async visibleFund(
    tenantId: string,
    actor: PettyCashActor,
    id: string,
    db?: Prisma.TransactionClient,
  ) {
    const fund = await this.repo.findFund(tenantId, id, db);
    if (!fund || (!seesAll(actor) && fund.custodianId !== actor.id)) {
      throw new NotFoundException('Caja chica no encontrada');
    }
    return fund;
  }

  /** La opera su responsable, o quien aprueba la caja chica. */
  private async operableFund(
    tenantId: string,
    actor: PettyCashActor,
    id: string,
    db?: Prisma.TransactionClient,
  ) {
    const fund = await this.visibleFund(tenantId, actor, id, db);
    if (fund.custodianId !== actor.id && !canApprove(actor)) {
      throw new ForbiddenException(
        'Solo el responsable de la caja chica la opera',
      );
    }
    if (!fund.account.isActive) {
      throw new UnprocessableEntityException('La caja chica está dada de baja');
    }
    return fund;
  }

  private async assertUser(tenantId: string, userId: string, who: string) {
    const [found] = await this.sources.people(tenantId, [userId]);
    if (!found) {
      throw new UnprocessableEntityException(
        `${who} tiene que ser un usuario de la empresa`,
      );
    }
  }

  private notEnoughCash() {
    return new UnprocessableEntityException(
      'No hay suficiente efectivo en la caja chica',
    );
  }

  private alreadyDecided() {
    return new UnprocessableEntityException('Este gasto ya se resolvió');
  }

  private alreadyReviewed() {
    return new UnprocessableEntityException('Esta rendición ya se revisó');
  }

  private shapeFund(
    fund: Fund,
    position: Awaited<ReturnType<PettyCashService['position']>>,
    people: Map<string, Person>,
  ) {
    return {
      id: fund.id,
      accountId: fund.accountId,
      name: fund.account.name,
      branch: fund.account.branch,
      currency: fund.account.currency,
      isActive: fund.account.isActive,
      custodian: people.get(fund.custodianId) ?? {
        id: fund.custodianId,
        firstName: '',
        lastName: '',
      },
      fixedAmount: fund.fixedAmount.toString(),
      expenseCap: fund.expenseCap?.toString() ?? null,
      balance: position.balance.toString(),
      unreimbursed: position.recorded
        .plus(position.submitted)
        .plus(position.refused)
        .toString(),
      recorded: position.recorded.toString(),
      submitted: position.submitted.toString(),
      refused: position.refused.toString(),
      pendingApproval: position.pendingApproval.toString(),
      pendingApprovalCount: position.pendingApprovalCount,
      advancesOutstanding: position.advancesOutstanding.toString(),
      openAdvances: position.openAdvances,
      gap: position.gap.toString(),
    };
  }

  private async shapeExpenses(tenantId: string, rows: Expense[]) {
    const people = await this.people(
      tenantId,
      rows.flatMap((e) => [
        e.createdById,
        e.decidedById ?? '',
        e.advance?.recipientId ?? '',
      ]),
    );
    return rows.map((e) => ({
      id: e.id,
      fundId: e.fundId,
      advance: e.advance
        ? {
            id: e.advance.id,
            purpose: e.advance.purpose,
            recipient: people.get(e.advance.recipientId) ?? null,
          }
        : null,
      category: e.category,
      date: e.date,
      amount: e.amount.toString(),
      description: e.description,
      supplierName: e.supplierName,
      supplierRuc: e.supplierRuc,
      receiptType: e.receiptType,
      receiptNumber: e.receiptNumber,
      timbrado: e.timbrado,
      taxed10: e.taxed10.toString(),
      taxed5: e.taxed5.toString(),
      exempt: e.exempt.toString(),
      receiptFileId: e.receiptFileId,
      status: e.status,
      createdAt: e.createdAt,
      createdBy: people.get(e.createdById) ?? null,
      decidedAt: e.decidedAt,
      decidedBy: e.decidedById ? (people.get(e.decidedById) ?? null) : null,
      decisionNote: e.decisionNote,
      settlement: e.settlement,
      reviewNote: e.reviewNote,
    }));
  }

  private async shapeAdvances(
    tenantId: string,
    rows: Array<
      Awaited<ReturnType<PettyCashRepository['findAdvances']>>[number]
    >,
  ) {
    const people = await this.people(
      tenantId,
      rows.flatMap((a) => [a.recipientId, a.createdById, a.settledById ?? '']),
    );
    const now = Date.now();
    return Promise.all(
      rows.map(async (a) => {
        const spent = money(
          await this.repo.advanceExpensesTotal(
            this.prisma,
            tenantId,
            a.id,
            COUNTED,
          ),
        );
        return {
          id: a.id,
          fund: { id: a.fund.id, name: a.fund.account.name },
          recipient: people.get(a.recipientId) ?? null,
          amount: a.amount.toString(),
          purpose: a.purpose,
          dueAt: a.dueAt,
          overdue: a.status === 'OPEN' && a.dueAt.getTime() < now,
          status: a.status,
          spent: spent.toString(),
          outstanding:
            a.status === 'OPEN' ? money(a.amount).minus(spent).toString() : '0',
          returnedAmount: a.returnedAmount?.toString() ?? null,
          difference: a.difference?.toString() ?? null,
          createdAt: a.createdAt,
          createdBy: people.get(a.createdById) ?? null,
          settledAt: a.settledAt,
          settledBy: a.settledById ? (people.get(a.settledById) ?? null) : null,
          settleNote: a.settleNote,
        };
      }),
    );
  }

  private async people(tenantId: string, ids: string[]) {
    const rows = await this.sources.people(
      tenantId,
      ids.filter((x) => x !== ''),
    );
    return new Map<string, Person>(rows.map((p) => [p.id, p]));
  }

  private audit(
    tenantId: string,
    userId: string,
    action: string,
    resourceId: string,
    after: Record<string, unknown>,
  ) {
    this.events.emit('audit.log', {
      tenantId,
      userId,
      module: 'treasury',
      action,
      resourceId,
      after,
    } satisfies AuditLogEvent);
  }
}
