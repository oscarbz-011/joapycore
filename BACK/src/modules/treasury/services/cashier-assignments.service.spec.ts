import {
  ConflictException,
  ForbiddenException,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { CashierAssignmentsService } from './cashier-assignments.service';

const ana = { id: 'u-1', firstName: 'Ana', lastName: 'Gómez' };
const caja1 = { id: 'acc-1', name: 'Caja 1', currency: 'PYG', branch: null };
const caja2 = { id: 'acc-2', name: 'Caja 2', currency: 'PYG', branch: null };

describe('CashierAssignmentsService', () => {
  const setup = (
    opts: {
      owner?: boolean;
      assignment?: { accountId: string; account: typeof caja1 } | null;
      open?: { accountId: string; account: { name: string } } | null;
      user?: typeof ana | null;
      canOperate?: boolean;
    } = {},
  ) => {
    const tx = {};
    const prisma = {
      $transaction: jest.fn((fn: (t: unknown) => unknown) => fn(tx)),
    };
    const assignments = {
      findForUser: jest
        .fn()
        .mockResolvedValue(
          opts.assignment === undefined
            ? { accountId: 'acc-1', account: caja1 }
            : opts.assignment,
        ),
      findAll: jest.fn().mockResolvedValue([]),
      upsert: jest.fn().mockResolvedValue({ userId: 'u-1', account: caja2 }),
      remove: jest.fn().mockResolvedValue({ count: 1 }),
    };
    const sessions = {
      findOpenByUser: jest.fn().mockResolvedValue(opts.open ?? null),
      findOpen: jest.fn().mockResolvedValue([]),
      cashAccounts: jest.fn().mockResolvedValue([caja1, caja2]),
    };
    const sources = {
      isOwner: jest.fn().mockResolvedValue(opts.owner ?? false),
      findUser: jest
        .fn()
        .mockResolvedValue(opts.user === undefined ? ana : opts.user),
      cashiers: jest
        .fn()
        .mockResolvedValue(opts.canOperate === false ? [] : [ana]),
      people: jest.fn().mockResolvedValue([ana]),
    };
    const events = { emit: jest.fn() };
    const service = new CashierAssignmentsService(
      prisma as never,
      assignments as never,
      sessions as never,
      sources as never,
      events as never,
    );
    return { service, assignments, sessions, sources, events, tx };
  };

  describe('abrir solo la caja asignada', () => {
    it('lets the cashier open the till assigned to them', async () => {
      const { service, tx } = setup();

      await expect(
        service.assertCanOpen(tx as never, 't-1', 'u-1', 'acc-1'),
      ).resolves.toBeUndefined();
    });

    it('rejects another till and names the assigned one', async () => {
      const { service, tx } = setup();

      await expect(
        service.assertCanOpen(tx as never, 't-1', 'u-1', 'acc-2'),
      ).rejects.toThrow(
        new ForbiddenException('Tu caja es Caja 1: solo podés abrir esa'),
      );
    });

    it('rejects a cashier with no till assigned', async () => {
      const { service, tx } = setup({ assignment: null });

      await expect(
        service.assertCanOpen(tx as never, 't-1', 'u-1', 'acc-1'),
      ).rejects.toThrow(ForbiddenException);
    });

    it('lets the Owner open any till without an assignment', async () => {
      const { service, assignments, tx } = setup({
        owner: true,
        assignment: null,
      });

      await expect(
        service.assertCanOpen(tx as never, 't-1', 'u-1', 'acc-2'),
      ).resolves.toBeUndefined();
      expect(assignments.findForUser).not.toHaveBeenCalled();
    });
  });

  describe('asignar la caja', () => {
    it('assigns a till and records who did it', async () => {
      const { service, assignments, events, tx } = setup();

      await service.assign('t-1', 'sup-1', 'u-1', 'acc-2');

      expect(assignments.upsert).toHaveBeenCalledWith(tx, 't-1', {
        userId: 'u-1',
        accountId: 'acc-2',
        assignedById: 'sup-1',
      });
      expect(events.emit).toHaveBeenCalledWith(
        'audit.log',
        expect.objectContaining({
          action: 'cashier.assign',
          resourceId: 'u-1',
          userId: 'sup-1',
        }),
      );
    });

    it('does not change the till while the cashier has a session open', async () => {
      const { service, assignments } = setup({
        open: { accountId: 'acc-1', account: { name: 'Caja 1' } },
      });

      await expect(
        service.assign('t-1', 'sup-1', 'u-1', 'acc-2'),
      ).rejects.toThrow(
        new ConflictException(
          'Ana Gómez tiene abierta la caja Caja 1: tiene que cerrarla antes de cambiar de caja',
        ),
      );
      expect(assignments.upsert).not.toHaveBeenCalled();
    });

    it('allows re-saving the same till while it is open', async () => {
      const { service, assignments } = setup({
        open: { accountId: 'acc-2', account: { name: 'Caja 2' } },
      });

      await service.assign('t-1', 'sup-1', 'u-1', 'acc-2');

      expect(assignments.upsert).toHaveBeenCalled();
    });

    it('rejects a till that does not exist or is inactive', async () => {
      const { service } = setup();

      await expect(
        service.assign('t-1', 'sup-1', 'u-1', 'acc-9'),
      ).rejects.toThrow(UnprocessableEntityException);
    });

    it('rejects a user of another company', async () => {
      const { service } = setup({ user: null });

      await expect(
        service.assign('t-1', 'sup-1', 'u-9', 'acc-1'),
      ).rejects.toThrow(NotFoundException);
    });

    it('rejects a user who cannot operate a till', async () => {
      const { service } = setup({ canOperate: false });

      await expect(
        service.assign('t-1', 'sup-1', 'u-1', 'acc-1'),
      ).rejects.toThrow(
        new UnprocessableEntityException(
          'Ana Gómez no tiene permiso para operar una caja',
        ),
      );
    });
  });

  describe('quitar la caja', () => {
    it('removes the assignment when the till is closed', async () => {
      const { service, assignments, tx } = setup();

      await service.unassign('t-1', 'sup-1', 'u-1');

      expect(assignments.remove).toHaveBeenCalledWith(tx, 't-1', 'u-1');
    });

    it('does not remove it while the cashier has a session open', async () => {
      const { service, assignments } = setup({
        open: { accountId: 'acc-1', account: { name: 'Caja 1' } },
      });

      await expect(service.unassign('t-1', 'sup-1', 'u-1')).rejects.toThrow(
        ConflictException,
      );
      expect(assignments.remove).not.toHaveBeenCalled();
    });
  });

  it('lists each cashier with their till and open session', async () => {
    const { service, assignments, sessions } = setup();
    assignments.findAll.mockResolvedValue([
      {
        userId: 'u-1',
        accountId: 'acc-1',
        assignedById: 'u-1',
        assignedAt: new Date('2026-12-31T12:00:00Z'),
        account: caja1,
      },
    ]);
    sessions.findOpen.mockResolvedValue([
      {
        id: 'cs-1',
        openedById: 'u-1',
        account: { id: 'acc-1', name: 'Caja 1' },
      },
    ]);

    const [row] = await service.list('t-1');

    expect(row.assignment?.account.name).toBe('Caja 1');
    expect(row.assignment?.assignedBy).toEqual(ana);
    expect(row.openSession).toEqual({
      id: 'cs-1',
      account: { id: 'acc-1', name: 'Caja 1' },
    });
  });
});
