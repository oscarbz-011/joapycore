import { apiClient } from './client';
import type { PaymentMethod } from '../payment-methods';

export type FinancialAccountType = 'CASH' | 'BANK' | 'CARD_SETTLEMENT' | 'INVESTMENT' | 'PETTY_CASH';
export type TreasuryDirection = 'IN' | 'OUT';
export type TreasurySource =
  | 'OPENING'
  | 'TRANSFER'
  | 'ADJUSTMENT'
  | 'SALE_PAYMENT'
  | 'DOWN_PAYMENT'
  | 'PAYMENT_RECORD'
  | 'PAYMENT_RECEIPT'
  | 'LOAN_ADVANCE'
  | 'SUPPLIER_PAYMENT'
  | 'BILLING_REFUND'
  | 'PAYROLL'
  | 'CASH_COUNT'
  | 'CASH_OUTFLOW'
  | 'CASH_FUND'
  | 'CASH_DEPOSIT'
  | 'PETTY_CASH_EXPENSE'
  | 'PETTY_CASH_ADVANCE'
  | 'PETTY_CASH_RETURN'
  | 'PETTY_CASH_COUNT';

// Los montos llegan como texto (Decimal) para no perder precisión.
export interface FinancialAccount {
  id: string;
  name: string;
  type: FinancialAccountType;
  branchId: string | null;
  currency: string;
  bankName: string | null;
  accountNumber: string | null;
  openingBalance: string;
  openingDate: string;
  balance: string;
  isActive: boolean;
  branch: { id: string; name: string } | null;
}

export interface TreasuryMovement {
  id: string;
  accountId: string;
  direction: TreasuryDirection;
  amount: string;
  exchangeRate: string;
  baseAmount: string;
  valueDate: string;
  sourceType: TreasurySource;
  sourceId: string;
  transferId: string | null;
  reference: string | null;
  description: string | null;
  paymentMethod: PaymentMethod | null;
  createdAt: string;
}

export interface PayableAccount {
  id: string;
  name: string;
  type: FinancialAccountType;
  currency: string;
  branchId: string | null;
}

export interface PayableAccounts {
  accounts: PayableAccount[];
  defaultAccountId: string | null;
  /** Al cobrar efectivo: si hace falta caja abierta y cuál tiene quien cobra. */
  till?: {
    required: boolean;
    session: { id: string; accountId: string; accountName: string } | null;
  };
}

export type CashSessionStatus = 'OPEN' | 'CLOSED' | 'DISCREPANCY';
export type CashOutflowMode = 'PERMISSION' | 'APPROVAL';
export type CashOutflowKind = 'WITHDRAWAL' | 'EXPENSE';
export type CashOutflowStatus = 'PENDING' | 'APPROVED' | 'REJECTED';
export type CashDepositStatus = 'PENDING' | 'CONFIRMED' | 'REJECTED';

export interface Person {
  id: string;
  firstName: string;
  lastName: string;
}

export interface CashSettings {
  requireCashSession: boolean;
  cashOutflowMode: CashOutflowMode;
}

export interface CashRegister {
  id: string;
  name: string;
  currency: string;
  balance: string;
  branch: { id: string; name: string } | null;
  /** Cajeros que tienen asignada esta caja (varios, por turnos). */
  cashiers: Person[];
  session: {
    id: string;
    openedAt: string;
    openedFromPos: boolean;
    openedBy: Person | null;
  } | null;
}

export interface AssignedRegister {
  id: string;
  name: string;
  currency: string;
  branch: { id: string; name: string } | null;
}

/** La caja del usuario; el Owner puede abrir cualquiera. */
export interface MyCashRegister {
  owner: boolean;
  account: AssignedRegister | null;
}

export interface Cashier {
  id: string;
  firstName: string;
  lastName: string;
  branch: { id: string; name: string } | null;
  assignment: {
    account: AssignedRegister;
    assignedAt: string;
    assignedBy: Person | null;
  } | null;
  openSession: { id: string; account: { id: string; name: string } } | null;
}

export interface CashCountLine {
  kind: 'BILL' | 'COIN';
  value: string;
  quantity: number;
}

export interface CashCountInput {
  count?: { kind: 'BILL' | 'COIN'; value: number; quantity: number }[];
  declared?: number;
  note?: string;
}

export interface CashFundInput {
  amount: number;
  fromAccountId?: string;
  origin?: string;
}

export interface CashCounterpart {
  id: string;
  name: string;
  type: FinancialAccountType;
  currency: string;
  branch: { id: string; name: string } | null;
}

export interface CashSession {
  id: string;
  account: { id: string; name: string; currency: string; branchId: string | null; balance: string };
  status: CashSessionStatus;
  openedFromPos: boolean;
  openedAt: string;
  openedBy: Person | null;
  openingExpected: string;
  openingDeclared: string;
  openingNote: string | null;
  openingCount: CashCountLine[] | null;
  fundAmount: string | null;
  fundOrigin: string | null;
  closedAt: string | null;
  closedBy: Person | null;
  closingExpected: string | null;
  closingDeclared: string | null;
  difference: string | null;
  closingNote: string | null;
  closingCount: CashCountLine[] | null;
  keptAmount: string | null;
  depositAmount: string | null;
  deposit: {
    id: string;
    status: CashDepositStatus;
    receivedAmount: string | null;
    difference: string | null;
    decidedAt: string | null;
    decisionNote: string | null;
  } | null;
}

