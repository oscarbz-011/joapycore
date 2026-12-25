import { Prisma } from '@prisma/client';
import { PosPaymentMethodsService } from './pos-payment-methods.service';

const method = (over: Record<string, unknown> = {}) => ({
  id: 'pm-1',
  tenantId: 'tenant-1',
  name: 'Bancard QR',
  type: 'QR',
  isActive: true,
  position: 3,
  ...over,
});

describe('PosPaymentMethodsService', () => {
  let repo: Record<string, jest.Mock>;
  let service: PosPaymentMethodsService;

  beforeEach(() => {
    repo = {
      list: jest.fn().mockResolvedValue([]),
      count: jest.fn().mockResolvedValue(3),
      createDefaults: jest.fn(),
      findById: jest.fn().mockResolvedValue(method()),
      findByName: jest.fn().mockResolvedValue(null),
      findActiveByIds: jest.fn().mockResolvedValue([]),
      countActive: jest.fn().mockResolvedValue(3),
      nextPosition: jest.fn().mockResolvedValue(3),
      create: jest.fn().mockImplementation((_t, data) => method(data)),
      update: jest.fn().mockImplementation((_t, _id, data) => method(data)),
    };
    service = new PosPaymentMethodsService(repo as any);
  });

  describe('list', () => {
    it('starts a company with cash, QR and card', async () => {
      repo.count.mockResolvedValue(0);

      await service.list('tenant-1');

      expect(repo.createDefaults).toHaveBeenCalledWith('tenant-1', [
        { name: 'Efectivo', type: 'CASH' },
        { name: 'QR', type: 'QR' },
        { name: 'Tarjeta', type: 'CARD' },
      ]);
    });

    it('does not bring the defaults back once the company has its own', async () => {
      await service.list('tenant-1');

      expect(repo.createDefaults).not.toHaveBeenCalled();
      expect(repo.list).toHaveBeenCalledWith('tenant-1');
    });
  });

  describe('create', () => {
    it('adds the method at the end of the list', async () => {
      const created = await service.create('tenant-1', {
        name: 'Bancard QR',
        type: 'QR',
      });

      expect(repo.create).toHaveBeenCalledWith('tenant-1', {
        name: 'Bancard QR',
        type: 'QR',
        position: 3,
      });
      expect(created.name).toBe('Bancard QR');
    });

    it('refuses a name the company already uses, whatever the case', async () => {
      repo.findByName.mockResolvedValue(
        method({ id: 'pm-2', name: 'Tarjeta' }),
      );

      await expect(
        service.create('tenant-1', { name: 'tarjeta', type: 'CARD' }),
      ).rejects.toThrow('Ya hay un medio de pago llamado Tarjeta');
      expect(repo.create).not.toHaveBeenCalled();
    });

    it('turns a concurrent duplicate into a clear message', async () => {
      repo.create.mockRejectedValue(
        new Prisma.PrismaClientKnownRequestError('dup', {
          code: 'P2002',
          clientVersion: 'x',
        }),
      );

      await expect(
        service.create('tenant-1', { name: 'Giros', type: 'BANK_TRANSFER' }),
      ).rejects.toThrow('Ya hay un medio de pago con ese nombre');
    });
  });

  describe('update', () => {
    it('does not touch a method from another company', async () => {
      repo.findById.mockResolvedValue(null);

      await expect(
        service.update('tenant-1', 'pm-9', { name: 'Otro' }),
      ).rejects.toThrow('Medio de pago no encontrado');
      expect(repo.findById).toHaveBeenCalledWith('tenant-1', 'pm-9');
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('keeps at least one active method', async () => {
      repo.countActive.mockResolvedValue(1);

      await expect(
        service.update('tenant-1', 'pm-1', { isActive: false }),
      ).rejects.toThrow('al menos un medio de pago activo');
      expect(repo.update).not.toHaveBeenCalled();
    });

    it('lets a method be renamed to its own name in another case', async () => {
      repo.findByName.mockResolvedValue(method());

      await service.update('tenant-1', 'pm-1', { name: 'BANCARD QR' });

      expect(repo.update).toHaveBeenCalledWith('tenant-1', 'pm-1', {
        name: 'BANCARD QR',
      });
    });
  });

  describe('resolve', () => {
    it('records the type and the name the cashier chose', async () => {
      repo.findActiveByIds.mockResolvedValue([method()]);

      const resolved = await service.resolve('tenant-1', [
        { methodId: 'pm-1', amount: 30_000, reference: 'op 77' },
      ]);

      expect(resolved).toEqual([
        {
          amount: 30_000,
          paymentMethod: 'QR',
          methodName: 'Bancard QR',
          reference: 'op 77',
        },
      ]);
    });

    it('refuses a method that was taken out or belongs to another company', async () => {
      repo.findActiveByIds.mockResolvedValue([]);

      await expect(
        service.resolve('tenant-1', [{ methodId: 'pm-1', amount: 1 }]),
      ).rejects.toThrow('ya no está disponible en el POS');
      expect(repo.findActiveByIds).toHaveBeenCalledWith('tenant-1', ['pm-1']);
    });
  });
});
