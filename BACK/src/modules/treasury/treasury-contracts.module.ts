import { Global, Module } from '@nestjs/common';
import { TREASURY_LEDGER } from '../../common/contracts/treasury-ledger.contract';
import { TenantsModule } from '../../tenants/tenants.module';
import { FinancialAccountsRepository } from './repositories/financial-accounts.repository';
import { TreasuryMovementsRepository } from './repositories/treasury-movements.repository';
import { TreasurySourcesRepository } from './repositories/treasury-sources.repository';
import { TreasuryLedgerService } from './services/treasury-ledger.service';

/** Lo que Tesorería ofrece a otros módulos por contrato, sin importar TreasuryModule. */
@Global()
@Module({
  imports: [TenantsModule],
  providers: [
    FinancialAccountsRepository,
    TreasuryMovementsRepository,
    TreasurySourcesRepository,
    TreasuryLedgerService,
    { provide: TREASURY_LEDGER, useExisting: TreasuryLedgerService },
  ],
  exports: [TREASURY_LEDGER],
})
export class TreasuryContractsModule {}
