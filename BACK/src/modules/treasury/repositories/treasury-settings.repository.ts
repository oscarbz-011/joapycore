import { Injectable } from '@nestjs/common';
import type { CashOutflowMode } from '@prisma/client';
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

  saveCash(
    tenantId: string,
    data: {
      requireCashSession?: boolean;
      cashOutflowMode?: CashOutflowMode;
    },
  ) {
    return this.prisma.treasurySettings.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });
  }

  savePettyCash(
    tenantId: string,
    data: {
      pettyCashEnabled?: boolean;
      pettyCashMaxPerBranch?: number;
      pettyCashPhotoRequired?: boolean;
      pettyCashAdvanceHours?: number;
    },
  ) {
    return this.prisma.treasurySettings.upsert({
      where: { tenantId },
      create: { tenantId, ...data },
      update: data,
    });
  }
}
