import type { AccessRequestStatus, Prisma } from '@prisma/client';

/**
 * Pedidos de acceso al sistema para un empleado. RRHH los genera y los sigue;
 * los resuelve un administrador de usuarios. Lo implementa `access-requests/`.
 */
export const ACCESS_REQUESTS = Symbol('ACCESS_REQUESTS');

export interface AccessRequestState {
  id: string;
  status: AccessRequestStatus;
  email: string;
  note: string | null;
  rejectionReason: string | null;
  createdAt: Date;
  resolvedAt: Date | null;
}

export interface AccessRequests {
  /** Rechaza si ya hay un pedido pendiente o si el correo ya es de un usuario. */
  request(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    input: { employeeId: string; email: string; note?: string },
  ): Promise<{ id: string }>;
  /** Cancela el pedido pendiente del empleado, si hay uno. */
  cancelPending(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    employeeId: string,
  ): Promise<boolean>;
  /** El último pedido de cada empleado. */
  latestFor(
    tenantId: string,
    employeeIds: string[],
  ): Promise<Map<string, AccessRequestState>>;
}
