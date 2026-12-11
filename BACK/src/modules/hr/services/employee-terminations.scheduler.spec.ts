import { EmployeeTerminationsScheduler } from './employee-terminations.scheduler';

describe('EmployeeTerminationsScheduler', () => {
  const today = new Date('2027-01-31T00:00:00.000Z');
  let repository: { findDueTerminations: jest.Mock };
  let service: { applyScheduledTermination: jest.Mock };
  let scheduler: EmployeeTerminationsScheduler;

  beforeEach(() => {
    repository = { findDueTerminations: jest.fn() };
    service = { applyScheduledTermination: jest.fn().mockResolvedValue(true) };
    scheduler = new EmployeeTerminationsScheduler(
      repository as never,
      service as never,
    );
  });

  it('applies each due termination in its own company', async () => {
    repository.findDueTerminations.mockResolvedValueOnce([
      { id: 'emp-1', tenantId: 'tenant-1' },
      { id: 'emp-2', tenantId: 'tenant-2' },
    ]);

    await expect(scheduler.applyDue(today)).resolves.toEqual({
      applied: 2,
      failed: 0,
    });
    expect(repository.findDueTerminations).toHaveBeenCalledWith(today, 200, []);
    expect(service.applyScheduledTermination).toHaveBeenCalledWith(
      'tenant-1',
      'emp-1',
      today,
    );
    expect(service.applyScheduledTermination).toHaveBeenCalledWith(
      'tenant-2',
      'emp-2',
      today,
    );
  });

  it('goes on after one fails, and does not retry it in the same run', async () => {
    const full = Array.from({ length: 200 }, (_, i) => ({
      id: `emp-${i}`,
      tenantId: 'tenant-1',
    }));
    repository.findDueTerminations
      .mockResolvedValueOnce(full)
      .mockResolvedValueOnce([]);
    service.applyScheduledTermination.mockImplementation(
      (_tenantId: string, id: string) =>
        id === 'emp-0'
          ? Promise.reject(
              new Error('La cuenta del Owner no se puede desactivar'),
            )
          : Promise.resolve(true),
    );

    await expect(scheduler.applyDue(today)).resolves.toEqual({
      applied: 199,
      failed: 1,
    });
    expect(repository.findDueTerminations).toHaveBeenLastCalledWith(
      today,
      200,
      ['emp-0'],
    );
  });
});
