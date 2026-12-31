import { Module } from '@nestjs/common';
import { FilesModule } from '../../files/files.module';
import { TenantsModule } from '../../tenants/tenants.module';
import { CashSessionsController } from './controllers/cash-sessions.controller';
import { FinancialAccountsController } from './controllers/financial-accounts.controller';
import { PettyCashController } from './controllers/petty-cash.controller';
import { TreasuryConfigController } from './controllers/treasury-config.controller';
import { TreasuryMovesController } from './controllers/treasury-moves.controller';
import { CashDepositsRepository } from './repositories/cash-deposits.repository';
import { CashSessionsRepository } from './repositories/cash-sessions.repository';
import { CashierAssignmentsRepository } from './repositories/cashier-assignments.repository';
import { ExchangeRatesRepository } from './repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from './repositories/financial-accounts.repository';
import { PettyCashRepository } from './repositories/petty-cash.repository';
import { TreasuryMovementsRepository } from './repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from './repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from './repositories/treasury-sources.repository';
import { CashDepositsService } from './services/cash-deposits.service';
import { CashSessionsService } from './services/cash-sessions.service';
import { CashierAssignmentsService } from './services/cashier-assignments.service';
import { FinancialAccountsService } from './services/financial-accounts.service';
import { PettyCashService } from './services/petty-cash.service';
import { TreasuryBalanceCheckScheduler } from './services/treasury-balance-check.scheduler';
import { TreasuryConfigService } from './services/treasury-config.service';
import { TreasuryLedgerService } from './services/treasury-ledger.service';

@Module({
  imports: [TenantsModule, FilesModule],
  controllers: [
    FinancialAccountsController,
    TreasuryMovesController,
    TreasuryConfigController,
    CashSessionsController,
    PettyCashController,
  ],
  providers: [
    FinancialAccountsRepository,
    TreasuryMovementsRepository,
    ExchangeRatesRepository,
    TreasurySettingsRepository,
    TreasurySourcesRepository,
    TreasuryLedgerService,
    FinancialAccountsService,
    TreasuryConfigService,
    TreasuryBalanceCheckScheduler,
    CashSessionsRepository,
    CashDepositsRepository,
    CashDepositsService,
    CashSessionsService,
    CashierAssignmentsRepository,
    CashierAssignmentsService,
    PettyCashRepository,
    PettyCashService,
  ],
})
export class TreasuryModule {}
