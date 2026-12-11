import { apiClient } from './client';
import type { SentPassword } from './users';

export type AccessRequestStatus = 'PENDING' | 'APPROVED' | 'REJECTED' | 'CANCELLED';

/**
 * ACCESS: darle cuenta. REVIEW: revisar sus permisos porque cambió de puesto.
 * TERMINATION: aviso de que su cuenta se desactiva por la baja.
 */
export type AccessRequestKind = 'ACCESS' | 'REVIEW' | 'TERMINATION';

export interface JobSnapshot {
  position: string | null;
  area: string | null;
  branch: string | null;
}

export interface ReviewDetail {
  before: JobSnapshot;
  after: JobSnapshot;
}

export interface TerminationDetail {
  /** YYYY-MM-DD */
  terminationDate: string;
  accountEmail: string;
}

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
  kind: AccessRequestKind;
  status: AccessRequestStatus;
  /** El cambio de una revisión o la fecha de un aviso de baja. */
  detail: ReviewDetail | TerminationDetail | null;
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

export type PendingAccessRequest = AccessRequest & Partial<ApprovalContext>;

export interface PreviousAccount {
  id: string;
  email: string;
  status: 'ACTIVE' | 'INACTIVE';
}

/** Un rol que ya tienen otros del mismo puesto, y cuántos. */
export interface ColleagueRole {
  id: string;
  name: string;
  users: number;
}

export interface LinkableUser {
  id: string;
  firstName: string;
  lastName: string;
  email: string;
}

/** Solo en las pendientes: lo que necesita quien aprueba para decidir. */
export interface ApprovalContext {
  /** La cuenta que el empleado tuvo antes de su baja. */
  previousAccount: PreviousAccount | null;
  colleagueRoles: ColleagueRole[];
  /** Cuentas activas de la empresa que todavía no tienen legajo. */
  linkableUsers: LinkableUser[];
  /** En una revisión, lo que la cuenta puede hacer hoy. */
  currentAccess: { roleIds: string[]; permissions: string[] } | null;
}

/** Lo que RRHH ve del último pedido en el legajo. */
export interface EmployeeAccessRequest {
  id: string;
  kind: AccessRequestKind;
  status: AccessRequestStatus;
  note: string | null;
  rejectionReason: string | null;
  createdAt: string;
  resolvedAt: string | null;
}

/** Crear una cuenta, reabrir la que tuvo o vincularle una que ya existe. */
export type AccountChoice = 'NEW' | 'REACTIVATE' | 'LINK';

export interface ApproveAccessRequest {
  /** No va en una revisión: la cuenta ya existe. */
  account?: AccountChoice;
  email?: string;
  userId?: string;
  roleIds: string[];
  permissions: string[];
}

export interface ApprovedAccess {
  userId: string;
  email: string;
  /** Null al vincular: la cuenta conserva su contraseña. */
  emailDelivery: SentPassword['emailDelivery'] | null;
}

export const ACCESS_REQUESTS_PATH = '/dashboard/settings/access-requests';

/** Resolver es crear la cuenta y darle roles: hace falta poder las dos cosas. */
export const RESOLVE_ACCESS_PERMISSIONS = ['users:create', 'users:update', 'roles:manage'];

export const accessRequestsApi = {
  list: (): Promise<AccessRequest[]> => apiClient.get('/access-requests').then((r) => r.data),

  count: (): Promise<{ count: number }> => apiClient.get('/access-requests/count').then((r) => r.data),

  getById: (id: string): Promise<PendingAccessRequest> =>
    apiClient.get(`/access-requests/${id}`).then((r) => r.data),

  approve: (id: string, dto: ApproveAccessRequest): Promise<ApprovedAccess> =>
    apiClient.post(`/access-requests/${id}/approve`, dto).then((r) => r.data),

  acknowledge: (id: string): Promise<AccessRequest> =>
    apiClient.post(`/access-requests/${id}/acknowledge`).then((r) => r.data),

  reject: (id: string, reason: string): Promise<AccessRequest> =>
    apiClient.post(`/access-requests/${id}/reject`, { reason }).then((r) => r.data),
};
