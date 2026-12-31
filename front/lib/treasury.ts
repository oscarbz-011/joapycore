import Decimal from 'decimal.js';
import { money } from './money';
import type {
  CashDepositStatus,
  CashOutflowKind,
  CashOutflowMode,
  CashOutflowStatus,
  CashSessionStatus,
  FinancialAccount,
  FinancialAccountType,
  PayableAccounts,
  TreasuryDirection,
  TreasuryMovement,
  TreasurySettings,
  TreasurySource,
} from './api/treasury';
import { CURRENCY_FORMATS } from './currency-catalog';
import { formatDatePY } from './date';
import type { PaymentMethod } from './payment-methods';

export const TREASURY_PATH = '/dashboard/treasury';

export const ACCOUNT_TYPES: FinancialAccountType[] = ['CASH', 'BANK', 'CARD_SETTLEMENT', 'INVESTMENT'];

export const ACCOUNT_TYPE_LABELS: Record<FinancialAccountType, string> = {
  CASH: 'Caja (efectivo)',
  BANK: 'Cuenta bancaria',
  CARD_SETTLEMENT: 'Liquidación de tarjetas',
  INVESTMENT: 'Inversión',
  PETTY_CASH: 'Caja chica',
};

export const SOURCE_LABELS: Record<TreasurySource, string> = {
  OPENING: 'Saldo inicial',
  TRANSFER: 'Transferencia',
  ADJUSTMENT: 'Ajuste',
  SALE_PAYMENT: 'Cobro de venta',
  DOWN_PAYMENT: 'Entrega inicial',
  PAYMENT_RECORD: 'Cobro de cuenta por cobrar',
  PAYMENT_RECEIPT: 'Cobro de cuotas',
  LOAN_ADVANCE: 'Adelanto de crédito',
  SUPPLIER_PAYMENT: 'Pago a proveedor',
  BILLING_REFUND: 'Devolución al cliente',
  PAYROLL: 'Sueldos',
  CASH_COUNT: 'Diferencia de arqueo',
  CASH_OUTFLOW: 'Egreso de caja',
  CASH_FUND: 'Fondo de caja',
  CASH_DEPOSIT: 'Depósito de caja',
  PETTY_CASH_EXPENSE: 'Gasto de caja chica',
  PETTY_CASH_ADVANCE: 'Vale a rendir',
  PETTY_CASH_RETURN: 'Devolución a caja chica',
  PETTY_CASH_COUNT: 'Diferencia de arqueo de caja chica',
};

export const CASH_PATH = `${TREASURY_PATH}/cash`;
export const DEPOSITS_PATH = `${TREASURY_PATH}/deposits`;
export const PETTY_CASH_PATH = `${TREASURY_PATH}/petty-cash`;

export const CASH_DEPOSIT_STATUS_LABELS: Record<CashDepositStatus, string> = {
  PENDING: 'Por confirmar',
  CONFIRMED: 'Confirmado',
  REJECTED: 'Rechazado',
};

/** Cómo se lee el depósito de un cierre: sigue en camino, llegó o volvió a la caja. */
export function closingDepositLabel(
  accountName: string,
  deposit: { status: CashDepositStatus } | null,
): string {
  if (!deposit) return `Depositado en ${accountName}`;
  if (deposit.status === 'PENDING') return `A depositar en ${accountName}, por confirmar`;
  if (deposit.status === 'CONFIRMED') return `Depositado en ${accountName}`;
  return `Rechazado en ${accountName}: volvió a la caja`;
}

/** Lo que impide confirmar un depósito: no puede llegar más de lo enviado y si llega otro monto hay que explicarlo. */
export function depositReceiptProblem(sent: Decimal.Value, received: number | null, note: string): string | null {
  if (received === null) return 'Indicá cuánto llegó';
  const arrived = money(received);
  if (arrived.isNegative()) return 'El monto no puede ser negativo';
  if (arrived.gt(money(sent))) return 'No puede llegar más de lo que se envió';
  if (!arrived.eq(money(sent)) && !note.trim()) return 'Llegó otro monto: explicá la diferencia';
  return null;
}

export const CASH_SESSION_STATUS_LABELS: Record<CashSessionStatus, string> = {
  OPEN: 'Abierta',
  CLOSED: 'Cerrada',
  DISCREPANCY: 'Cerrada con diferencia',
};

