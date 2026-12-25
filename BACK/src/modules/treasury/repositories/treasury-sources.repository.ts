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

  async people(
    tenantId: string,
    ids: string[],
  ): Promise<Array<{ id: string; firstName: string; lastName: string }>> {
    if (ids.length === 0) return [];
    return this.prisma.user.findMany({
      where: { tenantId, id: { in: [...new Set(ids)] } },
      select: { id: true, firstName: true, lastName: true },
    });
  }

  /** Usuarios activos de la empresa, solo con su nombre. */
  activePeople(tenantId: string) {
    return this.prisma.user.findMany({
      where: { tenantId, status: 'ACTIVE', deletedAt: null },
      select: { id: true, firstName: true, lastName: true },
      orderBy: [{ firstName: 'asc' }, { lastName: 'asc' }],
    });
  }

  findBranch(tenantId: string, id: string) {
    return this.prisma.branch.findFirst({
      where: { id, tenantId },
      select: { id: true, name: true },
    });
  }
}
