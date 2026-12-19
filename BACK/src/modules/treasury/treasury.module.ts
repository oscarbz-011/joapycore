import { Module } from '@nestjs/common';
import { TenantsModule } from '../../tenants/tenants.module';
import { FinancialAccountsController } from './controllers/financial-accounts.controller';
import { TreasuryConfigController } from './controllers/treasury-config.controller';
import { TreasuryMovesController } from './controllers/treasury-moves.controller';
import { ExchangeRatesRepository } from './repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from './repositories/financial-accounts.repository';
import { TreasuryMovementsRepository } from './repositories/treasury-movements.repository';
import { TreasurySettingsRepository } from './repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from './repositories/treasury-sources.repository';
import { FinancialAccountsService } from './services/financial-accounts.service';
import { TreasuryBalanceCheckScheduler } from './services/treasury-balance-check.scheduler';
import { TreasuryConfigService } from './services/treasury-config.service';
import { TreasuryLedgerService } from './services/treasury-ledger.service';

@Module({
  imports: [TenantsModule],
  controllers: [
    FinancialAccountsController,
    TreasuryMovesController,
    TreasuryConfigController,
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
  ],
})
export class TreasuryModule {}