export const CASH_OUTFLOW_KIND_LABELS: Record<CashOutflowKind, string> = {
  WITHDRAWAL: 'Retiro',
  EXPENSE: 'Gasto',
};

export const CASH_OUTFLOW_STATUS_LABELS: Record<CashOutflowStatus, string> = {
  PENDING: 'Pendiente',
  APPROVED: 'Aprobado',
  REJECTED: 'Rechazado',
};

export const CASH_OUTFLOW_MODE_LABELS: Record<CashOutflowMode, string> = {
  PERMISSION: 'Quien tenga el permiso los registra',
  APPROVAL: 'Los aprueba un supervisor',
};

export function personName(person: { firstName: string; lastName: string } | null | undefined): string {
  return person ? `${person.firstName} ${person.lastName}`.trim() : '—';
}

export const CASHIERS_PATH = `${TREASURY_PATH}/cash/cashiers`;

/** Cada cajero abre solo su caja; el Owner, cualquiera. */
export function canOpenRegister(
  registerId: string,
  mine: { owner: boolean; account: { id: string } | null } | null | undefined,
): boolean {
  if (!mine) return false;
  return mine.owner || mine.account?.id === registerId;
}

export function cashierNames(people: { firstName: string; lastName: string }[]): string {
  return people.length === 0 ? '—' : people.map(personName).join(', ');
}

/** Lo contado frente a lo esperado: la diferencia, y si hace falta explicarla. */
export function outflowProblem(
  form: { amount: number; reason: string },
  available: Decimal.Value | null | undefined,
): string | null {
  if (form.amount <= 0) return 'Indicá el monto';
  if (form.reason.trim().length < 3) return 'Explicá el motivo';
  if (available !== null && available !== undefined && money(form.amount).gt(money(available))) {
    return 'No hay suficiente efectivo en la caja';
  }
  return null;
}

export const DIRECTION_LABELS: Record<TreasuryDirection, string> = {
  IN: 'Entrada',
  OUT: 'Salida',
};

export function currencyDecimals(currency: string): number {
  return CURRENCY_FORMATS[currency]?.decimals ?? 2;
}

export function formatAmount(value: Decimal.Value | null | undefined, currency: string): string {
  const info = CURRENCY_FORMATS[currency] ?? { symbol: currency, decimals: 2 };
  const amount = money(value).toDecimalPlaces(info.decimals, Decimal.ROUND_HALF_UP);
  const text = new Intl.NumberFormat('es-PY', {
    minimumFractionDigits: info.decimals,
    maximumFractionDigits: info.decimals,
  }).format(amount.abs().toNumber());
  return `${amount.isNegative() ? '-' : ''}${info.symbol} ${text}`;
}

/** Concepto de un movimiento: lo que escribió quien lo generó, o su origen. */
export function movementConcept(movement: Pick<TreasuryMovement, 'description' | 'sourceType'>): string {
  return movement.description?.trim() || SOURCE_LABELS[movement.sourceType];
}

export function movementTotals(movements: readonly Pick<TreasuryMovement, 'direction' | 'amount'>[]) {
  let inflow = new Decimal(0);
  let outflow = new Decimal(0);
  for (const m of movements) {
    if (m.direction === 'IN') inflow = inflow.plus(money(m.amount));
    else outflow = outflow.plus(money(m.amount));
  }
  return { inflow, outflow, net: inflow.minus(outflow) };
}

/** Saldo de cada moneda: sumar guaraníes con dólares no tiene sentido. */
export function balancesByCurrency(accounts: readonly Pick<FinancialAccount, 'currency' | 'balance' | 'isActive'>[]) {
  const totals = new Map<string, Decimal>();
  for (const a of accounts) {
    if (!a.isActive) continue;
    totals.set(a.currency, (totals.get(a.currency) ?? new Decimal(0)).plus(money(a.balance)));
  }
  return [...totals.entries()].map(([currency, balance]) => ({ currency, balance }));
}

export interface AccountForm {
  name: string;
  type: FinancialAccountType;
  branchId: string | null;
  currency: string;
  bankName: string;
  accountNumber: string;
  openingBalance: number;
  openingDate: string;
  openingExchangeRate: number;
}

export function accountFormProblem(form: AccountForm): string | null {
  if (!form.name.trim()) return 'Poné un nombre a la cuenta';
  if (!form.openingDate) return 'Elegí la fecha del saldo inicial';
  if (form.type === 'BANK' && !form.bankName.trim()) return 'Indicá el banco';
  return null;
}

