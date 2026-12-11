import type { QuantityValue } from '../../../common/units/quantity';
import { Injectable } from '@nestjs/common';
import { InvoiceStatus, PaymentMethod, Prisma } from '@prisma/client';
import { PrismaService } from '../../../prisma/prisma.service';
import { PrismaClientOrTx } from '../../../prisma/types';
import type { SeriesNumbering } from '../types/series-numbering';
import type {
  InvoicePdf,
  InvoicePdfStatus,
} from '../../../common/contracts/document-pdf.contract';

// Lo que hace falta para imprimir una factura: en papel térmico, en A4 o
// sobre la hoja de un talonario.
export const receiptSelect = {
  id: true,
  modality: true,
  invoicePrefix: true,
  invoiceNumber: true,
  timbrado: true,
  timbradoValidFrom: true,
  timbradoValidUntil: true,
  issuedAt: true,
  total: true,
  rounding: true,
  anonymousBuyer: true,
  status: true,
  invoiceType: true,
  sequential: true,
  seriesId: true,
  formPrintCount: true,
  formPrintedAt: true,
  physicalScan: { select: { id: true, originalName: true, mimeType: true } },
  series: { select: { printLayout: true } },
  tenant: {
    select: {
      name: true,
      razonSocial: true,
      nombreFantasia: true,
      ruc: true,
      address: true,
      numeroCasa: true,
      city: true,
      phone: true,
      actividadesEconomicas: true,
    },
  },
  saleOrder: {
    select: {
      saleType: true,
      customer: {
        select: {
          firstName: true,
          secondFirstName: true,
          lastName: true,
          secondLastName: true,
          documentType: true,
          documentNumber: true,
          taxpayerType: true,
          address: true,
        },
      },
      branch: {
        select: {
          name: true,
          address: true,
          numeroCasa: true,
          city: true,
        },
      },
    },
  },
  paymentReceipt: {
    select: {
      customer: {
        select: {
          firstName: true,
          secondFirstName: true,
          lastName: true,
          secondLastName: true,
          documentType: true,
          documentNumber: true,
          taxpayerType: true,
          address: true,
        },
      },
      branch: {
        select: { name: true, address: true, numeroCasa: true, city: true },
      },
    },
  },
  items: {
    select: {
      description: true,
      quantity: true,
      unitPrice: true,
      total: true,
      ivaRate: true,
      ivaAmount: true,
    },
  },
} satisfies Prisma.InvoiceSelect;

@Injectable()
export class InvoicesRepository implements InvoicePdf {
  private static readonly STALE_CLAIM_MS = 5 * 60 * 1000;

  constructor(private readonly prisma: PrismaService) {}

  async attachInvoicePdf(
    tenantId: string,
    invoiceId: string,
    fileId: string,
    attempt: { issuedAt: Date; status: InvoicePdfStatus },
  ) {
    const updated = await this.prisma.invoice.updateMany({
      where: {
        id: invoiceId,
        tenantId,
        status: attempt.status,
        pdfFileId: null,
        issuedAt: attempt.issuedAt,
      },
      data: { pdfFileId: fileId },
    });
    if (updated.count !== 1) {
      throw new Error(
        `La factura ${invoiceId} cambió durante la generación del PDF`,
      );
    }
  }

  private get include() {
    return {
      tenant: {
        select: {
          razonSocial: true,
          nombreFantasia: true,
          ruc: true,
          address: true,
          numeroCasa: true,
          city: true,
          department: true,
          phone: true,
          logoFileId: true,
        },
      },
      saleOrder: {
        include: {
          customer: true,
          downPayment: true,
          loan: {
            select: {
              totalAmount: true,
              interestRate: true,
              totalInstallments: true,
              installments: {
                orderBy: { number: 'asc' as const },
                take: 1,
                select: { dueDate: true },
              },
            },
          },
          branch: {
            select: {
              id: true,
              name: true,
              address: true,
              numeroCasa: true,
              city: true,
              phone: true,
              codigoEstablecimiento: true,
              puntoExpedicion: true,
            },
          },
        },
      },
      items: true,
      physicalScan: {
        select: { id: true, originalName: true, mimeType: true },
      },
    };
  }

