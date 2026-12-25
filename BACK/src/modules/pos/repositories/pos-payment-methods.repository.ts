import { Injectable } from '@nestjs/common';
import { PaymentMethod } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';

@Injectable()
export class PosPaymentMethodsRepository {
  constructor(private readonly prisma: PrismaService) {}

  list(tenantId: string) {
    return this.prisma.posPaymentMethod.findMany({
      where: { tenantId },
      orderBy: [{ position: 'asc' }, { name: 'asc' }],
    });
  }

  count(tenantId: string) {
    return this.prisma.posPaymentMethod.count({ where: { tenantId } });
  }

  createDefaults(
    tenantId: string,
    methods: { name: string; type: PaymentMethod }[],
  ) {
    return this.prisma.posPaymentMethod.createMany({
      data: methods.map((m, position) => ({ tenantId, ...m, position })),
      skipDuplicates: true,
    });
  }

  findById(tenantId: string, id: string) {
    return this.prisma.posPaymentMethod.findFirst({ where: { tenantId, id } });
  }

  findByName(tenantId: string, name: string) {
    return this.prisma.posPaymentMethod.findFirst({
      where: { tenantId, name: { equals: name, mode: 'insensitive' } },
    });
  }

  findActiveByIds(tenantId: string, ids: string[]) {
    return this.prisma.posPaymentMethod.findMany({
      where: { tenantId, id: { in: ids }, isActive: true },
    });
  }

  countActive(tenantId: string) {
    return this.prisma.posPaymentMethod.count({
      where: { tenantId, isActive: true },
    });
  }

  async nextPosition(tenantId: string) {
    const last = await this.prisma.posPaymentMethod.aggregate({
      where: { tenantId },
      _max: { position: true },
    });
    return (last._max.position ?? -1) + 1;
  }

  create(
    tenantId: string,
    data: { name: string; type: PaymentMethod; position: number },
  ) {
    return this.prisma.posPaymentMethod.create({ data: { tenantId, ...data } });
  }

  async update(
    tenantId: string,
    id: string,
    data: { name?: string; type?: PaymentMethod; isActive?: boolean },
  ) {
    await this.prisma.posPaymentMethod.updateMany({
      where: { tenantId, id },
      data,
    });
    return this.findById(tenantId, id);
  }
}