export interface TransferForm {
  fromAccountId: string | null;
  toAccountId: string | null;
  amount: number;
  toAmount: number;
  date: string;
}

export function transferProblem(
  form: TransferForm,
  accounts: readonly Pick<FinancialAccount, 'id' | 'balance' | 'currency' | 'isActive'>[],
): string | null {
  if (!form.fromAccountId || !form.toAccountId) return 'Elegí la cuenta de origen y la de destino';
  if (form.fromAccountId === form.toAccountId) return 'Elegí dos cuentas distintas';
  if (form.amount <= 0) return 'Indicá cuánto se transfiere';
  if (!form.date) return 'Elegí la fecha';
  const from = accounts.find((a) => a.id === form.fromAccountId);
  if (from && money(from.balance).lt(form.amount)) {
    return `La cuenta de origen tiene ${formatAmount(from.balance, from.currency)}`;
  }
  return null;
}

export function isCrossCurrency(
  form: Pick<TransferForm, 'fromAccountId' | 'toAccountId'>,
  accounts: readonly Pick<FinancialAccount, 'id' | 'currency'>[],
): boolean {
  const from = accounts.find((a) => a.id === form.fromAccountId);
  const to = accounts.find((a) => a.id === form.toAccountId);
  return !!from && !!to && from.currency !== to.currency;
}

/**
 * Lo que muestra el selector de cuenta al cobrar o pagar: las cuentas de esa
 * sucursal o de todas, y la elegida, que es la que tocó el usuario o, si no
 * tocó nada, la cuenta por defecto. Sin ninguna, el cobro fallaría y la
 * pantalla lo avisa antes de enviar.
 */
export function payableAccountState(
  data: PayableAccounts | undefined,
  branchId: string | null | undefined,
  chosen: string | null,
) {
  // El efectivo entra en la caja abierta de quien cobra, aunque la venta sea de otra sucursal.
  const tillOnly = !!data?.till?.session;
  const options = (data?.accounts ?? []).filter(
    (a) => tillOnly || !branchId || a.branchId === null || a.branchId === branchId,
  );
  const offered = (id: string | null | undefined) => !!id && options.some((a) => a.id === id);
  const selected = offered(chosen) ? chosen : offered(data?.defaultAccountId) ? data!.defaultAccountId : null;
  return { options, selected, missing: !!data && !selected };
}

/**
 * Medios de pago de una venta del POS cuya cuenta hay que buscar: los que
 * tienen monto, salvo el efectivo si la terminal ya tiene su caja.
 */
export function posMethodsToCheck(
  lines: ReadonlyArray<{ method: PaymentMethod; amount: number }>,
  tillAccountId: string | null | undefined,
): PaymentMethod[] {
  const methods = lines.filter((l) => l.amount > 0).map((l) => l.method);
  return [...new Set(methods)].filter((m) => !(m === 'CASH' && tillAccountId));
}

/** De esos medios, los que no tienen cuenta por defecto en la sucursal. Sin respuesta todavía, no se marca. */
export function posMethodsWithoutAccount(
  methods: readonly PaymentMethod[],
  payable: ReadonlyArray<PayableAccounts | undefined>,
  branchId: string,
): PaymentMethod[] {
  return methods.filter((_, i) => payable[i] !== undefined && payableAccountState(payable[i], branchId, null).missing);
}

export const AMOUNT_INPUT_CLASS =
  'h-9 w-full min-w-0 rounded-3xl border border-transparent bg-input/50 px-3 text-sm tabular-nums outline-none transition-[color,box-shadow,background-color] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';

/**
 * Lo que entra en la cuenta de destino según las cotizaciones del día,
 * pasando por la moneda base (que cotiza 1). Null si falta una cotización.
 */
export function proposedToAmount(
  amount: number,
  fromRate: Decimal.Value | null,
  toRate: Decimal.Value | null,
  toCurrency: string,
): Decimal | null {
  if (fromRate === null || toRate === null || amount <= 0) return null;
  const rateTo = money(toRate);
  if (rateTo.lte(0)) return null;
  return money(amount).times(money(fromRate)).div(rateTo).toDecimalPlaces(currencyDecimals(toCurrency), Decimal.ROUND_HALF_UP);
}

