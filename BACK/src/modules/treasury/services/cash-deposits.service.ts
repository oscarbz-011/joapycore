import {
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { CashDepositStatus, Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import { EventBus } from '../../../common/events/event-bus';
import { money, type Money } from '../../../common/money/money';
import { startOfBusinessDay } from '../../../common/utils/business-date.util';
import { PrismaService } from '../../../prisma/prisma.service';
import { roundIn } from '../currencies';
import { CashDepositsRepository } from '../repositories/cash-deposits.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';
import { FinancialAccountsService } from './financial-accounts.service';
import type { Person } from './cash-sessions.service';
import { TreasuryLedgerService } from './treasury-ledger.service';

interface Actor {
  id: string;
}

type Deposit = NonNullable<
  Awaited<ReturnType<CashDepositsRepository['findById']>>
>;

@Injectable()
export class CashDepositsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly deposits: CashDepositsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly ledger: TreasuryLedgerService,
    private readonly accounts: FinancialAccountsService,
    private readonly eventEmitter: EventBus,
  ) {}

  /** Al cerrar: el efectivo sale de la caja y queda en camino hasta que lo confirmen. */
  async send(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      sessionId: string;
      till: { id: string; name: string; currency: string };
      toAccountId: string;
      toAccountName: string;
      amount: Money;
      userId: string;
    },
  ) {
    const deposit = await this.deposits.create(tx, tenantId, {
      sessionId: input.sessionId,
      fromAccountId: input.till.id,
      toAccountId: input.toAccountId,
      amount: input.amount,
      sentById: input.userId,
    });
    const movement = await this.post(tx, tenantId, {
      accountId: input.till.id,
      currency: input.till.currency,
      direction: 'OUT',
      amount: input.amount,
      sourceId: deposit.id,
      depositId: deposit.id,
      description: `Depósito a ${input.toAccountName}, por confirmar`,
      userId: input.userId,
    });
    await this.deposits.linkOut(tx, tenantId, deposit.id, movement.id);
    return deposit;
  }

  async list(tenantId: string, status?: CashDepositStatus) {
    const rows = await this.deposits.findAll(tenantId, status);
    const people = await this.people(
      tenantId,
      rows.flatMap((d) => [d.sentById, d.decidedById ?? '']),
    );
    return rows.map((d) => this.shape(d, people));
  }

  async confirm(
    tenantId: string,
    actor: Actor,
    id: string,
    input: { receivedAmount?: number; note?: string },
  ) {
    const note = input.note?.trim() || null;
    const deposit = await this.prisma.$transaction(async (tx) => {
      const found = await this.pending(tenantId, actor, id, tx);
      if (!found.toAccount.isActive) {
        throw new UnprocessableEntityException(
          'La cuenta de destino está inactiva: rechazá el depósito para que vuelva a la caja',
        );
      }
      const sent = money(found.amount);
      const received =
        input.receivedAmount === undefined
          ? sent
          : roundIn(found.toAccount.currency, input.receivedAmount);
      if (received.gt(sent)) {
        throw new UnprocessableEntityException(
          'No puede llegar más de lo que se envió',
        );
      }
      const difference = received.minus(sent);
      if (!difference.isZero() && !note) {
        throw new UnprocessableEntityException(
          'Llegó otro monto: explicá la diferencia',
        );
      }
      const claimed = await this.deposits.claim(tx, tenantId, id, {
        status: 'CONFIRMED',
        decidedById: actor.id,
        decisionNote: note,
        receivedAmount: received,
        difference,
      });
      if (!claimed) throw this.alreadyResolved();
      if (received.isZero()) {
        return this.deposits.linkResolution(tx, tenantId, id, {});
      }
      const movement = await this.post(tx, tenantId, {
        accountId: found.toAccountId,
        currency: found.toAccount.currency,
        direction: 'IN',
        amount: received,
        sourceId: found.id,
        depositId: found.id,
        description: `Depósito desde ${found.fromAccount.name}`,
        userId: actor.id,
      });
      return this.deposits.linkResolution(tx, tenantId, id, {
        inMovementId: movement.id,
      });
    });
    return this.decided(tenantId, actor, deposit, 'confirmed');
  }

  /** El efectivo vuelve a la caja de la que salió. */
  async reject(tenantId: string, actor: Actor, id: string, note: string) {
    const reason = note.trim();
    if (!reason) {
      throw new UnprocessableEntityException('Indicá por qué lo rechazás');
    }
    const deposit = await this.prisma.$transaction(async (tx) => {
      const found = await this.pending(tenantId, actor, id, tx);
      const claimed = await this.deposits.claim(tx, tenantId, id, {
        status: 'REJECTED',
        decidedById: actor.id,
        decisionNote: reason,
      });
      if (!claimed) throw this.alreadyResolved();
      const movement = await this.post(tx, tenantId, {
        accountId: found.fromAccountId,
        currency: found.fromAccount.currency,
        direction: 'IN',
        amount: money(found.amount),
        sourceId: randomUUID(),
        depositId: found.id,
        description: `Depósito rechazado en ${found.toAccount.name}: ${reason}`,
        userId: actor.id,
      });
      return this.deposits.linkResolution(tx, tenantId, id, {
        returnMovementId: movement.id,
      });
    });
    return this.decided(tenantId, actor, deposit, 'rejected');
  }

  private async pending(
    tenantId: string,
    actor: Actor,
    id: string,
    tx: Prisma.TransactionClient,
  ) {
    const found = await this.deposits.findById(tenantId, id, tx);
    if (!found) throw new NotFoundException('Depósito no encontrado');
    if (found.status !== 'PENDING') throw this.alreadyResolved();
    // El Owner puede confirmar o rechazar lo que él mismo envió.
    if (
      found.sentById === actor.id &&
      !(await this.sources.isOwner(tenantId, actor.id, tx))
    ) {
      throw new ForbiddenException(
        'Otra persona tiene que confirmar el depósito que enviaste',
      );
    }
    return found;
  }

  private alreadyResolved() {
    return new UnprocessableEntityException('Este depósito ya se resolvió');
  }

  private async post(
    tx: Prisma.TransactionClient,
    tenantId: string,
    input: {
      accountId: string;
      currency: string;
      direction: 'IN' | 'OUT';
      amount: Money;
      sourceId: string;
      depositId: string;
      description: string;
      userId: string;
    },
  ) {
    const date = startOfBusinessDay(new Date());
    const base = await this.sources.baseCurrency(tenantId, tx);
    const rate = await this.accounts.rateFor(
      tenantId,
      base,
      input.currency,
      date,
    );
    return this.ledger.post(tx, tenantId, {
      accountId: input.accountId,
      direction: input.direction,
      amount: input.amount,
      exchangeRate: rate,
      baseAmount: roundIn(base, input.amount.times(rate)),
      valueDate: date,
      sourceType: 'CASH_DEPOSIT',
      sourceId: input.sourceId,
      transferId: input.depositId,
      description: input.description,
      createdById: input.userId,
      // Fuera de cualquier sesión: ni sale de la que se cerró ni entra a otra abierta.
      cashSessionId: null,
    });
  }

  private async decided(
    tenantId: string,
    actor: Actor,
    deposit: Deposit,
    action: 'confirmed' | 'rejected',
  ) {
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId: actor.id,
      module: 'treasury',
      action: `treasury.cash-deposit.${action}`,
      resourceId: deposit.id,
      after: {
        amount: deposit.amount.toString(),
        receivedAmount: deposit.receivedAmount?.toString() ?? null,
      },
    } satisfies AuditLogEvent);
    const people = await this.people(tenantId, [
      deposit.sentById,
      deposit.decidedById ?? '',
    ]);
    return this.shape(deposit, people);
  }

  private shape(d: Deposit, people: Map<string, Person>) {
    return {
      id: d.id,
      sessionId: d.sessionId,
      fromAccount: { id: d.fromAccount.id, name: d.fromAccount.name },
      toAccount: { id: d.toAccount.id, name: d.toAccount.name },
      currency: d.fromAccount.currency,
      amount: d.amount.toString(),
      status: d.status,
      sentAt: d.sentAt,
      sentBy: people.get(d.sentById) ?? null,
      receivedAmount: d.receivedAmount?.toString() ?? null,
      difference: d.difference?.toString() ?? null,
      decidedAt: d.decidedAt,
      decidedBy: d.decidedById ? (people.get(d.decidedById) ?? null) : null,
      decisionNote: d.decisionNote,
    };
  }

  private async people(tenantId: string, ids: string[]) {
    const rows = await this.sources.people(
      tenantId,
      ids.filter((x) => x !== ''),
    );
    return new Map<string, Person>(rows.map((p) => [p.id, p]));
  }
}
