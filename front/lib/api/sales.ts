import type { QuantityValue } from '@/lib/quantity';
import { apiClient } from './client';
import type { ListQuery, Paginated } from '../pagination';
import type { ProspectPayload } from '../quote-party';

export type DocumentType = 'CI' | 'RUC' | 'PASSPORT';
/** En una persona jurídica `firstName` guarda la razón social y `lastName` va vacío. */
export type TaxpayerType = 'INDIVIDUAL' | 'COMPANY';
export type SaleType = 'CASH' | 'CREDIT';
export type OrderType = 'STANDARD' | 'QUOTE' | 'WHOLESALE';
export type MarkupType = 'PERCENTAGE' | 'FIXED';
export type SaleOrderStatus =
  | 'QUOTED'
  | 'PENDING'
  | 'PENDING_CREDIT_APPROVAL'
  | 'CREDIT_APPROVED'
  | 'CREDIT_REJECTED'
  | 'CREDIT_NEEDS_ADJUSTMENT'
  | 'CONFIRMED'
  | 'PAYMENT_RECEIVED'
  | 'DELIVERED'
  | 'INVOICED'
  | 'CANCELLED';

export type ComboPriceMode = 'FIXED' | 'SUM_WITH_DISCOUNT';
export type CreditAdjustmentSuggestion = 'LOWER_VALUE_PRODUCT' | 'MORE_INSTALLMENTS' | 'ADD_GUARANTOR';
// 1 = paga al día … 5 = se atrasa mucho; 6 = incobrable/judicial.
export type CreditScore = 1 | 2 | 3 | 4 | 5 | 6;
export type InstallmentStatus = 'PENDING' | 'PARTIAL' | 'PAID' | 'OVERDUE';
export type CreditBureauCheckResult = 'CLEAN' | 'FLAGGED';
export type EconomicActivity = 'ASALARIADO' | 'FUNCIONARIO_PUBLICO' | 'PROFESIONAL_INDEPENDIENTE' | 'COMERCIANTE';

export interface Guarantor {
  id: string;
  firstName: string;
  lastName: string;
  documentType: DocumentType;
  documentNumber: string;
  phone: string | null;
  email: string | null;
  address: string | null;
  monthlyIncome: number | null;
  createdAt: string;
}

export interface InstallmentDetail {
  number: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  balance: number;
  paidAt: string | null;
  status: InstallmentStatus;
  // null = todavía no venció y no está pagada: no se puede evaluar.
  delayDays: number | null;
}

export interface LoanSummary {
  loanId: string;
  status: 'ACTIVE' | 'PAID';
  // Factura de la venta que originó el crédito (null si no se emitió).
  invoiceId: string | null;
  invoiceNumber: string | null;
  productNames: string[];
  totalAmount: number;
  paidAmount: number;
  outstandingBalance: number;
  monthlyInstallment: number;
  installmentsPaid: number;
  totalInstallments: number;
  startDate: string;
  firstDueDate: string | null;
  finalDueDate: string | null;
  nextDueDate: string | null;
  averageDelayDays: number | null;
  maxDelayDays: number;
  lateInstallments: number;
  installments: InstallmentDetail[];
}

export interface CreditHistory {
  // null = sin historial evaluable (ninguna cuota vencida o pagada todavía).
  score: CreditScore | null;
  averageDelayDays: number | null;
  uncollectible: {
    manual: { markedAt: string; reason: string | null } | null;
    automatic: boolean;
  };
  activeLoans: LoanSummary[];
  finishedLoans: LoanSummary[];
  overdueCount: number;
  overdueAmount: number;
}

export interface IncomeCapacity {
  applicable: boolean;
  // Ingreso del cliente solo, sin sumar garantes.
  customerIncome: number | null;
  // Suma de los ingresos declarados de los garantes del pedido (0 si no
  // tiene garantes o ninguno declaró ingreso).
  guarantorIncome: number;
  // Ingreso combinado (customerIncome + guarantorIncome) — es el que se
  // usa para calcular maxAllowed.
  monthlyIncome: number | null;
  maxIncomePercentage: number | null;
  maxAllowed: number | null;
  currentCommitment: number;
  proposedMonthlyPayment: number;
  available: number | null;
  exceeds: boolean;
}

export interface BureauCheckStatus {
  required: boolean;
  latestResult: CreditBureauCheckResult | null;
}

export interface CreditEvaluation {
  proposedMonthlyPayment: number;
  history: CreditHistory;
  capacity: IncomeCapacity;
  bureau: BureauCheckStatus;
}

