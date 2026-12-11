import { Injectable, Logger } from '@nestjs/common';
import { Cron } from '@nestjs/schedule';
import {
  BUSINESS_TIMEZONE,
  startOfBusinessDay,
} from '../../../common/utils/business-date.util';
import { TenantContext } from '../../../prisma/tenant-context';
import { EmployeesRepository } from '../repositories/employees.repository';
import { EmployeesService } from './employees.service';

const CHUNK_SIZE = 200;
const MAX_CHUNKS = 50;

/** Aplica las bajas programadas el día que llegan a su fecha. */
@Injectable()
export class EmployeeTerminationsScheduler {
  private readonly logger = new Logger(EmployeeTerminationsScheduler.name);

  constructor(
    private readonly employeesRepository: EmployeesRepository,
    private readonly employeesService: EmployeesService,
  ) {}

  @Cron('0 5 0 * * *', { timeZone: BUSINESS_TIMEZONE })
  run() {
    return this.applyDue();
  }

  async applyDue(today: Date = startOfBusinessDay()) {
    const failed: string[] = [];
    let applied = 0;
    for (let chunk = 0; chunk < MAX_CHUNKS; chunk++) {
      const due = await TenantContext.runAsPlatform(() =>
        this.employeesRepository.findDueTerminations(today, CHUNK_SIZE, failed),
      );
      for (const { id, tenantId } of due) {
        try {
          const done = await TenantContext.run(tenantId, () =>
            this.employeesService.applyScheduledTermination(
              tenantId,
              id,
              today,
            ),
          );
          if (done) applied++;
          else failed.push(id);
        } catch (error) {
          failed.push(id);
          this.logger.warn(
            `No se pudo aplicar la baja del empleado ${id}: ${error instanceof Error ? error.message : String(error)}`,
          );
        }
      }
      if (due.length < CHUNK_SIZE) break;
    }
    if (applied > 0) this.logger.log(`Bajas aplicadas: ${applied}`);
    return { applied, failed: failed.length };
  }
}
