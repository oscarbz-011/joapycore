'use client';
import { amountToPay, cashRounding, money as exact, sumMoney } from '@/lib/money';
import { formatQty, qty, quantityDecimals } from '@/lib/quantity';
import { SaleUnitPicker, type SaleUnitValue } from '@/components/sales/sale-unit-picker';
import { lineStockQuantity, saleUnitPayload } from '@/components/sales/order-line-items';
import { settingsApi } from '@/lib/api/settings';
import { unitSymbol } from '@/lib/units-of-measure';
import { NumericInput } from '@/components/numeric-input';

import { resolveWarehouseId, warehouseChoices } from '@/lib/sale-warehouse';
import { useSaleStock } from '@/lib/use-sale-stock';
import { usePermission } from '@/lib/permissions';

import { RequirePermission } from '@/components/require-permission';

import { apiErrorMessage } from '@/lib/api/api-error';
import { salesChannelProductFilters } from '@/lib/product-catalog';
import { findByBarcode, matchesProductSearch } from '@/lib/barcode';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, DoorClosed, DoorOpen, Minus, Plus, Printer, ShoppingCart, Trash2 } from 'lucide-react';
import {
  posApi,
  type ActivePosSession,
  type CreatePosSaleItem,
  type CreatePosSalePayment,
  type PosPaymentMethod,
  type PosSession,
} from '../../../../lib/api/pos';
import { inventoryApi, type ProductWithStock } from '../../../../lib/api/inventory';
import type { Customer } from '../../../../lib/api/sales';
import { seriesCode } from '@/lib/billing-series';
import {
  needsTalonarioNumber,
  printReceipt,
  seriesBlocker,
  talonarioNumberProblem,
} from '@/lib/pos-receipt';
import { SearchSelect } from '../components/search-select';
import { PosCustomerPicker } from '@/components/pos/pos-customer-picker';
import { PosAccountGapsNotice } from '@/components/treasury/pos-account-gaps-notice';
import { usePosAccountGaps } from '@/components/treasury/use-pos-account-gaps';
import { CashCountForm } from '@/components/treasury/cash/cash-count-form';
import { CashDepositFields, CashFundFields } from '@/components/treasury/cash/cash-fund-fields';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import type { CashCountInput } from '@/lib/api/treasury';
import {
  defaultKeep,
  depositProblem,
  EMPTY_FUND,
  fundAmount,
  fundPayload,
  fundProblem,
  type FundForm,
} from '@/lib/cash-count';
import { useActiveModules } from '@/lib/use-active-modules';
import type Decimal from 'decimal.js';

import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const PAYMENT_METHOD_LABELS: Record<PosPaymentMethod, string> = {
  CASH: 'Efectivo',
  BANK_TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  PAGO_EXPRESS: 'Pago Express',
  AQUI_PAGO: 'Aquí Pago',
  CHECK: 'Cheque',
};

function money(n: number) {
  return new Intl.NumberFormat('es-PY', {
    style: 'currency',
    currency: 'PYG',
    maximumFractionDigits: 0,
  }).format(n || 0);
}

/** El POS cobra en guaraníes. */
const POS_CURRENCY = 'PYG';

const lbl = 'block text-xs font-medium text-muted-foreground mb-1';

// ── Open session ─────────────────────────────────────────────────────────────

