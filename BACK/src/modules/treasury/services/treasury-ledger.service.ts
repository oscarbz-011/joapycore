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
import { FinancialAccountsRepository } from '../repositories/financial-accounts.repository';
import {
  type MovementData,
  TreasuryMovementsRepository,
} from '../repositories/treasury-movements.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';

export const PAYMENT_METHOD_LABELS: Record<PaymentMethod, string> = {
  CASH: 'efectivo',
  CARD: 'tarjeta',
  BANK_TRANSFER: 'transferencia',
  PAGO_EXPRESS: 'Pago Express',
  AQUI_PAGO: 'Aquí Pago',
  CHECK: 'cheque',
};

@Injectable()
export class TreasuryLedgerService implements TreasuryLedger {
  constructor(
    private readonly accounts: FinancialAccountsRepository,
    private readonly movements: TreasuryMovementsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly modules: TenantModulesCache,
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

    const accountId = await this.resolveAccount(tx, tenantId, base, entry);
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
    const movement = await this.movements.create(tx, tenantId, data);
    const delta = data.direction === 'IN' ? data.amount : data.amount.neg();
    await this.accounts.applyToBalance(tx, tenantId, data.accountId, delta);
    return movement;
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
