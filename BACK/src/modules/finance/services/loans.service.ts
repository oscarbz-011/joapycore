import {
  Inject,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import { randomUUID } from 'node:crypto';
import { EventBus } from '../../../common/events/event-bus';
import {
  TREASURY_LEDGER,
  type TreasuryLedger,
} from '../../../common/contracts/treasury-ledger.contract';
import { PaymentMethod, PaymentReceiptItemKind, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import {
  money,
  roundGuaranies,
  splitInstallments,
  sumMoney,
  type Money,
  type MoneyValue,
} from '../../../common/money/money';
import { collectionRounding } from '../../../common/money/cash-rounding';
import { saleAmounts } from '../../../common/money/sale-amounts';
import { FinanceSourcesRepository } from '../repositories/finance-sources.repository';
import { InstallmentsRepository } from '../repositories/installments.repository';
import { LoansRepository } from '../repositories/loans.repository';
import { PaymentReceiptsRepository } from '../repositories/payment-receipts.repository';
import type { PayInstallmentDto } from '../dto/pay-installment.dto';
import type { PayInstallmentsDto } from '../dto/pay-installments.dto';
import type { PayCustomerInstallmentsDto } from '../dto/pay-customer-installments.dto';
import type { AdvancePaymentDto } from '../dto/advance-payment.dto';
import type { AuditLogEvent } from '../../../audit/audit-log.event';

interface ReceiptItemInput {
  installmentId: string;
  installmentNumber: number;
  amountApplied: Money;
  kind?: PaymentReceiptItemKind;
  componentName?: string;
}

interface OpenCharge {
  id: string;
  installmentId: string;
  amount: Money;
  componentName: string;
}

// Todo esto opera en UTC a propósito, nunca con los getters/setters locales
// (getMonth/setMonth/getDate) — esas fechas de vencimiento son "fechas de
// calendario" puras (el día 5, el día 20), no un instante con hora. Un
// `dueDate` ya se guarda/recibe en UTC (una fecha "YYYY-MM-DD" del frontend
// se parsea como medianoche UTC per ECMA-262), y el proceso de Node corre
// sin `TZ` fijado — si alguna vez corre en un host con timezone local
// distinto de UTC, `setMonth`/`getDate` habrían corrido la fecha guardada
// un día, exactamente el bug reportado ("día 5" guardado quedaba en "día 4").
function addMonths(date: Date, months: number): Date {
  const d = new Date(date);
  d.setUTCMonth(d.getUTCMonth() + months);
  return d;
}

function isSameDay(a: Date, b: Date): boolean {
  return (
    a.getUTCFullYear() === b.getUTCFullYear() &&
    a.getUTCMonth() === b.getUTCMonth() &&
    a.getUTCDate() === b.getUTCDate()
  );
}

// Todas las cuotas vencen el mismo día del mes configurado por el tenant
// (CreditConfig.dueDayOfMonth), no en el aniversario de la fecha de compra
// — todos los clientes comparten un único ciclo de facturación. Siempre
// tiene que haber al menos un mes completo de plazo antes del primer
// vencimiento: si el día de compra ya pasó el día de corte del próximo mes,
// se salta un mes más (ej: compra 31/jul con corte día 5 -> primera cuota
// 05/sep, no 05/ago, que quedaría a solo 5 días).
function computeFirstDueDate(purchaseDate: Date, dueDayOfMonth: number): Date {
  const monthsAhead = purchaseDate.getUTCDate() > dueDayOfMonth ? 2 : 1;
  return new Date(
    Date.UTC(
      purchaseDate.getUTCFullYear(),
      purchaseDate.getUTCMonth() + monthsAhead,
      dueDayOfMonth,
    ),
  );
}

function toNum(value: unknown): number {
  if (typeof value === 'object' && value !== null && 'toNumber' in value) {
    return (value as { toNumber(): number }).toNumber();
  }
  return Number(value);
}

@Injectable()
export class LoansService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly loansRepository: LoansRepository,
    private readonly installmentsRepository: InstallmentsRepository,
    private readonly eventEmitter: EventBus,
    private readonly receiptsRepository: PaymentReceiptsRepository,
    private readonly sources: FinanceSourcesRepository,
    @Inject(TREASURY_LEDGER) private readonly treasury: TreasuryLedger,
  ) {}

  findAll(tenantId: string) {
    return this.loansRepository.findAll(tenantId);
  }

  async findOne(tenantId: string, id: string) {
    const loan = await this.loansRepository.findById(tenantId, id);
    if (!loan) throw new NotFoundException('Préstamo no encontrado');
    return this.withMoraPolicy(tenantId, loan);
  }

  async findByOrder(tenantId: string, saleOrderId: string) {
    const loan = await this.loansRepository.findBySaleOrder(
      tenantId,
      saleOrderId,
    );
    if (!loan)
      throw new NotFoundException('No existe un préstamo para este pedido');
    return this.withMoraPolicy(tenantId, loan);
  }

  private async withMoraPolicy<T extends object>(tenantId: string, loan: T) {
    const policy = await this.sources.findMoraPolicy(tenantId);
    return {
      ...loan,
      moraPolicy: {
        graceDays: policy?.moraGraceDays ?? 0,
        components: (policy?.interestComponents ?? []).map((component) => ({
          name: component.name,
          frequency: component.frequency,
          percentage: toNum(component.percentage),
        })),
      },
    };
  }

  async findActiveByCustomer(tenantId: string, customerId: string) {
    const loans = await this.loansRepository.findActiveByCustomer(
      tenantId,
      customerId,
    );
    return Promise.all(
      loans.map((loan) => this.withMoraPolicy(tenantId, loan)),
    );
  }

  findOverdueInstallments(tenantId: string) {
    return this.installmentsRepository.findOverdue(tenantId);
  }

  async findReceiptById(tenantId: string, id: string) {
    const receipt = await this.receiptsRepository.findById(tenantId, id);
    if (!receipt) throw new NotFoundException('Recibo no encontrado');
    return receipt;
  }

  /**
   * Regenera los PDFs que hayan quedado sin generar para un cobro: el recibo
   * y, si el cobro incluyó intereses, su factura. La generación es
   * best-effort al cobrar (si falla, el pago igual queda registrado), así que
   * sin esto un PDF fallido quedaba imposible de reimprimir.
   */
  async retryReceiptPdf(tenantId: string, id: string, userId?: string) {
    const receipt = await this.findReceiptById(tenantId, id);
    if (!this.missingReceiptPdf(receipt)) return receipt;

    await this.eventEmitter.emitAsync('payment.receipt.pdf.requested', {
      tenantId,
      receiptId: id,
    });

    const updated = await this.findReceiptById(tenantId, id);
    if (this.missingReceiptPdf(updated)) {
      throw new UnprocessableEntityException(
        'No se pudo generar el PDF. Volvé a intentar en unos segundos.',
      );
    }
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'finance',
      action: 'payment.receipt.pdf.regenerated',
      resourceId: id,
    } satisfies AuditLogEvent);
    return updated;
  }

  private missingReceiptPdf(receipt: {
    pdfFileId: string | null;
    interestInvoice: { pdfFileId: string | null } | null;
  }): boolean {
    return (
      !receipt.pdfFileId ||
      (receipt.interestInvoice !== null && !receipt.interestInvoice.pdfFileId)
    );
  }

  // Una cuota puede haberse cobrado sola (payInstallment) o como parte de un
  // pago que también tocó otras cuotas (payByAmount) — en ambos casos hay
  // exactamente un recibo con un PaymentReceiptItem para esta cuota.
  async findReceiptByInstallment(tenantId: string, installmentId: string) {
    const receipt = await this.receiptsRepository.findLatestByInstallment(
      tenantId,
      installmentId,
    );
    if (!receipt)
      throw new NotFoundException('No hay recibo generado para esta cuota');
    return receipt;
  }

  // Comprobante de dinero recibido — se genera siempre junto con el pago
  // (misma transacción), nunca por separado. Numeración oficial de 13
  // dígitos (establecimiento-puntoExpedición-secuencial) pero el secuencial
  // lo autogenera el sistema, no es un documento fiscal SET.
  private async createPaymentReceipt(
    tx: Prisma.TransactionClient,
    tenantId: string,
    params: {
      loanId: string | null;
      customerId: string;
      branchId: string | null;
      items: ReceiptItemInput[];
      /** Lo aplicado a las cuotas; se cobra esto menos el redondeo. */
      totalAmount: MoneyValue;
      rounding?: MoneyValue;
      paymentMethod: PaymentMethod;
      paymentDate: Date;
      paymentReference?: string | null;
      collectedById?: string | null;
      financialAccountId?: string | null;
    },
  ) {
    const rounding = money(params.rounding ?? 0);
    const received = money(params.totalAmount).minus(rounding);
    let establecimiento = '001';
    let puntoExpedicion = '001';
    if (params.branchId) {
      const branch = await this.sources.findBranchNumbering(
        tenantId,
        params.branchId,
        tx,
      );
      establecimiento = branch?.codigoEstablecimiento || '001';
      puntoExpedicion = branch?.puntoExpedicion || '001';
    }

    const last = await this.receiptsRepository.findLastSequential(
      tenantId,
      establecimiento,
      puntoExpedicion,
      tx,
    );
    const sequential = (last?.sequential ?? 0) + 1;
    const receiptNumber = `${establecimiento}-${puntoExpedicion}-${String(sequential).padStart(7, '0')}`;

    const receiptId = randomUUID();
    const moved = await this.treasury.record(tx, tenantId, {
      direction: 'IN',
      amount: received,
      paymentMethod: params.paymentMethod,
      branchId: params.branchId,
      accountId: params.financialAccountId,
      date: params.paymentDate,
      sourceType: 'PAYMENT_RECEIPT',
      sourceId: receiptId,
      reference: params.paymentReference,
      description: `Recibo ${receiptNumber}`,
      userId: params.collectedById,
    });

    return this.receiptsRepository.create(
      {
        id: receiptId,
        tenantId,
        loanId: params.loanId,
        customerId: params.customerId,
        branchId: params.branchId,
        establecimiento,
        puntoExpedicion,
        sequential,
        receiptNumber,
        totalAmount: received,
        rounding,
        paymentMethod: params.paymentMethod,
        paymentReference: params.paymentReference ?? null,
        collectedById: params.collectedById ?? null,
        financialAccountId: moved?.accountId ?? null,
        items: {
          create: params.items.map((i) => ({
            tenantId,
            installmentId: i.installmentId,
            installmentNumber: i.installmentNumber,
            amountApplied: i.amountApplied,
            kind: i.kind ?? 'PRINCIPAL',
            componentName: i.componentName ?? null,
          })),
        },
      },
      tx,
    );
  }

  // Cargos de interés/mora vigentes (InstallmentInterestCharge, amount > 0)
  // de un grupo de cuotas, agrupados por cuota — usado antes de aplicar un
  // pago, tanto para validar el saldo total (capital + recargos) como para
  // saber qué descontar primero.
  private async getOpenCharges(
    installmentIds: string[],
  ): Promise<Map<string, OpenCharge[]>> {
    const rows =
      await this.installmentsRepository.findOpenChargesByInstallments(
        installmentIds,
      );
    const map = new Map<string, OpenCharge[]>();
    for (const row of rows) {
      const list = map.get(row.installmentId) ?? [];
      list.push({
        id: row.id,
        installmentId: row.installmentId,
        amount: money(row.amount),
        componentName: row.component.name,
      });
      map.set(row.installmentId, list);
    }
    return map;
  }

  // Aplica hasta `amountAvailable` sobre una cuota: primero descuenta sus
  // cargos de interés/mora abiertos (gastos administrativos, mora, etc., en
  // el orden configurado por el tenant), y el remanente va al capital de la
  // cuota — criterio contable estándar (recargos antes que capital). Nunca
  // aplica más de lo que la cuota realmente debe (capital + cargos), sin
  // importar cuánto traiga `amountAvailable`. Devuelve los ReceiptItemInput
  // generados (uno por cada cargo efectivamente cobrado + uno de capital si
  // corresponde), cuánto se usó realmente (`applied`, para que el caller
  // sepa cuánto le queda disponible para otras cuotas), y si la cuota quedó
  // 100% saldada (capital y todos sus cargos en cero).
  private async applyPaymentToInstallment(
    tx: Prisma.TransactionClient,
    inst: { id: string; number: number; amount: unknown; paidAmount: unknown },
    charges: OpenCharge[],
    amountAvailable: MoneyValue,
    paymentMethod: PaymentMethod,
    paymentDate: Date,
    notes?: string,
    paymentReference?: string,
  ): Promise<{
    items: ReceiptItemInput[];
    applied: Money;
    fullyPaid: boolean;
    updatedInstallment?: Awaited<
      ReturnType<Prisma.TransactionClient['installment']['update']>
    >;
  }> {
    const principalAmount = money(inst.amount as MoneyValue);
    const currentPaid = money(inst.paidAmount as MoneyValue);
    const principalOutstanding = principalAmount.minus(currentPaid);
    const chargesOutstanding = sumMoney(charges.map((c) => c.amount));
    const totalOutstanding = principalOutstanding.plus(chargesOutstanding);

    const toApply = Prisma.Decimal.max(
      0,
      Prisma.Decimal.min(money(amountAvailable), totalOutstanding),
    );
    if (toApply.lte(0)) {
      return {
        items: [],
        applied: money(0),
        fullyPaid: principalOutstanding.lte(0) && chargesOutstanding.lte(0),
      };
    }

    let remaining = toApply;
    const items: ReceiptItemInput[] = [];

    for (const charge of charges) {
      if (remaining.lte(0)) break;
      const pay = Prisma.Decimal.min(remaining, charge.amount);
      if (pay.lte(0)) continue;
      await this.installmentsRepository.updateChargeAmount(
        charge.id,
        charge.amount.minus(pay),
        tx,
      );
      items.push({
        installmentId: inst.id,
        installmentNumber: inst.number,
        amountApplied: pay,
        kind: PaymentReceiptItemKind.INTEREST_COMPONENT,
        componentName: charge.componentName,
      });
      remaining = remaining.minus(pay);
      charge.amount = charge.amount.minus(pay);
    }

    const principalPayment = Prisma.Decimal.max(
      0,
      Prisma.Decimal.min(remaining, principalOutstanding),
    );
    const newPaid = currentPaid.plus(principalPayment);
    remaining = remaining.minus(principalPayment);

    const chargesRemaining = sumMoney(charges.map((c) => c.amount));
    const fullyPaid = newPaid.gte(principalAmount) && chargesRemaining.lte(0);

    const updatedInstallment = await this.installmentsRepository.update(
      inst.id,
      {
        paidAmount: newPaid,
        paidAt: fullyPaid ? paymentDate : undefined,
        paymentMethod,
        paymentDate,
        paymentReference,
        // Solo se marca PARTIAL si algo del pago realmente tocó el capital
        // — si un cobro se aplicó únicamente a un recargo (mora/gastos) sin
        // abonar nada del capital, la cuota en sí sigue como estaba.
        status: fullyPaid
          ? 'PAID'
          : principalPayment.gt(0)
            ? 'PARTIAL'
            : undefined,
        notes,
      },
      tx,
    );

    if (principalPayment.gt(0)) {
      items.push({
        installmentId: inst.id,
        installmentNumber: inst.number,
        amountApplied: principalPayment,
        kind: PaymentReceiptItemKind.PRINCIPAL,
      });
    }

    return { items, applied: toApply, fullyPaid, updatedInstallment };
  }

  async createFromOrder(tenantId: string, saleOrderId: string) {
    // Idempotent: skip if loan already exists for this order
    const existing = await this.loansRepository.findBySaleOrder(
      tenantId,
      saleOrderId,
    );
    if (existing) return existing;

    const order = await this.sources.findSaleOrderWithItems(
      tenantId,
      saleOrderId,
    );
    if (!order)
      throw new NotFoundException(`Sale order ${saleOrderId} not found`);
    if (!order.installments || order.installments < 1) {
      throw new UnprocessableEntityException(
        'El pedido no tiene cuotas configuradas para generar un préstamo',
      );
    }

    // Misma fórmula que el pedido y la factura: la suma de las cuotas
    // coincide al guaraní con el total facturado.
    const interestRate = money(order.interestRate);
    const cash = saleAmounts({
      lines: order.items,
      surcharge: {
        type: order.surchargeType,
        amount: order.surchargeAmount,
      },
    });
    const financed = saleAmounts({
      lines: order.items,
      surcharge: {
        type: order.surchargeType,
        amount: order.surchargeAmount,
      },
      interestRate,
    });
    const principal = cash.total;
    const totalAmount = financed.total;
    const amounts = splitInstallments(totalAmount, order.installments);

    const now = new Date();

    const dueDayOfMonth = await this.sources.findDueDayOfMonth(tenantId);
    const firstDueDate = computeFirstDueDate(now, dueDayOfMonth ?? 5);

    return this.prisma.$transaction(async (tx) => {
      const loan = await this.loansRepository.createBare(
        {
          tenantId,
          saleOrderId,
          customerId: order.customerId,
          principal,
          interestRate,
          totalAmount,
          totalInstallments: order.installments!,
        },
        tx,
      );

      for (let i = 1; i <= order.installments!; i++) {
        await this.installmentsRepository.create(
          {
            tenantId,
            loanId: loan.id,
            number: i,
            dueDate: addMonths(firstDueDate, i - 1),
            amount: amounts[i - 1],
          },
          tx,
        );
      }

      return this.loansRepository.findWithSchedule(loan.id, tx);
    });
  }

  // Al emitir la factura de una venta a crédito, el vendedor puede elegir un
  // vencimiento distinto al día default del tenant — pero el préstamo y sus
  // cuotas ya se crearon antes, al aprobar el crédito (createFromOrder). Acá
  // se corre la reprogramación completa del cronograma a partir de esa fecha,
  // preservando el mismo patrón mensual. Nunca toca una cuota ya pagada —
  // en la práctica esto siempre corre con todo pendiente, porque la factura
  // se emite una única vez, justo después de la aprobación.
  async rescheduleInstallments(
    tenantId: string,
    saleOrderId: string,
    newFirstDueDate: Date,
  ) {
    const loan = await this.loansRepository.findScheduleBySaleOrder(
      tenantId,
      saleOrderId,
    );
    if (!loan) return; // venta al contado, no hay préstamo que reprogramar

    const current = loan.installments[0];
    if (!current || isSameDay(current.dueDate, newFirstDueDate)) return;
    if (loan.installments.some((i) => i.status === 'PAID')) return;

    await this.prisma.$transaction(async (tx) => {
      for (const inst of loan.installments) {
        await this.installmentsRepository.update(
          inst.id,
          { dueDate: addMonths(newFirstDueDate, inst.number - 1) },
          tx,
        );
      }
    });
  }

  async payInstallment(
    tenantId: string,
    installmentId: string,
    dto: PayInstallmentDto,
    userId?: string,
  ) {
    const installment = await this.installmentsRepository.findById(
      tenantId,
      installmentId,
    );
    if (!installment) throw new NotFoundException('Cuota no encontrada');
    if (installment.status === 'PAID') {
      throw new UnprocessableEntityException('Esta cuota ya fue pagada');
    }

    const charges =
      (await this.getOpenCharges([installmentId])).get(installmentId) ?? [];
    // Los créditos anteriores a los montos exactos pueden tener centavos: el
    // tope se redondea hacia arriba para que se pueda saldar la cuota.
    const ceiling = money(installment.amount)
      .minus(money(installment.paidAmount))
      .plus(sumMoney(charges.map((c) => c.amount)))
      .ceil();

    if (money(dto.amount).gt(ceiling)) {
      throw new UnprocessableEntityException(
        `El monto abonado (${dto.amount}) supera el saldo de la cuota (${ceiling.toString()})`,
      );
    }

    const rounding = collectionRounding({
      amount: dto.amount,
      paymentMethod: dto.paymentMethod,
      settles: money(dto.amount).gte(ceiling),
    });
    const paymentDate = dto.paymentDate
      ? new Date(dto.paymentDate)
      : new Date();

    const { fullyPaid, updatedInstallment, receipt } =
      await this.prisma.$transaction(async (tx) => {
        const { items, fullyPaid, updatedInstallment } =
          await this.applyPaymentToInstallment(
            tx,
            installment,
            charges,
            dto.amount,
            dto.paymentMethod,
            paymentDate,
            dto.notes,
            dto.paymentReference,
          );

        const receipt = await this.createPaymentReceipt(tx, tenantId, {
          loanId: installment.loanId,
          customerId: installment.loan.customerId,
          branchId: installment.loan.saleOrder.branchId,
          items,
          totalAmount: dto.amount,
          rounding,
          paymentMethod: dto.paymentMethod,
          paymentDate,
          paymentReference: dto.paymentReference,
          collectedById: userId,
          financialAccountId: dto.financialAccountId,
        });

        return { fullyPaid, updatedInstallment, receipt };
      });

    this.eventEmitter.emit('installment.paid', {
      tenantId,
      loanId: installment.loanId,
      saleOrderId: installment.loan.saleOrderId,
      installmentId,
      amount: dto.amount,
    });

    if (fullyPaid) {
      await this.checkAndCloseLoan(tenantId, installment.loanId);
    }

    const finalReceipt = await this.emitReceiptCreatedAndRefetch(
      tenantId,
      receipt,
    );
    return { installment: updatedInstallment, receipt: finalReceipt };
  }

  // Genera el PDF del recibo fuera de la transacción (Puppeteer no debe correr
  // con una transacción de Postgres abierta) y espera a que termine
  // (emitAsync) para poder devolver pdfFileId ya listo en la misma respuesta.
  private async emitReceiptCreatedAndRefetch(
    tenantId: string,
    receipt: Awaited<ReturnType<LoansService['createPaymentReceipt']>>,
  ) {
    await this.eventEmitter.emitAsync('payment.receipt.created', {
      tenantId,
      receiptId: receipt.id,
    });
    return this.findReceiptById(tenantId, receipt.id);
  }

  // Distributes amount across oldest-first pending installments (regular payment)
  async payByAmount(
    tenantId: string,
    loanId: string,
    dto: {
      amount: number;
      paymentMethod: string;
      paymentDate?: string;
      paymentReference?: string;
      notes?: string;
      financialAccountId?: string;
    },
    userId?: string,
  ) {
    const loan = await this.findOne(tenantId, loanId);
    if (loan.status === 'PAID') {
      throw new UnprocessableEntityException(
        'El préstamo ya está completamente pagado',
      );
    }

    const pending = await this.installmentsRepository.findPendingByLoan(
      tenantId,
      loanId,
    );
    if (!pending.length) {
      throw new UnprocessableEntityException(
        'No hay cuotas pendientes para imputar',
      );
    }

    const chargesByInstallment = await this.getOpenCharges(
      pending.map((i) => i.id),
    );
    const totalOutstanding = sumMoney(
      pending.map((i) =>
        money(i.amount)
          .minus(money(i.paidAmount))
          .plus(
            sumMoney(
              (chargesByInstallment.get(i.id) ?? []).map((c) => c.amount),
            ),
          ),
      ),
    );
    if (money(dto.amount).gt(totalOutstanding)) {
      throw new UnprocessableEntityException(
        `El monto (${dto.amount}) supera el saldo pendiente total (${totalOutstanding.toString()})`,
      );
    }
    // Salda lo elegido si termina justo al completar una cuota.
    let reached = money(0);
    const settlesAt = new Set<string>();
    for (const i of pending) {
      reached = reached.plus(
        money(i.amount)
          .minus(money(i.paidAmount))
          .plus(
            sumMoney(
              (chargesByInstallment.get(i.id) ?? []).map((c) => c.amount),
            ),
          ),
      );
      settlesAt.add(reached.toString());
    }
    const rounding = collectionRounding({
      amount: dto.amount,
      paymentMethod: dto.paymentMethod,
      settles: settlesAt.has(money(dto.amount).toString()),
    });

    const paymentDate = dto.paymentDate
      ? new Date(dto.paymentDate)
      : new Date();

    const receipt = await this.prisma.$transaction(async (tx) => {
      let remaining = money(dto.amount);
      const items: ReceiptItemInput[] = [];
      for (const inst of pending) {
        if (remaining.lte(0)) break;
        const charges = chargesByInstallment.get(inst.id) ?? [];
        const result = await this.applyPaymentToInstallment(
          tx,
          inst,
          charges,
          remaining,
          dto.paymentMethod as PaymentMethod,
          paymentDate,
          dto.notes,
        );
        items.push(...result.items);
        remaining = remaining.minus(result.applied);
      }

      return this.createPaymentReceipt(tx, tenantId, {
        loanId,
        customerId: loan.customerId,
        branchId: loan.saleOrder.branchId,
        items,
        totalAmount: dto.amount,
        rounding,
        paymentMethod: dto.paymentMethod as PaymentMethod,
        paymentDate,
        paymentReference: dto.paymentReference,
        collectedById: userId,
        financialAccountId: dto.financialAccountId,
      });
    });

    this.eventEmitter.emit('audit.log', {
      tenantId,
      module: 'finance',
      action: 'loan.payment.registered',
      resourceId: loanId,
    } satisfies AuditLogEvent);

    await this.checkAndCloseLoan(tenantId, loanId);
    const updatedLoan = await this.loansRepository.findById(tenantId, loanId);
    const finalReceipt = await this.emitReceiptCreatedAndRefetch(
      tenantId,
      receipt,
    );
    return { loan: updatedLoan, receipt: finalReceipt };
  }

  // Cobra una selección explícita de cuotas (elegidas a mano, o calculadas en
  // el frontend a partir de un monto — ver front/lib/finance-distribute.ts)
  // en un solo recibo. A diferencia de payByAmount, acá el caller decide
  // exactamente qué cuotas y cuánto se aplica a cada una — no siempre las
  // más antiguas primero ni siempre el saldo completo.
  async payInstallments(
    tenantId: string,
    loanId: string,
    dto: PayInstallmentsDto,
    userId?: string,
  ) {
    const loan = await this.findOne(tenantId, loanId);
    if (loan.status === 'PAID') {
      throw new UnprocessableEntityException(
        'El préstamo ya está completamente pagado',
      );
    }

    const pending = await this.installmentsRepository.findPendingByLoan(
      tenantId,
      loanId,
    );
    const pendingById = new Map(pending.map((i) => [i.id, i]));
    const chargesByInstallment = await this.getOpenCharges(
      dto.items.map((i) => i.installmentId),
    );

    let settles = true;
    for (const item of dto.items) {
      const inst = pendingById.get(item.installmentId);
      if (!inst) {
        throw new UnprocessableEntityException(
          `La cuota ${item.installmentId} no pertenece a este préstamo o ya está pagada`,
        );
      }
      const charges = chargesByInstallment.get(item.installmentId) ?? [];
      const outstanding = money(inst.amount)
        .ceil()
        .minus(money(inst.paidAmount))
        .plus(sumMoney(charges.map((c) => c.amount)));
      if (money(item.amount).gt(outstanding)) {
        throw new UnprocessableEntityException(
          `El monto para la cuota #${inst.number} (${item.amount}) supera su saldo (${outstanding.toString()})`,
        );
      }
      if (money(item.amount).lt(outstanding)) settles = false;
    }
    const rounding = collectionRounding({
      amount: sumMoney(dto.items.map((i) => i.amount)),
      paymentMethod: dto.paymentMethod,
      settles,
    });

    const paymentDate = dto.paymentDate
      ? new Date(dto.paymentDate)
      : new Date();

    const receipt = await this.prisma.$transaction(async (tx) => {
      const items: ReceiptItemInput[] = [];
      for (const item of dto.items) {
        const inst = pendingById.get(item.installmentId)!;
        const charges = chargesByInstallment.get(item.installmentId) ?? [];
        const result = await this.applyPaymentToInstallment(
          tx,
          inst,
          charges,
          item.amount,
          dto.paymentMethod,
          paymentDate,
          dto.notes,
        );
        items.push(...result.items);
      }

      return this.createPaymentReceipt(tx, tenantId, {
        loanId,
        customerId: loan.customerId,
        branchId: loan.saleOrder.branchId,
        items,
        totalAmount: sumMoney(dto.items.map((i) => i.amount)),
        rounding,
        paymentMethod: dto.paymentMethod,
        paymentDate,
        paymentReference: dto.paymentReference,
        collectedById: userId,
        financialAccountId: dto.financialAccountId,
      });
    });

    this.eventEmitter.emit('audit.log', {
      tenantId,
      module: 'finance',
      action: 'loan.payment.registered',
      resourceId: loanId,
    } satisfies AuditLogEvent);

    await this.checkAndCloseLoan(tenantId, loanId);
    const updatedLoan = await this.loansRepository.findById(tenantId, loanId);
    const finalReceipt = await this.emitReceiptCreatedAndRefetch(
      tenantId,
      receipt,
    );
    return { loan: updatedLoan, receipt: finalReceipt };
  }

  // Cuotas de varias ventas del mismo cliente en un solo cobro. Por defecto
  // sale un recibo con todas; con separateReceipts, uno por venta.
  async payCustomerInstallments(
    tenantId: string,
    customerId: string,
    dto: PayCustomerInstallmentsDto,
    userId?: string,
  ) {
    const ids = dto.items.map((i) => i.installmentId);
    if (ids.length === 0) {
      throw new UnprocessableEntityException('Elegí al menos una cuota');
    }
    if (new Set(ids).size !== ids.length) {
      throw new UnprocessableEntityException('Hay una cuota repetida');
    }

    const pending = await this.installmentsRepository.findPendingByIds(
      tenantId,
      ids,
    );
    const pendingById = new Map(pending.map((i) => [i.id, i]));
    const chargesByInstallment = await this.getOpenCharges(ids);

    const partialLoans = new Set<string>();
    for (const item of dto.items) {
      const inst = pendingById.get(item.installmentId);
      if (
        !inst ||
        inst.loan.customerId !== customerId ||
        inst.loan.status !== 'ACTIVE'
      ) {
        throw new UnprocessableEntityException(
          `La cuota ${item.installmentId} no es una cuota pendiente de este cliente`,
        );
      }
      const charges = chargesByInstallment.get(item.installmentId) ?? [];
      const outstanding = money(inst.amount)
        .ceil()
        .minus(money(inst.paidAmount))
        .plus(sumMoney(charges.map((c) => c.amount)));
      if (money(item.amount).gt(outstanding)) {
        throw new UnprocessableEntityException(
          `El monto para la cuota #${inst.number} (${item.amount}) supera su saldo (${outstanding.toString()})`,
        );
      }
      if (money(item.amount).lt(outstanding)) partialLoans.add(inst.loan.id);
    }

    const paymentDate = dto.paymentDate
      ? new Date(dto.paymentDate)
      : new Date();
    const loanIds = [
      ...new Set(
        dto.items.map((i) => pendingById.get(i.installmentId)!.loan.id),
      ),
    ];
    const branchOf = (loanId: string) =>
      pending.find((i) => i.loan.id === loanId)?.loan.saleOrder.branchId ??
      null;
    // Cada recibo es un comprobante: con recibos separados se redondea cada uno.
    const separate = !!dto.separateReceipts && loanIds.length > 1;
    const roundingOf = (loanId: string | null) =>
      collectionRounding({
        amount: sumMoney(
          dto.items
            .filter(
              (i) =>
                loanId === null ||
                pendingById.get(i.installmentId)!.loan.id === loanId,
            )
            .map((i) => i.amount),
        ),
        paymentMethod: dto.paymentMethod,
        settles:
          loanId === null ? partialLoans.size === 0 : !partialLoans.has(loanId),
      });
    const rounding = new Map<string | null, Money>(
      (separate ? loanIds : [null]).map(
        (id: string | null) => [id, roundingOf(id)] as const,
      ),
    );

    const receipts = await this.prisma.$transaction(async (tx) => {
      const byLoan = new Map<
        string,
        { items: ReceiptItemInput[]; total: Money }
      >();
      for (const item of dto.items) {
        const inst = pendingById.get(item.installmentId)!;
        const result = await this.applyPaymentToInstallment(
          tx,
          inst,
          chargesByInstallment.get(item.installmentId) ?? [],
          item.amount,
          dto.paymentMethod,
          paymentDate,
          dto.notes,
        );
        const group = byLoan.get(inst.loan.id) ?? {
          items: [],
          total: money(0),
        };
        group.items.push(...result.items);
        group.total = group.total.plus(money(item.amount));
        byLoan.set(inst.loan.id, group);
      }

      const common = {
        customerId,
        paymentMethod: dto.paymentMethod,
        paymentDate,
        paymentReference: dto.paymentReference,
        collectedById: userId,
        financialAccountId: dto.financialAccountId,
      };
      if (separate) {
        const created: Awaited<
          ReturnType<LoansService['createPaymentReceipt']>
        >[] = [];
        for (const loanId of loanIds) {
          const group = byLoan.get(loanId)!;
          created.push(
            await this.createPaymentReceipt(tx, tenantId, {
              ...common,
              loanId,
              branchId: branchOf(loanId),
              items: group.items,
              totalAmount: group.total,
              rounding: rounding.get(loanId),
            }),
          );
        }
        return created;
      }
      return [
        await this.createPaymentReceipt(tx, tenantId, {
          ...common,
          loanId: loanIds.length === 1 ? loanIds[0] : null,
          branchId: branchOf(loanIds[0]),
          items: loanIds.flatMap((loanId) => byLoan.get(loanId)!.items),
          totalAmount: sumMoney(dto.items.map((i) => i.amount)),
          rounding: rounding.get(null),
        }),
      ];
    });

    for (const loanId of loanIds) {
      this.eventEmitter.emit('audit.log', {
        tenantId,
        module: 'finance',
        action: 'loan.payment.registered',
        resourceId: loanId,
      } satisfies AuditLogEvent);
      await this.checkAndCloseLoan(tenantId, loanId);
    }

    const finalReceipts: Awaited<
      ReturnType<LoansService['findReceiptById']>
    >[] = [];
    for (const receipt of receipts) {
      finalReceipts.push(
        await this.emitReceiptCreatedAndRefetch(tenantId, receipt),
      );
    }
    return { receipts: finalReceipts };
  }

  // Advance payment: REDUCE_INSTALLMENTS cancels from end; REDUCE_AMOUNT redistributes balance
  async advancePayment(
    tenantId: string,
    loanId: string,
    dto: AdvancePaymentDto,
    userId?: string,
  ) {
    const loan = await this.findOne(tenantId, loanId);
    if (loan.status === 'PAID') {
      throw new UnprocessableEntityException(
        'El préstamo ya está completamente pagado',
      );
    }

    const pending = await this.installmentsRepository.findPendingByLoan(
      tenantId,
      loanId,
    );
    if (!pending.length) {
      throw new UnprocessableEntityException('No hay cuotas pendientes');
    }

    const chargesByInstallment = await this.getOpenCharges(
      pending.map((i) => i.id),
    );
    const principalOutstanding = sumMoney(
      pending.map((i) => money(i.amount).minus(money(i.paidAmount))),
    );
    const chargesOutstandingTotal = sumMoney(
      [...chargesByInstallment.values()].flat().map((c) => c.amount),
    );
    const totalOutstanding = principalOutstanding.plus(chargesOutstandingTotal);
    if (money(dto.amount).gt(totalOutstanding)) {
      throw new UnprocessableEntityException(
        `El adelanto (${dto.amount}) supera el saldo pendiente total (${totalOutstanding.toString()})`,
      );
    }
    const rounding = collectionRounding({
      amount: dto.amount,
      paymentMethod: dto.paymentMethod,
      settles:
        dto.mode === 'REDUCE_INSTALLMENTS' &&
        money(dto.amount).equals(totalOutstanding),
    });

    const paymentDate = dto.paymentDate
      ? new Date(dto.paymentDate)
      : new Date();

    let receipt: Awaited<
      ReturnType<LoansService['createPaymentReceipt']>
    > | null = null;

    if (dto.mode === 'REDUCE_INSTALLMENTS') {
      // Apply from last installment backwards — cancels end cuotas first
      const reversed = [...pending].reverse();
      receipt = await this.prisma.$transaction(async (tx) => {
        let remaining = money(dto.amount);
        const items: ReceiptItemInput[] = [];
        for (const inst of reversed) {
          if (remaining.lte(0)) break;
          const charges = chargesByInstallment.get(inst.id) ?? [];
          const result = await this.applyPaymentToInstallment(
            tx,
            inst,
            charges,
            remaining,
            dto.paymentMethod,
            paymentDate,
            dto.notes,
          );
          items.push(...result.items);
          remaining = remaining.minus(result.applied);
        }

        return this.createPaymentReceipt(tx, tenantId, {
          loanId,
          customerId: loan.customerId,
          branchId: loan.saleOrder.branchId,
          items,
          totalAmount: dto.amount,
          rounding,
          paymentMethod: dto.paymentMethod,
          paymentDate,
          paymentReference: dto.reference,
          collectedById: userId,
          financialAccountId: dto.financialAccountId,
        });
      });
    } else {
      // REDUCE_AMOUNT no genera recibo — no aplica un pago a cuotas
      // puntuales, recalcula el saldo restante entre todas por igual. No
      // toca InstallmentInterestCharge (son ajenos a `amount`), así que se
      // exige que no haya recargos vigentes antes de permitir este modo —
      // mismo criterio que ya exige que no haya cuotas PARTIAL.
      const hasPartial = pending.some((i) => i.status === 'PARTIAL');
      if (hasPartial) {
        throw new UnprocessableEntityException(
          'Existe una cuota parcialmente pagada. Finalice su pago antes de realizar un adelanto con reducción de monto.',
        );
      }
      if (chargesOutstandingTotal.gt(0)) {
        throw new UnprocessableEntityException(
          'Hay recargos de mora/interés pendientes. Cóbrelos antes de realizar un adelanto con reducción de monto.',
        );
      }

      // Los créditos anteriores a los montos exactos pueden tener centavos.
      const newOutstanding = roundGuaranies(
        sumMoney(
          pending.map((i) => money(i.amount).minus(money(i.paidAmount))),
        ).minus(money(dto.amount)),
      );
      const count = pending.length;
      const newAmounts = splitInstallments(newOutstanding, count);

      await this.prisma.$transaction(async (tx) => {
        await this.treasury.record(tx, tenantId, {
          direction: 'IN',
          amount: dto.amount,
          paymentMethod: dto.paymentMethod,
          branchId: loan.saleOrder.branchId,
          accountId: dto.financialAccountId,
          date: paymentDate,
          sourceType: 'LOAN_ADVANCE',
          sourceId: randomUUID(),
          reference: dto.reference,
          description: 'Adelanto de crédito que reduce el monto de las cuotas',
          userId,
        });
        for (let i = 0; i < count; i++) {
          const inst = pending[i];
          const newAmount = newAmounts[i];
          await this.installmentsRepository.update(
            inst.id,
            { amount: newAmount, paidAmount: 0, status: 'PENDING' },
            tx,
          );
        }
      });
    }

    this.eventEmitter.emit('audit.log', {
      tenantId,
      module: 'finance',
      action: 'loan.advance.paid',
      resourceId: loanId,
    } satisfies AuditLogEvent);

    await this.checkAndCloseLoan(tenantId, loanId);
    const updatedLoan = await this.loansRepository.findById(tenantId, loanId);
    const finalReceipt = receipt
      ? await this.emitReceiptCreatedAndRefetch(tenantId, receipt)
      : null;
    return { loan: updatedLoan, receipt: finalReceipt };
  }

  private async checkAndCloseLoan(tenantId: string, loanId: string) {
    const all = await this.installmentsRepository.findByLoan(tenantId, loanId);
    if (all.every((i) => i.status === 'PAID')) {
      await this.loansRepository.updateStatus(loanId, 'PAID');
      this.eventEmitter.emit('loan.paid', { tenantId, loanId });
    }
  }
}
