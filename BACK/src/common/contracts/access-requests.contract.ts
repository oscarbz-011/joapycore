import type {
  AccessRequestKind,
  AccessRequestStatus,
  Prisma,
} from '@prisma/client';

/**
 * Pedidos de acceso al sistema para un empleado. RRHH los genera y los sigue;
 * los resuelve un administrador de usuarios. Lo implementa `access-requests/`.
 */
export const ACCESS_REQUESTS = Symbol('ACCESS_REQUESTS');

export interface AccessRequestState {
  id: string;
  kind: AccessRequestKind;
  status: AccessRequestStatus;
  note: string | null;
  rejectionReason: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

/** Lo que define qué hace alguien en la empresa, por nombre. */
// Tipos y no interfaces: se guardan como JSON.
export type JobSnapshot = {
  position: string | null;
  area: string | null;
  branch: string | null;
};

export type ReviewDetail = {
  before: JobSnapshot;
  after: JobSnapshot;
};

export interface AccessRequests {
  /** Rechaza si ya hay un pedido pendiente. */
  request(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; note?: string },
  ): Promise<{ id: string }>;
  /**
   * Pide revisar lo que puede hacer alguien con cuenta cuando cambia su
   * puesto, área o sucursal. Si ya hay una revisión pendiente la actualiza, y
   * si el cambio se deshizo la cancela. True si la bandeja cambió.
   */
  review(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; before: JobSnapshot; after: JobSnapshot },
  ): Promise<boolean>;
  /** Cancela el pedido pendiente del empleado, si hay uno (de ese tipo). */
  cancelPending(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    employeeId: string,
    kind?: AccessRequestKind,
  ): Promise<boolean>;
  /** El último pedido de cada empleado. */
  latestFor(
    tenantId: string,
    employeeIds: string[],
  ): Promise<Map<string, AccessRequestState>>;
}
