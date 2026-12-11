import type { Prisma } from '@prisma/client';

/**
 * Cuentas de usuario para módulos que no son la plataforma (RRHH las mantiene
 * al día con el legajo). Lo implementa `users/`; las operaciones que reciben
 * `tx` corren dentro de la transacción de quien llama.
 */
export const USER_ACCOUNTS = Symbol('USER_ACCOUNTS');

export interface UserAccounts {
  /**
   * Desactiva la cuenta y cierra sus sesiones. Sin actor la desactiva el
   * sistema, cuando llega la fecha de una baja programada.
   */
  deactivate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string | null,
    userId: string,
  ): Promise<void>;
  /** Rechaza lo que `deactivate` rechazaría, para no programar una baja imposible. */
  assertCanDeactivate(actorId: string, userId: string): Promise<void>;
  setBranch(
    tenantId: string,
    userId: string,
    branchId: string | null,
  ): Promise<void>;
}