export interface RequestAdjustmentPayload {
  suggestedAlternatives: CreditAdjustmentSuggestion[];
  note?: string;
}

export interface CreateGuarantorPayload {
  firstName: string;
  lastName: string;
  documentType: DocumentType;
  documentNumber: string;
  phone?: string;
  email?: string;
  address?: string;
  monthlyIncome?: number;
}

export interface Customer {
  id: string;
  customerCode: string | null;
  firstName: string;
  secondFirstName: string | null;
  lastName: string;
  secondLastName: string | null;
  documentType: DocumentType | null;
  documentNumber: string | null;
  taxpayerType: TaxpayerType | null;
  email: string | null;
  phone: string | null;
  address: string | null;
  city: string | null;
  profession: string | null;
  birthDate: string | null;
  monthlyIncome: number | null;
  notes: string | null;
  isActive: boolean;
  economicActivity: EconomicActivity | null;
  hasIpsInsurance: boolean | null;
  // Datos laborales
  employerName: string | null;
  supervisorName: string | null;
  workPhone: string | null;
  workAddress: string | null;
  workSeniority: string | null;
  // Structured delivery address
  homeStreet: string | null;
  homeNeighborhood: string | null;
  homeReference: string | null;
  aptBuilding: string | null;
  aptFloor: string | null;
  aptNumber: string | null;
  latitude: number | null;
  longitude: number | null;
}

export interface SaleOrderItem {
  id: string;
  productId: string | null;
  // Descripción libre — solo presente cuando productId es null (línea sin
  // catálogo, ej. ítem a medida en un presupuesto).
  description: string | null;
  quantity: QuantityValue;
  unitPrice: number;
  // Precio con interés de crédito ya aplicado — solo presente en ítems de
  // ventas a crédito, resuelto server-side al crear el pedido.
  financedUnitPrice: number | null;
  ivaRate: number | null;
  ivaAmount: number | null;
  // En qué se vendió: cantidad y precio están en esa presentación o corte, y
  // el stock mueve quantity × unitFactor en la unidad del producto.
  presentationId?: string | null;
  presentationName?: string | null;
  unitCode?: number | null;
  unitFactor?: QuantityValue;
  cutLength?: QuantityValue | null;
  cutWidth?: QuantityValue | null;
  cutHeight?: QuantityValue | null;
  product: {
    id: string;
    name: string;
    model: string | null;
    isSerialized: boolean;
    usesLots: boolean;
    unitCode: number;
  } | null;
  warehouseId?: string | null;
  productUnits: { id: string; serialNumber: string }[];
  batch: { id: string; batchNumber: string } | null;
  comboId: string | null;
  comboGroupId: string | null;
  specNotes: string | null;
}

export interface SaleOrder {
  id: string;
  status: SaleOrderStatus;
  orderType: OrderType;
  saleType: SaleType;
  installments: number | null;
  interestRate: number | null;
  orderDate: string;
  // Último cambio del pedido (confirmación, facturación, entrega, etc.).
  updatedAt: string;
  // Primera vez que un analista abrió la evaluación de crédito; null = nueva.
  creditViewedAt: string | null;
  notes: string | null;
  quoteNumber: string | null;
  quotePdfFileId: string | null;
  // Presupuesto para alguien que todavía no es cliente: datos cargados a
  // mano. Con esto cargado, `customer` es el cliente genérico y no se muestra.
  prospectName: string | null;
  prospectDocument: string | null;
  prospectPhone: string | null;
  prospectEmail: string | null;
  prospectAddress: string | null;
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    email: string | null;
    documentNumber: string | null;
    documentType: DocumentType | null;
  };
  createdBy: { id: string; firstName: string; lastName: string } | null;
  seller:    { id: string; firstName: string; lastName: string } | null;
  approvedBy: { id: string; firstName: string; lastName: string } | null;
  rejectedBy: { id: string; firstName: string; lastName: string } | null;
  approvedAt: string | null;
  rejectedAt: string | null;
  rejectionReason: string | null;
  surchargeType: MarkupType | null;
  surchargeAmount: number | null;
  surchargeReason: string | null;
  adjustmentNote: string | null;
  suggestedAlternatives: CreditAdjustmentSuggestion[];
  guarantors: Guarantor[];
  items: SaleOrderItem[];
  invoice: { id: string; status: string; voidedAt: string | null } | null;
  loan: { totalAmount: number; interestRate: number } | null;
}

