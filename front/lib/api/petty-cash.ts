import { apiClient, LONG_REQUEST_TIMEOUT_MS } from './client';
import type { CashCountLine, CashCounterpart, Person } from './treasury';

export type PettyCashReceiptType = 'INVOICE' | 'TICKET' | 'RECEIPT' | 'NONE';
export type PettyCashExpenseStatus =
  | 'PENDING_APPROVAL'
  | 'RECORDED'
  | 'REJECTED'
  | 'SUBMITTED'
  | 'ACCEPTED'
  | 'REFUSED'
  | 'RETURNED';
export type PettyCashAdvanceStatus = 'OPEN' | 'SETTLED' | 'CLOSED_WITH_DIFFERENCE';
export type PettyCashSettlementStatus = 'SUBMITTED' | 'REVIEWED';

export interface PettyCashSettings {
  enabled: boolean;
  maxPerBranch: number;
  photoRequired: boolean;
  advanceHours: number;
}

export interface ExpenseCategory {
  id: string;
  name: string;
  isActive: boolean;
}

export interface PettyCashFund {
  id: string;
  accountId: string;
  name: string;
  branch: { id: string; name: string } | null;
  currency: string;
  isActive: boolean;
  custodian: Person;
  fixedAmount: string;
  expenseCap: string | null;
  balance: string;
  unreimbursed: string;
  recorded: string;
  submitted: string;
  refused: string;
  pendingApproval: string;
  pendingApprovalCount: number;
  advancesOutstanding: string;
  openAdvances: number;
  gap: string;
}

export interface PettyCashExpense {
  id: string;
  fundId: string;
  advance: { id: string; purpose: string; recipient: Person | null } | null;
  category: { id: string; name: string };
  date: string;
  amount: string;
  description: string;
  supplierName: string | null;
  supplierRuc: string | null;
  receiptType: PettyCashReceiptType;
  receiptNumber: string | null;
  timbrado: string | null;
  taxed10: string;
  taxed5: string;
  exempt: string;
  receiptFileId: string | null;
  status: PettyCashExpenseStatus;
  createdAt: string;
  createdBy: Person | null;
  decidedAt: string | null;
  decidedBy: Person | null;
  decisionNote: string | null;
  settlement: { id: string; number: number } | null;
  reviewNote: string | null;
}

export interface PettyCashAdvance {
  id: string;
  fund: { id: string; name: string };
  recipient: Person | null;
  amount: string;
  purpose: string;
  dueAt: string;
  overdue: boolean;
  status: PettyCashAdvanceStatus;
  spent: string;
  outstanding: string;
  returnedAmount: string | null;
  difference: string | null;
  createdAt: string;
  createdBy: Person | null;
  settledAt: string | null;
  settledBy: Person | null;
  settleNote: string | null;
}

export interface PettyCashAdvanceDetail extends PettyCashAdvance {
  expenses: PettyCashExpense[];
}

export interface PettyCashSettlement {
  id: string;
  fund: { id: string; name: string };
  number: number;
  status: PettyCashSettlementStatus;
  total: string;
  acceptedTotal: string | null;
  refusedTotal: string | null;
  submittedAt: string;
  submittedBy: Person | null;
  reviewedAt: string | null;
  reviewedBy: Person | null;
}

export interface PettyCashSettlementDetail extends PettyCashSettlement {
  reviewNote: string | null;
  replenishAccountId: string | null;
  expenses: PettyCashExpense[];
}

export interface PettyCashCount {
  id: string;
  count: CashCountLine[];
  counted: string;
  expected: string;
  difference: string;
  pendingTotal: string;
  advancesTotal: string;
  note: string | null;
  countedAt: string;
  countedBy: Person | null;
}

export interface CreateFundPayload {
  name: string;
  branchId?: string;
  custodianId: string;
  fixedAmount: number;
  expenseCap?: number;
  fromAccountId: string;
}

export interface UpdateFundPayload {
  custodianId?: string;
  expenseCap?: number | null;
}

export interface CreateExpensePayload {
  advanceId?: string;
  categoryId: string;
  date: string;
  amount: number;
  description: string;
  supplierName?: string;
  supplierRuc?: string;
  receiptType: PettyCashReceiptType;
  receiptNumber?: string;
  timbrado?: string;
  taxed10?: number;
  taxed5?: number;
  exempt?: number;
  receiptFileId?: string;
}

export interface SettlementDecision {
  expenseId: string;
  accept: boolean;
  note?: string;
}

export interface CountLinePayload {
  kind: 'BILL' | 'COIN';
  value: number;
  quantity: number;
}

const BASE = '/treasury/petty-cash';

