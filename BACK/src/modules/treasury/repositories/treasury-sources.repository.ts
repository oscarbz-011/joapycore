import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';

/** Lo que Tesorería lee de la plataforma y del núcleo. */
@Injectable()
export class TreasurySourcesRepository {
  constructor(private readonly prisma: PrismaService) {}

  async baseCurrency(
    tenantId: string,
    client: PrismaClientOrTx = this.prisma,
  ): Promise<string> {
    const tenant = await client.tenant.findUnique({
      where: { id: tenantId },
      select: { currency: true },
    });
    return tenant?.currency ?? 'PYG';
  }

  findBranch(tenantId: string, id: string) {
    return this.prisma.branch.findFirst({
      where: { id, tenantId },
      select: { id: true, name: true },
    });
  }
}
