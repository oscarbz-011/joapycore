import { describe, expect, it } from 'vitest';
import type { Employee } from './api/hr';
import { canRehire, rehireDateProblem, rehireDefaults, scheduledTermination } from './employment';

const LEFT = {
  id: 'emp-1',
  isActive: false,
  terminationDate: '2025-06-30T00:00:00.000Z',
  baseSalary: '3000000.00000000',
  contractType: 'TEMPORARY',
  paymentMethod: 'CASH',
  bankName: null,
  bankAccount: null,
  area: { id: 'area-1', name: 'Ventas' },
  position: { id: 'pos-1', name: 'Vendedor' },
  branch: { id: 'branch-1', name: 'Casa Matriz' },
} as unknown as Employee;

describe('rehiring someone who left', () => {
  it('only applies to who no longer works', () => {
    expect(canRehire(LEFT)).toBe(true);
    expect(canRehire({ isActive: true })).toBe(false);
  });

  it('tells a termination that did not arrive from one that did', () => {
    expect(scheduledTermination({ isActive: true, terminationDate: '2099-01-31T00:00:00.000Z' })).toBe(
      '2099-01-31T00:00:00.000Z',
    );
    expect(scheduledTermination(LEFT)).toBeNull();
    expect(scheduledTermination({ isActive: true, terminationDate: null })).toBeNull();
  });

  it('asks for a date after the last termination', () => {
    expect(rehireDateProblem('', LEFT.terminationDate)).toBe('Elegí la fecha de reingreso');
    expect(rehireDateProblem('2025-06-30', LEFT.terminationDate)).toBe(
      'El reingreso tiene que ser después de la baja del 30/06/2025',
    );
    expect(rehireDateProblem('2025-07-01', LEFT.terminationDate)).toBeNull();
  });

  it('proposes the last job but not the date', () => {
    expect(rehireDefaults(LEFT)).toEqual({
      hireDate: '',
      baseSalary: 3_000_000,
      contractType: 'TEMPORARY',
      areaId: 'area-1',
      positionId: 'pos-1',
      branchId: 'branch-1',
      paymentMethod: 'CASH',
      bankName: undefined,
      bankAccount: undefined,
    });
  });
});