  findAll(tenantId: string) {
    // Solo facturas de venta — las de intereses moratorios (invoiceType
    // INTEREST) no tienen saleOrder y se acceden desde el recibo de pago que
    // las generó, no desde el listado general de Facturación.
    return this.prisma.invoice.findMany({
      where: { tenantId, invoiceType: 'SALE' },
      include: this.include,
      orderBy: { createdAt: 'desc' },
    });
  }

  // Facturas de intereses moratorios: no tienen pedido de venta, el cliente
  // sale del recibo de cobro que las originó.
  findInterestInvoices(tenantId: string) {
    return this.prisma.invoice.findMany({
      where: { tenantId, invoiceType: 'INTEREST' },
      select: {
        id: true,
        status: true,
        issuedAt: true,
        createdAt: true,
        total: true,
        invoiceNumber: true,
        invoicePrefix: true,
        sequential: true,
        pdfFileId: true,
        modality: true,
        paymentReceipt: {
          select: {
            id: true,
            receiptNumber: true,
            customer: {
              select: {
                id: true,
                firstName: true,
                lastName: true,
                email: true,
              },
            },
          },
        },
      },
      orderBy: { createdAt: 'desc' },
    });
  }

  findById(tenantId: string, id: string) {
    return this.prisma.invoice.findFirst({
      where: { id, tenantId },
      include: this.include,
    });
  }

  findBySaleOrder(tenantId: string, saleOrderId: string) {
    return this.prisma.invoice.findFirst({
      where: { tenantId, saleOrderId },
      include: this.include,
    });
  }

  async hasPdf(tenantId: string, id: string): Promise<boolean> {
    const invoice = await this.prisma.invoice.findFirst({
      where: { id, tenantId, pdfFileId: { not: null } },
      select: { id: true },
    });
    return Boolean(invoice);
  }

  create(
    data: Prisma.InvoiceUncheckedCreateInput,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.create({ data });
  }

  createItem(
    data: Prisma.InvoiceItemUncheckedCreateInput,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoiceItem.create({ data });
  }

  createInterestInvoice(
    tenantId: string,
    data: {
      paymentReceiptId: string;
      numbering: SeriesNumbering | null;
      total: Prisma.Decimal;
      issuedAt: Date;
      items: {
        description: string;
        quantity: QuantityValue;
        unitPrice: Prisma.Decimal;
        total: Prisma.Decimal;
        ivaRate: number;
        ivaAmount: Prisma.Decimal;
        unitPriceWithoutIva: Prisma.Decimal;
      }[];
    },
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.create({
      data: {
        tenantId,
        invoiceType: 'INTEREST',
        status: 'PAID',
        saleOrderId: null,
        paymentReceiptId: data.paymentReceiptId,
        ...(data.numbering ?? {}),
        total: data.total,
        issuedAt: data.issuedAt,
        items: { create: data.items.map((item) => ({ ...item, tenantId })) },
      },
      include: { items: true },
    });
  }

  // Factura de una venta ya cobrada en caja: nace pagada y numerada.
  createPaid(
    tenantId: string,
    data: {
      saleOrderId: string;
      numbering: SeriesNumbering;
      total: Prisma.Decimal;
      rounding: Prisma.Decimal;
      issuedAt: Date;
      paymentMethod: PaymentMethod | null;
      anonymousBuyer: boolean;
      items: Omit<
        Prisma.InvoiceItemCreateManyInvoiceInput,
        'id' | 'tenantId'
      >[];
    },
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.create({
      data: {
        tenantId,
        saleOrderId: data.saleOrderId,
        invoiceType: 'SALE',
        status: 'PAID',
        ...data.numbering,
        total: data.total,
        rounding: data.rounding,
        issuedAt: data.issuedAt,
        paymentMethod: data.paymentMethod,
        anonymousBuyer: data.anonymousBuyer,
        items: { create: data.items.map((item) => ({ ...item, tenantId })) },
      },
      select: { id: true },
    });
  }

  findForReceipt(tenantId: string, saleOrderId: string) {
    return this.prisma.invoice.findFirst({
      where: { tenantId, saleOrderId },
      select: receiptSelect,
    });
  }

