import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { randomUUID } from 'crypto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import { EventBus } from '../../../common/events/event-bus';
import { money, type Money } from '../../../common/money/money';
import { PrismaService } from '../../../prisma/prisma.service';
import { roundIn } from '../currencies';
import { dateOnly, formatDateOnly } from '../dates';
import type {
  CreateFinancialAccountDto,
  MovementsQueryDto,
  UpdateFinancialAccountDto,
} from '../dto/financial-account.dto';
import type { AdjustmentDto, TransferDto } from '../dto/treasury-moves.dto';
import { ExchangeRatesRepository } from '../repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from '../repositories/financial-accounts.repository';
import { TreasuryMovementsRepository } from '../repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from '../repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';
import { TreasuryLedgerService } from './treasury-ledger.service';

/** La caja chica solo se mueve con sus gastos, vales, rendiciones y arqueos. */
export const PETTY_CASH_ONLY =
  'La caja chica se maneja desde Tesorería → Caja chica';

const isUniqueViolation = (error: unknown) =>
  (error as { code?: string }).code === 'P2002';

const NAME_TAKEN = 'Ya hay una cuenta con ese nombre en esa sucursal';

@Injectable()
export class FinancialAccountsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly accounts: FinancialAccountsRepository,
    private readonly movements: TreasuryMovementsRepository,
    private readonly rates: ExchangeRatesRepository,
    private readonly settings: TreasurySettingsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly ledger: TreasuryLedgerService,
    private readonly eventEmitter: EventBus,
  ) {}

  findAll(tenantId: string) {
    return this.accounts.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    const account = await this.accounts.findById(tenantId, id);
    if (!account) throw new NotFoundException('Cuenta no encontrada');
    return account;
  }

  async findMovements(tenantId: string, id: string, query: MovementsQueryDto) {
    await this.findOne(tenantId, id);
    return this.movements.findByAccount(tenantId, id, {
      from: query.from ? dateOnly(query.from) : undefined,
      to: query.to ? dateOnly(query.to) : undefined,
    });
  }

  async create(
    tenantId: string,
    userId: string,
    dto: CreateFinancialAccountDto,
  ) {
    if (dto.type === 'PETTY_CASH') {
      throw new UnprocessableEntityException(PETTY_CASH_ONLY);
    }
    const base = await this.sources.baseCurrency(tenantId);
    await this.assertCurrencyEnabled(tenantId, base, dto.currency);
    if (dto.branchId) await this.assertBranch(tenantId, dto.branchId);
    await this.assertNameFree(tenantId, dto.name.trim(), dto.branchId ?? null);

    const opening = roundIn(dto.currency, dto.openingBalance ?? 0);
    if (dto.type === 'CASH' && !opening.isZero()) {
      throw new UnprocessableEntityException(
        'Las cajas se crean sin saldo: el fondo se carga al abrirlas',
      );
    }
    const openingDate = dateOnly(dto.openingDate);
    const rate = opening.isZero()
      ? money(1)
      : await this.rateFor(
          tenantId,
          base,
          dto.currency,
          openingDate,
          dto.openingExchangeRate,
        );

    let account: Awaited<ReturnType<FinancialAccountsRepository['create']>>;
    try {
      account = await this.prisma.$transaction(async (tx) => {
        const created = await this.accounts.create(
          tenantId,
          {
            name: dto.name.trim(),
            type: dto.type,
            branchId: dto.branchId ?? null,
            currency: dto.currency,
            bankName: dto.bankName?.trim() || null,
            accountNumber: dto.accountNumber?.trim() || null,
            openingBalance: opening,
            openingDate,
          },
          tx,
        );
        if (!opening.isZero()) {
          const amount = opening.abs();
          await this.ledger.post(tx, tenantId, {
            accountId: created.id,
            direction: opening.isNegative() ? 'OUT' : 'IN',
            amount,
            exchangeRate: rate,
            baseAmount: roundIn(base, amount.times(rate)),
            valueDate: openingDate,
            sourceType: 'OPENING',
            sourceId: created.id,
            description: 'Saldo inicial',
            createdById: userId,
          });
        }
        return created;
      });
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(NAME_TAKEN);
      }
      throw error;
    }

    this.audit(tenantId, userId, 'treasury.account.created', account.id, {
      name: account.name,
      currency: account.currency,
      openingBalance: opening.toString(),
    });
    return this.findOne(tenantId, account.id);
  }

  async update(
    tenantId: string,
    userId: string,
    id: string,
    dto: UpdateFinancialAccountDto,
  ) {
    const current = await this.findOne(tenantId, id);
    if (
      current.type === 'PETTY_CASH' &&
      (dto.branchId !== undefined || dto.isActive !== undefined)
    ) {
      throw new UnprocessableEntityException(PETTY_CASH_ONLY);
    }
    if (dto.branchId) await this.assertBranch(tenantId, dto.branchId);
    if (dto.name !== undefined || dto.branchId !== undefined) {
      await this.assertNameFree(
        tenantId,
        (dto.name ?? current.name).trim(),
        dto.branchId !== undefined ? dto.branchId : current.branchId,
        id,
      );
    }
    if (dto.isActive === false && current.isActive) {
      const asDefault = await this.accounts.countDefaultsOf(tenantId, id);
      if (asDefault > 0) {
        throw new UnprocessableEntityException(
          'Es la cuenta por defecto de algún medio de pago: elegí otra antes de desactivarla',
        );
      }
    }
    try {
      const updated = await this.accounts.update(tenantId, id, {
        name: dto.name?.trim(),
        branchId: dto.branchId,
        bankName: dto.bankName === null ? null : dto.bankName?.trim(),
        accountNumber:
          dto.accountNumber === null ? null : dto.accountNumber?.trim(),
        isActive: dto.isActive,
      });
      this.audit(tenantId, userId, 'treasury.account.updated', id, dto);
      return updated;
    } catch (error) {
      if (isUniqueViolation(error)) {
        throw new ConflictException(NAME_TAKEN);
      }
      throw error;
    }
  }

  /**
   * Entre monedas distintas la diferencia entre lo que sale y lo que entra,
   * llevado a la moneda base, es la diferencia de cambio.
   */
  async transfer(tenantId: string, userId: string, dto: TransferDto) {
    const date = dateOnly(dto.date);
    const transferId = randomUUID();

    const result = await this.prisma.$transaction(async (tx) => {
      const pair = await this.accounts.findManyById(tx, tenantId, [
        dto.fromAccountId,
        dto.toAccountId,
      ]);
      if (pair.some((a) => a.type === 'PETTY_CASH')) {
        throw new UnprocessableEntityException(PETTY_CASH_ONLY);
      }
      return this.transferIn(tx, tenantId, userId, {
        ...dto,
        transferId,
        date,
      });
    });

    this.audit(tenantId, userId, 'treasury.transfer.created', transferId, {
      fromAccountId: dto.fromAccountId,
      toAccountId: dto.toAccountId,
      amount: result.amount.toString(),
      toAmount: result.toAmount.toString(),
    });
    return {
      transferId,
      amount: result.amount.toString(),
      toAmount: result.toAmount.toString(),
      exchangeDifference: result.exchangeDifference.toString(),
    };
  }

  /** La transferencia dentro de la transacción del llamador. */
  async transferIn(
    tx: Prisma.TransactionClient,
    tenantId: string,
    userId: string,
    dto: Omit<TransferDto, 'date'> & { transferId: string; date: Date },
  ) {
    if (dto.fromAccountId === dto.toAccountId) {
      throw new UnprocessableEntityException('Elegí dos cuentas distintas');
    }
    const base = await this.sources.baseCurrency(tenantId, tx);
    const { date, transferId } = dto;
    const found = await this.accounts.findManyById(tx, tenantId, [
      dto.fromAccountId,
      dto.toAccountId,
    ]);
    const from = found.find((a) => a.id === dto.fromAccountId);
    const to = found.find((a) => a.id === dto.toAccountId);
    if (!from?.isActive || !to?.isActive) {
      throw new UnprocessableEntityException(
        'Las dos cuentas tienen que existir y estar activas',
      );
    }

    const amount = roundIn(from.currency, dto.amount);
    const fromRate = await this.rateFor(tenantId, base, from.currency, date);
    const toRate = await this.rateFor(tenantId, base, to.currency, date);
    const outBase = roundIn(base, amount.times(fromRate));
    let toAmount: Money;
    if (from.currency === to.currency) {
      toAmount = amount;
    } else if (dto.toAmount !== undefined) {
      toAmount = roundIn(to.currency, dto.toAmount);
    } else {
      toAmount = roundIn(to.currency, outBase.div(toRate));
    }
    const inBase = roundIn(base, toAmount.times(toRate));
    const shared = {
      valueDate: date,
      sourceType: 'TRANSFER' as const,
      sourceId: transferId,
      transferId,
      reference: dto.reference?.trim() || null,
      description: dto.description?.trim() || null,
      createdById: userId,
    };

    await this.ledger.post(tx, tenantId, {
      ...shared,
      accountId: from.id,
      direction: 'OUT',
      amount,
      exchangeRate: fromRate,
      baseAmount: outBase,
    });
    await this.ledger.post(tx, tenantId, {
      ...shared,
      accountId: to.id,
      direction: 'IN',
      amount: toAmount,
      exchangeRate: toRate,
      baseAmount: inBase,
    });
    return { amount, toAmount, exchangeDifference: inBase.minus(outBase) };
  }

  async adjust(tenantId: string, userId: string, dto: AdjustmentDto) {
    const base = await this.sources.baseCurrency(tenantId);
    const date = dateOnly(dto.date);
    const adjustmentId = randomUUID();

    await this.prisma.$transaction(async (tx) => {
      const account = await this.accounts.findById(tenantId, dto.accountId, tx);
      if (!account?.isActive) {
        throw new UnprocessableEntityException(
          'La cuenta no existe o está inactiva',
        );
      }
      if (account.type === 'PETTY_CASH') {
        throw new UnprocessableEntityException(PETTY_CASH_ONLY);
      }
      const amount = roundIn(account.currency, dto.amount);
      const rate = await this.rateFor(tenantId, base, account.currency, date);
      await this.ledger.post(tx, tenantId, {
        accountId: account.id,
        direction: dto.direction,
        amount,
        exchangeRate: rate,
        baseAmount: roundIn(base, amount.times(rate)),
        valueDate: date,
        sourceType: 'ADJUSTMENT',
        sourceId: adjustmentId,
        description: dto.reason.trim(),
        createdById: userId,
      });
    });

    this.audit(tenantId, userId, 'treasury.adjustment.created', adjustmentId, {
      accountId: dto.accountId,
      direction: dto.direction,
      amount: dto.amount,
      reason: dto.reason,
    });
    return { adjustmentId };
  }

  async rateFor(
    tenantId: string,
    base: string,
    currency: string,
    date: Date,
    explicit?: number,
  ): Promise<Money> {
    if (currency === base) return money(1);
    if (explicit !== undefined) return money(explicit);
    const rate = await this.rates.findEffective(tenantId, currency, date);
    if (!rate) {
      throw new UnprocessableEntityException(
        `Falta la cotización de ${currency} al ${formatDateOnly(date)}: cargala en Tesorería → Cotizaciones`,
      );
    }
    return money(rate.rate);
  }

  private async assertCurrencyEnabled(
    tenantId: string,
    base: string,
    currency: string,
  ) {
    if (currency === base) return;
    const settings = await this.settings.find(tenantId);
    if (!settings?.enabledCurrencies.includes(currency)) {
      throw new UnprocessableEntityException(
        `La moneda ${currency} no está habilitada en Tesorería`,
      );
    }
  }

  private async assertNameFree(
    tenantId: string,
    name: string,
    branchId: string | null,
    excludeId?: string,
  ) {
    const clash = await this.accounts.findNameClash(
      tenantId,
      name,
      branchId,
      excludeId,
    );
    if (!clash) return;
    throw new ConflictException(
      clash.branch
        ? `Ya hay una cuenta con ese nombre en ${clash.branch.name}`
        : 'Ya hay una cuenta con ese nombre para todas las sucursales',
    );
  }

  private async assertBranch(tenantId: string, branchId: string) {
    if (!(await this.sources.findBranch(tenantId, branchId))) {
      throw new NotFoundException('Sucursal no encontrada');
    }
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
