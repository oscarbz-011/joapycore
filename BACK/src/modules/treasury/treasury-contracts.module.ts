import { Global, Module } from '@nestjs/common';
import { CASH_SESSIONS } from '../../common/contracts/cash-sessions.contract';
import { TREASURY_LEDGER } from '../../common/contracts/treasury-ledger.contract';
import { TenantsModule } from '../../tenants/tenants.module';
import { CashDepositsRepository } from './repositories/cash-deposits.repository';
import { CashSessionsRepository } from './repositories/cash-sessions.repository';
import { CashierAssignmentsRepository } from './repositories/cashier-assignments.repository';
import { ExchangeRatesRepository } from './repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from './repositories/financial-accounts.repository';
import { TreasuryMovementsRepository } from './repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from './repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from './repositories/treasury-sources.repository';
import { CashDepositsService } from './services/cash-deposits.service';
import { CashSessionsService } from './services/cash-sessions.service';
import { CashierAssignmentsService } from './services/cashier-assignments.service';
import { FinancialAccountsService } from './services/financial-accounts.service';
import { TreasuryLedgerService } from './services/treasury-ledger.service';

/** Lo que Tesorería ofrece a otros módulos por contrato, sin importar TreasuryModule. */
@Global()
@Module({
  imports: [TenantsModule],
  providers: [
    FinancialAccountsRepository,
    TreasuryMovementsRepository,
    TreasurySourcesRepository,
    TreasurySettingsRepository,
    CashSessionsRepository,
    ExchangeRatesRepository,
    TreasuryLedgerService,
    FinancialAccountsService,
    CashDepositsRepository,
    CashDepositsService,
    CashSessionsService,
    CashierAssignmentsRepository,
    CashierAssignmentsService,
    { provide: TREASURY_LEDGER, useExisting: TreasuryLedgerService },
    { provide: CASH_SESSIONS, useExisting: CashSessionsService },
  ],
  exports: [TREASURY_LEDGER, CASH_SESSIONS],
})
export class TreasuryContractsModule {}
