import { defineModule } from '../../common/modules/module-manifest';
import { PURCHASES_SCOPE } from './procurement.row-scopes';

export const procurementManifest = defineModule({
  key: 'procurement',
  kind: 'addon',
  displayName: 'Compras',
  description: 'Órdenes de compra y gestión de proveedores',
  icon: 'Truck',
  isStable: true,
  category: 'Compras y Proveedores',
  depends: ['inventory'],
  owns: [
    'Supplier',
    'SupplierCatalogItem',
    'SupplierCatalogPriceTier',
    'SupplierVolumeDiscount',
    'SupplierQuantityDiscount',
    'PurchaseOrder',
    'PurchaseOrderItem',
    'PurchaseOrderStatusChange',
    'PurchaseReceipt',
    'PurchaseReceiptItem',
    'AccountsPayable',
    'SupplierInvoice',
    'SupplierInvoiceItem',
    'SupplierPayment',
  ],
  rowScopes: [PURCHASES_SCOPE],
});
