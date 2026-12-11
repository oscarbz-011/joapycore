import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class TreasurySettingsRepository {
  constructor(private readonly prisma: PrismaService) {}

  find(tenantId: string) {
    return this.prisma.treasurySettings.findUnique({ where: { tenantId } });
  }

  saveCurrencies(tenantId: string, enabledCurrencies: string[]) {
    return this.prisma.treasurySettings.upsert({
      where: { tenantId },
      create: { tenantId, enabledCurrencies },
      update: { enabledCurrencies },
    });
  }
}
