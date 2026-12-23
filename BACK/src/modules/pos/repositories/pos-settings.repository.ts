import { Injectable } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class PosSettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  findByTenant(tenantId: string) {
    return this.prisma.posSettings.findUnique({ where: { tenantId } });
  }

  savePaymentMethods(tenantId: string, paymentMethods: PaymentMethod[]) {
    return this.prisma.posSettings.upsert({
      where: { tenantId },
      create: { tenantId, paymentMethods },
      update: { paymentMethods },
    });
  }
}
