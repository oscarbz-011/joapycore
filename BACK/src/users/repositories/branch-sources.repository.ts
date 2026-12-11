import { Injectable } from '@nestjs/common';
import { PrismaService } from '../../prisma/prisma.service';

@Injectable()
export class BranchSourcesRepository {
  constructor(private readonly prisma: PrismaService) {}

  countInTenant(tenantId: string, ids: string[]) {
    return this.prisma.branch.count({ where: { tenantId, id: { in: ids } } });
  }
}
