import type {
  AccessRequest,
  AccessRequestStatus,
  EmployeeAccessRequest,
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
  | { kind: 'granted'; label: string; email: string; active: boolean }
  | { kind: 'pending'; label: string; request: EmployeeAccessRequest }
  | { kind: 'rejected'; label: string; request: EmployeeAccessRequest }
  | { kind: 'none'; label: string };

/** Cómo está el acceso de un empleado. Tener cuenta le gana a cualquier pedido. */
export function employeeAccess(employee: {
  user?: { email: string; status: string } | null;
  accessRequest?: EmployeeAccessRequest | null;
}): EmployeeAccess {
  if (employee.user) {
    const active = employee.user.status === 'ACTIVE';
    return {
      kind: 'granted',
      label: active ? 'Con acceso' : 'Cuenta desactivada',
      email: employee.user.email,
      active,
    };
  }
  const request = employee.accessRequest;
  if (request?.status === 'PENDING') return { kind: 'pending', label: 'Solicitado', request };
  if (request?.status === 'REJECTED') return { kind: 'rejected', label: 'Rechazado', request };
  return { kind: 'none', label: 'Sin acceso' };
}