export interface CreateSaleOrderItem {
  // Opcional — un ítem sin producto es una línea libre (requiere description).
  productId?: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  // Depósito del que sale el ítem — obligatorio para ítems con producto.
  warehouseId?: string;
  serialNumbers?: string[];
  batchId?: string;
  comboId?: string;
  comboGroupId?: string;
  specNotes?: string;
  presentationId?: string;
  cut?: { length?: number; width?: number; height?: number };
}

// ── Combos ──────────────────────────────────────────────────────────────────

export interface SaleComboItem {
  id: string;
  productId: string;
  quantity: QuantityValue;
  product: { id: string; name: string; salePrice: number; isSerialized: boolean };
}

export interface SaleCombo {
  id: string;
  name: string;
  description: string | null;
  priceMode: ComboPriceMode;
  fixedPrice: number | null;
  discountPercentage: number | null;
  isActive: boolean;
  items: SaleComboItem[];
}

export interface ComboItemPayload {
  productId: string;
  quantity: number;
}

export interface CreateComboPayload {
  name: string;
  description?: string;
  priceMode: ComboPriceMode;
  fixedPrice?: number;
  discountPercentage?: number;
  items: ComboItemPayload[];
}

export type UpdateComboPayload = Partial<CreateComboPayload> & { isActive?: boolean };

export interface CreateSaleOrderPayload {
  /** Cliente registrado; se omite en un presupuesto con `prospect`. */
  customerId?: string;
  /** Solo presupuestos: persona o empresa que todavía no es cliente. */
  prospect?: ProspectPayload;
  sellerId?: string;
  orderType?: OrderType;
  saleType?: SaleType;
  installments?: number;
  notes?: string;
  items: CreateSaleOrderItem[];
  surchargeType?: MarkupType;
  surchargeAmount?: number;
  surchargeReason?: string;
}

export interface CreateCustomerPayload {
  firstName: string;
  secondFirstName?: string;
  lastName: string;
  secondLastName?: string;
  documentType?: DocumentType;
  documentNumber?: string;
  taxpayerType?: TaxpayerType;
  email?: string;
  phone?: string;
  address?: string;
  city?: string;
  profession?: string;
  /** AAAA-MM-DD; null la borra. */
  birthDate?: string | null;
  monthlyIncome?: number;
  notes?: string;
  economicActivity?: EconomicActivity;
  hasIpsInsurance?: boolean;
  // Datos laborales
  employerName?: string;
  supervisorName?: string;
  workPhone?: string;
  workAddress?: string;
  workSeniority?: string;
  // Structured delivery address
  homeStreet?: string;
  homeNeighborhood?: string;
  homeReference?: string;
  aptBuilding?: string;
  aptFloor?: string;
  aptNumber?: string;
  latitude?: number;
  longitude?: number;
}

export type UpdateCustomerPayload = Partial<CreateCustomerPayload>;

// ── Sales targets / performance ────────────────────────────────────────────────

export interface SellerStat {
  seller: { id: string; firstName: string; lastName: string };
  actual: number;
  target: number | null;
  cashAmount: number;
  creditAmount: number;
  cashCount: number;
  creditCount: number;
}

export interface SalesPerformance {
  period: string;
  companyActual: number;
  companyTarget: number | null;
  sellers: SellerStat[];
  canManage: boolean;
}

export interface UpsertTargetPayload {
  period: string;
  targetAmount: number;
}

