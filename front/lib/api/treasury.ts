import { apiClient } from './client';
import type { PaymentMethod } from '../payment-methods';

export type FinancialAccountType = 'CASH' | 'BANK' | 'CARD_SETTLEMENT' | 'INVESTMENT';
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
  | 'PAYROLL';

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
  }): Promise<PayableAccounts> =>
    apiClient
      .get('/treasury/accounts/payable', {
        params: { paymentMethod: query.paymentMethod, branchId: query.branchId ?? undefined },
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
};
