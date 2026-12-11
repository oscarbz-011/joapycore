import type {
  AccessRequest,
  PendingAccessRequest,
  AccessRequestKind,
  AccessRequestStatus,
  AccountChoice,
  ApproveAccessRequest,
  EmployeeAccessRequest,
  ReviewDetail,
  TerminationDetail,
} from './api/access-requests';

export const ACCESS_STATUS_LABEL: Record<AccessRequestStatus, string> = {
  PENDING: 'Pendiente',
  APPROVED: 'Aprobada',
  REJECTED: 'Rechazada',
  CANCELLED: 'Cancelada',
};

export const DOCUMENT_LABEL = { CI: 'C.I.', RUC: 'RUC', PASSPORT: 'Pasaporte' } as const;

export const fullName = (person: { firstName: string; lastName: string } | null) =>
  person ? `${person.firstName} ${person.lastName}` : '—';

export const employeeName = (request: AccessRequest) =>
  request.employee ? fullName(request.employee) : 'Legajo eliminado';

export type EmployeeAccess =
  | { kind: 'granted'; label: string; email: string; active: boolean; review?: EmployeeAccessRequest }
  | { kind: 'pending'; label: string; request: EmployeeAccessRequest }
  | { kind: 'rejected'; label: string; request: EmployeeAccessRequest }
  | { kind: 'none'; label: string };

/**
 * Cómo está el acceso de un empleado. Una cuenta activa le gana a cualquier
 * pedido; una desactivada, solo a los ya resueltos.
 */
export function employeeAccess(employee: {
  user?: { email: string; status: string } | null;
  accessRequest?: EmployeeAccessRequest | null;
}): EmployeeAccess {
  const { user, accessRequest: latest } = employee;
  if (user?.status === 'ACTIVE') {
    const review = latest?.status === 'PENDING' && latest.kind === 'REVIEW' ? latest : undefined;
    return { kind: 'granted', label: review ? 'Acceso en revisión' : 'Con acceso', email: user.email, active: true, review };
  }
  // Las revisiones y los avisos de baja son cosa del administrador.
  const request = latest?.kind === 'ACCESS' ? latest : undefined;
  if (request?.status === 'PENDING') return { kind: 'pending', label: 'Solicitado', request };
  if (user) return { kind: 'granted', label: 'Cuenta desactivada', email: user.email, active: false };
  if (request?.status === 'REJECTED') return { kind: 'rejected', label: 'Rechazado', request };
  return { kind: 'none', label: 'Sin acceso' };
}

/** Se le puede pedir acceso a quien trabaja y no tiene una cuenta activa. */
export function canAskAccess(employee: { isActive: boolean }, access: EmployeeAccess): boolean {
  return employee.isActive && (access.kind === 'none' || access.kind === 'rejected' || (access.kind === 'granted' && !access.active));
}

export const KIND_LABEL: Record<AccessRequestKind, string> = {
  ACCESS: 'Acceso',
  REVIEW: 'Revisión',
  TERMINATION: 'Aviso de baja',
};

export const reviewDetail = (request: AccessRequest): ReviewDetail | null =>
  request.kind === 'REVIEW' && request.detail && 'before' in request.detail ? request.detail : null;

export const terminationDetail = (request: AccessRequest): TerminationDetail | null =>
  request.kind === 'TERMINATION' && request.detail && 'terminationDate' in request.detail ? request.detail : null;

export const JOB_FIELDS = [
  ['position', 'Puesto'],
  ['area', 'Área'],
  ['branch', 'Sucursal'],
] as const;

export const ACCOUNT_CHOICE_LABEL: Record<AccountChoice, string> = {
  NEW: 'Crear una cuenta nueva',
  REACTIVATE: 'Reactivar la cuenta que tuvo',
  LINK: 'Vincular una cuenta existente',
};

export const APPROVE_LABEL: Record<ApprovalDraft['account'], string> = {
  REVIEW: 'Guardar permisos',
  NEW: 'Crear cuenta y dar acceso',
  REACTIVATE: 'Reactivar cuenta y dar acceso',
  LINK: 'Vincular cuenta',
};

/** Las formas de dar la cuenta que tienen sentido para esta solicitud. */
export function accountChoices(request: PendingAccessRequest): AccountChoice[] {
  return [
    ...(request.previousAccount ? (['REACTIVATE'] as const) : []),
    'NEW',
    ...(request.linkableUsers?.length ? (['LINK'] as const) : []),
  ];
}

export interface ApprovalDraft {
  /** REVIEW: la cuenta ya existe y solo se eligen roles y permisos. */
  account: AccountChoice | 'REVIEW';
  email: string;
  userId: string;
  roleIds: string[];
  permissions: string[];
}

/** Lo que falta para poder aprobar, o null si está todo. */
export function approvalProblem(draft: ApprovalDraft): string | null {
  if (draft.account === 'LINK') return draft.userId ? null : 'Elegí la cuenta a vincular.';
  if (draft.roleIds.length + draft.permissions.length === 0) return 'Elegí al menos un rol o un permiso.';
  return draft.account === 'NEW' && !draft.email.trim() ? 'Escribí el correo de la cuenta.' : null;
}

/** Al reactivar, el correo solo viaja si se cambió; al vincular, nunca. */
export function approvalPayload(draft: ApprovalDraft): ApproveAccessRequest {
  if (draft.account === 'REVIEW') return { roleIds: draft.roleIds, permissions: draft.permissions };
  const email = draft.email.trim();
  return {
    account: draft.account,
    ...(draft.account !== 'LINK' && email && { email }),
    ...(draft.account === 'LINK' && { userId: draft.userId }),
    roleIds: draft.roleIds,
    permissions: draft.permissions,
  };
}
