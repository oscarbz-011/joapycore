import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import type { PaymentMethod, Prisma } from '@prisma/client';
import type {
  LedgerEntry,
  RecordedMovement,
  TreasuryLedger,
} from '../../../common/contracts/treasury-ledger.contract';
import { money } from '../../../common/money/money';
import { startOfBusinessDay } from '../../../common/utils/business-date.util';
import { TenantModulesCache } from '../../../tenants/services/tenant-modules.cache';
import { roundIn } from '../currencies';
import { treasuryManifest } from '../module.manifest';
import { CashSessionsRepository } from '../repositories/cash-sessions.repository';
import { FinancialAccountsRepository } from '../repositories/financial-accounts.repository';
import {
  type MovementData,
  TreasuryMovementsRepository,
} from '../repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from '../repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'efectivo',
  CARD: 'tarjeta',
  BANK_TRANSFER: 'transferencia',
  PAGO_EXPRESS: 'Pago Express',
  AQUI_PAGO: 'Aquí Pago',
  CHECK: 'cheque',
  QR: 'QR',
};

@Injectable()
export class TreasuryLedgerService implements TreasuryLedger {
  constructor(
    private readonly accounts: FinancialAccountsRepository,
    private readonly movements: TreasuryMovementsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly modules: TenantModulesCache,
    private readonly sessions: CashSessionsRepository,
    private readonly settings: TreasurySettingsRepository,
  ) {}

  async record(
    tx: Prisma.TransactionClient,
    tenantId: string,
    entry: LedgerEntry,
  ): Promise<RecordedMovement | null> {
    if (!(await this.modules.isActive(tenantId, treasuryManifest.key))) {
      return null;
    }
    const base = await this.sources.baseCurrency(tenantId, tx);
    const amount = roundIn(base, entry.amount);
    if (amount.lte(0)) return null;

    const till = await this.cashierTill(tx, tenantId, base, entry);
    const accountId =
      till?.accountId ?? (await this.resolveAccount(tx, tenantId, base, entry));
    const sessionId =
      till?.id ?? (await this.cashierSession(tx, tenantId, entry));
    const movement = await this.post(tx, tenantId, {
      accountId,
      direction: entry.direction,
      amount,
      exchangeRate: money(1),
      baseAmount: amount,
      valueDate: startOfBusinessDay(entry.date),
      sourceType: entry.sourceType,
      sourceId: entry.sourceId,
      reference: entry.reference ?? null,
      description: entry.description ?? null,
      createdById: entry.userId ?? null,
      paymentMethod: entry.paymentMethod,
      ...(sessionId && { cashSessionId: sessionId }),
    });
    return { accountId, movementId: movement.id };
  }

  async assertTillAccount(
    tenantId: string,
    accountId: string,
    branchId: string,
  ): Promise<void> {
    const account = await this.accounts.findById(tenantId, accountId);
    if (!account?.isActive) {
      throw new UnprocessableEntityException(
        'La cuenta de Tesorería elegida no existe o está inactiva',
      );
    }
    if (account.type !== 'CASH') {
      throw new UnprocessableEntityException(
        'La caja de la terminal tiene que ser una cuenta de efectivo',
      );
    }
    if (account.branchId && account.branchId !== branchId) {
      throw new UnprocessableEntityException('La cuenta es de otra sucursal');
    }
    const base = await this.sources.baseCurrency(tenantId);
    if (account.currency !== base) {
      throw new UnprocessableEntityException(
        `La cuenta ${account.name} es en ${account.currency}; la caja cobra en ${base}`,
      );
    }
  }

  /** El movimiento y su efecto en el saldo, siempre juntos. */
  async post(
    tx: Prisma.TransactionClient,
    tenantId: string,
    data: MovementData,
  ) {
    const cashSessionId =
      data.cashSessionId !== undefined
        ? data.cashSessionId
        : ((await this.sessions.findOpenByAccount(tx, tenantId, data.accountId))
            ?.id ?? null);
    const movement = await this.movements.create(tx, tenantId, {
      ...data,
      cashSessionId,
    });
    const delta = data.direction === 'IN' ? data.amount : data.amount.neg();
    await this.accounts.applyToBalance(tx, tenantId, data.accountId, delta);
    return movement;
  }

