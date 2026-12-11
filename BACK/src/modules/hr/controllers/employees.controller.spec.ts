import {
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { RowScope } from '../../../common/access/row-scope';
import type { JwtPayload } from '../../../common/types/jwt-payload.interface';
import { EmployeesService } from '../services/employees.service';
import { EmployeesController } from './employees.controller';

const USER = { sub: 'user-1' } as JwtPayload;
const REHIRE = { hireDate: '2026-12-01', baseSalary: 3000000 };
const ONE: RowScope = { kind: 'branch', branchIds: ['br-1'] };

describe('EmployeesController — alcance por sucursal', () => {
  let service: {
    findInScope: jest.Mock;
    branchFor: jest.Mock;
    update: jest.Mock;
    terminate: jest.Mock;
    cancelTermination: jest.Mock;
    rehire: jest.Mock;
  };
  let controller: EmployeesController;

  beforeEach(() => {
    service = {
      findInScope: jest.fn().mockResolvedValue({ id: 'emp-1' }),
      branchFor: jest.fn(),
      update: jest.fn().mockResolvedValue({}),
      terminate: jest.fn().mockResolvedValue({}),
      cancelTermination: jest.fn().mockResolvedValue({}),
      rehire: jest.fn().mockResolvedValue({}),
    };
    controller = new EmployeesController(
      service as unknown as EmployeesService,
    );
  });

  const outOfScope = () =>
    service.findInScope.mockRejectedValue(
      new NotFoundException('Employee not found'),
    );

  it.each([
    ['update', () => controller.update('t-1', USER, 'emp-1', {}, ONE)],
    ['terminate', () => controller.terminate('t-1', USER, 'emp-1', {}, ONE)],
    [
      'cancelTermination',
      () => controller.cancelTermination('t-1', USER, 'emp-1', ONE),
    ],
    ['rehire', () => controller.rehire('t-1', USER, 'emp-1', REHIRE, ONE)],
  ] as const)('%s no toca un legajo de otra sucursal', async (action, call) => {
    outOfScope();

    await expect(call()).rejects.toBeInstanceOf(NotFoundException);
    expect(service.findInScope).toHaveBeenCalledWith('t-1', 'emp-1', ONE);
    expect(service[action]).not.toHaveBeenCalled();
  });

  it('rehire no reingresa en una sucursal que no ve', async () => {
    service.branchFor.mockImplementation(() => {
      throw new UnprocessableEntityException('Sucursal fuera de tu alcance');
    });

    await expect(
      controller.rehire(
        't-1',
        USER,
        'emp-1',
        { ...REHIRE, branchId: 'br-9' },
        ONE,
      ),
    ).rejects.toBeInstanceOf(UnprocessableEntityException);
    expect(service.branchFor).toHaveBeenCalledWith(ONE, 'br-9');
    expect(service.rehire).not.toHaveBeenCalled();
  });

  it('rehire dentro del alcance reingresa al empleado', async () => {
    await controller.rehire('t-1', USER, 'emp-1', REHIRE, ONE);

    expect(service.branchFor).not.toHaveBeenCalled();
    expect(service.rehire).toHaveBeenCalledWith(
      't-1',
      'user-1',
      'emp-1',
      REHIRE,
    );
  });
});
