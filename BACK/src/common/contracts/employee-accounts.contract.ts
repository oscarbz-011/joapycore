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
  /** false si el empleado ya tiene cuenta, fue dado de baja o no existe. */
  linkUser(
    tx: Prisma.TransactionClient,
    tenantId: string,
    employeeId: string,
    userId: string,
  ): Promise<boolean>;
}
