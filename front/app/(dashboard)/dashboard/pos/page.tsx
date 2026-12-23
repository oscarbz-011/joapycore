'use client';
import { amountToPay, cashRounding, sumMoney } from '@/lib/money';
import { lineStockQuantity, saleUnitPayload } from '@/components/sales/order-line-items';
import { settingsApi } from '@/lib/api/settings';

import { resolveWarehouseId, warehouseChoices } from '@/lib/sale-warehouse';
import { useSaleStock } from '@/lib/use-sale-stock';
import { usePermission } from '@/lib/permissions';

import { RequirePermission } from '@/components/require-permission';

import { apiErrorMessage } from '@/lib/api/api-error';
import { salesChannelProductFilters } from '@/lib/product-catalog';
import { findByBarcode } from '@/lib/barcode';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, DoorClosed, DoorOpen } from 'lucide-react';
import {
  posApi,
  type ActivePosSession,
  type CreatePosSaleItem,
  type CreatePosSalePayment,
  type PosPaymentOption,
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
import { PosCatalog } from '@/components/pos/pos-catalog';
import { PosCheckout, type PaymentLine } from '@/components/pos/pos-checkout';
import { PosSessionOutflows } from '@/components/pos/pos-session-outflows';
import { PosSessionSalesSummary } from '@/components/pos/pos-session-sales-summary';
import { PosTicket } from '@/components/pos/pos-ticket';
import { PosFullscreenButton } from '@/components/pos/pos-fullscreen-button';
import { PosViewSwitch } from '@/components/pos/pos-view-switch';
import { usePosFullscreen, type PosFullscreen } from '@/components/pos/use-pos-fullscreen';
import { usePosViewMode } from '@/components/pos/use-pos-view-mode';
import { buyerSummary } from '@/lib/pos-customer';
import { activePosMethods, firstPosMethod, keepAvailable, typedPayments } from '@/lib/pos-payment-methods';
import { addToCart, cartTotal, serialsComplete, type CartLine } from '@/lib/pos-cart';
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
import { Label } from '@/components/ui/label';

function money(n: number) {
  return new Intl.NumberFormat('es-PY', {
    style: 'currency',
    currency: 'PYG',
    maximumFractionDigits: 0,
  }).format(n || 0);
}

/** El POS cobra en guaraníes. */
const POS_CURRENCY = 'PYG';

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

function CloseSessionScreen({
  session,
  onBack,
  onClosed,
}: {
  session: PosSession;
  onBack: () => void;
  onClosed: () => void;
}) {
  const queryClient = useQueryClient();
  const { hasModule } = useActiveModules();
  const tillAccount =
    hasModule('treasury') && session.cashSessionId ? (session.terminal.financialAccountId ?? null) : null;
  const [keep, setKeep] = useState<number | null>(null);
  const [depositAccountId, setDepositAccountId] = useState<string | null>(null);
  const keepFor = (counted: Decimal.Value) => keep ?? defaultKeep(session.openingCash, counted);
  const preview = useQuery({
    queryKey: ['pos-closing', session.id],
    queryFn: () => posApi.closingPreview(session.id),
  });
  const till = preview.data;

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
    onClosed();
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
        <>
        <PosSessionSalesSummary sessionId={session.id} />
        {till && <PosSessionOutflows outflows={till.outflows} />}
        {preview.isError && (
          <p role="alert" className="text-sm text-destructive">
            {apiErrorMessage(preview.error, 'No se pudo calcular lo esperado en la caja')}
          </p>
        )}
        {preview.isLoading ? (
          <p className="text-sm text-muted-foreground">Calculando lo esperado en la caja…</p>
        ) : (
        <CashCountForm
          currency={POS_CURRENCY}
          expected={till?.expectedCash ?? null}
          summary={
            till
              ? [
                  { label: 'Saldo inicial', value: till.openingCash },
                  { label: '(+) Entradas en efectivo', value: till.cashIn },
                  { label: '(−) Retiros y salidas', value: till.cashOut },
                  { label: 'Esperado en caja', value: till.expectedCash, strong: true },
                ]
              : [{ label: 'Saldo inicial', value: session.openingCash }]
          }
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
        </>
      )}
    </div>
  );
}