  // Factura de venta o de intereses a imprimir sobre la hoja del talonario.
  findForForm(tenantId: string, id: string) {
    return this.prisma.invoice.findFirst({
      where: { id, tenantId },
      select: receiptSelect,
    });
  }

  // Lo que hace falta para enviar la mercadería con una nota de remisión.
  findForRemission(
    tenantId: string,
    id: string,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        status: true,
        invoiceType: true,
        anonymousBuyer: true,
        invoicePrefix: true,
        invoiceNumber: true,
        timbrado: true,
        issuedAt: true,
        series: { select: { branchId: true } },
        saleOrder: {
          select: {
            branchId: true,
            customer: {
              select: {
                id: true,
                firstName: true,
                secondFirstName: true,
                lastName: true,
                secondLastName: true,
                documentType: true,
                documentNumber: true,
                taxpayerType: true,
                address: true,
                city: true,
              },
            },
          },
        },
        items: {
          select: {
            id: true,
            description: true,
            quantity: true,
            saleOrderItemId: true,
          },
          orderBy: { id: 'asc' },
        },
      },
    });
  }

  // Lo que hace falta para acreditar o anular una factura.
  findForCredit(
    tenantId: string,
    id: string,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.findFirst({
      where: { id, tenantId },
      select: {
        id: true,
        status: true,
        invoiceType: true,
        total: true,
        rounding: true,
        creditedTotal: true,
        anonymousBuyer: true,
        invoicePrefix: true,
        invoiceNumber: true,
        issuedAt: true,
        updatedAt: true,
        saleOrderId: true,
        series: { select: { branchId: true } },
        saleOrder: {
          select: {
            status: true,
            saleType: true,
            customerId: true,
            branchId: true,
            downPayment: { select: { amount: true } },
            customer: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
        paymentReceipt: {
          select: {
            customerId: true,
            branchId: true,
            customer: {
              select: { id: true, firstName: true, lastName: true },
            },
          },
        },
        items: {
          select: {
            id: true,
            description: true,
            quantity: true,
            unitPrice: true,
            total: true,
            ivaRate: true,
            saleOrderItemId: true,
          },
          orderBy: { id: 'asc' },
        },
      },
    });
  }

  /**
   * Suma lo acreditado solo si nadie acreditó la factura mientras tanto: dos
   * notas simultáneas no pueden pasarse del total.
   */
  addCredited(
    tenantId: string,
    id: string,
    observedCredited: Prisma.Decimal | number,
    amount: number,
    client: PrismaClientOrTx,
  ) {
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status: { in: ['ISSUED', 'PAID'] },
        creditedTotal: observedCredited,
      },
      data: { creditedTotal: { increment: amount } },
    });
  }

  voidIfAllowed(
    tenantId: string,
    id: string,
    status: 'ISSUED' | 'PAID',
    observedUpdatedAt: Date,
    reason: string,
    now: Date,
    client: PrismaClientOrTx,
  ) {
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status,
        updatedAt: observedUpdatedAt,
        creditedTotal: 0,
      },
      data: { status: 'CANCELLED', voidReason: reason, voidedAt: now },
    });
  }

  findInterestForNumbering(tenantId: string, id: string) {
    return this.prisma.invoice.findFirst({
      where: { id, tenantId, invoiceType: 'INTEREST', status: 'PAID' },
      select: {
        id: true,
        sequential: true,
        issuedAt: true,
        total: true,
        paymentReceiptId: true,
        paymentReceipt: { select: { branchId: true } },
      },
    });
  }

  assignNumber(
    tenantId: string,
    id: string,
    numbering: SeriesNumbering,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.updateMany({
      where: { id, tenantId, invoiceType: 'INTEREST', sequential: null },
      data: numbering,
    });
  }

  updateStatus(
    tenantId: string,
    id: string,
    status: InvoiceStatus,
    extra?: Partial<Prisma.InvoiceUncheckedUpdateManyInput>,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.updateMany({
      where: { id, tenantId },
      data: { status, ...extra },
    });
  }

  claimIssue(
    tenantId: string,
    id: string,
    observedUpdatedAt: Date,
    attemptAt: Date,
    data: Partial<Prisma.InvoiceUncheckedUpdateManyInput>,
    client: PrismaClientOrTx = this.prisma,
  ) {
    const staleBefore = new Date(
      attemptAt.getTime() - InvoicesRepository.STALE_CLAIM_MS,
    );
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status: 'PENDING',
        pdfFileId: null,
        updatedAt: observedUpdatedAt,
        OR: [{ issuedAt: null }, { issuedAt: { lt: staleBefore } }],
      },
      data: {
        ...data,
        dueDate: data.dueDate ?? null,
        notes: data.notes ?? null,
        issuedAt: attemptAt,
      },
    });
  }

  releaseIssueClaim(
    tenantId: string,
    id: string,
    attemptAt: Date,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status: 'PENDING',
        pdfFileId: null,
        issuedAt: attemptAt,
      },
      data: {
        issuedAt: null,
        dueDate: null,
        paymentMethod: null,
        notes: null,
      },
    });
  }

  cancelIfAllowed(
    tenantId: string,
    id: string,
    status: 'PENDING' | 'ISSUED',
    observedUpdatedAt: Date,
    now: Date,
    client: PrismaClientOrTx = this.prisma,
  ) {
    const staleBefore = new Date(
      now.getTime() - InvoicesRepository.STALE_CLAIM_MS,
    );
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status,
        updatedAt: observedUpdatedAt,
        ...(status === 'PENDING'
          ? {
              pdfFileId: null,
              OR: [{ issuedAt: null }, { issuedAt: { lt: staleBefore } }],
            }
          : {}),
      },
      data: { status: 'CANCELLED' },
    });
  }

  /**
   * Último paso de una emisión: solo permite pasar a ISSUED si el PDF ya fue
   * persistido. La condición vive en la base para que ninguna llamada pueda
   * confirmar una factura sin comprobante por una carrera entre requests.
   */
  finalizeIssue(
    tenantId: string,
    id: string,
    attemptAt: Date,
    client: PrismaClientOrTx = this.prisma,
  ) {
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status: 'PENDING',
        pdfFileId: { not: null },
        issuedAt: attemptAt,
      },
      data: { status: 'ISSUED' },
    });
  }

  /**
   * Emite una factura de talonario de imprenta: el comprobante es la hoja
   * preimpresa, así que pasa a ISSUED sin esperar un PDF.
   */
  issuePreprinted(
    tenantId: string,
    id: string,
    observedUpdatedAt: Date,
    attemptAt: Date,
    data: Partial<Prisma.InvoiceUncheckedUpdateManyInput>,
    client: PrismaClientOrTx = this.prisma,
  ) {
    const staleBefore = new Date(
      attemptAt.getTime() - InvoicesRepository.STALE_CLAIM_MS,
    );
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        status: 'PENDING',
        pdfFileId: null,
        updatedAt: observedUpdatedAt,
        OR: [{ issuedAt: null }, { issuedAt: { lt: staleBefore } }],
      },
      data: {
        ...data,
        dueDate: data.dueDate ?? null,
        notes: data.notes ?? null,
        issuedAt: attemptAt,
        status: 'ISSUED',
      },
    });
  }

  recordFormPrint(tenantId: string, id: string, at: Date) {
    return this.prisma.invoice.updateMany({
      where: {
        id,
        tenantId,
        modality: 'PREPRINTED',
        sequential: { not: null },
      },
      data: { formPrintCount: { increment: 1 }, formPrintedAt: at },
    });
  }

  // La factura pasa a otra hoja del talonario: lo impreso y el escaneo eran
  // de la hoja anterior.
  moveToSheet(
    tenantId: string,
    id: string,
    fromSequential: number,
    numbering: SeriesNumbering,
    client: PrismaClientOrTx,
  ) {
    return client.invoice.updateMany({
      where: {
        id,
        tenantId,
        modality: 'PREPRINTED',
        sequential: fromSequential,
        status: { in: ['ISSUED', 'PAID'] },
      },
      data: {
        ...numbering,
        formPrintCount: 0,
        formPrintedAt: null,
        physicalScanFileId: null,
      },
    });
  }

  setPhysicalScan(tenantId: string, id: string, fileId: string | null) {
    return this.prisma.invoice.updateMany({
      where: {
        id,
        tenantId,
        modality: 'PREPRINTED',
        sequential: { not: null },
      },
      data: { physicalScanFileId: fileId },
    });
  }
}