export const pettyCashApi = {
  settings: (): Promise<PettyCashSettings> => apiClient.get(`${BASE}/settings`).then((r) => r.data),

  updateSettings: (dto: Partial<PettyCashSettings>): Promise<PettyCashSettings> =>
    apiClient.patch(`${BASE}/settings`, dto).then((r) => r.data),

  categories: (): Promise<ExpenseCategory[]> => apiClient.get(`${BASE}/categories`).then((r) => r.data),

  createCategory: (name: string): Promise<ExpenseCategory> =>
    apiClient.post(`${BASE}/categories`, { name }).then((r) => r.data),

  updateCategory: (id: string, dto: { name?: string; isActive?: boolean }): Promise<ExpenseCategory> =>
    apiClient.patch(`${BASE}/categories/${id}`, dto).then((r) => r.data),

  uploadReceipt: (file: File): Promise<{ id: string; originalName: string }> => {
    const form = new FormData();
    form.append('file', file);
    return apiClient
      .post(`${BASE}/receipts`, form, {
        headers: { 'Content-Type': 'multipart/form-data' },
        timeout: LONG_REQUEST_TIMEOUT_MS,
      })
      .then((r) => r.data);
  },

  receipt: (expenseId: string): Promise<Blob> =>
    apiClient
      .get(`${BASE}/expenses/${expenseId}/receipt`, { responseType: 'blob', timeout: LONG_REQUEST_TIMEOUT_MS })
      .then((r) => r.data),

  people: (): Promise<Person[]> => apiClient.get(`${BASE}/people`).then((r) => r.data),

  funds: (): Promise<PettyCashFund[]> => apiClient.get(BASE).then((r) => r.data),

  fund: (id: string): Promise<PettyCashFund> => apiClient.get(`${BASE}/${id}`).then((r) => r.data),

  createFund: (dto: CreateFundPayload): Promise<PettyCashFund> =>
    apiClient.post(BASE, dto).then((r) => r.data),

  updateFund: (id: string, dto: UpdateFundPayload): Promise<PettyCashFund> =>
    apiClient.patch(`${BASE}/${id}`, dto).then((r) => r.data),

  expenses: (fundId: string, status?: PettyCashExpenseStatus): Promise<PettyCashExpense[]> =>
    apiClient.get(`${BASE}/${fundId}/expenses`, { params: status ? { status } : {} }).then((r) => r.data),

  createExpense: (fundId: string, dto: CreateExpensePayload): Promise<PettyCashExpense> =>
    apiClient.post(`${BASE}/${fundId}/expenses`, dto).then((r) => r.data),

  approvals: (): Promise<PettyCashExpense[]> => apiClient.get(`${BASE}/approvals`).then((r) => r.data),

  approveExpense: (id: string): Promise<PettyCashExpense> =>
    apiClient.post(`${BASE}/expenses/${id}/approve`).then((r) => r.data),

  rejectExpense: (id: string, note: string): Promise<PettyCashExpense> =>
    apiClient.post(`${BASE}/expenses/${id}/reject`, { note }).then((r) => r.data),

  returnExpense: (id: string): Promise<PettyCashExpense> =>
    apiClient.post(`${BASE}/expenses/${id}/return`).then((r) => r.data),

  advances: (fundId: string, status?: PettyCashAdvanceStatus): Promise<PettyCashAdvance[]> =>
    apiClient.get(`${BASE}/${fundId}/advances`, { params: status ? { status } : {} }).then((r) => r.data),

  openAdvances: (): Promise<PettyCashAdvance[]> => apiClient.get(`${BASE}/advances`).then((r) => r.data),

  advance: (id: string): Promise<PettyCashAdvanceDetail> =>
    apiClient.get(`${BASE}/advances/${id}`).then((r) => r.data),

  createAdvance: (
    fundId: string,
    dto: { recipientId: string; amount: number; purpose: string },
  ): Promise<PettyCashAdvance> => apiClient.post(`${BASE}/${fundId}/advances`, dto).then((r) => r.data),

  settleAdvance: (id: string, dto: { returnedAmount: number; note?: string }): Promise<PettyCashAdvanceDetail> =>
    apiClient.post(`${BASE}/advances/${id}/settle`, dto).then((r) => r.data),

  settlements: (query: { fundId?: string; status?: PettyCashSettlementStatus }): Promise<PettyCashSettlement[]> =>
    apiClient.get(`${BASE}/settlements`, { params: query }).then((r) => r.data),

  settlement: (id: string): Promise<PettyCashSettlementDetail> =>
    apiClient.get(`${BASE}/settlements/${id}`).then((r) => r.data),

  submitSettlement: (fundId: string): Promise<PettyCashSettlementDetail> =>
    apiClient.post(`${BASE}/${fundId}/settlements`).then((r) => r.data),

  reviewSettlement: (
    id: string,
    dto: { decisions: SettlementDecision[]; fromAccountId?: string; note?: string },
  ): Promise<PettyCashSettlementDetail> =>
    apiClient.post(`${BASE}/settlements/${id}/review`, dto).then((r) => r.data),

  sources: (fundId: string): Promise<CashCounterpart[]> =>
    apiClient.get(`${BASE}/${fundId}/sources`).then((r) => r.data),

  counts: (fundId: string): Promise<PettyCashCount[]> =>
    apiClient.get(`${BASE}/${fundId}/counts`).then((r) => r.data),

  count: (fundId: string, dto: { count: CountLinePayload[]; note?: string }): Promise<PettyCashCount> =>
    apiClient.post(`${BASE}/${fundId}/counts`, dto).then((r) => r.data),
};
