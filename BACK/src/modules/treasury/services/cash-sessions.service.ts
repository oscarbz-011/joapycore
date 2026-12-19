import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { CashOutflowStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import type {
  CashSessions,
  PosTillClosing,
} from '../../../common/contracts/cash-sessions.contract';
import { EventBus } from '../../../common/events/event-bus';
import {
  money,
  type Money,
  type MoneyValue,
} from '../../../common/money/money';
import { startOfBusinessDay } from '../../../common/utils/business-date.util';
import { PrismaService } from '../../../prisma/prisma.service';
import { TenantModulesCache } from '../../../tenants/services/tenant-modules.cache';
import { roundIn } from '../currencies';
import type {
  CashOutflowDto,
  CashSessionsQueryDto,
  CloseCashSessionDto,
  OpenCashSessionDto,
  UpdateCashSettingsDto,
} from '../dto/cash-sessions.dto';
import { treasuryManifest } from '../module.manifest';
import { CashSessionsRepository } from '../repositories/cash-sessions.repository';
import { TreasurySettingsRepository } from '../repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';
import { TreasuryLedgerService } from './treasury-ledger.service';

const isUniqueViolation = (error: unknown) =>
  (error as { code?: string }).code === 'P2002';

const KIND_LABELS = { WITHDRAWAL: 'Retiro', EXPENSE: 'Gasto' } as const;

interface Actor {
  id: string;
  permissions: string[];
}

const canApprove = (actor: Actor) =>
  actor.permissions.includes('treasury:cash:approve');
const seesAll = (actor: Actor) =>
  actor.permissions.includes('treasury:read') || canApprove(actor);

@Injectable()
export class CashSessionsService implements CashSessions {
  constructor(
    private readonly prisma: PrismaService,
    private readonly sessions: CashSessionsRepository,
    private readonly settings: TreasurySettingsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly ledger: TreasuryLedgerService,
    private readonly modules: TenantModulesCache,
    private readonly eventEmitter: EventBus,
  ) {}

  async getSettings(tenantId: string) {
    const settings = await this.settings.find(tenantId);
    return {
      requireCashSession: settings?.requireCashSession ?? true,
      cashOutflowMode: settings?.cashOutflowMode ?? 'PERMISSION',
    };
  }

  async updateSettings(
    tenantId: string,
    userId: string,
    dto: UpdateCashSettingsDto,
  ) {
    await this.settings.saveCash(tenantId, dto);
    const next = await this.getSettings(tenantId);
    this.audit(
      tenantId,
      userId,
      'treasury.cash-settings.updated',
      tenantId,
      next,
    );
    return next;
  }

  /** Las cajas (cuentas de efectivo activas) y quién tiene abierta cada una. */
  async registers(tenantId: string) {
    const [accounts, open] = await Promise.all([
      this.sessions.cashAccounts(tenantId),
      this.sessions.findOpen(tenantId),
    ]);
    const people = await this.people(
      tenantId,
      open.map((s) => s.openedById),
    );
    return accounts.map((account) => {
      const session = open.find((s) => s.accountId === account.id);
      return {
        ...account,
        balance: account.balance.toString(),
        session: session
          ? {
              id: session.id,
              openedAt: session.openedAt,
              openedFromPos: session.openedFromPos,
              openedBy: people.get(session.openedById) ?? null,
            }
          : null,
      };
    });
  }

  async mine(tenantId: string, userId: string) {
    const session = await this.sessions.findOpenByUser(
      this.prisma,
      tenantId,
      userId,
    );
    return session ? this.present(tenantId, session) : null;
  }

  async list(tenantId: string, actor: Actor, query: CashSessionsQueryDto) {
    const rows = await this.sessions.findAll(tenantId, {
      ...query,
      openedById: seesAll(actor) ? undefined : actor.id,
    });
    const people = await this.people(
      tenantId,
      rows.flatMap((s) => [s.openedById, s.closedById ?? '']),
    );
    return rows.map((s) => this.shape(s, people));
  }

  async detail(tenantId: string, actor: Actor, id: string) {
    const session = await this.sessions.findById(tenantId, id);
    if (!session || (!seesAll(actor) && session.openedById !== actor.id)) {
      throw new NotFoundException('Sesión de caja no encontrada');
    }
    const [summary, movements, outflows, byMethod] = await Promise.all([
      this.present(tenantId, session),
      this.sessions.movements(tenantId, id),
      this.sessions.outflowsOf(tenantId, id),
      this.sessions.collectionsByMethod(tenantId, id),
    ]);
    const people = await this.people(
      tenantId,
      outflows.flatMap((o) => [o.requestedById, o.decidedById ?? '']),
    );
    return {
      ...summary,
      movements: movements.map((m) => ({
        ...m,
        amount: m.amount.toString(),
        baseAmount: m.baseAmount.toString(),
        exchangeRate: m.exchangeRate.toString(),
      })),
      outflows: outflows.map((o) => this.shapeOutflow(o, people)),
      collections: byMethod.map((r) => ({
        paymentMethod: r.paymentMethod,
        count: r._count._all,
        total: (r._sum.amount ?? money(0)).toString(),
      })),
    };
  }

  async open(tenantId: string, userId: string, dto: OpenCashSessionDto) {
    const session = await this.prisma.$transaction((tx) =>
      this.openIn(tx, tenantId, {
        accountId: dto.accountId,
        userId,
        declared: dto.declared,
        note: dto.note,
        fromPos: false,
      }),
    );
    this.auditOpening(tenantId, userId, session);
    return this.present(tenantId, session);
  }

  async openForPos(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: { accountId: string; userId: string; declared: MoneyValue },
  ) {
    if (!(await this.modules.isActive(tenantId, treasuryManifest.key))) {
      return null;
    }
    const mine = await this.sessions.findOpenByUser(tx, tenantId, input.userId);
    if (mine?.accountId === input.accountId) return { id: mine.id };
    const session = await this.openIn(tx, tenantId, {
      ...input,
      note: null,
      fromPos: true,
    });
    this.auditOpening(tenantId, input.userId, session);
    return { id: session.id };
  }

  async close(
    tenantId: string,
    actor: Actor,
    id: string,
    dto: CloseCashSessionDto,
  ) {
    const closing = await this.prisma.$transaction((tx) =>
      this.closeIn(tx, tenantId, {
        sessionId: id,
        actor,
        declared: dto.declared,
        note: dto.note,
        fromPos: false,
      }),
    );
    this.auditClosing(tenantId, actor.id, id, closing);
    return this.detail(tenantId, actor, id);
  }

  async closeForPos(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      sessionId: string;
      userId: string;
      declared: MoneyValue;
      note?: string | null;
    },
  ): Promise<PosTillClosing | null> {
    const session = await this.sessions.findById(tenantId, input.sessionId, tx);
    if (session?.status !== 'OPEN') return null;
    const closing = await this.closeIn(tx, tenantId, {
      sessionId: input.sessionId,
      actor: { id: input.userId, permissions: [] },
      declared: input.declared,
      note: input.note,
      fromPos: true,
    });
    this.auditClosing(tenantId, input.userId, input.sessionId, closing);
    return closing;
  }

  async registerOutflow(
    tenantId: string,
    actor: Actor,
    sessionId: string,
    dto: CashOutflowDto,
  ) {
    const { cashOutflowMode } = await this.getSettings(tenantId);
    const immediate = cashOutflowMode === 'PERMISSION' || canApprove(actor);

    const outflow = await this.prisma.$transaction(async (tx) => {
      const session = await this.sessions.findById(tenantId, sessionId, tx);
      if (!session || session.status !== 'OPEN') {
        throw new UnprocessableEntityException('La caja no está abierta');
      }
      if (session.openedById !== actor.id && !canApprove(actor)) {
        throw new ForbiddenException(
          'Solo quien abrió la caja registra sus egresos',
        );
      }
      const account = await this.lockCash(tx, tenantId, session.accountId);
      const amount = roundIn(account.currency, dto.amount);
      const created = await this.sessions.createOutflow(tx, tenantId, {
        sessionId,
        accountId: session.accountId,
        kind: dto.kind,
        amount,
        reason: dto.reason.trim(),
        status: immediate ? 'APPROVED' : 'PENDING',
        requestedById: actor.id,
        decidedById: immediate ? actor.id : null,
        decidedAt: immediate ? new Date() : null,
      });
      if (!immediate) return created;
      const movementId = await this.payOutflow(tx, tenantId, {
        outflowId: created.id,
        sessionId,
        account,
        amount,
        kind: dto.kind,
        reason: dto.reason.trim(),
        userId: actor.id,
      });
      return this.sessions.linkOutflowMovement(
        tx,
        tenantId,
        created.id,
        movementId,
      );
    });

    this.audit(
      tenantId,
      actor.id,
      'treasury.cash-outflow.created',
      outflow.id,
      {
        sessionId,
        kind: dto.kind,
        amount: outflow.amount.toString(),
        status: outflow.status,
      },
    );
    const people = await this.people(tenantId, [actor.id]);
    return this.shapeOutflow(outflow, people);
  }

  async pendingOutflows(tenantId: string) {
    const rows = await this.sessions.pendingOutflows(tenantId);
    const people = await this.people(
      tenantId,
      rows.map((o) => o.requestedById),
    );
    return rows.map((o) => this.shapeOutflow(o, people));
  }

  async decideOutflow(
    tenantId: string,
    actor: Actor,
    id: string,
    approve: boolean,
    note?: string,
  ) {
    const status: CashOutflowStatus = approve ? 'APPROVED' : 'REJECTED';
    const decided = await this.prisma.$transaction(async (tx) => {
      const outflow = await this.sessions.findOutflow(tenantId, id, tx);
      if (!outflow) throw new NotFoundException('Egreso no encontrado');
      if (outflow.status !== 'PENDING') {
        throw new UnprocessableEntityException('Este egreso ya se resolvió');
      }
      if (outflow.requestedById === actor.id) {
        throw new ForbiddenException('No podés aprobar tu propio egreso');
      }
      if (!approve) {
        return this.sessions.decideOutflow(tx, tenantId, id, {
          status,
          decidedById: actor.id,
          decisionNote: note?.trim() || null,
        });
      }
      if (outflow.session.status !== 'OPEN') {
        throw new UnprocessableEntityException(
          'La caja de este egreso ya se cerró',
        );
      }
      const account = await this.lockCash(tx, tenantId, outflow.accountId);
      const movementId = await this.payOutflow(tx, tenantId, {
        outflowId: id,
        sessionId: outflow.sessionId,
        account,
        amount: money(outflow.amount),
        kind: outflow.kind,
        reason: outflow.reason,
        userId: actor.id,
      });
      return this.sessions.decideOutflow(tx, tenantId, id, {
        status,
        decidedById: actor.id,
        decisionNote: note?.trim() || null,
        movementId,
      });
    });

    this.audit(
      tenantId,
      actor.id,
      `treasury.cash-outflow.${status.toLowerCase()}`,
      id,
      {
        amount: decided.amount.toString(),
      },
    );
    const people = await this.people(tenantId, [
      decided.requestedById,
      actor.id,
    ]);
    return this.shapeOutflow(decided, people);
  }

  private async openIn(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      accountId: string;
      userId: string;
      declared: MoneyValue;
      note?: string | null;
      fromPos: boolean;
    },
  ) {
    const account = await this.lockCash(tx, tenantId, input.accountId);
    const taken = await this.sessions.findOpenByAccount(
      tx,
      tenantId,
      account.id,
    );
    if (taken) {
      const who = (await this.people(tenantId, [taken.openedById])).get(
        taken.openedById,
      );
      throw new ConflictException(
        `La caja ${account.name} ya está abierta${who ? ` por ${who.firstName} ${who.lastName}` : ''}`,
      );
    }
    const mine = await this.sessions.findOpenByUser(tx, tenantId, input.userId);
    if (mine) {
      throw new ConflictException(
        `Ya tenés abierta la caja ${mine.account.name}: cerrala antes de abrir otra`,
      );
    }

    const declared = roundIn(account.currency, input.declared);
    const gap = declared.minus(account.balance);
    const note = input.note?.trim() || null;
    if (!gap.isZero() && !note && !input.fromPos) {
      throw new UnprocessableEntityException(
        'Lo contado no coincide con el saldo de la caja: explicá la diferencia',
      );
    }

    let session: Awaited<ReturnType<CashSessionsRepository['create']>>;
    try {
      session = await this.sessions.create(tx, tenantId, {
        accountId: account.id,
        openedById: input.userId,
        openedFromPos: input.fromPos,
        openingExpected: account.balance,
        openingDeclared: declared,
        openingNote: note,
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(
          'La caja o el usuario ya tienen una sesión abierta',
        );
      }
      throw error;
    }
    if (!gap.isZero()) {
      await this.countDifference(tx, tenantId, {
        sessionId: session.id,
        accountId: account.id,
        gap,
        when: 'abrir',
        note,
        userId: input.userId,
      });
    }
    return session;
  }

  private async closeIn(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      sessionId: string;
      actor: Actor;
      declared: MoneyValue;
      note?: string | null;
      fromPos: boolean;
    },
  ): Promise<PosTillClosing> {
    const session = await this.sessions.findById(tenantId, input.sessionId, tx);
    if (!session) throw new NotFoundException('Sesión de caja no encontrada');
    if (session.status !== 'OPEN') {
      throw new UnprocessableEntityException('Esta caja ya está cerrada');
    }
    if (session.openedFromPos && !input.fromPos) {
      throw new UnprocessableEntityException(
        'Esta caja está abierta en el POS: cerrala desde ahí',
      );
    }
    if (
      !input.fromPos &&
      session.openedById !== input.actor.id &&
      !canApprove(input.actor)
    ) {
      throw new ForbiddenException('Solo quien abrió la caja puede cerrarla');
    }
    if ((await this.sessions.countPending(tx, tenantId, session.id)) > 0) {
      throw new UnprocessableEntityException(
        'Hay egresos pendientes de aprobación: resolvelos antes de cerrar',
      );
    }

    const account = await this.lockCash(tx, tenantId, session.accountId);
    const declared = roundIn(account.currency, input.declared);
    const expected = account.balance;
    const gap = declared.minus(expected);
    const note = input.note?.trim() || null;
    if (!gap.isZero() && !note && !input.fromPos) {
      throw new UnprocessableEntityException(
        'Lo contado no coincide con lo esperado: explicá la diferencia',
      );
    }
    if (!gap.isZero()) {
      await this.countDifference(tx, tenantId, {
        sessionId: session.id,
        accountId: account.id,
        gap,
        when: 'cerrar',
        note,
        userId: input.actor.id,
      });
    }
    await this.sessions.close(tx, tenantId, session.id, {
      status: gap.isZero() ? 'CLOSED' : 'DISCREPANCY',
      closedById: input.actor.id,
      closingExpected: expected,
      closingDeclared: declared,
      difference: gap,
      closingNote: note,
    });
    return { expected, difference: gap };
  }

  private auditOpening(
    tenantId: string,
    userId: string,
    session: {
      id: string;
      accountId: string;
      openingExpected: Prisma.Decimal;
      openingDeclared: Prisma.Decimal;
    },
  ) {
    this.audit(tenantId, userId, 'treasury.cash-session.opened', session.id, {
      accountId: session.accountId,
      expected: session.openingExpected.toString(),
      declared: session.openingDeclared.toString(),
    });
  }

  private auditClosing(
    tenantId: string,
    userId: string,
    sessionId: string,
    closing: PosTillClosing,
  ) {
    this.audit(tenantId, userId, 'treasury.cash-session.closed', sessionId, {
      expected: closing.expected.toString(),
      difference: closing.difference.toString(),
    });
  }

  /** La diferencia de arqueo deja el saldo igual a lo contado. */
  private countDifference(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      sessionId: string;
      accountId: string;
      gap: Money;
      when: 'abrir' | 'cerrar';
      note: string | null;
      userId: string;
    },
  ) {
    const amount = input.gap.abs();
    const kind = input.gap.isPositive() ? 'Sobrante' : 'Faltante';
    return this.ledger.post(tx, tenantId, {
      accountId: input.accountId,
      direction: input.gap.isPositive() ? 'IN' : 'OUT',
      amount,
      exchangeRate: money(1),
      baseAmount: amount,
      valueDate: startOfBusinessDay(new Date()),
      sourceType: 'CASH_COUNT',
      sourceId: randomUUID(),
      description: `${kind} al ${input.when} la caja${input.note ? `: ${input.note}` : ''}`,
      createdById: input.userId,
      cashSessionId: input.sessionId,
    });
  }

  private async payOutflow(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      outflowId: string;
      sessionId: string;
      account: { id: string; currency: string; balance: Money };
      amount: Money;
      kind: keyof typeof KIND_LABELS;
      reason: string;
      userId: string;
    },
  ) {
    if (input.amount.gt(input.account.balance)) {
      throw new UnprocessableEntityException(
        'No hay suficiente efectivo en la caja para este egreso',
      );
    }
    const base = await this.sources.baseCurrency(tenantId, tx);
    if (input.account.currency !== base) {
      throw new UnprocessableEntityException(
        `Los egresos de caja son en ${base}`,
      );
    }
    const movement = await this.ledger.post(tx, tenantId, {
      accountId: input.account.id,
      direction: 'OUT',
      amount: input.amount,
      exchangeRate: money(1),
      baseAmount: input.amount,
      valueDate: startOfBusinessDay(new Date()),
      sourceType: 'CASH_OUTFLOW',
      sourceId: input.outflowId,
      description: `${KIND_LABELS[input.kind]}: ${input.reason}`,
      createdById: input.userId,
      cashSessionId: input.sessionId,
    });
    return movement.id;
  }

  private async lockCash(
    tx: Prisma.TransactionClient,
    tenantId: string,
    accountId: string,
  ) {
    const account = await this.sessions.lockAccount(tx, tenantId, accountId);
    if (!account?.isActive) {
      throw new UnprocessableEntityException(
        'La caja no existe o está inactiva',
      );
    }
    if (account.type !== 'CASH') {
      throw new UnprocessableEntityException(
        'Solo las cuentas de efectivo se abren como caja',
      );
    }
    return { ...account, balance: money(account.balance) };
  }

  private async present(
    tenantId: string,
    session: NonNullable<
      Awaited<ReturnType<CashSessionsRepository['findById']>>
    >,
  ) {
    const [totals, people] = await Promise.all([
      this.sessions.totals(tenantId, session.id, session.accountId),
      this.people(tenantId, [session.openedById, session.closedById ?? '']),
    ]);
    return {
      ...this.shape(session, people),
      totalIn: totals.in.toString(),
      totalOut: totals.out.toString(),
      expected:
        session.status === 'OPEN'
          ? session.account.balance.toString()
          : (session.closingExpected?.toString() ?? null),
    };
  }

  private shape(
    s: NonNullable<Awaited<ReturnType<CashSessionsRepository['findById']>>>,
    people: Map<string, Person>,
  ) {
    return {
      id: s.id,
      account: { ...s.account, balance: s.account.balance.toString() },
      status: s.status,
      openedFromPos: s.openedFromPos,
      openedAt: s.openedAt,
      openedBy: people.get(s.openedById) ?? null,
      openingExpected: s.openingExpected.toString(),
      openingDeclared: s.openingDeclared.toString(),
      openingNote: s.openingNote,
      closedAt: s.closedAt,
      closedBy: s.closedById ? (people.get(s.closedById) ?? null) : null,
      closingExpected: s.closingExpected?.toString() ?? null,
      closingDeclared: s.closingDeclared?.toString() ?? null,
      difference: s.difference?.toString() ?? null,
      closingNote: s.closingNote,
    };
  }

  private shapeOutflow(
    o: {
      id: string;
      sessionId: string;
      kind: string;
      amount: Prisma.Decimal;
      reason: string;
      status: string;
      requestedById: string;
      requestedAt: Date;
      decidedById: string | null;
      decidedAt: Date | null;
      decisionNote: string | null;
      account: { id: string; name: string; currency: string };
    },
    people: Map<string, Person>,
  ) {
    return {
      id: o.id,
      sessionId: o.sessionId,
      account: o.account,
      kind: o.kind,
      amount: o.amount.toString(),
      reason: o.reason,
      status: o.status,
      requestedAt: o.requestedAt,
      requestedBy: people.get(o.requestedById) ?? null,
      decidedAt: o.decidedAt,
      decidedBy: o.decidedById ? (people.get(o.decidedById) ?? null) : null,
      decisionNote: o.decisionNote,
    };
  }

  private async people(tenantId: string, ids: string[]) {
    const rows = await this.sources.people(
      tenantId,
      ids.filter((id) => id !== ''),
    );
    return new Map<string, Person>(rows.map((p) => [p.id, p]));
  }

  private audit(
    tenantId: string,
    userId: string,
    action: string,
    resourceId: string,
    after: unknown,
  ) {
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'treasury',
      action,
      resourceId,
      after,
    } satisfies AuditLogEvent);
  }
}

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
}
