import { Global, Module } from '@nestjs/common';
import { EMPLOYEE_ACCOUNTS } from '../../common/contracts/employee-accounts.contract';
import { EmployeesRepository } from './repositories/employees.repository';

/** Lo que RRHH ofrece a la plataforma para dar acceso a un empleado. */
@Global()
@Module({
  providers: [
    EmployeesRepository,
    { provide: EMPLOYEE_ACCOUNTS, useExisting: EmployeesRepository },
  ],
  exports: [EMPLOYEE_ACCOUNTS],
})
export class HrContractsModule {}
