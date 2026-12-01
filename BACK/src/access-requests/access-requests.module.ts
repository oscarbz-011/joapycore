import { Global, Module } from '@nestjs/common';
import { ACCESS_REQUESTS } from '../common/contracts/access-requests.contract';
import { UsersModule } from '../users/users.module';
import { AccessRequestsController } from './access-requests.controller';
import { AccessRequestsRepository } from './access-requests.repository';
import { AccessRequestsService } from './access-requests.service';

@Global()
@Module({
  imports: [UsersModule],
  controllers: [AccessRequestsController],
  providers: [
    AccessRequestsRepository,
    AccessRequestsService,
    { provide: ACCESS_REQUESTS, useExisting: AccessRequestsService },
  ],
  exports: [ACCESS_REQUESTS],
})
export class AccessRequestsModule {}
