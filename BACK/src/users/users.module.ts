import { Module } from '@nestjs/common';
import { PlatformEmailModule } from '../platform-email/platform-email.module';
import { RolesController } from './controllers/roles.controller';
import { UsersController } from './controllers/users.controller';
import { BranchSourcesRepository } from './repositories/branch-sources.repository';
import { RolesRepository } from './repositories/roles.repository';
import { UsersRepository } from './repositories/users.repository';
import { AccountMailer } from './services/account-mailer';
import { AccountPolicy } from './services/account-policy';
import { PermissionsResolver } from './services/permissions.resolver';
import { RolesService } from './services/roles.service';
import { UsersService } from './services/users.service';

@Module({
  imports: [PlatformEmailModule],
  controllers: [UsersController, RolesController],
  providers: [
    UsersRepository,
    RolesRepository,
    BranchSourcesRepository,
    PermissionsResolver,
    AccountPolicy,
    AccountMailer,
    UsersService,
    RolesService,
  ],
  exports: [
    UsersRepository,
    RolesRepository,
    PermissionsResolver,
    AccountPolicy,
    AccountMailer,
    UsersService,
    RolesService,
  ],
})
export class UsersModule {}
