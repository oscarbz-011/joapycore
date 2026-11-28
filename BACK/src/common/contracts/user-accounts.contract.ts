import type { Prisma } from '@prisma/client';

/**
 * Cuentas de usuario para módulos que no son la plataforma (RRHH las crea al
 * dar de alta un empleado). Lo implementa `users/`; las operaciones que
 * reciben `tx` corren dentro de la transacción de quien llama.
 */
export const USER_ACCOUNTS = Symbol('USER_ACCOUNTS');

/** Qué pasó con el correo que lleva la clave temporal. */
export type TempPasswordDelivery =
  'SENT' | 'UNKNOWN' | 'FAILED' | 'NOT_CONFIGURED';

export interface NewUserAccount {
  email: string;
  firstName: string;
  lastName: string;
  branchId?: string | null;
  roleId?: string | null;
}

export interface UserAccounts {
  /**
   * Crea la cuenta con una clave temporal. Rechaza un correo ya usado. Si
   * quien la crea no puede otorgar el rol, la cuenta queda sin él
   * (`rolePending`): quien ve la clave no llega a más de lo que ya tiene.
   */
  createWithTempPassword(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    account: NewUserAccount,
  ): Promise<{ userId: string; tempPassword: string; rolePending: boolean }>;
  /** Nueva clave temporal; cierra las sesiones abiertas. */
  resetTempPassword(
    tenantId: string,
    actorId: string,
    userId: string,
  ): Promise<{ tempPassword: string }>;
  /**
   * Envía la clave al correo de la cuenta. Se llama al final, con todo ya
   * guardado: un correo no se puede deshacer. Nunca lanza.
   */
  sendTempPassword(
    tenantId: string,
    userId: string,
    tempPassword: string,
    reason: 'created' | 'reset',
  ): Promise<TempPasswordDelivery>;
  /** Desactiva la cuenta y cierra sus sesiones. */
  deactivate(
    tx: Prisma.TransactionClient,
    tenantId: string,
    actorId: string,
    userId: string,
  ): Promise<void>;
  /** Rechaza si quien lo pide no tiene todos los permisos de ese rol. */
  assertCanGrantRole(
    tenantId: string,
    actorId: string,
    roleId: string,
  ): Promise<void>;
  setBranch(
    tenantId: string,
    userId: string,
    branchId: string | null,
  ): Promise<void>;
  findByEmail(email: string): Promise<{ id: string; tenantId: string } | null>;
}
