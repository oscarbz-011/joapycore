import {
  ConflictException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { PaymentMethod, Prisma } from '@prisma/client';
import {
  CreatePosPaymentMethodDto,
  UpdatePosPaymentMethodDto,
} from '../dto/pos-payment-method.dto';
import { PosPaymentMethodsRepository } from '../repositories/pos-payment-methods.repository';

/** Con lo que arranca el POS de una empresa. */
export const DEFAULT_POS_PAYMENT_METHODS: {
  name: string;
  type: PaymentMethod;
}[] = [
  { name: 'Efectivo', type: PaymentMethod.CASH },
  { name: 'QR', type: PaymentMethod.QR },
  { name: 'Tarjeta', type: PaymentMethod.CARD },
];

export interface ResolvedPosPayment {
  amount: number;
  paymentMethod: PaymentMethod;
  methodName: string;
  reference?: string;
}

@Injectable()
export class PosPaymentMethodsService {
  constructor(private readonly repo: PosPaymentMethodsRepository) {}

  async list(tenantId: string) {
    if ((await this.repo.count(tenantId)) === 0) {
      await this.repo.createDefaults(tenantId, DEFAULT_POS_PAYMENT_METHODS);
    }
    return this.repo.list(tenantId);
  }

  async create(tenantId: string, dto: CreatePosPaymentMethodDto) {
    await this.list(tenantId);
    await this.assertNameFree(tenantId, dto.name);
    const position = await this.repo.nextPosition(tenantId);
    return this.uniqueName(() =>
      this.repo.create(tenantId, { name: dto.name, type: dto.type, position }),
    );
  }

  async update(tenantId: string, id: string, dto: UpdatePosPaymentMethodDto) {
    const current = await this.repo.findById(tenantId, id);
    if (!current) throw new NotFoundException('Medio de pago no encontrado');
    if (dto.name !== undefined)
      await this.assertNameFree(tenantId, dto.name, id);
    if (dto.isActive === false && current.isActive) {
      if ((await this.repo.countActive(tenantId)) <= 1) {
        throw new UnprocessableEntityException(
          'El POS necesita al menos un medio de pago activo',
        );
      }
    }
    return this.uniqueName(() => this.repo.update(tenantId, id, dto));
  }

  /** Traduce lo que eligió el cajero al tipo y nombre que quedan en la venta. */
  async resolve(
    tenantId: string,
    payments: { methodId: string; amount: number; reference?: string }[],
  ): Promise<ResolvedPosPayment[]> {
    const ids = [...new Set(payments.map((p) => p.methodId))];
    const found = await this.repo.findActiveByIds(tenantId, ids);
    const byId = new Map(found.map((m) => [m.id, m]));
    if (byId.size !== ids.length) {
      throw new UnprocessableEntityException(
        'Uno de los medios de pago ya no está disponible en el POS. Elegí otro.',
      );
    }
    return payments.map((p) => {
      const method = byId.get(p.methodId)!;
      return {
        amount: p.amount,
        paymentMethod: method.type,
        methodName: method.name,
        ...(p.reference !== undefined && { reference: p.reference }),
      };
    });
  }

  private async assertNameFree(
    tenantId: string,
    name: string,
    exceptId?: string,
  ) {
    const same = await this.repo.findByName(tenantId, name);
    if (same && same.id !== exceptId) {
      throw new ConflictException(
        `Ya hay un medio de pago llamado ${same.name}`,
      );
    }
  }

  private async uniqueName<T>(write: () => Promise<T>) {
    try {
      return await write();
    } catch (error) {
      if (
        error instanceof Prisma.PrismaClientKnownRequestError &&
        error.code === 'P2002'
      ) {
        throw new ConflictException('Ya hay un medio de pago con ese nombre');
      }
      throw error;
    }
  }
}
