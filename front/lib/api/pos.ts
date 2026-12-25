import type { PosViewMode } from '../pos-view-mode';
import type { CashCountInput, CashFundInput } from './treasury';
import { apiClient } from './client';
import type { BillingModality, FiscalReceipt } from './billing';
import type { SaleOrder } from './sales';

export type PosSessionStatus = 'OPEN' | 'CLOSED' | 'DISCREPANCY';

// Mirrors the Prisma PaymentMethod enum used by POST /pos/sales.
export type PosPaymentMethod = import('../payment-methods').PaymentMethod;

// /pos/sales and /pos/sales/history additionally include salePayments,
// which the generic SaleOrder type (sales.ts) doesn't declare.
export interface PosSaleOrder extends SaleOrder {
  salePayments: {
    id: string;
    amount: number;
    paymentMethod: PosPaymentMethod;
    /** Nombre del medio de pago del POS con que se cobró. */
    methodName?: string | null;
  }[];
}

export type PosPrintFormat = 'THERMAL_58' | 'THERMAL_80' | 'A4' | 'HALF_LETTER';

export interface PosTerminal {
  id: string;
  branchId: string;
  name: string;
  isActive: boolean;
  invoiceSeriesId: string | null;
  printFormat: PosPrintFormat;
  thermalPaperReportFileId: string | null;
  thermalPaperConservation: string | null;
  /** Caja de Tesorería donde entra el efectivo que cobra la terminal. */
  financialAccountId?: string | null;
  /** Vista fija del POS en esta caja; null = automática. */
  viewMode?: PosViewMode | null;
  branch: { id: string; name: string };
  thermalPaperReport: { id: string; originalName: string } | null;
}

/** Serie de facturas de la caja; `problem` dice por qué no puede numerar hoy. */
export interface PosInvoiceSeries {
  id: string;
  branchId: string;
  modality: BillingModality;
  establecimiento: string;
  puntoExpedicion: string;
  timbrado: string | null;
  rangeFrom: number;
  rangeTo: number;
  nextNumber: number;
  isInvoiceSeries: boolean;
  problem: string | null;
}

export interface PosSession {
  id: string;
  terminalId: string;
  cashierId: string;
  status: PosSessionStatus;
  openingCash: number;
  closingCash: number | null;
  expectedCash: number | null;
  difference: number | null;
  openedAt: string;
  closedAt: string | null;
  notes: string | null;
  /** La sesión de la caja de Tesorería que abrió el POS. */
  cashSessionId?: string | null;
  terminal: {
    id: string;
    name: string;
    branchId: string;
    invoiceSeriesId: string | null;
    printFormat: PosPrintFormat;
    thermalPaperConservation: string | null;
    /** Caja de Tesorería donde entra el efectivo. */
    financialAccountId?: string | null;
    viewMode?: PosViewMode | null;
  };
  cashier: { id: string; firstName: string; lastName: string };
}

/** La sesión abierta del cajero, con la serie con la que factura su caja. */
export interface ActivePosSession extends PosSession {
  invoiceSeries: PosInvoiceSeries | null;
}

/** Medio de pago del POS de la empresa: el tipo define la factura y la cuenta de Tesorería. */
export interface PosPaymentOption {
  id: string;
  name: string;
  type: PosPaymentMethod;
  isActive: boolean;
  position: number;
}

export interface PosPaymentOptionPayload {
  name?: string;
  type?: PosPaymentMethod;
  isActive?: boolean;
}

/** Cómo viene la caja antes del arqueo de cierre. */
export interface PosClosingPreview {
  openingCash: number;
  cashIn: number;
  cashOut: number;
  expectedCash: number;
  outflows: {
    kind: 'WITHDRAWAL' | 'EXPENSE';
    reason: string;
    amount: number;
    status: 'PENDING' | 'APPROVED' | 'REJECTED';
  }[];
}

export interface CreatePosTerminalPayload {
  branchId: string;
  name: string;
}

export interface UpdatePosTerminalPayload {
  name?: string;
  isActive?: boolean;
  invoiceSeriesId?: string | null;
  printFormat?: PosPrintFormat;
  thermalPaperReportFileId?: string | null;
  thermalPaperConservation?: string | null;
  financialAccountId?: string | null;
  viewMode?: PosViewMode | null;
}