// ── Sale ─────────────────────────────────────────────────────────────────────

const firstPayment = (methods: readonly PosPaymentOption[]): PaymentLine => ({
  key: 'p0',
  methodId: firstPosMethod(methods)?.id ?? '',
  amount: 0,
});

function SaleScreen({
  session,
  onCloseSession,
  fullscreen,
}: {
  session: ActivePosSession;
  onCloseSession: () => void;
  fullscreen: PosFullscreen;
}) {
  const queryClient = useQueryClient();
  const view = usePosViewMode(session.terminal.viewMode);
  const productsQuery = useQuery({
    queryKey: ['products-with-stock', 'POS'],
    queryFn: () => inventoryApi.listProductsWithStock(salesChannelProductFilters('POS')),
  });
  const products = productsQuery.data ?? [];
  const { data: salesConfig } = useQuery({
    queryKey: ['sales-config'],
    queryFn: settingsApi.getSalesConfig,
  });
  const presentationsEnabled = salesConfig?.presentationsEnabled ?? false;
  const methodsQuery = useQuery({ queryKey: ['pos-payment-methods'], queryFn: posApi.listPaymentMethods });
  const methods = activePosMethods(methodsQuery.data ?? []);

  const series = session.invoiceSeries;
  const blocker = seriesBlocker(series);
  const askNumber = needsTalonarioNumber(series);

  const [step, setStep] = useState<'ticket' | 'checkout'>('ticket');
  const [cart, setCart] = useState<CartLine[]>([]);
  const [customer, setCustomer] = useState<Customer | null>(null);
  const [talonarioNumber, setTalonarioNumber] = useState('');
  const [payments, setPayments] = useState<PaymentLine[]>(() => [firstPayment(methods)]);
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

  const total = cartTotal(cart);
  const paidTotal = sumMoney(payments.map((p) => p.amount || 0)).toNumber();
  // El efectivo se cobra redondeado hacia abajo a 50; lo electrónico, exacto.
  const typed = typedPayments(payments, methods);
  const paymentParts = typed.map((p) => ({ amount: p.amount || 0, method: p.method }));
  const rounding = cashRounding(total, paymentParts).toNumber();
  const toPay = amountToPay(total, paymentParts).toNumber();

  function addProduct(product: ProductWithStock) {
    setError('');
    setCart((c) => addToCart(c, product, `${product.id}-${Date.now()}`));
  }

  function addByBarcode(code: string): boolean {
    const product = findByBarcode(products, code);
    if (!product) return false;
    if (product.stock <= 0) {
      setError(`${product.name} no tiene stock`);
      return true;
    }
    addProduct(product);
    return true;
  }

  function updateLine(key: string, patch: Partial<CartLine>) {
    setCart((c) => c.map((l) => (l.key === key ? { ...l, ...patch } : l)));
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
        .map((p) => ({ amount: p.amount, methodId: p.methodId }));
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
      setPayments([firstPayment(methods)]);
      setError('');
      setStep('ticket');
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

  const reprint = useMutation({
    mutationFn: (saleOrderId: string) => posApi.reprintReceipt(saleOrderId),
    onSuccess: printReceipt,
    onError: (err: Error) => setError(apiErrorMessage(err, 'No se pudo reimprimir la factura')),
  });

  const accountGaps = usePosAccountGaps(typed, session.terminal);
  const checkoutBlocked =
    cart.length === 0 || total <= 0
      ? 'Agregá productos al ticket'
      : blocker
        ? blocker
        : numberProblem
          ? numberProblem
          : !serialsComplete(cart)
            ? 'Cargá los números de serie de los productos serializados'
            : methodsQuery.isError
              ? 'No se pudieron cargar los medios de pago del POS'
              : methods.length === 0
                ? 'Cargando los medios de pago…'
                : null;
  const canConfirm =
    checkoutBlocked === null &&
    paidTotal >= toPay &&
    accountGaps.length === 0 &&
    typed.length === payments.length;
  const touch = view.mode === 'TOUCH';

  return (
    <div className="space-y-4">
      <div className="flex flex-wrap items-center justify-between gap-3 rounded-[14px] border border-border bg-card px-5 py-3">
        <div>
          <p className="text-sm font-semibold text-foreground">{session.terminal.name}</p>
          <p className="text-xs text-muted-foreground">
            Cajero: {session.cashier.firstName} {session.cashier.lastName}
          </p>
        </div>
        <div className="flex flex-wrap items-center gap-2">
          <PosViewSwitch mode={view.mode} locked={view.locked} onChange={view.choose} />
          <PosFullscreenButton on={fullscreen.on} onToggle={fullscreen.toggle} />
          <RequirePermission permission="pos:session:close">
            <Button variant="outline" onClick={onCloseSession} disabled={saleMutation.isPending}>
              <DoorClosed size={15} /> Cerrar caja
            </Button>
          </RequirePermission>
        </div>
      </div>

      {blocker && (
        <div role="alert" className="flex items-start gap-2 rounded-lg border border-warn/30 bg-warn-subtle px-4 py-3 text-sm text-warn">
          <AlertTriangle size={16} className="mt-0.5 shrink-0" />
          <span>{blocker}</span>
        </div>
      )}

      {step === 'checkout' ? (
        <PosCheckout
          mode={view.mode}
          methods={methods}
          itemCount={cart.length}
          customerName={customer ? buyerSummary(customer).name : 'Sin Nombre'}
          total={total}
          rounding={rounding}
          toPay={toPay}
          payments={payments}
          onPayments={setPayments}
          accountGaps={accountGaps}
          error={error}
          isPending={saleMutation.isPending}
          canConfirm={canConfirm}
          onConfirm={() => {
            setError('');
            saleMutation.mutate();
          }}
          onBack={() => setStep('ticket')}
        />
      ) : (
        <div className={touch ? 'grid gap-4 lg:grid-cols-[1fr_400px]' : 'grid gap-4 lg:grid-cols-[1fr_360px]'}>
          <div className="space-y-2">
            {error && (
              <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
                {error}
              </div>
            )}
            <PosCatalog
              key={view.mode}
              products={products}
              isLoading={productsQuery.isLoading}
              mode={view.mode}
              onAdd={addProduct}
              onBarcode={addByBarcode}
            />
          </div>
          <PosTicket
            mode={view.mode}
            cart={cart}
            total={total}
            presentationsEnabled={presentationsEnabled}
            customer={customer}
            onCustomer={setCustomer}
            talonario={
              series && askNumber && !blocker
                ? {
                    label: `N° de la hoja del talonario (${seriesCode(series)})`,
                    value: documentNumber,
                    problem: numberProblem,
                    onChange: setTalonarioNumber,
                  }
                : null
            }
            onUpdateLine={updateLine}
            onRemoveLine={(key) => setCart((c) => c.filter((l) => l.key !== key))}
            onClear={() => setCart([])}
            onCheckout={() => {
              setError('');
              // La empresa pudo cambiar los medios de pago mientras la caja estaba abierta.
              setPayments((ps) => keepAvailable(ps, methods));
              setStep('checkout');
            }}
            checkoutBlocked={checkoutBlocked}
            lastSale={lastSale}
            onReprint={(id) => reprint.mutate(id)}
            reprinting={reprint.isPending}
            printNotice={printNotice}
          />
        </div>
      )}
    </div>
  );
}

// ── Main page ─────────────────────────────────────────────────────────────────

export default function PosPage() {
  const [closing, setClosing] = useState(false);
  const fullscreen = usePosFullscreen();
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
  const screen = closing ? (
    <CloseSessionScreen session={session} onBack={() => setClosing(false)} onClosed={fullscreen.exit} />
  ) : (
    <SaleScreen session={session} onCloseSession={() => setClosing(true)} fullscreen={fullscreen} />
  );
  if (!fullscreen.on) return screen;
  return (
    <div role="region" aria-label="POS en pantalla completa" className="fixed inset-0 z-40 overflow-y-auto bg-background p-4 md:p-6">
      {screen}
    </div>
  );
}
