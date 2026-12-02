import { apiClient } from './client';
import type { SentPassword } from './users';

export type AccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

interface Person {
  id: string;
  firstName: string;
  lastName: string;
}

export interface AccessRequestEmployee {
  id: string;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  documentType: 'CI' | 'RUC' | 'PASSPORT';
  documentNumber: string;
  personalEmail: string | null;
  hireDate: string;
  isActive: boolean;
  position: string | null;
  area: string | null;
  branch: string | null;
}

export interface AccessRequest {
  id: string;
  status: AccessRequestStatus;
  /** El de la cuenta: lo asigna quien aprueba. */
  email: string | null;
  note: string | null;
  rejectionReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
  requestedBy: Person;
  resolvedBy: Person | null;
  /** Null si el legajo ya no existe. */
  employee: AccessRequestEmployee | null;
}

/** Lo que RRHH ve del último pedido en el legajo. */
export interface EmployeeAccessRequest {
  id: string;
  status: AccessRequestStatus;
  note: string | null;
  rejectionReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

export interface ApproveAccessRequest {
  email: string;
  roleIds: string[];
  permissions: string[];
}

export const ACCESS_REQUESTS_PATH = '/dashboard/settings/access-requests';

/** Resolver es crear la cuenta y darle roles: hace falta poder las dos cosas. */
export const RESOLVE_ACCESS_PERMISSIONS = ['users:create', 'users:update', 'roles:manage'];

export const accessRequestsApi = {
  list: (): Promise<AccessRequest[]> => apiClient.get('/access-requests').then((r) => r.data),

  count: (): Promise<{ count: number }> => apiClient.get('/access-requests/count').then((r) => r.data),

  getById: (id: string): Promise<AccessRequest> =>
    apiClient.get(`/access-requests/${id}`).then((r) => r.data),

  approve: (
    id: string,
    dto: ApproveAccessRequest,
  ): Promise<SentPassword & { userId: string; email: string }> =>
    apiClient.post(`/access-requests/${id}/approve`, dto).then((r) => r.data),

  reject: (id: string, reason: string): Promise<AccessRequest> =>
    apiClient.post(`/access-requests/${id}/reject`, { reason }).then((r) => r.data),
};
