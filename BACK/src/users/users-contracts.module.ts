import { Global, Module } from '@nestjs/common';
import { USER_ACCOUNTS } from '../common/contracts/user-accounts.contract';
import { UserAccountsService } from './services/user-accounts.service';
import { UsersModule } from './users.module';

/** Lo que la plataforma ofrece de las cuentas de usuario a los módulos. */
@Global()
@Module({
  imports: [UsersModule],
  providers: [
    UserAccountsService,
    { provide: USER_ACCOUNTS, useExisting: UserAccountsService },
  ],
  exports: [USER_ACCOUNTS],
})
export class UsersContractsModule {}
