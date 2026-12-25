import {
  countCash,
  InvalidCashCount,
  type CashCountLine,
} from '../../../common/money/cash-denominations';
import { money } from '../../../common/money/money';
import {
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { RowScope } from '../../../common/access/row-scope';
import {
  CASH_SESSIONS,
  type CashSessions,
} from '../../../common/contracts/cash-sessions.contract';
import { EventBus } from '../../../common/events/event-bus';
import { PrismaService } from '../../../prisma/prisma.service';
import { PosSessionStatus, type Prisma } from '@prisma/client';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import {
  BILLING_GATEWAY,
  type BillingGateway,
} from '../../../common/contracts/billing-gateway.contract';
import { ClosePosSessionDto } from '../dto/close-pos-session.dto';
import { OpenPosSessionDto } from '../dto/open-pos-session.dto';
import { PosSessionsRepository } from '../repositories/pos-sessions.repository';
import { PosSourcesRepository } from '../repositories/pos-sources.repository';
import { PosTerminalsService } from './pos-terminals.service';

/** El POS cobra en guaraníes: con arqueo, el monto es la suma de billetes y monedas. */
function counted(count: CashCountLine[] | undefined, amount: number): number {
  if (!count) return amount;
  try {
    return countCash('PYG', count).total.toNumber();
  } catch (error) {
    if (error instanceof InvalidCashCount) {
      throw new UnprocessableEntityException(error.message);
    }
    throw error;
  }
}

/** El cajero al que se limita la consulta; nadie si ve todo. */
const cashierOf = (scope: RowScope) =>
  scope.kind === 'own' ? scope.userId : undefined;

@Injectable()
export class PosSessionsService {
  constructor(
    private readonly posSessionsRepository: PosSessionsRepository,
    private readonly posTerminalsService: PosTerminalsService,
    private readonly eventEmitter: EventBus,
    @Inject(BILLING_GATEWAY) private readonly billing: BillingGateway,
    private readonly sources: PosSourcesRepository,
    private readonly prisma: PrismaService,
    @Inject(CASH_SESSIONS) private readonly cashSessions: CashSessions,
  ) {}

  async open(tenantId: string, input: OpenPosSessionDto, cashierId: string) {
    const dto = {
      ...input,
      openingCash: counted(input.count, input.openingCash),
    };
    const terminal = await this.posTerminalsService.findOne(
      tenantId,
      dto.terminalId,
    );

    const existing = await this.posSessionsRepository.findActiveByTerminal(
      tenantId,
      dto.terminalId,
    );
    if (existing) {
      throw new UnprocessableEntityException(
        'Esta caja ya tiene una sesión abierta',
      );
    }

    // Abrir el POS abre la caja de Tesorería de su terminal: una sola sesión.
    const session = await this.prisma.$transaction(async (tx) => {
      const created = await this.posSessionsRepository.create(
        tenantId,
        {
          terminalId: dto.terminalId,
          cashierId,
          openingCash: dto.openingCash,
        },
        tx,
      );
      if (!terminal.financialAccountId) return created;
      const till = await this.cashSessions.openForPos(tx, tenantId, {
        accountId: terminal.financialAccountId,
        userId: cashierId,
        count: dto.count,
        declared: dto.openingCash,
        fund: dto.fund,
      });
      return till
        ? this.posSessionsRepository.linkCashSession(
            tenantId,
            created.id,
            till.id,
            tx,
          )
        : created;
    });

    this.eventEmitter.emit('pos.session.opened', {
      tenantId,
      sessionId: session.id,
      terminalId: dto.terminalId,
      cashierId,
      openingCash: dto.openingCash,
    });
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: cashierId,
      module: 'pos',
      action: 'pos.session.opened',
      resourceId: session.id,
    } satisfies AuditLogEvent);

    return session;
  }

  // La caja necesita saber con qué serie factura: si pide el número del
  // talonario y si la serie está vigente.
  async getActive(tenantId: string, cashierId: string) {
    const session = await this.posSessionsRepository.findActiveByCashier(
      tenantId,
      cashierId,
    );
    if (!session) return null;
    const seriesId = session.terminal.invoiceSeriesId;
    const invoiceSeries = seriesId
      ? await this.billing.findSeries(tenantId, seriesId)
      : null;
    return { ...session, invoiceSeries };
  }

  async findOne(tenantId: string, id: string) {
    const session = await this.posSessionsRepository.findById(tenantId, id);
    if (!session) throw new NotFoundException('Sesión de caja no encontrada');
    return session;
  }

  findAll(
    tenantId: string,
    scope: RowScope,
    filters: { terminalId?: string; status?: PosSessionStatus } = {},
  ) {
    return this.posSessionsRepository.findAll(tenantId, {
      ...filters,
      cashierId: cashierOf(scope),
    });
  }

  async close(
    tenantId: string,
    id: string,
    input: ClosePosSessionDto,
    userId: string,
  ) {
    const dto = {
      ...input,
      closingCash: counted(input.count, input.closingCash),
    };
    const session = await this.findOne(tenantId, id);
    if (session.status !== 'OPEN') {
      throw new UnprocessableEntityException('Esta sesión ya está cerrada');
    }

    const { closed, expectedCash, difference, status } =
      await this.prisma.$transaction(async (tx) => {
        const till = session.cashSessionId
          ? await this.cashSessions.closeForPos(tx, tenantId, {
              sessionId: session.cashSessionId,
              userId,
              count: dto.count,
              declared: dto.closingCash,
              note: dto.notes,
              keep: dto.keep,
              depositAccountId: dto.depositAccountId,
            })
          : null;
        const counted =
          till ?? (await this.countPosCash(tenantId, session, dto));
        const gap = money(counted.difference);
        const result = {
          expectedCash: money(counted.expected).toNumber(),
          difference: gap.toNumber(),
          status: gap.isZero() ? ('CLOSED' as const) : ('DISCREPANCY' as const),
        };
        const updated = await this.posSessionsRepository.close(
          tenantId,
          id,
          { closingCash: dto.closingCash, notes: dto.notes, ...result },
          tx,
        );
        return { closed: updated, ...result };
      });

    this.eventEmitter.emit('pos.session.closed', {
      tenantId,
      sessionId: id,
      expectedCash,
      closingCash: dto.closingCash,
      difference,
      status,
    });
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'pos',
      action: 'pos.session.closed',
      resourceId: id,
      after: { expectedCash, closingCash: dto.closingCash, difference, status },
    } satisfies AuditLogEvent);

    return closed;
  }

  /** Lo que el cajero ve en el arqueo de cierre: de dónde sale lo esperado. */
  async closingPreview(tenantId: string, id: string) {
    const session = await this.findOne(tenantId, id);
    if (session.status !== 'OPEN') {
      throw new UnprocessableEntityException('Esta sesión ya está cerrada');
    }
    const till = session.cashSessionId
      ? await this.cashSessions.previewForPos(tenantId, session.cashSessionId)
      : null;
    if (till) {
      return {
        openingCash: money(till.opening).toNumber(),
        cashIn: money(till.cashIn).toNumber(),
        cashOut: money(till.cashOut).toNumber(),
        expectedCash: money(till.expected).toNumber(),
        outflows: till.outflows.map((o) => ({
          ...o,
          amount: money(o.amount).toNumber(),
        })),
      };
    }
    const opening = money(session.openingCash);
    const cashSum = await this.sources.sumCashPayments(tenantId, session.id);
    const cashIn = money(cashSum._sum.amount);
    return {
      openingCash: opening.toNumber(),
      cashIn: cashIn.toNumber(),
      cashOut: 0,
      expectedCash: opening.plus(cashIn).toNumber(),
      outflows: [],
    };
  }

  /** Sin caja de Tesorería, lo esperado es la apertura más lo cobrado en efectivo. */
  private async countPosCash(
    tenantId: string,
    session: { id: string; openingCash: Prisma.Decimal | number },
    dto: ClosePosSessionDto,
  ) {
    const cashSum = await this.sources.sumCashPayments(tenantId, session.id);
    const expected = money(session.openingCash).plus(
      money(cashSum._sum.amount),
    );
    return { expected, difference: money(dto.closingCash).minus(expected) };
  }
}
