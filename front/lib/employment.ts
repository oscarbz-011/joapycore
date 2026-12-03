import { formatDatePY } from './date';
import { money } from './money';
import type { Employee, EmploymentPeriod, RehirePayload } from './api/hr';

export const CONTRACT_LABELS: Record<EmploymentPeriod['contractType'], string> = {
  PERMANENT: 'Permanente',
  TEMPORARY: 'Temporal',
  PART_TIME: 'Medio tiempo',
  CONTRACTOR: 'Contratista',
};

/** La fecha de una baja que todavía no llegó, o null. */
export function scheduledTermination(
  employee: Pick<Employee, 'isActive' | 'terminationDate'>,
): string | null {
  return employee.isActive && employee.terminationDate ? employee.terminationDate : null;
}

/** Solo se reingresa a quien ya dejó de trabajar. */
export function canRehire(employee: Pick<Employee, 'isActive'>): boolean {
  return !employee.isActive;
}

/** Por qué no sirve esa fecha de reingreso, o null si sirve. */
export function rehireDateProblem(
  hireDate: string,
  terminationDate: string | null | undefined,
): string | null {
  if (!hireDate) return 'Elegí la fecha de reingreso';
  if (terminationDate && hireDate <= terminationDate.slice(0, 10)) {
    return `El reingreso tiene que ser después de la baja del ${formatDatePY(terminationDate)}`;
  }
  return null;
}

/** El reingreso propone lo último que tuvo; la fecha la elige quien lo carga. */
export function rehireDefaults(employee: Employee): RehirePayload {
  return {
    hireDate: '',
    baseSalary: money(employee.baseSalary).toNumber(),
    contractType: employee.contractType,
    areaId: employee.area?.id,
    positionId: employee.position?.id,
    branchId: employee.branch?.id,
    paymentMethod: employee.paymentMethod,
    bankName: employee.bankName ?? undefined,
    bankAccount: employee.bankAccount ?? undefined,
  };
}

export const PERIOD_SORT = {
  hireDate: (p: EmploymentPeriod) => new Date(p.hireDate),
  terminationDate: (p: EmploymentPeriod) =>
    p.terminationDate ? new Date(p.terminationDate) : null,
  position: (p: EmploymentPeriod) => p.position?.name ?? '',
  area: (p: EmploymentPeriod) => p.area?.name ?? '',
  contract: (p: EmploymentPeriod) => CONTRACT_LABELS[p.contractType],
  salary: (p: EmploymentPeriod) => money(p.baseSalary).toNumber(),
};