/** Efectivo que sale de una caja al cerrarla y espera que Tesorería confirme que llegó. */
export interface CashDeposit {
  id: string;
  sessionId: string;
  fromAccount: { id: string; name: string };
  toAccount: { id: string; name: string };
  currency: string;
  amount: string;
  status: CashDepositStatus;
  sentAt: string;
  sentBy: Person | null;
  receivedAmount: string | null;
  difference: string | null;
  decidedAt: string | null;
  decidedBy: Person | null;
  decisionNote: string | null;
}

export interface CashSessionSummary extends CashSession {
  totalIn: string;
  totalOut: string;
  expected: string | null;
}

export interface CashOutflow {
  id: string;
  sessionId: string;
  account: { id: string; name: string; currency: string };
  kind: CashOutflowKind;
  amount: string;
  reason: string;
  status: CashOutflowStatus;
  requestedAt: string;
  requestedBy: Person | null;
  decidedAt: string | null;
  decidedBy: Person | null;
  decisionNote: string | null;
}

export interface CashSessionMovement extends TreasuryMovement {
  account: { id: string; name: string; type: FinancialAccountType };
}

export interface CashSessionCollection {
  paymentMethod: PaymentMethod;
  count: number;
  total: string;
}

export interface CashSessionDetail extends CashSessionSummary {
  movements: CashSessionMovement[];
  outflows: CashOutflow[];
  collections: CashSessionCollection[];
  fundAccount: { id: string; name: string } | null;
  depositAccount: { id: string; name: string } | null;
}

export interface CurrencyInfo {
  code: string;
  name: string;
  symbol: string;
  decimals: number;
}

export interface TreasurySettings {
  baseCurrency: string;
  enabledCurrencies: string[];
  currencies: CurrencyInfo[];
}

export interface ExchangeRate {
  id: string;
  currency: string;
  date: string;
  rate: string;
}

export interface AccountDefault {
  id: string;
  paymentMethod: PaymentMethod;
  branchId: string | null;
  accountId: string;
  branch: { id: string; name: string } | null;
  account: { id: string; name: string; currency: string };
}

export interface CreateAccountPayload {
  name: string;
  type: FinancialAccountType;
  branchId?: string;
  currency: string;
  bankName?: string;
  accountNumber?: string;
  openingBalance?: number;
  openingDate: string;
  openingExchangeRate?: number;
}

export interface UpdateAccountPayload {
  name?: string;
  branchId?: string | null;
  bankName?: string | null;
  accountNumber?: string | null;
  isActive?: boolean;
}

export interface TransferPayload {
  fromAccountId: string;
  toAccountId: string;
  amount: number;
  toAmount?: number;
  date: string;
  reference?: string;
  description?: string;
}

export interface TransferResult {
  transferId: string;
  amount: string;
  toAmount: string;
  exchangeDifference: string;
}

export interface AdjustmentPayload {
  accountId: string;
  direction: TreasuryDirection;
  amount: number;
  date: string;
  reason: string;
}

