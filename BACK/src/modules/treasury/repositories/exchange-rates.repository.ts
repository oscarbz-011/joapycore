import { Injectable } from '@nestjs/common';
import type { Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';

export interface RateFilters {
  currency?: string;
  from?: Date;
  to?: Date;
}

@Injectable()
export class ExchangeRatesRepository {
  constructor(private readonly prisma: PrismaService) {}

  findAll(tenantId: string, filters: RateFilters) {
    return this.prisma.exchangeRate.findMany({
      where: {
        tenantId,
        currency: filters.currency,
        date: { gte: filters.from, lte: filters.to },
      },
      orderBy: [{ date: 'desc' }, { currency: 'asc' }],
    });
  }

  /** La del día o, si ese día no se cargó, la última anterior. */
  findEffective(
    tenantId: string,
    currency: string,
    date: Date,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.exchangeRate.findFirst({
      where: { tenantId, currency, date: { lte: date } },
      orderBy: { date: 'desc' },
    });
  }

  upsert(tenantId: string, currency: string, date: Date, rate: Prisma.Decimal) {
    return this.prisma.exchangeRate.upsert({
      where: { tenantId_currency_date: { tenantId, currency, date } },
      create: { tenantId, currency, date, rate },
      update: { rate },
    });
  }
}