export interface OpenPosSessionPayload extends Pick<CashCountInput, 'count'> {
  terminalId: string;
  openingCash: number;
  fund?: CashFundInput;
}

export interface ClosePosSessionPayload extends Pick<CashCountInput, 'count'> {
  closingCash: number;
  notes?: string;
  keep?: number;
  depositAccountId?: string;
}

export interface CreatePosSaleItem {
  productId?: string;
  description?: string;
  quantity: number;
  unitPrice: number;
  // Depósito del que sale el ítem — obligatorio para ítems con producto.
  warehouseId?: string;
  serialNumbers?: string[];
  presentationId?: string;
  cut?: { length?: number; width?: number; height?: number };
}

export interface CreatePosSalePayment {
  amount: number;
  methodId: string;
  reference?: string;
}

export interface CreatePosSalePayload {
  customerId?: string;
  items: CreatePosSaleItem[];
  payments: CreatePosSalePayment[];
  /** Número de la hoja del talonario, si la caja factura con talonario. */
  documentNumber?: number;
}

/** Lo que se imprime de la factura de una venta de caja. */
export interface PosReceipt extends FiscalReceipt {
  copy: boolean;
  terminalName: string;
  cashierName: string;
  printFormat: PosPrintFormat;
  paperConservation: string | null;
  payments: { paymentMethod: PosPaymentMethod; methodName?: string | null; amount: number }[];
  change: number;
}

export interface PosSaleResult {
  saleOrderId: string;
  /** null si la venta quedó registrada pero no se pudo armar el comprobante. */
  receipt: PosReceipt | null;
}

export const posApi = {
  // Terminals
  listTerminals: (): Promise<PosTerminal[]> =>
    apiClient.get('/pos/terminals').then((r) => r.data),

  createTerminal: (dto: CreatePosTerminalPayload): Promise<PosTerminal> =>
    apiClient.post('/pos/terminals', dto).then((r) => r.data),

  updateTerminal: (id: string, dto: UpdatePosTerminalPayload): Promise<PosTerminal> =>
    apiClient.patch(`/pos/terminals/${id}`, dto).then((r) => r.data),

  // Sessions
  listPaymentMethods: (): Promise<PosPaymentOption[]> =>
    apiClient.get('/pos/payment-methods').then((r) => r.data),

  createPaymentMethod: (dto: { name: string; type: PosPaymentMethod }): Promise<PosPaymentOption> =>
    apiClient.post('/pos/payment-methods', dto).then((r) => r.data),

  updatePaymentMethod: (id: string, dto: PosPaymentOptionPayload): Promise<PosPaymentOption> =>
    apiClient.patch(`/pos/payment-methods/${id}`, dto).then((r) => r.data),

  closingPreview: (sessionId: string): Promise<PosClosingPreview> =>
    apiClient.get(`/pos/sessions/${sessionId}/closing`).then((r) => r.data),

  getActiveSession: (): Promise<ActivePosSession | null> =>
    apiClient.get('/pos/sessions/active').then((r) => r.data),

  openSession: (dto: OpenPosSessionPayload): Promise<PosSession> =>
    apiClient.post('/pos/sessions', dto).then((r) => r.data),

  closeSession: (id: string, dto: ClosePosSessionPayload): Promise<PosSession> =>
    apiClient.post(`/pos/sessions/${id}/close`, dto).then((r) => r.data),

  listSessions: (filters: { terminalId?: string; status?: PosSessionStatus } = {}): Promise<PosSession[]> =>
    apiClient.get('/pos/sessions', { params: filters }).then((r) => r.data),

  // Sales
  createSale: (dto: CreatePosSalePayload): Promise<PosSaleResult> =>
    apiClient.post('/pos/sales', dto).then((r) => r.data),

  /** Reimpresión: el servidor siempre la marca como COPIA. */
  reprintReceipt: (saleOrderId: string): Promise<PosReceipt> =>
    apiClient.get(`/pos/sales/${saleOrderId}/receipt`).then((r) => r.data),

  listSessionSales: (sessionId: string): Promise<PosSaleOrder[]> =>
    apiClient.get('/pos/sales', { params: { sessionId } }).then((r) => r.data),

  listSalesHistory: (filters: { terminalId?: string; from?: string; to?: string } = {}): Promise<PosSaleOrder[]> =>
    apiClient.get('/pos/sales/history', { params: filters }).then((r) => r.data),
};
