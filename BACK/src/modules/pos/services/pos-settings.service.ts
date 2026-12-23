import { Injectable, UnprocessableEntityException } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { PosSettingsRepository } from '../repositories/pos-settings.repository';

/** Lo que ofrece el POS de una empresa que todavía no eligió. */
export const DEFAULT_POS_PAYMENT_METHODS: PaymentMethod[] = [
  PaymentMethod.CASH,
  PaymentMethod.QR,
  PaymentMethod.CARD,
];

const ORDER = Object.values(PaymentMethod);

const LABELS: Record<PaymentMethod, string> = {
  CASH: 'Efectivo',
  QR: 'QR',
  CARD: 'Tarjeta',
  BANK_TRANSFER: 'Transferencia',
  PAGO_EXPRESS: 'Pago Express',
  AQUI_PAGO: 'Aquí Pago',
  CHECK: 'Cheque',
};

@Injectable()
export class PosSettingsService {
  constructor(private readonly repo: PosSettingsRepository) {}

  async get(tenantId: string) {
    const settings = await this.repo.findByTenant(tenantId);
    return {
      paymentMethods: settings?.paymentMethods ?? DEFAULT_POS_PAYMENT_METHODS,
    };
  }

  async update(tenantId: string, paymentMethods: PaymentMethod[]) {
    const sorted = ORDER.filter((m) => paymentMethods.includes(m));
    const saved = await this.repo.savePaymentMethods(tenantId, sorted);
    return { paymentMethods: saved.paymentMethods };
  }

  async assertAllowed(tenantId: string, methods: PaymentMethod[]) {
    const { paymentMethods } = await this.get(tenantId);
    const refused = [...new Set(methods)].filter(
      (m) => !paymentMethods.includes(m),
    );
    if (refused.length > 0) {
      throw new UnprocessableEntityException(
        `El POS no acepta ${refused.map((m) => LABELS[m]).join(', ')}. Habilitalo en Ajustes → Cajas registradoras.`,
      );
    }
  }
}
