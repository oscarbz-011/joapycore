import { createElement, type ComponentType } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';
import type { BillingSeries } from './api/billing';
import type { ActivePosSession, PosInvoiceSeries, PosPaymentOption, PosTerminal } from './api/pos';
import type { Customer } from './api/sales';
import { STANDARD_PREPRINTED_LAYOUT } from './preprinted-form';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  data: {} as Record<string, unknown>,
}));

vi.mock('next/navigation', () => ({
  useRouter: () => ({ push: () => undefined }),
  useParams: () => ({ id: 'terminal-1' }),
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({
    jwtPayload: { sub: 'me', tenantId: 'tenant-1', permissions: state.permissions, activeModules: ['pos', 'billing'] },
  }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: ({ queryKey }: { queryKey: string[] }) => ({
    data: state.data[queryKey[0]],
    isLoading: false,
    isError: false,
    isSuccess: true,
    error: null,
  }),
  useQueries: ({ queries }: { queries: Array<{ queryKey: string[] }> }) =>
    queries.map(({ queryKey }) => ({ data: state.data[queryKey[0]] })),
  useQueryClient: () => ({ invalidateQueries: () => Promise.resolve() }),
  useMutation: () => ({ isPending: false, isError: false, mutate: () => undefined }),
}));

const { default: PosTerminalsPage } = await import('@/app/(dashboard)/dashboard/settings/pos-terminals/page');
const { PosTerminalForm } = await import('@/app/(dashboard)/dashboard/settings/pos-terminals/_form');
const { PosCustomerPicker } = await import('@/components/pos/pos-customer-picker');
const { default: PosPage } = await import('@/app/(dashboard)/dashboard/pos/page');

function makeTerminal(overrides: Partial<PosTerminal> = {}): PosTerminal {
  return {
    id: 'terminal-1',
    branchId: 'branch-1',
    name: 'Caja 1',
    isActive: true,
    invoiceSeriesId: null,
    printFormat: 'A4',
    thermalPaperReportFileId: null,
    thermalPaperConservation: null,
    branch: { id: 'branch-1', name: 'Central' },
    thermalPaperReport: null,
    ...overrides,
  };
}

const SERIES: BillingSeries = {
  id: 'series-1',
  branchId: 'branch-1',
  documentType: 'INVOICE',
  modality: 'PREPRINTED',
  timbrado: '12345678',
  validFrom: '2026-01-01',
  validUntil: '2099-12-31',
  establecimiento: '001',
  puntoExpedicion: '002',
  serieCode: '',
  rangeFrom: 1,
  rangeTo: 500,
  nextNumber: 42,
  isActive: true,
  printLayout: STANDARD_PREPRINTED_LAYOUT,
  createdAt: '2026-01-01T00:00:00.000Z',
  updatedAt: '2026-01-01T00:00:00.000Z',
  branch: { id: 'branch-1', name: 'Central' },
  _count: { invoices: 0 },
};

const POS_SERIES: PosInvoiceSeries = {
  id: 'series-1',
  branchId: 'branch-1',
  modality: 'PREPRINTED',
  establecimiento: '001',
  puntoExpedicion: '002',
  timbrado: '12345678',
  rangeFrom: 1,
  rangeTo: 500,
  nextNumber: 42,
  isInvoiceSeries: true,
  problem: null,
};

function makeSession(invoiceSeries: PosInvoiceSeries | null): ActivePosSession {
  return {
    id: 'session-1',
    terminalId: 'terminal-1',
    cashierId: 'me',
    status: 'OPEN',
    openingCash: 0,
    closingCash: null,
    expectedCash: null,
    difference: null,
    openedAt: '2026-06-15T12:00:00.000Z',
    closedAt: null,
    notes: null,
    terminal: {
      id: 'terminal-1',
      name: 'Caja 1',
      branchId: 'branch-1',
      invoiceSeriesId: invoiceSeries?.id ?? null,
      printFormat: 'A4',
      thermalPaperConservation: null,
    },
    cashier: { id: 'me', firstName: 'Ana', lastName: 'Gómez' },
    invoiceSeries,
  };
}

const METHODS: PosPaymentOption[] = [
  { id: 'pm-cash', name: 'Efectivo', type: 'CASH', isActive: true, position: 0 },
  { id: 'pm-qr', name: 'Bancard QR', type: 'QR', isActive: true, position: 1 },
  { id: 'pm-card', name: 'Tarjeta', type: 'CARD', isActive: true, position: 2 },
];

function render<P extends object>(type: ComponentType<P>, props: P): string {
  return renderToStaticMarkup(createElement(type, props));
}

beforeEach(() => {
  state.permissions = [];
  state.data = {};
});

describe('cash registers settings', () => {
  it('warns about a cash register that cannot charge because it has no invoice series', () => {
    state.data = {
      'pos-terminals': [makeTerminal(), makeTerminal({ id: 'terminal-2', name: 'Caja 2', invoiceSeriesId: 'series-1', printFormat: 'THERMAL_80' })],
      branches: [{ id: 'branch-1', name: 'Central' }],
    };
    const html = render(PosTerminalsPage, {});

    expect(html).toContain('Sin serie: no puede cobrar');
    expect(html).toContain('Asignada');
    expect(html).toContain('Térmica 80 mm');
  });

  it('explains that thermal paper needs the durability report', () => {
    state.data = { 'billing-series': [SERIES] };
    const html = render(PosTerminalForm, { terminal: makeTerminal(), onDone: () => undefined });

    expect(html).toContain('RG 27/19');
    expect(html).toContain('Informe de durabilidad del papel térmico');
  });

  it('shows the uploaded report and does not ask for it again', () => {
    state.data = { 'billing-series': [SERIES] };
    const html = render(PosTerminalForm, {
      terminal: makeTerminal({
        printFormat: 'THERMAL_80',
        thermalPaperReportFileId: 'file-1',
        thermalPaperConservation: 'Lejos del calor',
        thermalPaperReport: { id: 'file-1', originalName: 'informe-papel.pdf' },
      }),
      onDone: () => undefined,
    });

    expect(html).toContain('informe-papel.pdf');
    expect(html).not.toContain('se habilita al cargar');
  });

  it('tells when the branch has no invoice series to assign', () => {
    state.data = { 'billing-series': [{ ...SERIES, branchId: 'branch-2' }] };
    const html = render(PosTerminalForm, { terminal: makeTerminal(), onDone: () => undefined });

    expect(html).toContain('no tiene series de facturas activas');
  });
});

describe('invoice buyer at the cash register', () => {
  it('invoices to "Sin Nombre" until a customer is chosen', () => {
    state.permissions = ['customers:create'];
    const html = render(PosCustomerPicker, { value: null, onChange: () => undefined });

    expect(html).toContain('Sin Nombre');
    expect(html).toContain('Buscar cliente por nombre, C.I. o RUC');
    expect(html).toContain('Nuevo cliente');
  });

  it('does not offer creating customers without permission', () => {
    expect(render(PosCustomerPicker, { value: null, onChange: () => undefined })).not.toContain('Nuevo cliente');
  });

  it('shows the chosen company with its RUC', () => {
    const company = {
      id: 'c-1',
      firstName: 'TIPS S.A.',
      secondFirstName: null,
      lastName: '',
      secondLastName: null,
      documentType: 'RUC',
      documentNumber: '80069563-1',
      taxpayerType: 'COMPANY',
    } as Customer;
    const html = render(PosCustomerPicker, { value: company, onChange: () => undefined });

    expect(html).toContain('TIPS S.A.');
    expect(html).toContain('RUC 80069563-1');
  });
});

describe('sale screen', () => {
  it('blocks charging when the cash register has no invoice series', () => {
    state.data = { 'pos-active-session': makeSession(null) };
    const html = render(PosPage, {});

    expect(html).toContain('Esta caja no tiene una serie de facturas');
    expect(html).not.toContain('N° de la hoja del talonario');
  });

  it('asks for the talonario page, suggesting the next number', () => {
    state.data = { 'pos-active-session': makeSession(POS_SERIES) };
    const html = render(PosPage, {});

    expect(html).toContain('N° de la hoja del talonario (001-002)');
    expect(html).toContain('value="42"');
    expect(html).toContain('al cobrar se imprimen los datos de la venta sobre ella');
  });

  it('shows why an expired timbrado cannot invoice', () => {
    state.data = { 'pos-active-session': makeSession({ ...POS_SERIES, problem: 'El timbrado venció el 31/12/2025' }) };
    expect(render(PosPage, {})).toContain('El timbrado venció el 31/12/2025');
  });

  it('does not ask for a number with a self-printed series', () => {
    state.data = { 'pos-active-session': makeSession({ ...POS_SERIES, modality: 'SELF_PRINTED' }) };
    const html = render(PosPage, {});

    expect(html).not.toContain('N° de la hoja del talonario');
    expect(html).toContain('Ir a cobrar');
  });
});

describe('POS view of the cash register', () => {
  it('lets the view follow the device by default', () => {
    state.permissions = ['pos:terminal:manage'];
    const html = render(PosTerminalForm, { terminal: makeTerminal(), onDone: () => undefined });

    expect(html).toContain('Pantalla del POS');
    expect(html).toContain('Automática');
    expect(html).toContain('el cajero la puede cambiar');
  });

  it('shows the view fixed on the cash register', () => {
    const html = render(PosTerminalForm, { terminal: makeTerminal({ viewMode: 'TOUCH' }), onDone: () => undefined });

    expect(html).toContain('Siempre táctil');
    expect(html).toContain('El cajero no puede cambiarla en esta caja.');
  });

  it('offers the touch and desktop switch on the sale screen unless the register fixes it', () => {
    state.data = { 'pos-active-session': makeSession(null) };
    expect(render(PosPage, {})).toContain('aria-label="Vista del POS"');

    const fixed = makeSession(null);
    state.data = { 'pos-active-session': { ...fixed, terminal: { ...fixed.terminal, viewMode: 'DESKTOP' } } };
    const html = render(PosPage, {});
    expect(html).not.toContain('aria-label="Vista del POS"');
    expect(html).toContain('Vista escritorio');
  });
});

describe('checkout screen', () => {
  const props = {
    methods: METHODS,
    itemCount: 2,
    customerName: 'Sin Nombre',
    total: 175_000,
    rounding: 0,
    toPay: 175_000,
    payments: [{ key: 'p0', methodId: 'pm-cash', amount: 200_000 }],
    onPayments: () => undefined,
    accountGaps: [],
    error: '',
    isPending: false,
    canConfirm: true,
    onConfirm: () => undefined,
    onBack: () => undefined,
  };

  it('shows the keypad, the quick amounts and the change on a touch screen', async () => {
    const { PosCheckout } = await import('@/components/pos/pos-checkout');
    const html = render(PosCheckout, { ...props, mode: 'TOUCH' });

    expect(html).toContain('Teclado numérico');
    expect(html).toContain('Montos rápidos');
    expect(html).toContain('Monto recibido');
    expect(html).toContain('Vuelto');
    expect(html).toMatch(/25\.000/);
  });

  it('types the amount without a keypad on a desktop', async () => {
    const { PosCheckout } = await import('@/components/pos/pos-checkout');
    const html = render(PosCheckout, { ...props, mode: 'DESKTOP' });

    expect(html).not.toContain('Teclado numérico');
    expect(html).toContain('Cobrar y facturar');
  });

  it('offers the methods the company created, by name', async () => {
    const { PosCheckout } = await import('@/components/pos/pos-checkout');
    const html = render(PosCheckout, { ...props, mode: 'DESKTOP' });

    expect(html).toContain('>Efectivo<');
    expect(html).toContain('>Bancard QR<');
    expect(html).toContain('>Tarjeta<');
    expect(html).not.toContain('Cheque');
  });

  it('asks for the amount in a non-cash method by its name, without quick cash amounts', async () => {
    const { PosCheckout } = await import('@/components/pos/pos-checkout');
    const html = render(PosCheckout, {
      ...props,
      mode: 'DESKTOP',
      payments: [{ key: 'p0', methodId: 'pm-qr', amount: 175_000 }],
    });

    expect(html).toContain('Monto en Bancard QR');
    expect(html).not.toContain('Montos rápidos');
  });

  it('does not give change on a card payment', async () => {
    const { PosCheckout } = await import('@/components/pos/pos-checkout');
    const html = render(PosCheckout, {
      ...props,
      mode: 'DESKTOP',
      payments: [{ key: 'p0', methodId: 'pm-card', amount: 200_000 }],
    });

    expect(html).toContain('El vuelto solo se puede dar en efectivo');
  });
});

describe('POS payment methods settings', () => {
  it('lists the methods with their type and lets a manager create another one', async () => {
    state.permissions = ['pos:terminals:manage'];
    state.data = { 'pos-payment-methods': [...METHODS, { ...METHODS[0], id: 'pm-old', name: 'Giros', type: 'BANK_TRANSFER', isActive: false }] };
    const { PosPaymentMethodsCard } = await import('@/components/pos/pos-payment-methods-card');
    const html = render(PosPaymentMethodsCard, {});

    expect(html).toContain('Medios de pago del POS');
    expect(html).toContain('Bancard QR');
    expect(html).toContain('Transferencia bancaria');
    expect(html).toContain('De baja');
    expect(html).toContain('Reactivar');
    expect(html).toContain('Nuevo medio de pago');
    expect(html).toContain('Agregar');
  });

  it('only lists the methods without permission', async () => {
    state.data = { 'pos-payment-methods': METHODS };
    const { PosPaymentMethodsCard } = await import('@/components/pos/pos-payment-methods-card');
    const html = render(PosPaymentMethodsCard, {});

    expect(html).toContain('Bancard QR');
    expect(html).not.toContain('Nuevo medio de pago');
    expect(html).not.toContain('Dar de baja');
  });

  it('refuses an empty name, a missing type and a repeated name', async () => {
    const { paymentMethodProblem } = await import('@/components/pos/pos-payment-methods-card');

    expect(paymentMethodProblem('  ', 'CASH', METHODS)).toBe('Escribí el nombre del medio de pago');
    expect(paymentMethodProblem('Tigo Money', null, METHODS)).toBe('Elegí el tipo del medio de pago');
    expect(paymentMethodProblem(' bancard   qr ', 'QR', METHODS)).toBe('Ya hay un medio de pago llamado Bancard QR');
    expect(paymentMethodProblem('Tigo Money', 'QR', METHODS)).toBeNull();
  });
});

describe('sale screen header and closing', () => {
  it('lists the withdrawals of the session and warns about the pending ones', async () => {
    const { PosSessionOutflows } = await import('@/components/pos/pos-session-outflows');
    const html = render(PosSessionOutflows, {
      outflows: [
        { kind: 'WITHDRAWAL', reason: 'Retiro parcial', amount: 30_000, status: 'APPROVED' },
        { kind: 'EXPENSE', reason: 'Bolsas', amount: 5_000, status: 'PENDING' },
      ],
    });

    expect(html).toContain('Retiro parcial');
    expect(html).toMatch(/Gs\.\s30\.000/);
    expect(html).toContain('Pendiente de aprobación');
    expect(html).toContain('resolvelos antes de cerrar la caja');
  });

  it('says when nothing left the cash register', async () => {
    const { PosSessionOutflows } = await import('@/components/pos/pos-session-outflows');
    const html = render(PosSessionOutflows, { outflows: [] });

    expect(html).toContain('No hubo retiros ni gastos en esta sesión');
    expect(html).not.toContain('pendientes de aprobación');
  });

  it('shows only the cash register and its cashier', () => {
    state.data = { 'pos-active-session': makeSession(POS_SERIES), 'pos-payment-methods': METHODS };
    const html = render(PosPage, {});

    expect(html).toContain('Caja 1');
    expect(html).toContain('Cajero: Ana Gómez');
    expect(html).not.toContain('Apertura');
  });

  it('offers to show only the POS in full screen, and to leave it', async () => {
    state.data = { 'pos-active-session': makeSession(POS_SERIES), 'pos-payment-methods': METHODS };
    expect(render(PosPage, {})).toContain('Pantalla completa');

    const { PosFullscreenButton } = await import('@/components/pos/pos-fullscreen-button');
    const html = render(PosFullscreenButton, { on: true, onToggle: () => undefined });
    expect(html).toContain('Salir de pantalla completa');
    expect(html).toContain('aria-pressed="true"');
  });

  it('sums the session sales by payment method for the cash count', async () => {
    const payment = (id: string, amount: number, paymentMethod: string, methodName: string | null) => ({
      id,
      amount,
      paymentMethod,
      methodName,
    });
    state.data = {
      'pos-session-sales': [
        { id: 's1', salePayments: [payment('a', 100_000, 'CASH', 'Efectivo'), payment('b', 24_000, 'QR', 'Bancard QR')] },
        { id: 's2', salePayments: [payment('c', 50_000, 'CASH', 'Efectivo')] },
        { id: 's3', salePayments: [payment('d', 10_000, 'CARD', null)] },
      ],
    };
    const { PosSessionSalesSummary } = await import('@/components/pos/pos-session-sales-summary');
    const html = render(PosSessionSalesSummary, { sessionId: 'session-1' });

    expect(html).toContain('Ventas de la sesión');
    expect(html).toContain('3 ventas');
    expect(html).toMatch(/Efectivo<\/td><td[^>]*>2<\/td><td[^>]*>Gs\.\s150\.000/);
    expect(html).toContain('Bancard QR');
    expect(html).toContain('Tarjeta (débito/crédito)');
    expect(html).toMatch(/Total vendido[\s\S]*Gs\.\s184\.000/);
  });
});
