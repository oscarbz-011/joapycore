import { Global, Module } from '@nestjs/common';
import { SALES_GATEWAY } from '../../common/contracts/sales-gateway.contract';
import { QUOTE_PDF } from '../../common/contracts/document-pdf.contract';
import { SALES_REPORT_SOURCE } from '../../common/contracts/report-sources.contract';
import { SalesReportRepository } from './repositories/sales-report.repository';
import { SalesReportSourceService } from './services/sales-report-source.service';
import { CombosController } from './controllers/combos.controller';
import { CustomersController } from './controllers/customers.controller';
import { SaleOrdersController } from './controllers/sale-orders.controller';
import { SaleTargetsController } from './controllers/sale-targets.controller';
import { SalesOnDeliveryListener } from './events/sales-on-delivery.listener';
import { SalesOnInvoiceListener } from './events/sales-on-invoice.listener';
import { SalesOnSaleUndoneListener } from './events/sales-on-sale-undone.listener';
import { SalesOnBatchConsumedListener } from './events/sales-on-batch-consumed.listener';
import { SalesOnLocationCorrectedListener } from './events/sales-on-location-corrected.listener';
import { CombosRepository } from './repositories/combos.repository';
import { CustomersRepository } from './repositories/customers.repository';
import { GuarantorsRepository } from './repositories/guarantors.repository';
import { SaleOrdersRepository } from './repositories/sale-orders.repository';
import { SaleTargetsRepository } from './repositories/sale-targets.repository';
import { CombosService } from './services/combos.service';
import { CreditEvaluationService } from './services/credit-evaluation.service';
import { CustomersService } from './services/customers.service';
import { SaleOrdersService } from './services/sale-orders.service';
import { SaleTargetsService } from './services/sale-targets.service';
import { CreditSourcesRepository } from './repositories/credit-sources.repository';
import { SalesSourcesRepository } from './repositories/sales-sources.repository';
import { TenantsModule } from '../../tenants/tenants.module';

// Global solo para exponer sus contratos: SALES_GATEWAY (lo usa POS),
// QUOTE_PDF (Documentos) y SALES_REPORT_SOURCE (Reportes), sin que importen este módulo. Inventario llega por los contratos de InventoryContractsModule.
@Global()
@Module({
  imports: [TenantsModule],
  controllers: [
    CustomersController,
    SaleOrdersController,
    SaleTargetsController,
    CombosController,
  ],
  providers: [
    CustomersService,
    SaleOrdersService,
    SaleTargetsService,
    CreditEvaluationService,
    CombosService,
    CustomersRepository,
    SaleOrdersRepository,
    SaleTargetsRepository,
    GuarantorsRepository,
    CombosRepository,
    CreditSourcesRepository,
    SalesSourcesRepository,
    SalesOnDeliveryListener,
    SalesOnInvoiceListener,
    SalesOnSaleUndoneListener,
    SalesOnBatchConsumedListener,
    SalesOnLocationCorrectedListener,
    { provide: SALES_GATEWAY, useExisting: SaleOrdersService },
    SalesReportRepository,
    SalesReportSourceService,
    { provide: QUOTE_PDF, useExisting: SaleOrdersRepository },
    { provide: SALES_REPORT_SOURCE, useExisting: SalesReportSourceService },
  ],
  exports: [SALES_GATEWAY, QUOTE_PDF, SALES_REPORT_SOURCE],
})
export class SalesModule {}
