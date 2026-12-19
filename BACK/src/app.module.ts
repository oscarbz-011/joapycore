import { Module } from '@nestjs/common';
import { ConfigModule } from '@nestjs/config';
import emailConfig from './config/email.config';
import platformEmailConfig from './config/platform-email.config';
import storageConfig from './config/storage.config';
import { validateEnv } from './config/env.validation';
import { APP_GUARD } from '@nestjs/core';
import { ThrottlerGuard, ThrottlerModule } from '@nestjs/throttler';
import { THROTTLE } from './config/security.config';
import { EventEmitterModule } from '@nestjs/event-emitter';
import { EventsModule } from './common/events/events.module';
import { ScheduleModule } from '@nestjs/schedule';
import { AuditModule } from './audit/audit.module';
import { AuthModule } from './auth/auth.module';
import { JwtAuthGuard } from './common/guards/jwt-auth.guard';
import { PermissionsGuard } from './common/guards/permissions.guard';
import { TenantModuleGuard } from './common/guards/tenant-module.guard';
import { AlertsModule } from './modules/alerts/alerts.module';
import { BillingModule } from './modules/billing/billing.module';
import { BranchesModule } from './modules/branches/branches.module';
import { CobranzasModule } from './modules/cobranzas/cobranzas.module';
import { CreditBureauModule } from './modules/credit-bureau/credit-bureau.module';
import { SifenModule } from './modules/sifen/sifen.module';
import { FinanceModule } from './modules/finance/finance.module';
import { WarehousesModule } from './modules/warehouses/warehouses.module';
import { HrModule } from './modules/hr/hr.module';
import { InventoryModule } from './modules/inventory/inventory.module';
import { InventoryContractsModule } from './modules/inventory/inventory-contracts.module';
import { PaymentsContractsModule } from './modules/payments/payments-contracts.module';
import { FinanceContractsModule } from './modules/finance/finance-contracts.module';
import { BranchesContractsModule } from './modules/branches/branches-contracts.module';
import { WarehousesContractsModule } from './modules/warehouses/warehouses-contracts.module';
import { AccessRequestsModule } from './access-requests/access-requests.module';
import { HrContractsModule } from './modules/hr/hr-contracts.module';
import { UsersContractsModule } from './users/users-contracts.module';
import { ProcurementContractsModule } from './modules/procurement/procurement-contracts.module';
import { PaymentsModule } from './modules/payments/payments.module';
import { TreasuryModule } from './modules/treasury/treasury.module';
import { TreasuryContractsModule } from './modules/treasury/treasury-contracts.module';
import { PosModule } from './modules/pos/pos.module';
import { ProcurementModule } from './modules/procurement/procurement.module';
import { ProductionModule } from './modules/production/production.module';
import { ReportsModule } from './modules/reports/reports.module';
import { LogisticsModule } from './modules/logistics/logistics.module';
import { DocumentsModule } from './modules/documents/documents.module';
import { SalesModule } from './modules/sales/sales.module';
import { EmailModule } from './email/email.module';
import { FilesModule } from './files/files.module';
import { NotificationsModule } from './notifications/notifications.module';
import { OutboxModule } from './outbox/outbox.module';
import { InitialDataModule } from './initial-data/initial-data.module';
import { PrismaModule } from './prisma/prisma.module';
import { TenantsModule } from './tenants/tenants.module';
import { UsersModule } from './users/users.module';
import { ApplicationsModule } from './applications/applications.module';
import { CommunicationHubModule } from './communications/communications.module';
import { ChatModule } from './chat/chat.module';
import { NotesModule } from './notes/notes.module';
import { CalendarModule } from './calendar/calendar.module';

@Module({
  imports: [
    ConfigModule.forRoot({
      isGlobal: true,
      load: [storageConfig, emailConfig, platformEmailConfig],
      validate: validateEnv,
    }),
    ThrottlerModule.forRoot({
      throttlers: [THROTTLE.global],
      errorMessage:
        'Demasiadas solicitudes. Esperá un momento y volvé a intentar.',
    }),
    EventEmitterModule.forRoot(),
    EventsModule,
    ScheduleModule.forRoot(),
    PrismaModule,
    OutboxModule,
    InitialDataModule,
    AuthModule,
    UsersModule,
    TenantsModule,
    AuditModule,
    InventoryModule,
    InventoryContractsModule,
    PaymentsContractsModule,
    FinanceContractsModule,
    BranchesContractsModule,
    WarehousesContractsModule,
    UsersContractsModule,
    HrContractsModule,
    AccessRequestsModule,
    ProcurementContractsModule,
    TreasuryContractsModule,
    ProcurementModule,
    ProductionModule,
    SalesModule,
    LogisticsModule,
    DocumentsModule,
    BillingModule,
    FinanceModule,
    CobranzasModule,
    PaymentsModule,
    TreasuryModule,
    PosModule,
    BranchesModule,
    WarehousesModule,
    HrModule,
    AlertsModule,
    ReportsModule,
    FilesModule,
    EmailModule,
    NotificationsModule,
    ApplicationsModule,
    CommunicationHubModule,
    ChatModule,
    NotesModule,
    CalendarModule,
    SifenModule,
    CreditBureauModule,
  ],
  providers: [
    // Primero el rate limit: corta antes de gastar en validar el JWT.
    { provide: APP_GUARD, useClass: ThrottlerGuard },
    { provide: APP_GUARD, useClass: JwtAuthGuard },
    { provide: APP_GUARD, useClass: PermissionsGuard },
    { provide: APP_GUARD, useClass: TenantModuleGuard },
  ],
})
export class AppModule {}
