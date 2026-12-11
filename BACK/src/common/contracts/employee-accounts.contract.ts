import type { DocumentType, Prisma } from '@prisma/client';

/**
 * Lo que la plataforma necesita del legajo para dar acceso al sistema: quién
 * es y en qué puesto entra. Sin sueldo ni datos bancarios. Lo implementa RRHH.
 */
export const EMPLOYEE_ACCOUNTS = Symbol('EMPLOYEE_ACCOUNTS');

export interface EmployeeForAccess {
  id: string;
  employeeCode: string | null;
  firstName: string;
  lastName: string;
  documentType: DocumentType;
  documentNumber: string;
  /** Para usarlo en la cuenta si la empresa no da correos propios. */
  personalEmail: string | null;
  hireDate: Date;
  isActive: boolean;
  userId: string | null;
  branchId: string | null;
  positionId: string | null;
  position: string | null;
  area: string | null;
  branch: string | null;
}

export interface EmployeeAccounts {
  findForAccess(
    tenantId: string,
    employeeIds: string[],
    tx?: Prisma.TransactionClient,
  ): Promise<EmployeeForAccess[]>;
  /**
   * Le asigna la cuenta. `replacing` es la que tiene hoy (null si ninguna):
   * false si cambió mientras tanto, fue dado de baja o no existe.
   */
  linkUser(
    tx: Prisma.TransactionClient,
    tenantId: string,
    employeeId: string,
    userId: string,
    replacing: string | null,
  ): Promise<boolean>;
  /** El legajo que ya usa esa cuenta, si hay uno. */
  findByUser(tenantId: string, userId: string): Promise<{ id: string } | null>;
  /** Las cuentas de quienes hoy trabajan en el mismo puesto. */
  colleagueUserIds(tenantId: string, employeeId: string): Promise<string[]>;
  /** Las cuentas que ya tienen legajo. */
  linkedUserIds(tenantId: string): Promise<string[]>;
}