  /**
   * Con la caja obligatoria, el efectivo que cobra un usuario entra en su
   * caja abierta y en ninguna otra. La cuenta queda bloqueada hasta el fin de
   * la transacción para que el cierre no se cruce con el cobro.
   */
  private async cashierTill(
    tx: Prisma.TransactionClient,
    tenantId: string,
    base: string,
    entry: LedgerEntry,
  ): Promise<{ id: string; accountId: string } | null> {
    if (entry.paymentMethod !== 'CASH' || entry.direction !== 'IN') return null;
    if (!entry.userId) return null;
    const settings = await this.settings.find(tenantId);
    if (settings && !settings.requireCashSession) return null;

    const open = await this.sessions.findOpenByUser(tx, tenantId, entry.userId);
    if (!open) {
      throw new UnprocessableEntityException(
        'Abrí tu caja para cobrar en efectivo (Tesorería → Cajas).',
      );
    }
    if (entry.accountId && entry.accountId !== open.accountId) {
      throw new UnprocessableEntityException(
        `El efectivo solo puede entrar en tu caja abierta, ${open.account.name}.`,
      );
    }
    if (open.account.currency !== base) {
      throw new UnprocessableEntityException(
        `Tu caja ${open.account.name} es en ${open.account.currency}; este cobro es en ${base}.`,
      );
    }
    await this.sessions.lockAccount(tx, tenantId, open.accountId);
    const still = await this.sessions.findOpenByUser(
      tx,
      tenantId,
      entry.userId,
    );
    if (still?.id !== open.id) {
      throw new UnprocessableEntityException(
        'Tu caja se cerró mientras cobrabas: abrila de nuevo para cobrar en efectivo.',
      );
    }
    return { id: open.id, accountId: open.accountId };
  }

  /**
   * Lo que el cajero cobra con otro medio va a su cuenta, pero queda en el
   * registro de su caja abierta para el cierre.
   */
  private async cashierSession(
    tx: Prisma.TransactionClient,
    tenantId: string,
    entry: LedgerEntry,
  ): Promise<string | null> {
    if (entry.paymentMethod === 'CASH' || entry.direction !== 'IN') return null;
    if (!entry.userId) return null;
    const open = await this.sessions.findOpenByUser(tx, tenantId, entry.userId);
    return open?.id ?? null;
  }

  private async resolveAccount(
    tx: Prisma.TransactionClient,
    tenantId: string,
    base: string,
    entry: LedgerEntry,
  ): Promise<string> {
    if (entry.accountId) {
      const chosen = await this.accounts.findById(
        tenantId,
        entry.accountId,
        tx,
      );
      if (!chosen?.isActive) {
        throw new UnprocessableEntityException(
          'La cuenta de Tesorería elegida no existe o está inactiva',
        );
      }
      if (chosen.currency !== base) {
        throw new UnprocessableEntityException(
          `La cuenta ${chosen.name} es en ${chosen.currency}; este movimiento es en ${base}`,
        );
      }
      return chosen.id;
    }

    const fallback = await this.accounts.findDefaultFor(
      tenantId,
      entry.paymentMethod,
      entry.branchId ?? null,
      tx,
    );
    const account =
      fallback &&
      (await this.accounts.findById(tenantId, fallback.accountId, tx));
    if (!account?.isActive || account.currency !== base) {
      const action = entry.direction === 'IN' ? 'cobrar' : 'pagar';
      throw new UnprocessableEntityException(
        `No hay una cuenta de Tesorería para ${action} en ${PAYMENT_METHOD_LABELS[entry.paymentMethod]}. Elegí una o configurá la cuenta por defecto en Tesorería.`,
      );
    }
    return account.id;
  }
}
