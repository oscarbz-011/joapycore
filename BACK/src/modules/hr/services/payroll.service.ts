import { money, roundGuaranies, sumMoney } from '../../../common/money/money';
import {
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PayrollRepository } from '../repositories/payroll.repository';
import { EmployeesRepository } from '../repositories/employees.repository';
import { UpdatePayrollConfigDto } from '../dto/payroll-config.dto';
import { PayPayrollDto } from '../dto/pay-payroll.dto';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  TREASURY_LEDGER,
  type TreasuryLedger,
} from '../../../common/contracts/treasury-ledger.contract';

const DEFAULT_IPS_EMPLOYEE = 0.09;
const DEFAULT_IPS_EMPLOYER = 0.165;

@Injectable()
export class PayrollService {
  constructor(
    private readonly payrollRepository: PayrollRepository,
    private readonly employeesRepository: EmployeesRepository,
    private readonly prisma: PrismaService,
    @Inject(TREASURY_LEDGER) private readonly treasury: TreasuryLedger,
  ) {}

  getConfig(tenantId: string) {
    return this.payrollRepository.getConfig(tenantId);
  }

  updateConfig(tenantId: string, dto: UpdatePayrollConfigDto) {
    return this.payrollRepository.upsertConfig(tenantId, {
      minimumWage: dto.minimumWage ?? 0,
      ipsEmployeeRate: dto.ipsEmployeeRate ?? DEFAULT_IPS_EMPLOYEE,
      ipsEmployerRate: dto.ipsEmployerRate ?? DEFAULT_IPS_EMPLOYER,
    });
  }

  async listRecords(tenantId: string) {
    const records = await this.payrollRepository.findRecords(tenantId);
    const sums = await this.payrollRepository.sumItemsByRecord(
      tenantId,
      records.map((r) => r.id),
    );
    const byRecord = new Map(sums.map((s) => [s.payrollRecordId, s._sum]));
    return records.map((record) => {
      const sum = byRecord.get(record.id);
      return {
        ...record,
        totalGross: money(sum?.grossSalary),
        totalNet: money(sum?.netSalary),
        totalIpsEmployee: money(sum?.ipsEmployee),
        totalIpsEmployer: money(sum?.ipsEmployer),
        totalAguinaldo: money(sum?.aguinaldo),
      };
    });
  }

  async getRecord(tenantId: string, id: string) {
    const record = await this.payrollRepository.findRecord(tenantId, id);
    if (!record) throw new NotFoundException('Liquidación no encontrada');
    return record;
  }

  async runPayroll(tenantId: string, period: string) {
    const existing = await this.payrollRepository.findRecords(tenantId);
    if (existing.find((r) => r.period === period)) {
      throw new UnprocessableEntityException(
        `Ya existe una liquidación para el período ${period}`,
      );
    }

    const config = await this.payrollRepository.getConfig(tenantId);
    const ipsEmployeeRate = money(
      config?.ipsEmployeeRate ?? DEFAULT_IPS_EMPLOYEE,
    );
    const ipsEmployerRate = money(
      config?.ipsEmployerRate ?? DEFAULT_IPS_EMPLOYER,
    );

    const employees = await this.employeesRepository.findAll(tenantId, {
      kind: 'all',
    });
    // Con baja programada sigue cobrando hasta su fecha.
    const activeEmployees = employees.filter((e) => e.isActive);

    const record = await this.payrollRepository.createRecord({
      tenantId,
      period,
      status: 'PENDING',
    });

    const isDecember = period.endsWith('-12');

    for (const emp of activeEmployees) {
      const baseSalary = money(emp.baseSalary);
      const aguinaldo = isDecember
        ? roundGuaranies(baseSalary.div(12))
        : money(0);
      const grossSalary = baseSalary.plus(aguinaldo);
      const ipsEmployee = roundGuaranies(baseSalary.mul(ipsEmployeeRate));
      const ipsEmployer = roundGuaranies(baseSalary.mul(ipsEmployerRate));
      const netSalary = grossSalary.minus(ipsEmployee);

      await this.payrollRepository.createItem({
        tenantId,
        payrollRecordId: record.id,
        employeeId: emp.id,
        baseSalary,
        grossSalary,
        aguinaldo,
        ipsEmployee,
        ipsEmployer,
        netSalary,
      });
    }

    return this.payrollRepository.findRecord(tenantId, record.id);
  }

  async markPaid(
    tenantId: string,
    id: string,
    dto: PayPayrollDto,
    userId?: string,
  ) {
    const record = await this.getRecord(tenantId, id);
    if (record.status === 'PAID') {
      throw new UnprocessableEntityException('La liquidación ya fue pagada');
    }
    const net = sumMoney(record.items.map((i) => i.netSalary));
    const paidAt = new Date();
    await this.prisma.$transaction(async (tx) => {
      const moved = net.gt(0)
        ? await this.treasury.record(tx, tenantId, {
            direction: 'OUT',
            amount: net,
            paymentMethod: dto.paymentMethod,
            accountId: dto.financialAccountId,
            date: paidAt,
            sourceType: 'PAYROLL',
            sourceId: record.id,
            description: `Sueldos del período ${record.period}`,
            userId,
          })
        : null;
      const updated = await this.payrollRepository.markPaid(
        tenantId,
        id,
        {
          paidAt,
          paymentMethod: dto.paymentMethod,
          financialAccountId: moved?.accountId ?? null,
        },
        tx,
      );
      if (updated.count !== 1) {
        throw new UnprocessableEntityException('La liquidación ya fue pagada');
      }
    });
    return this.getRecord(tenantId, id);
  }
}