function OpenSessionForm() {
  const canOpen = usePermission('pos:session:open');
  const queryClient = useQueryClient();
  const { data: terminals = [], isLoading } = useQuery({
    queryKey: ['pos-terminals'],
    queryFn: posApi.listTerminals,
  });
  const [terminalId, setTerminalId] = useState('');
  const [fund, setFund] = useState<FundForm>(EMPTY_FUND);
  const { hasModule } = useActiveModules();

  const openMutation = useMutation({
    mutationFn: (dto: { count: CashCountInput; counted: number }) =>
      posApi.openSession({
        terminalId,
        openingCash: dto.counted,
        count: dto.count.count,
        fund: tillAccount ? fundPayload(fund) : undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['pos-active-session'] });
    },
  });

  const activeTerminals = terminals.filter((t) => t.isActive);
  const terminal = activeTerminals.find((t) => t.id === terminalId);
  const tillAccount = hasModule('treasury') ? (terminal?.financialAccountId ?? null) : null;

  if (!canOpen) {
    return (
      <div className="mx-auto max-w-md py-16 text-center">
        <DoorOpen size={28} className="mx-auto text-muted-foreground/50" />
        <h1 className="mt-2 text-lg font-semibold text-foreground">No hay una caja abierta</h1>
        <p className="mt-1 text-sm text-muted-foreground">
          Tu usuario no tiene permiso para abrir caja. Pedile a un encargado que la abra.
        </p>
      </div>
    );
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 py-10">
      <div className="space-y-1 text-center">
        <DoorOpen size={28} className="mx-auto text-primary" />
        <h1 className="text-lg font-semibold text-foreground">Abrir caja</h1>
        <p className="text-sm text-muted-foreground">
          Elegí una caja y contá los billetes y monedas con los que empezás a vender.
        </p>
      </div>

      <div className="mx-auto max-w-md space-y-1.5 rounded-[14px] border border-border bg-card p-5">
        <Label htmlFor="pos-terminal">Caja</Label>
        {isLoading ? (
          <div className="h-9 animate-pulse rounded-lg bg-muted/30" />
        ) : activeTerminals.length === 0 ? (
          <p className="text-sm text-muted-foreground/60">No hay cajas activas. Creá una en Ajustes → Cajas.</p>
        ) : (
          <Select
            value={terminalId}
            onValueChange={(v) => {
              setTerminalId(v ?? '');
              setFund(EMPTY_FUND);
            }}
          >
            <SelectTrigger id="pos-terminal" className="w-full" aria-label="Caja">
              <span className="flex-1 truncate text-left text-sm">
                {terminal ? `${terminal.name} · ${terminal.branch.name}` : 'Seleccionar caja'}
              </span>
            </SelectTrigger>
            <SelectContent>
              {activeTerminals.map((t) => (
                <SelectItem key={t.id} value={t.id}>
                  {t.name} · {t.branch.name}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        )}
      </div>

      {terminal && (
        <CashCountForm
          key={terminal.id}
          currency={POS_CURRENCY}
          expected={null}
          summary={tillAccount ? [{ label: '(+) Fondo agregado', value: fundAmount(fund) }] : []}
          extraProblem={() => (tillAccount ? fundProblem(fund) : null)}
          submitLabel="Abrir caja"
          pendingLabel="Abriendo…"
          isPending={openMutation.isPending}
          error={openMutation.isError ? apiErrorMessage(openMutation.error, 'No se pudo abrir la caja') : ''}
          onCancel={() => setTerminalId('')}
          onSubmit={(count, counted) => openMutation.mutate({ count, counted: counted.toNumber() })}
        >
          {() =>
            tillAccount ? (
              <CashFundFields accountId={tillAccount} currency={POS_CURRENCY} value={fund} onChange={setFund} />
            ) : null
          }
        </CashCountForm>
      )}
    </div>
  );
}

// ── Close session ────────────────────────────────────────────────────────────

function CloseSessionScreen({ session, onBack }: { session: PosSession; onBack: () => void }) {
  const queryClient = useQueryClient();
  const { hasModule } = useActiveModules();
  const tillAccount =
    hasModule('treasury') && session.cashSessionId ? (session.terminal.financialAccountId ?? null) : null;
  const [keep, setKeep] = useState<number | null>(null);
  const [depositAccountId, setDepositAccountId] = useState<string | null>(null);
  const keepFor = (counted: Decimal.Value) => keep ?? defaultKeep(session.openingCash, counted);

  const closeMutation = useMutation({
    mutationFn: (dto: { count: CashCountInput; counted: number }) => {
      const kept = keepFor(dto.counted);
      return posApi.closeSession(session.id, {
        closingCash: dto.counted,
        notes: dto.count.note,
        count: dto.count.count,
        ...(tillAccount && {
          keep: kept,
          depositAccountId: dto.counted > kept ? (depositAccountId ?? undefined) : undefined,
        }),
      });
    },
  });

  function handleDone() {
    void queryClient.invalidateQueries({ queryKey: ['pos-active-session'] });
    onBack();
  }

  return (
    <div className="mx-auto max-w-6xl space-y-6 py-10">
      <div className="space-y-1 text-center">
        <DoorClosed size={28} className="mx-auto text-primary" />
        <h1 className="text-lg font-semibold text-foreground">Cerrar caja · {session.terminal.name}</h1>
        <p className="text-sm text-muted-foreground">Contá los billetes y monedas que hay en la caja.</p>
      </div>

      {closeMutation.isSuccess ? (
        <div className="mx-auto max-w-md space-y-4">
          <div
            className={`rounded-lg border px-3 py-3 text-sm ${
              closeMutation.data.status === 'DISCREPANCY'
                ? 'border-warn/30 bg-warn-subtle text-warn'
                : 'border-primary/30 bg-primary/5 text-foreground'
            }`}
          >
            <p className="font-medium">
              {closeMutation.data.status === 'DISCREPANCY' ? 'Caja cerrada con diferencia' : 'Caja cerrada correctamente'}
            </p>
            <p className="mt-1 text-xs">
              Esperado: {money(closeMutation.data.expectedCash ?? 0)} · Contado:{' '}
              {money(closeMutation.data.closingCash ?? 0)}
              {closeMutation.data.difference ? ` · Diferencia: ${money(closeMutation.data.difference)}` : ''}
            </p>
          </div>
          <Button className="w-full" onClick={handleDone}>
            Listo
          </Button>
        </div>
      ) : (
        <CashCountForm
          currency={POS_CURRENCY}
          expected={null}
          summary={[{ label: 'Saldo inicial', value: session.openingCash }]}
          extraProblem={(counted) => (tillAccount ? depositProblem(counted, keepFor(counted), depositAccountId) : null)}
          submitLabel="Cerrar caja"
          pendingLabel="Cerrando…"
          isPending={closeMutation.isPending}
          error={closeMutation.isError ? apiErrorMessage(closeMutation.error, 'No se pudo cerrar la caja') : ''}
          onCancel={onBack}
          onSubmit={(count, counted) => closeMutation.mutate({ count, counted: counted.toNumber() })}
        >
          {(counted) =>
            tillAccount ? (
              <CashDepositFields
                accountId={tillAccount}
                currency={POS_CURRENCY}
                counted={counted}
                keep={keepFor(counted)}
                depositAccountId={depositAccountId}
                onChange={(next) => {
                  setKeep(next.keep);
                  setDepositAccountId(next.depositAccountId);
                }}
              />
            ) : null
          }
        </CashCountForm>
      )}
    </div>
  );
}

// ── Cart ──────────────────────────────────────────────────────────────────────

interface CartLine {
  key: string;
  productId: string;
  name: string;
  quantity: number;
  unitPrice: number;
  isSerialized: boolean;
  serialNumbers: string[];
  stock: number;
  unitCode: number;
  salePrice: number | null;
  saleUnit?: SaleUnitValue;
  unitFactor?: number | null;
}

/** Una presentación o un corte se venden enteros; lo demás según su unidad. */
function lineDecimals(line: CartLine): number {
  return line.saleUnit ? 0 : quantityDecimals(line);
}

/** Lo que alcanza el stock, contado en la unidad en que se vende la línea. */
function maxQuantity(line: CartLine): number {
  const factor = line.unitFactor ?? 1;
  if (!factor || factor === 1) return line.stock;
  return qty(line.stock).div(factor).toDecimalPlaces(0, 1).toNumber();
}

interface PaymentLine {
  key: string;
  method: PosPaymentMethod;
  amount: number;
}

function SaleScreen({ session, onCloseSession }: { session: ActivePosSession; onCloseSession: () => void }) {
  const queryClient = useQueryClient();
  const { data: products = [] } = useQuery({
    queryKey: ['products-with-stock', 'POS'],
    queryFn: () =>
      inventoryApi.listProductsWithStock(salesChannelProductFilters('POS')),
  });
  const { data: salesConfig } = useQuery({
    queryKey: ['sales-config'],
    queryFn: settingsApi.getSalesConfig,
  });
  const presentationsEnabled = salesConfig?.presentationsEnabled ?? false;
  const { data: sessionSales = [] } = useQuery({
    queryKey: ['pos-session-sales', session.id],
    queryFn: () => posApi.listSessionSales(session.id),
  });

  const series = session.invoiceSeries;
  const blocker = seriesBlocker(series);
  const askNumber = needsTalonarioNumber(series);

  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [talonarioNumber, setTalonarioNumber] = useState('');
  const [payments, setPayments] = useState<PaymentLine[]>([{ key: 'p0', method: 'CASH', amount: 0 }]);
  const [error, setError] = useState('');
  const [lastSale, setLastSale] = useState<{
    saleOrderId: string;
    number: string | null;
    onSheet: boolean;
  } | null>(null);
  const [printNotice, setPrintNotice] = useState('');

  const suggestedNumber = series && askNumber ? String(series.nextNumber) : '';
  const documentNumber = talonarioNumber || suggestedNumber;
  const numberProblem = series && askNumber ? talonarioNumberProblem(series, documentNumber) : null;

  const total = sumMoney(cart.map((l) => exact(l.unitPrice).mul(l.quantity))).toNumber();
  const paidTotal = sumMoney(payments.map((p) => p.amount || 0)).toNumber();
  // El efectivo se cobra redondeado hacia abajo a 50; lo electrónico, exacto.
  const paymentParts = payments.map((p) => ({ amount: p.amount || 0, method: p.method }));
  const rounding = cashRounding(total, paymentParts).toNumber();
  const toPay = amountToPay(total, paymentParts).toNumber();

  function addByBarcode(code: string): boolean {
    const product = findByBarcode(products, code);
    if (!product) return false;
    if (product.stock <= 0) {
      setError(`${product.name} no tiene stock`);
      return true;
    }
    setError('');
    addProduct(product);
    return true;
  }

  function addProduct(product: ProductWithStock) {
    setCart((c) => {
      const existing = !product.isSerialized
        ? c.find((l) => l.productId === product.id && !l.saleUnit)
        : undefined;
      if (existing) {
        return c.map((l) => (l === existing ? { ...l, quantity: l.quantity + 1 } : l));
      }
      return [
        ...c,
        {
          key: `${product.id}-${Date.now()}`,
          productId: product.id,
          name: product.name,
          quantity: 1,
          unitPrice: Number(product.salePrice),
          isSerialized: product.isSerialized,
          serialNumbers: [],
          stock: product.stock,
          unitCode: product.unitCode,
          salePrice: product.salePrice,
          unitFactor: 1,
        },
      ];
    });
  }

  function updateLine(key: string, patch: Partial<CartLine>) {
    setCart((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)));
  }
  function removeLine(key: string) {
    setCart((c) => c.filter((l) => l.key !== key));
  }

  const stock = useSaleStock();

  const saleMutation = useMutation({
    mutationFn: () => {
      const items: CreatePosSaleItem[] = cart.map((l) => ({
        productId: l.productId,
        quantity: l.quantity,
        unitPrice: l.unitPrice,
        ...saleUnitPayload(l),
        warehouseId:
          resolveWarehouseId(undefined, warehouseChoices(stock, l.productId), lineStockQuantity(l)) || undefined,
        ...(l.isSerialized ? { serialNumbers: l.serialNumbers } : {}),
      }));
      const paymentsPayload: CreatePosSalePayment[] = payments
        .filter((p) => p.amount > 0)
        .map((p) => ({ amount: p.amount, paymentMethod: p.method }));
      return posApi.createSale({
        customerId: customer?.id,
        items,
        payments: paymentsPayload,
        ...(askNumber ? { documentNumber: Number(documentNumber) } : {}),
      });
    },
    onSuccess: (result) => {
      // Primero se limpia la venta: si la impresión falla, el carrito no puede
      // quedar cargado para cobrarlo dos veces.
      setLastSale({
        saleOrderId: result.saleOrderId,
        number: result.receipt?.number ?? null,
        onSheet: result.receipt?.modality === 'PREPRINTED',
      });
      setCart([]);
      setCustomer(null);
      setTalonarioNumber('');
      setPayments([{ key: 'p0', method: 'CASH', amount: 0 }]);
      setError('');
      void queryClient.invalidateQueries({ queryKey: ['pos-session-sales', session.id] });
      void queryClient.invalidateQueries({ queryKey: ['products-with-stock'] });
      // El próximo número sugerido del talonario cambia con cada venta.
      void queryClient.invalidateQueries({ queryKey: ['pos-active-session'] });
      setPrintNotice('');
      if (!result.receipt) {
        setPrintNotice('La venta quedó registrada, pero no se pudo preparar la factura. Reimprimila abajo.');
        return;
      }
      try {
        printReceipt(result.receipt);
      } catch {
        setPrintNotice('La venta quedó registrada, pero no se pudo imprimir. Reimprimila abajo.');
      }
    },
    onError: (err: Error) => {
      setError(apiErrorMessage(err, 'No se pudo completar la venta'));
    },
  });

  function chargeExact() {
    const method = payments[0]?.method ?? 'CASH';
    setPayments([{ key: 'p0', method, amount: amountToPay(total, [{ amount: total, method }]).toNumber() }]);
  }

  const reprint = useMutation({
    mutationFn: (saleOrderId: string) => posApi.reprintReceipt(saleOrderId),
    onSuccess: printReceipt,
    onError: (err: Error) => setError(apiErrorMessage(err, 'No se pudo reimprimir la factura')),
  });

  const serialsOk = cart.every((l) => !l.isSerialized || l.serialNumbers.length === l.quantity);
  const accountGaps = usePosAccountGaps(payments, session.terminal);
  const canCharge =
    cart.length > 0 &&
    total > 0 &&
    paidTotal >= toPay &&
    serialsOk &&
    !blocker &&
    !numberProblem &&
    accountGaps.length === 0;

  return (
    <div className="space-y-6">
      {/* Session header */}
      <div className="flex items-center justify-between gap-4 rounded-[14px] border border-border bg-card px-5 py-4">
        <div>
          <p className="text-sm font-semibold text-foreground">{session.terminal.name}</p>
          <p className="text-xs text-muted-foreground">
            Abierta {new Date(session.openedAt).toLocaleString('es-PY')} · Apertura{' '}
            {money(session.openingCash)}
          </p>
        </div>
        <RequirePermission permission="pos:session:close">
          <Button variant="outline" onClick={onCloseSession}>
            <DoorClosed size={15} /> Cerrar caja
          </Button>
        </RequirePermission>
      </div>

      {blocker && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn-subtle px-4 py-3 text-sm text-warn">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{blocker}</span>
        </div>
      )}

      <div className="grid gap-5 lg:grid-cols-[1fr_360px]">
        {/* Product picker + cart */}
        <div className="space-y-4">
          <div className="rounded-[14px] border border-border bg-card p-4">
            <label className={lbl}>Agregar producto</label>
            <SearchSelect
              items={products.filter((p) => p.stock > 0)}
              value=""
              onChange={(_, product) => product && addProduct(product)}
              onEnter={addByBarcode}
              stayOpen
              getKey={(p) => p.id}
              getLabel={(p) => p.name}
              getDescription={(p) => `${money(p.salePrice ?? 0)} · Stock: ${formatQty(p.stock)}`}
              filterFn={matchesProductSearch}
              placeholder="Buscar por nombre o modelo, o leer el código de barras..."
              emptyMessage="Sin productos con stock"
            />
          </div>

          <div className="overflow-hidden rounded-[14px] border border-border bg-card">
            {cart.length === 0 ? (
              <div className="flex flex-col items-center justify-center py-16 text-center">
                <ShoppingCart size={28} className="mb-2 text-muted-foreground/60" />
                <p className="text-sm text-muted-foreground/60">El carrito está vacío</p>
              </div>
            ) : (
              <div className="divide-y divide-border">
                {cart.map((line) => (
                  <div key={line.key} className="flex items-center gap-3 px-4 py-3">
                    <div className="min-w-0 flex-1">
                      <p className="truncate text-sm font-medium text-foreground">{line.name}</p>
                      <SaleUnitPicker
                        compact
                        enabled={presentationsEnabled}
                        product={{
                          id: line.productId,
                          unitCode: line.unitCode,
                          salePrice: line.salePrice,
                          isSerialized: line.isSerialized,
                        }}
                        value={line.saleUnit ?? {}}
                        onChange={(saleUnit, change) =>
                          updateLine(line.key, {
                            saleUnit,
                            unitFactor: change.factor,
                            unitPrice: change.unitPrice ?? line.unitPrice,
                            quantity:
                              saleUnit.presentationId || saleUnit.cut
                                ? Math.max(1, Math.round(line.quantity))
                                : line.quantity,
                          })
                        }
                      />
                      {line.isSerialized && (
                        <input
                          className="mt-1 w-full rounded border border-border bg-background px-2 py-1 text-xs"
                          placeholder={`N/S separados por coma (${formatQty(line.quantity)} requerido${line.quantity > 1 ? 's' : ''})`}
                          value={line.serialNumbers.join(', ')}
                          onChange={(e) =>
                            updateLine(line.key, {
                              serialNumbers: e.target.value
                                .split(',')
                                .map((s) => s.trim())
                                .filter(Boolean),
                            })
                          }
                        />
                      )}
                    </div>
                    {lineDecimals(line) > 0 ? (
                      <NumericInput
                        value={line.quantity}
                        onChange={(v) => updateLine(line.key, { quantity: Math.min(maxQuantity(line), Math.max(0, v)) })}
                        decimals={lineDecimals(line)}
                        aria-label={`Cantidad de ${line.name} en ${unitSymbol(line.unitCode)}`}
                        className="w-20 shrink-0 rounded-lg border border-border bg-background px-2 py-1 text-right text-sm"
                      />
                    ) : (
                    <div className="flex shrink-0 items-center gap-1.5">
                      <button
                        type="button"
                        onClick={() => updateLine(line.key, { quantity: Math.max(1, line.quantity - 1) })}
                        className="rounded p-1 text-muted-foreground hover:bg-muted/20"
                      >
                        <Minus size={13} />
                      </button>
                      <span className="w-6 text-center text-sm">{formatQty(line.quantity)}</span>
                      <button
                        type="button"
                        onClick={() =>
                          updateLine(line.key, { quantity: Math.min(maxQuantity(line), line.quantity + 1) })
                        }
                        className="rounded p-1 text-muted-foreground hover:bg-muted/20"
                      >
                        <Plus size={13} />
                      </button>
                    </div>
                    )}
                    <p className="w-24 shrink-0 text-right text-sm font-medium text-foreground">
                      {money(exact(line.unitPrice).mul(line.quantity).toNumber())}
                    </p>
                    <button
                      type="button"
                      onClick={() => removeLine(line.key)}
                      className="shrink-0 text-muted-foreground/60 hover:text-destructive"
                    >
                      <Trash2 size={14} />
                    </button>
                  </div>
                ))}
              </div>
            )}
          </div>
        </div>

        {/* Checkout panel */}
        <div className="space-y-4">
          <div className="space-y-3 rounded-[14px] border border-border bg-card p-4">
            <p className={lbl}>Factura a nombre de</p>
            <PosCustomerPicker value={customer} onChange={setCustomer} />
          </div>

          {series && askNumber && !blocker && (
            <div className="space-y-1.5 rounded-[14px] border border-border bg-card p-4">
              <Label htmlFor="talonario-number">N° de la hoja del talonario ({seriesCode(series)})</Label>
              <Input
                id="talonario-number"
                inputMode="numeric"
                value={documentNumber}
                onChange={(e) => setTalonarioNumber(e.target.value.replace(/\D/g, ''))}
              />
              {numberProblem ? (
                <p className="text-xs text-destructive">{numberProblem}</p>
              ) : (
                <p className="text-xs text-muted-foreground">
                  Poné esta hoja en la impresora: al cobrar se imprimen los datos de la venta sobre ella.
                </p>
              )}
            </div>
          )}

          <div className="space-y-3 rounded-[14px] border border-border bg-card p-4">
            <div className="flex items-center justify-between">
              <p className="text-sm font-semibold text-foreground">Total</p>
              <p className="text-lg font-semibold text-foreground">{money(total)}</p>
            </div>
            {rounding > 0 && (
              <div className="space-y-1 text-sm">
                <div className="flex items-center justify-between text-muted-foreground">
                  <span>Redondeo del efectivo</span>
                  <span>-{money(rounding)}</span>
                </div>
                <div className="flex items-center justify-between font-semibold text-foreground">
                  <span>A cobrar</span>
                  <span>{money(toPay)}</span>
                </div>
              </div>
            )}

            <div className="space-y-2">
              {payments.map((p, i) => (
                <div key={p.key} className="flex items-center gap-2">
                  <select
                    value={p.method}
                    onChange={(e) =>
                      setPayments((ps) =>
                        ps.map((x, idx) => (idx === i ? { ...x, method: e.target.value as PosPaymentMethod } : x)),
                      )
                    }
                    className="flex-1 rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground"
                  >
                    {Object.entries(PAYMENT_METHOD_LABELS).map(([k, label]) => (
                      <option key={k} value={k}>
                        {label}
                      </option>
                    ))}
                  </select>
                  <input
                    type="number"
                    min={0}
                    value={p.amount || ''}
                    onChange={(e) =>
                      setPayments((ps) => ps.map((x, idx) => (idx === i ? { ...x, amount: Number(e.target.value) } : x)))
                    }
                    placeholder="0"
                    className="w-28 rounded-lg border border-border bg-card px-2 py-1.5 text-xs text-foreground"
                  />
                  {payments.length > 1 && (
                    <button
                      type="button"
                      onClick={() => setPayments((ps) => ps.filter((_, idx) => idx !== i))}
                      className="text-muted-foreground/60 hover:text-destructive"
                    >
                      <Trash2 size={13} />
                    </button>
                  )}
                </div>
              ))}
              <div className="flex items-center justify-between gap-2">
                <button
                  type="button"
                  onClick={() => setPayments((ps) => [...ps, { key: `p${ps.length}-${Date.now()}`, method: 'CASH', amount: 0 }])}
                  className="text-xs font-medium text-primary hover:underline"
                >
                  + Agregar pago
                </button>
                <button
                  type="button"
                  onClick={chargeExact}
                  className="text-xs font-medium text-muted-foreground hover:text-foreground"
                >
                  Cobrar exacto
                </button>
              </div>
            </div>

            {total > 0 && paidTotal !== toPay && (
              <p className="text-xs text-muted-foreground">
                {paidTotal < toPay ? `Faltan ${money(toPay - paidTotal)}` : `Vuelto ${money(paidTotal - toPay)}`}
              </p>
            )}

            <PosAccountGapsNotice methods={accountGaps} />

            {error && (
              <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            )}

            <Button
              className="w-full"
              disabled={!canCharge || saleMutation.isPending}
              onClick={() => {
                setError('');
                saleMutation.mutate();
              }}
            >
              {saleMutation.isPending ? 'Procesando...' : 'Cobrar y facturar'}
            </Button>

            {printNotice && (
              <p role="status" className="text-xs text-warn">
                {printNotice}
              </p>
            )}

            {lastSale && (
              <div className="flex items-center justify-between gap-2 border-t border-border pt-3 text-xs text-muted-foreground">
                <span>{lastSale.number ? `Última factura N° ${lastSale.number}` : 'Última venta registrada'}</span>
                <Button
                  variant="ghost"
                  size="sm"
                  disabled={reprint.isPending}
                  onClick={() => reprint.mutate(lastSale.saleOrderId)}
                >
                  <Printer size={13} /> {lastSale.onSheet ? 'Reimprimir sobre la hoja' : 'Reimprimir copia'}
                </Button>
              </div>
            )}
          </div>

          {sessionSales.length > 0 && (
            <div className="rounded-[14px] border border-border bg-card p-4">
              <p className="mb-2 text-xs font-medium text-muted-foreground">
                Ventas de esta sesión ({sessionSales.length})
              </p>
              <div className="max-h-48 space-y-1.5 overflow-y-auto">
                {sessionSales.map((s) => (
                  <div key={s.id} className="flex items-center justify-between text-xs">
                    <span className="text-muted-foreground">
                      {new Date(s.orderDate).toLocaleTimeString('es-PY', { hour: '2-digit', minute: '2-digit' })}
                    </span>
                    <span className="font-medium text-foreground">
                      {money(sumMoney(s.items.map((i) => exact(i.unitPrice).mul(i.quantity))).toNumber())}
                    </span>
                  </div>
                ))}
              </div>
            </div>
          )}
        </div>
      </div>

    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PosPage() {
  const [closing, setClosing] = useState(false);
  const { data: session, isLoading } = useQuery({
    queryKey: ['pos-active-session'],
    queryFn: posApi.getActiveSession,
  });

  if (isLoading) {
    return (
      <div className="flex items-center justify-center py-24">
        <div className="h-8 w-8 animate-spin rounded-full border-2 border-primary border-t-transparent" />
      </div>
    );
  }

  if (!session) return <OpenSessionForm />;
  if (closing) return <CloseSessionScreen session={session} onBack={() => setClosing(false)} />;
  return <SaleScreen session={session} onCloseSession={() => setClosing(true)} />;
}
