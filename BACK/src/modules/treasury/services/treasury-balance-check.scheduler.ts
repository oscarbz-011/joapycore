import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import { BUSINESS_TIMEZONE } from '../../../common/utils/business-date.util';
import { TenantContext } from '../../../prisma/tenant-context';
import { TreasuryMovementsRepository } from '../repositories/treasury-movements.repository';

const MAX_REPORTED = 100;

/** Cada noche: el saldo de cada cuenta tiene que ser la suma de sus movimientos. */
@Injectable()
export class TreasuryBalanceCheckScheduler {
  private readonly logger = new Logger(TreasuryBalanceCheckScheduler.name);

  constructor(private readonly movements: TreasuryMovementsRepository) {}

  @Cron('0 30 2 * * *', { timeZone: BUSINESS_TIMEZONE })
  run() {
    return this.check();
  }

  async check() {
    const mismatches = await TenantContext.runAsPlatform(() =>
      this.movements.findBalanceMismatches(MAX_REPORTED),
    );
    for (const m of mismatches) {
      this.logger.error(
        `Saldo descuadrado en la cuenta ${m.accountId} (empresa ${m.tenantId}): saldo ${m.balance}, movimientos ${m.ledger}`,
      );
    }
    return { mismatches: mismatches.length };
  }
}
