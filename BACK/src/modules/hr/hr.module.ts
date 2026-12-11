import { Module } from '@nestjs/common';
import { AreasController } from './controllers/areas.controller';
import { EmployeesController } from './controllers/employees.controller';
import { LeavesController } from './controllers/leaves.controller';
import { PayrollController } from './controllers/payroll.controller';
import { AreasRepository } from './repositories/areas.repository';
import { EmployeesRepository } from './repositories/employees.repository';
import { HrSourcesRepository } from './repositories/hr-sources.repository';
import { LeavesRepository } from './repositories/leaves.repository';
import { PayrollRepository } from './repositories/payroll.repository';
import { PositionsRepository } from './repositories/positions.repository';
import { AreasService } from './services/areas.service';
import { EmployeesService } from './services/employees.service';
import { EmployeeTerminationsScheduler } from './services/employee-terminations.scheduler';
import { LeavesService } from './services/leaves.service';
import { PayrollService } from './services/payroll.service';
import { PositionsService } from './services/positions.service';

@Module({
  controllers: [
    AreasController,
    EmployeesController,
    LeavesController,
    PayrollController,
  ],
  providers: [
    AreasRepository,
    PositionsRepository,
    EmployeesRepository,
    HrSourcesRepository,
    LeavesRepository,
    PayrollRepository,
    AreasService,
    PositionsService,
    EmployeesService,
    EmployeeTerminationsScheduler,
    LeavesService,
    PayrollService,
  ],
})
export class HrModule {}