export const treasuryApi = {
  listAccounts: (): Promise<FinancialAccount[]> =>
    apiClient.get('/treasury/accounts').then((r) => r.data),

  getAccount: (id: string): Promise<FinancialAccount> =>
    apiClient.get(`/treasury/accounts/${id}`).then((r) => r.data),

  listMovements: (
    id: string,
    range: { from?: string; to?: string } = {},
  ): Promise<TreasuryMovement[]> =>
    apiClient.get(`/treasury/accounts/${id}/movements`, { params: range }).then((r) => r.data),

  payableAccounts: (query: {
    paymentMethod: PaymentMethod;
    branchId?: string | null;
    direction?: TreasuryDirection;
  }): Promise<PayableAccounts> =>
    apiClient
      .get('/treasury/accounts/payable', {
        params: {
          paymentMethod: query.paymentMethod,
          branchId: query.branchId ?? undefined,
          direction: query.direction,
        },
      })
      .then((r) => r.data),

  createAccount: (dto: CreateAccountPayload): Promise<FinancialAccount> =>
    apiClient.post('/treasury/accounts', dto).then((r) => r.data),

  updateAccount: (id: string, dto: UpdateAccountPayload): Promise<FinancialAccount> =>
    apiClient.patch(`/treasury/accounts/${id}`, dto).then((r) => r.data),

  transfer: (dto: TransferPayload): Promise<TransferResult> =>
    apiClient.post('/treasury/transfers', dto).then((r) => r.data),

  adjust: (dto: AdjustmentPayload): Promise<unknown> =>
    apiClient.post('/treasury/adjustments', dto).then((r) => r.data),

  getSettings: (): Promise<TreasurySettings> =>
    apiClient.get('/treasury/settings').then((r) => r.data),

  updateSettings: (enabledCurrencies: string[]): Promise<TreasurySettings> =>
    apiClient.patch('/treasury/settings', { enabledCurrencies }).then((r) => r.data),

  listRates: (filters: { currency?: string; from?: string; to?: string } = {}): Promise<ExchangeRate[]> =>
    apiClient.get('/treasury/exchange-rates', { params: filters }).then((r) => r.data),

  effectiveRate: (currency: string, date: string): Promise<{ currency: string; date: string; rate: string } | null> =>
    apiClient
      .get(`/treasury/exchange-rates/${currency}/${date}`)
      .then((r) => (r.data === '' ? null : r.data)),

  upsertRate: (dto: { currency: string; date: string; rate: number }): Promise<ExchangeRate> =>
    apiClient.post('/treasury/exchange-rates', dto).then((r) => r.data),

  listDefaults: (): Promise<AccountDefault[]> =>
    apiClient.get('/treasury/defaults').then((r) => r.data),

  setDefault: (dto: { paymentMethod: PaymentMethod; branchId?: string; accountId: string }): Promise<AccountDefault> =>
    apiClient.put('/treasury/defaults', dto).then((r) => r.data),

  removeDefault: (id: string): Promise<void> =>
    apiClient.delete(`/treasury/defaults/${id}`).then(() => undefined),

  cashSettings: (): Promise<CashSettings> =>
    apiClient.get('/treasury/cash/settings').then((r) => r.data),

  updateCashSettings: (dto: Partial<CashSettings>): Promise<CashSettings> =>
    apiClient.patch('/treasury/cash/settings', dto).then((r) => r.data),

  cashRegisters: (): Promise<CashRegister[]> =>
    apiClient.get('/treasury/cash/registers').then((r) => r.data),

  myCashRegister: (): Promise<MyCashRegister> =>
    apiClient.get('/treasury/cash/cashiers/me').then((r) => r.data),

  cashiers: (): Promise<Cashier[]> => apiClient.get('/treasury/cash/cashiers').then((r) => r.data),

  assignCashier: (userId: string, accountId: string): Promise<unknown> =>
    apiClient.put(`/treasury/cash/cashiers/${userId}`, { accountId }).then((r) => r.data),

  unassignCashier: (userId: string): Promise<unknown> =>
    apiClient.delete(`/treasury/cash/cashiers/${userId}`).then((r) => r.data),

  myCashSession: (): Promise<CashSessionSummary | null> =>
    apiClient.get('/treasury/cash/sessions/mine').then((r) => (r.data === '' ? null : r.data)),

  cashSessions: (filters: { accountId?: string; status?: CashSessionStatus } = {}): Promise<CashSession[]> =>
    apiClient.get('/treasury/cash/sessions', { params: filters }).then((r) => r.data),

  cashSession: (id: string): Promise<CashSessionDetail> =>
    apiClient.get(`/treasury/cash/sessions/${id}`).then((r) => r.data),

  cashCounterparts: (accountId: string): Promise<CashCounterpart[]> =>
    apiClient.get(`/treasury/cash/registers/${accountId}/counterparts`).then((r) => r.data),
  openCashSession: (
    dto: CashCountInput & { accountId: string; fund?: CashFundInput },
  ): Promise<CashSessionSummary> =>
    apiClient.post('/treasury/cash/sessions', dto).then((r) => r.data),

  closeCashSession: (
    id: string,
    dto: CashCountInput & { keep?: number; depositAccountId?: string },
  ): Promise<CashSessionDetail> =>
    apiClient.post(`/treasury/cash/sessions/${id}/close`, dto).then((r) => r.data),

  registerCashOutflow: (
    sessionId: string,
    dto: { kind: CashOutflowKind; amount: number; reason: string },
  ): Promise<CashOutflow> =>
    apiClient.post(`/treasury/cash/sessions/${sessionId}/outflows`, dto).then((r) => r.data),

  pendingCashOutflows: (): Promise<CashOutflow[]> =>
    apiClient.get('/treasury/cash/outflows/pending').then((r) => r.data),

  decideCashOutflow: (id: string, approve: boolean, note?: string): Promise<CashOutflow> =>
    apiClient
      .post(`/treasury/cash/outflows/${id}/${approve ? 'approve' : 'reject'}`, { note })
      .then((r) => r.data),

  cashDeposits: (status?: CashDepositStatus): Promise<CashDeposit[]> =>
    apiClient.get('/treasury/cash/deposits', { params: status ? { status } : {} }).then((r) => r.data),

  confirmCashDeposit: (id: string, dto: { receivedAmount?: number; note?: string }): Promise<CashDeposit> =>
    apiClient.post(`/treasury/cash/deposits/${id}/confirm`, dto).then((r) => r.data),

  rejectCashDeposit: (id: string, note: string): Promise<CashDeposit> =>
    apiClient.post(`/treasury/cash/deposits/${id}/reject`, { note }).then((r) => r.data),
};