/** Las monedas con las que se puede abrir una cuenta: la base primero y después las habilitadas. */
export function usableCurrencies(settings: Pick<TreasurySettings, 'baseCurrency' | 'enabledCurrencies' | 'currencies'>) {
  const codes = [settings.baseCurrency, ...settings.enabledCurrencies.filter((c) => c !== settings.baseCurrency)];
  return codes.flatMap((code) => settings.currencies.filter((c) => c.code === code));
}

/**
 * Cuentas que pueden ser la cuenta por defecto de un medio de pago en una
 * sucursal: activas, en moneda base y de esa sucursal o de todas.
 */
export function defaultAccountOptions<T extends Pick<FinancialAccount, 'isActive' | 'currency' | 'branchId'>>(
  accounts: readonly T[],
  baseCurrency: string,
  branchId: string | null,
): T[] {
  return accounts.filter(
    (a) => a.isActive && a.currency === baseCurrency && (a.branchId === null || a.branchId === branchId),
  );
}

/** Cuentas que pueden ser la caja de una terminal del POS: efectivo, de su sucursal o de todas. */
export function tillAccountOptions<T extends Pick<FinancialAccount, 'type' | 'branchId'>>(
  accounts: readonly T[],
  branchId: string,
): T[] {
  return accounts.filter((a) => a.type === 'CASH' && (a.branchId === null || a.branchId === branchId));
}

const FREQUENT_CURRENCIES = ['USD', 'BRL', 'ARS', 'EUR', 'UYU', 'CLP', 'BOB'];

type CurrencySettings = Pick<TreasurySettings, 'baseCurrency' | 'enabledCurrencies' | 'currencies'>;

/** Las monedas habilitadas además de la base, con su nombre y símbolo. */
export function foreignCurrencies(settings: CurrencySettings) {
  return usableCurrencies(settings).filter((c) => c.code !== settings.baseCurrency);
}

/** Las que todavía se pueden agregar: primero las de la región, después el resto por nombre. */
export function addableCurrencies(settings: CurrencySettings) {
  const available = settings.currencies.filter(
    (c) => c.code !== settings.baseCurrency && !settings.enabledCurrencies.includes(c.code),
  );
  const frequent = FREQUENT_CURRENCIES.flatMap((code) => available.filter((c) => c.code === code));
  const others = available
    .filter((c) => !FREQUENT_CURRENCIES.includes(c.code))
    .sort((a, b) => a.name.localeCompare(b.name, 'es'));
  return { frequent, others };
}

/** Grupos para elegir la moneda a agregar: las de la región arriba, después todas. */
export function currencyOptionGroups(settings: CurrencySettings) {
  const { frequent, others } = addableCurrencies(settings);
  const option = (c: { code: string; name: string }) => ({ value: c.code, label: `${c.name} (${c.code})` });
  return [
    { label: 'De la región', options: frequent.map(option) },
    { label: 'Todas', options: others.map(option) },
  ];
}

/** Fecha y hora de Paraguay de un instante (apertura o cierre de caja). */
export function formatDateTime(iso: string | null | undefined): string {
  if (!iso) return '—';
  const time = new Date(iso).toLocaleTimeString('es-PY', {
    hour: '2-digit',
    minute: '2-digit',
    hour12: false,
    timeZone: 'America/Asuncion',
  });
  return `${formatDatePY(iso, 'local')} ${time}`;
}

/** Bancos habilitados por el BCP; una cuenta en el exterior va como "Otro banco". */
export const PARAGUAY_BANKS = [
  'Banco Atlas',
  'Banco Basa',
  'Banco Continental',
  'Banco de la Nación Argentina',
  'Banco do Brasil',
  'Banco Familiar',
  'Banco GNB',
  'Banco Itaú',
  'Banco Nacional de Fomento (BNF)',
  'Bancop',
  'Citibank',
  'Interfisa Banco',
  'Solar Banco',
  'Sudameris Bank',
  'ueno bank',
  'Zeta Banco',
] as const;

export const isListedBank = (name: string) =>
  PARAGUAY_BANKS.some((bank) => bank.toLowerCase() === name.trim().toLowerCase());

/** "Caja 1 · Casa Matriz": el mismo nombre puede repetirse en otra sucursal. */
export const accountLabel = (account: { name: string; branch?: { name: string } | null }) =>
  account.branch ? `${account.name} · ${account.branch.name}` : account.name;
