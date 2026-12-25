import type { QuantityValue } from '@/lib/quantity';
import { apiClient } from "./client";

export type LoanStatus = "ACTIVE" | "PAID" | "CANCELLED";
export type InstallmentStatus = "PENDING" | "PARTIAL" | "PAID" | "OVERDUE";

export interface InstallmentInterestCharge {
  id: string;
  // Decimal de Prisma serializado como string — convertir con Number() antes de usar.
  amount: number | string;
  component: { name: string };
}

/** Recargo ya cobrado, tal como quedó en el recibo. */
export interface InstallmentCollectedCharge {
  id: string;
  amountApplied: number | string;
  componentName: string | null;
  receipt: { receiptNumber: string; issuedAt: string };
}

export interface Installment {
  id: string;
  loanId: string;
  number: number;
  dueDate: string;
  amount: number;
  paidAmount: number;
  paidAt: string | null;
  // Fecha efectiva de pago (puede diferir de paidAt si se cargó con fecha
  // pasada) — la relevante para calcular puntualidad en el historial crediticio.
  paymentDate: string | null;
  status: InstallmentStatus;
  notes: string | null;
  // Cargos de interés/mora vigentes (todavía no cobrados) — solo presente
  // cuando el endpoint los incluye (getLoan/getLoanByOrder).
  interestCharges?: InstallmentInterestCharge[];
  receiptItems?: InstallmentCollectedCharge[];
}

export interface LoanOrderItem {
  id: string;
  quantity: QuantityValue;
  description: string | null;
  product: { id: string; name: string; model: string | null } | null;
}

export interface Loan {
  id: string;
  tenantId: string;
  saleOrderId: string;
  customerId: string;
  principal: number;
  interestRate: number;
  totalAmount: number;
  totalInstallments: number;
  status: LoanStatus;
  createdAt: string;
  customer: { id: string; firstName: string; lastName: string };
  saleOrder: {
    id: string;
    orderDate: string;
    branchId: string | null;
    items: LoanOrderItem[];
    invoice?: {
      id: string;
      invoicePrefix: string | null;
      invoiceNumber: string | null;
      issuedAt: string | null;
    } | null;
  };
  installments: Installment[];
  moraPolicy?: {
    graceDays: number;
    components: Array<{
      name: string;
      frequency: "ONE_TIME" | "DAILY" | "MONTHLY";
      percentage: number;
    }>;
  };
}

export interface PayInstallmentPayload {
  amount: number;
  paymentMethod: string;
  paymentDate?: string;
  paymentReference?: string;
  notes?: string;
  financialAccountId?: string;
}

export interface PayInstallmentsPayload {
  items: { installmentId: string; amount: number }[];
  paymentMethod: string;
  paymentDate?: string;
  paymentReference?: string;
  notes?: string;
  financialAccountId?: string;
}

export interface PayCustomerInstallmentsPayload extends PayInstallmentsPayload {
  // Un recibo por venta en lugar de uno solo con todas las cuotas.
  separateReceipts?: boolean;
}

export type PaymentReceiptItemKind = "PRINCIPAL" | "INTEREST_COMPONENT";

export interface PaymentReceiptItem {
  id: string;
  installmentId: string;
  installmentNumber: number;
  amountApplied: number;
  kind: PaymentReceiptItemKind;
  componentName: string | null;
}

export interface PaymentReceiptTenant {
  razonSocial: string | null;
  nombreFantasia: string | null;
  ruc: string | null;
  address: string | null;
  numeroCasa: string | null;
  city: string | null;
  phone: string | null;
  logoFileId: string | null;
}

export interface PaymentReceipt {
  id: string;
  receiptNumber: string;
  establecimiento: string;
  puntoExpedicion: string;
  sequential: number;
  totalAmount: number;
  paymentMethod: string;
  paymentReference: string | null;
  issuedAt: string;
  pdfFileId: string | null;
  items: PaymentReceiptItem[];
  // Null si el recibo cubre cuotas de más de una venta.
  loan: { id: string; saleOrderId: string } | null;
  customer: {
    id: string;
    firstName: string;
    lastName: string;
    customerCode: string | null;
    documentType: string | null;
    documentNumber: string | null;
  };
  branch: { id: string; name: string; city: string | null } | null;
  collectedBy: { id: string; firstName: string; lastName: string } | null;
  tenant: PaymentReceiptTenant;
  // Factura aparte generada si el cobro incluyó intereses/mora — null si el
  // cobro fue solo capital.
  interestInvoice: {
    id: string;
    pdfFileId: string | null;
    invoiceNumber: string | null;
    invoicePrefix: string | null;
  } | null;
}

export const financeApi = {
  listLoans: (): Promise<Loan[]> =>
    apiClient.get("/finance/loans").then((r) => r.data),

  getLoan: (id: string): Promise<Loan> =>
    apiClient.get(`/finance/loans/${id}`).then((r) => r.data),

  getLoanByOrder: (saleOrderId: string): Promise<Loan> =>
    apiClient.get(`/finance/loans/by-order/${saleOrderId}`).then((r) => r.data),

  getOverdueInstallments: (): Promise<
    (Installment & { loan: Pick<Loan, "id" | "customer"> })[]
  > => apiClient.get("/finance/loans/overdue-installments").then((r) => r.data),

  payInstallment: (
    installmentId: string,
    dto: PayInstallmentPayload,
  ): Promise<{ installment: Installment; receipt: PaymentReceipt }> =>
    apiClient
      .post(`/finance/loans/installments/${installmentId}/pay`, dto)
      .then((r) => r.data),

  payInstallments: (
    loanId: string,
    dto: PayInstallmentsPayload,
  ): Promise<{ loan: Loan; receipt: PaymentReceipt }> =>
    apiClient
      .post(`/finance/loans/${loanId}/pay-installments`, dto)
      .then((r) => r.data),

  // Préstamos vigentes del cliente, del más viejo al más nuevo.
  getLoansByCustomer: (customerId: string): Promise<Loan[]> =>
    apiClient.get(`/finance/loans/by-customer/${customerId}`).then((r) => r.data),

  payCustomerInstallments: (
    customerId: string,
    dto: PayCustomerInstallmentsPayload,
  ): Promise<{ receipts: PaymentReceipt[] }> =>
    apiClient
      .post(`/finance/loans/by-customer/${customerId}/pay-installments`, dto)
      .then((r) => r.data),

  getReceipt: (id: string): Promise<PaymentReceipt> =>
    apiClient.get(`/finance/loans/receipts/${id}`).then((r) => r.data),

  getReceiptForInstallment: (installmentId: string): Promise<PaymentReceipt> =>
    apiClient
      .get(`/finance/loans/installments/${installmentId}/receipt`)
      .then((r) => r.data),

  // Regenera los PDFs que hayan quedado sin generar en un cobro (recibo y
  // factura de intereses).
  retryReceiptPdf: (receiptId: string): Promise<PaymentReceipt> =>
    apiClient
      .post(`/finance/loans/receipts/${receiptId}/pdf/retry`)
      .then((r) => r.data),
};
