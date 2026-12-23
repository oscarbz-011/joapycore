import { PosSettingsService } from './pos-settings.service';

describe('PosSettingsService', () => {
  let repo: { findByTenant: jest.Mock; savePaymentMethods: jest.Mock };
  let service: PosSettingsService;

  beforeEach(() => {
    repo = {
      findByTenant: jest.fn().mockResolvedValue(null),
      savePaymentMethods: jest.fn((_tenantId: string, paymentMethods) =>
        Promise.resolve({ paymentMethods }),
      ),
    };
    service = new PosSettingsService(repo as any);
  });

  it('offers cash, QR and card until the company chooses', async () => {
    await expect(service.get('tenant-1')).resolves.toEqual({
      paymentMethods: ['CASH', 'QR', 'CARD'],
    });
  });

  it('saves the chosen methods in a stable order, scoped to the tenant', async () => {
    await service.update('tenant-1', ['CHECK', 'CASH', 'BANK_TRANSFER']);

    expect(repo.savePaymentMethods).toHaveBeenCalledWith('tenant-1', [
      'BANK_TRANSFER',
      'CASH',
      'CHECK',
    ]);
  });

  it('accepts the enabled methods and names the ones that are not', async () => {
    repo.findByTenant.mockResolvedValue({ paymentMethods: ['CASH', 'QR'] });

    await expect(
      service.assertAllowed('tenant-1', ['CASH', 'QR', 'CASH']),
    ).resolves.toBeUndefined();
    await expect(
      service.assertAllowed('tenant-1', ['CASH', 'PAGO_EXPRESS', 'CHECK']),
    ).rejects.toThrow('El POS no acepta Pago Express, Cheque');
    expect(repo.findByTenant).toHaveBeenCalledWith('tenant-1');
  });
});