export const salesApi = {
  // Orders
  listOrders: (): Promise<SaleOrder[]> =>
    apiClient.get('/sales/orders').then((r) => r.data),

  getOrder: (id: string): Promise<SaleOrder> =>
    apiClient.get(`/sales/orders/${id}`).then((r) => r.data),

  createOrder: (dto: CreateSaleOrderPayload): Promise<SaleOrder> =>
    apiClient.post('/sales/orders', dto).then((r) => r.data),

  confirmOrder: (id: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/confirm`).then((r) => r.data),

  cancelOrder: (id: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/cancel`).then((r) => r.data),

  // Credit approval
  listPendingApprovals: (): Promise<SaleOrder[]> =>
    apiClient.get('/sales/orders/pending-approvals').then((r) => r.data),

  markCreditViewed: (id: string): Promise<{ marked: boolean }> =>
    apiClient
      .post(`/sales/orders/${id}/credit-evaluation/viewed`)
      .then((r) => r.data),

  approveCredit: (id: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/approve`).then((r) => r.data),

  rejectCredit: (id: string, reason: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/reject`, { reason }).then((r) => r.data),

  getCreditEvaluation: (id: string): Promise<CreditEvaluation> =>
    apiClient.get(`/sales/orders/${id}/credit-evaluation`).then((r) => r.data),

  requestAdjustment: (id: string, dto: RequestAdjustmentPayload): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/request-adjustment`, dto).then((r) => r.data),

  addGuarantor: (id: string, dto: CreateGuarantorPayload): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/guarantors`, dto).then((r) => r.data),

  adjustOrder: (id: string, dto: { items?: CreateSaleOrderItem[]; installments?: number }): Promise<SaleOrder> =>
    apiClient.patch(`/sales/orders/${id}/adjust`, dto).then((r) => r.data),

  resubmitOrder: (id: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/resubmit`).then((r) => r.data),

  // Regenera el PDF de un presupuesto que quedó sin generar.
  retryQuotePdf: (id: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/quote-pdf/retry`).then((r) => r.data),

  /** `customerId` es obligatorio si el presupuesto se hizo sin cliente registrado. */
  convertQuote: (id: string, customerId?: string): Promise<SaleOrder> =>
    apiClient
      .post(`/sales/orders/${id}/convert`, customerId ? { customerId } : {})
      .then((r) => r.data),

  deliverOrder: (id: string): Promise<SaleOrder> =>
    apiClient.post(`/sales/orders/${id}/deliver`).then((r) => r.data),

  // Customers
  /** Todos los clientes: para los selectores. La lista de Clientes usa `pageCustomers`. */
  listCustomers: (): Promise<Customer[]> =>
    apiClient.get('/sales/customers').then((r) => r.data),

  /** Una página de clientes, buscada y ordenada en el servidor. */
  pageCustomers: (query: ListQuery): Promise<Paginated<Customer>> =>
    apiClient.get('/sales/customers/page', { params: query }).then((r) => r.data),

  getCustomer: (id: string): Promise<Customer> =>
    apiClient.get(`/sales/customers/${id}`).then((r) => r.data),

  createCustomer: (dto: CreateCustomerPayload): Promise<Customer> =>
    apiClient.post('/sales/customers', dto).then((r) => r.data),

  updateCustomer: (id: string, dto: UpdateCustomerPayload): Promise<Customer> =>
    apiClient.patch(`/sales/customers/${id}`, dto).then((r) => r.data),

  deleteCustomer: (id: string): Promise<void> =>
    apiClient.delete(`/sales/customers/${id}`).then((r) => r.data),

  // Calificación 6 manual: bloquea la aprobación de créditos nuevos.
  markCustomerUncollectible: (id: string, reason: string): Promise<Customer> =>
    apiClient
      .post(`/sales/customers/${id}/uncollectible`, { reason })
      .then((r) => r.data),

  clearCustomerUncollectible: (id: string): Promise<Customer> =>
    apiClient.delete(`/sales/customers/${id}/uncollectible`).then((r) => r.data),

  // Performance & targets
  getPerformance: (period: string): Promise<SalesPerformance> =>
    apiClient.get('/sales/performance', { params: { period } }).then((r) => r.data),

  setCompanyTarget: (dto: UpsertTargetPayload): Promise<void> =>
    apiClient.put('/sales/targets/company', dto).then(() => undefined),

  removeCompanyTarget: (period: string): Promise<void> =>
    apiClient.delete('/sales/targets/company', { params: { period } }).then(() => undefined),

  setSellerTarget: (userId: string, dto: UpsertTargetPayload): Promise<void> =>
    apiClient.put(`/sales/targets/sellers/${userId}`, dto).then(() => undefined),

  removeSellerTarget: (userId: string, period: string): Promise<void> =>
    apiClient.delete(`/sales/targets/sellers/${userId}`, { params: { period } }).then(() => undefined),
};

export const combosApi = {
  list: (onlyActive = false): Promise<SaleCombo[]> =>
    apiClient.get('/sales/combos', { params: onlyActive ? { onlyActive: 'true' } : undefined }).then((r) => r.data),

  get: (id: string): Promise<SaleCombo> =>
    apiClient.get(`/sales/combos/${id}`).then((r) => r.data),

  create: (dto: CreateComboPayload): Promise<SaleCombo> =>
    apiClient.post('/sales/combos', dto).then((r) => r.data),

  update: (id: string, dto: UpdateComboPayload): Promise<SaleCombo> =>
    apiClient.patch(`/sales/combos/${id}`, dto).then((r) => r.data),

  remove: (id: string): Promise<void> =>
    apiClient.delete(`/sales/combos/${id}`).then(() => undefined),
};
