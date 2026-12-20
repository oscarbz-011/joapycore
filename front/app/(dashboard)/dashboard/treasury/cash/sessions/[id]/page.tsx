'use client';

import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft, ArrowLeftRight, LogOut, MinusCircle } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { useAuth } from '@/lib/auth-context';
import {
  treasuryApi,
  type CashOutflow,
  type CashSessionCollection,
  type CashSessionMovement,
} from '@/lib/api/treasury';
import { paymentMethodLabel } from '@/lib/payment-methods';
import { money, sumMoney } from '@/lib/money';
import { usePermission } from '@/lib/permissions';
import {
  CASH_OUTFLOW_KIND_LABELS,
  CASH_OUTFLOW_STATUS_LABELS,
  CASH_PATH,
  CASH_SESSION_STATUS_LABELS,
  DIRECTION_LABELS,
  SOURCE_LABELS,
  TREASURY_PATH,
  formatAmount,
  formatDateTime,
  movementConcept,
  personName,
  closingDepositLabel,
} from '@/lib/treasury';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { CashCountSummary } from '@/components/treasury/cash/cash-count-summary';
import { Card } from '@/components/ui/card';

const MOVEMENT_SORT = {
  date: (m: CashSessionMovement) => m.createdAt,
  source: (m: CashSessionMovement) => SOURCE_LABELS[m.sourceType],
  concept: (m: CashSessionMovement) => movementConcept(m),
  method: (m: CashSessionMovement) => (m.paymentMethod ? paymentMethodLabel(m.paymentMethod) : ''),
  account: (m: CashSessionMovement) => m.account.name,
  direction: (m: CashSessionMovement) => DIRECTION_LABELS[m.direction],
  amount: (m: CashSessionMovement) => money(m.amount).toNumber(),
};

const COLLECTION_SORT = {
  method: (c: CashSessionCollection) => paymentMethodLabel(c.paymentMethod),
  count: (c: CashSessionCollection) => c.count,
  total: (c: CashSessionCollection) => money(c.total).toNumber(),
};

const OUTFLOW_SORT = {
  date: (o: CashOutflow) => o.requestedAt,
  kind: (o: CashOutflow) => CASH_OUTFLOW_KIND_LABELS[o.kind],
  reason: (o: CashOutflow) => o.reason,
  amount: (o: CashOutflow) => money(o.amount).toNumber(),
  status: (o: CashOutflow) => CASH_OUTFLOW_STATUS_LABELS[o.status],
  requestedBy: (o: CashOutflow) => personName(o.requestedBy),
  decidedBy: (o: CashOutflow) => personName(o.decidedBy),
};

export default function CashSessionPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const { user } = useAuth();
  const canApprove = usePermission('treasury:cash:approve');
  const canMove = usePermission('treasury:move');

  const { data: session, isLoading, error } = useQuery({
    queryKey: ['cash-session', id],
    queryFn: () => treasuryApi.cashSession(id),
  });

  const decide = useMutation({
    mutationFn: ({ outflowId, approve }: { outflowId: string; approve: boolean }) =>
      treasuryApi.decideCashOutflow(outflowId, approve),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['cash-session', id] });
      await queryClient.invalidateQueries({ queryKey: ['cash-outflows-pending'] });
      await queryClient.invalidateQueries({ queryKey: ['cash-registers'] });
    },
  });

  const movements = useTableSort(session?.movements ?? [], MOVEMENT_SORT);
  const movementPages = usePagination(movements.sorted);
  const collections = useTableSort(session?.collections ?? [], COLLECTION_SORT);
  const outflows = useTableSort(session?.outflows ?? [], OUTFLOW_SORT);
  const outflowPages = usePagination(outflows.sorted);

  if (isLoading) {
    return <div className="h-40 animate-pulse rounded-lg bg-muted/30" />;
  }
  if (error || !session) {
    return (
      <div role="alert" className="rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
        {apiErrorMessage(error, 'No se encontró la sesión de caja')}
      </div>
    );
  }

  const currency = session.account.currency;
  const open = session.status === 'OPEN';
  const isMine = session.openedBy?.id === user?.id;
  const canOperateHere = open && (isMine || canApprove);
  const pending = session.outflows.some((o) => o.status === 'PENDING');

  return (
    <div className="space-y-6">
      <div className="flex flex-wrap items-start justify-between gap-4">
        <div className="flex items-center gap-3">
          <Button variant="ghost" size="icon" className="h-8 w-8" onClick={() => router.push(CASH_PATH)} aria-label="Volver">
            <ArrowLeft size={18} />
          </Button>
          <div>
            <h1 className="text-2xl font-semibold text-foreground">{session.account.name}</h1>
            <p className="mt-1 text-sm text-muted-foreground">
              {CASH_SESSION_STATUS_LABELS[session.status]} · Abrió {personName(session.openedBy)} el{' '}
              {formatDateTime(session.openedAt)}
              {session.closedAt && ` · Cerró ${personName(session.closedBy)} el ${formatDateTime(session.closedAt)}`}
            </p>
          </div>
        </div>
        {canOperateHere && (
          <div className="flex flex-wrap gap-2">
            {canMove && (
              <Button
                variant="outline"
                onClick={() => router.push(`${TREASURY_PATH}/transfer?from=${session.account.id}`)}
              >
                <ArrowLeftRight size={15} /> Depositar
              </Button>
            )}
            <Button variant="outline" onClick={() => router.push(`${CASH_PATH}/sessions/${id}/outflow`)}>
              <MinusCircle size={15} /> Registrar egreso
            </Button>
            {!session.openedFromPos && (
              <Button onClick={() => router.push(`${CASH_PATH}/sessions/${id}/close`)} disabled={pending}>
                <LogOut size={15} /> Cerrar caja
              </Button>
            )}
          </div>
        )}
      </div>

      {open && session.openedFromPos && (
        <p className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Esta caja se abrió en el POS: se cierra desde el POS, con el mismo arqueo.
        </p>
      )}
      {canOperateHere && pending && !session.openedFromPos && (
        <p className="rounded-lg border border-border bg-muted/30 px-4 py-3 text-sm text-muted-foreground">
          Hay egresos esperando aprobación: la caja se cierra cuando se resuelvan.
        </p>
      )}

      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-5">
        <Figure label="Saldo inicial" value={formatAmount(session.openingDeclared, currency)} />
        <Figure label="Entradas en efectivo" value={formatAmount(session.totalIn, currency)} />
        <Figure label="Salidas en efectivo" value={formatAmount(session.totalOut, currency)} />
        <Figure label={open ? 'Esperado ahora' : 'Esperado al cierre'} value={formatAmount(session.expected, currency)} />
        {open ? (
          <Figure label="Contado" value="—" />
        ) : (
          <Figure
            label="Contado"
            value={formatAmount(session.closingDeclared, currency)}
            detail={
              session.difference && !money(session.difference).isZero()
                ? `${money(session.difference).isPositive() ? 'Sobrante' : 'Faltante'} de ${formatAmount(money(session.difference).abs(), currency)}`
                : undefined
            }
          />
        )}
      </div>
      <div className="grid gap-4 lg:grid-cols-2">
        <CashCountSummary
          title="Arqueo de apertura"
          currency={currency}
          lines={session.openingCount}
          declared={session.openingDeclared}
          details={
            session.fundAmount
              ? [
                  { label: 'Fondo agregado', value: formatAmount(session.fundAmount, currency) },
                  { label: 'Salió de', value: session.fundAccount?.name ?? session.fundOrigin ?? '—' },
                ]
              : []
          }
        />
        {!open && (
          <CashCountSummary
            title="Arqueo de cierre"
            currency={currency}
            lines={session.closingCount}
            declared={session.closingDeclared}
            details={[
              ...(session.keptAmount
                ? [{ label: 'Quedó en la caja', value: formatAmount(session.keptAmount, currency) }]
                : []),
              ...(session.depositAmount
                ? [
                    {
                      label: closingDepositLabel(session.depositAccount?.name ?? '—', session.deposit),
                      value: formatAmount(session.depositAmount, currency),
                    },
                  ]
                : []),
            ]}
          />
        )}
      </div>

      {(session.openingNote || session.closingNote) && (
        <Card className="space-y-1 p-4 text-sm">
          {session.openingNote && <p><span className="font-medium">Al abrir:</span> {session.openingNote}</p>}
          {session.closingNote && <p><span className="font-medium">Al cerrar:</span> {session.closingNote}</p>}
        </Card>
      )}

      <Card className="overflow-hidden p-0">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Cobros por medio de pago</h2>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Todo lo que cobró {personName(session.openedBy)} con esta caja abierta, aunque la tarjeta o la transferencia
            vayan a otra cuenta.
          </p>
        </div>
        {session.collections.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Todavía no hay cobros en esta sesión.</p>
        ) : (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Medio de pago" sortKey="method" sort={collections.sort} onSort={collections.toggle} />
                  <SortableHeader label="Cobros" sortKey="count" sort={collections.sort} onSort={collections.toggle} align="right" />
                  <SortableHeader label="Total" sortKey="total" sort={collections.sort} onSort={collections.toggle} align="right" />
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {collections.sorted.map((c) => (
                  <tr key={c.paymentMethod}>
                    <td className="px-4 py-3 text-foreground">{paymentMethodLabel(c.paymentMethod)}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-muted-foreground">{c.count}</td>
                    <td className="px-4 py-3 text-right tabular-nums text-foreground">{formatAmount(c.total, currency)}</td>
                  </tr>
                ))}
              </tbody>
              <tfoot className="border-t border-border font-semibold">
                <tr>
                  <td className="px-4 py-3 text-foreground">Total cobrado</td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {session.collections.reduce((n, c) => n + c.count, 0)}
                  </td>
                  <td className="px-4 py-3 text-right tabular-nums text-foreground">
                    {formatAmount(sumMoney(session.collections.map((c) => c.total)), currency)}
                  </td>
                </tr>
              </tfoot>
            </table>
          </div>
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Egresos</h2>
        </div>
        {decide.error && (
          <div role="alert" className="mx-4 mt-3 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
            {apiErrorMessage(decide.error, 'No se pudo resolver el egreso')}
          </div>
        )}
        {session.outflows.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Sin retiros ni gastos en esta caja.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <SortableHeader label="Fecha" sortKey="date" sort={outflows.sort} onSort={outflows.toggle} />
                    <SortableHeader label="Tipo" sortKey="kind" sort={outflows.sort} onSort={outflows.toggle} />
                    <SortableHeader label="Motivo" sortKey="reason" sort={outflows.sort} onSort={outflows.toggle} />
                    <SortableHeader label="Monto" sortKey="amount" sort={outflows.sort} onSort={outflows.toggle} align="right" />
                    <SortableHeader label="Estado" sortKey="status" sort={outflows.sort} onSort={outflows.toggle} />
                    <SortableHeader label="Pedido por" sortKey="requestedBy" sort={outflows.sort} onSort={outflows.toggle} />
                    <SortableHeader label="Resuelto por" sortKey="decidedBy" sort={outflows.sort} onSort={outflows.toggle} />
                    <th className="px-4 py-3 text-right">
                      <span className="sr-only">Acciones</span>
                    </th>
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {outflowPages.items.map((o) => (
                    <tr key={o.id}>
                      <td className="px-4 py-3 text-muted-foreground">{formatDateTime(o.requestedAt)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{CASH_OUTFLOW_KIND_LABELS[o.kind]}</td>
                      <td className="px-4 py-3 text-foreground">{o.reason}</td>
                      <td className="px-4 py-3 text-right tabular-nums">{formatAmount(o.amount, currency)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{CASH_OUTFLOW_STATUS_LABELS[o.status]}</td>
                      <td className="px-4 py-3 text-muted-foreground">{personName(o.requestedBy)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{o.decidedBy ? personName(o.decidedBy) : '—'}</td>
                      <td className="px-4 py-3">
                        {canApprove && o.status === 'PENDING' && o.requestedBy?.id !== user?.id && (
                          <div className="flex justify-end gap-2">
                            <Button
                              size="sm"
                              variant="outline"
                              disabled={decide.isPending}
                              onClick={() => decide.mutate({ outflowId: o.id, approve: false })}
                            >
                              Rechazar
                            </Button>
                            <Button
                              size="sm"
                              disabled={decide.isPending}
                              onClick={() => decide.mutate({ outflowId: o.id, approve: true })}
                            >
                              Aprobar
                            </Button>
                          </div>
                        )}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination {...outflowPages.controls} label="egresos" className="border-t border-border px-4 py-3" />
          </>
        )}
      </Card>

      <Card className="overflow-hidden p-0">
        <div className="border-b border-border px-4 py-3">
          <h2 className="text-sm font-semibold text-foreground">Movimientos de la sesión</h2>
        </div>
        {session.movements.length === 0 ? (
          <p className="px-4 py-6 text-sm text-muted-foreground">Todavía no entró ni salió dinero en esta sesión.</p>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <SortableHeader label="Fecha" sortKey="date" sort={movements.sort} onSort={movements.toggle} />
                    <SortableHeader label="Origen" sortKey="source" sort={movements.sort} onSort={movements.toggle} />
                    <SortableHeader label="Concepto" sortKey="concept" sort={movements.sort} onSort={movements.toggle} />
                    <SortableHeader label="Medio" sortKey="method" sort={movements.sort} onSort={movements.toggle} />
                    <SortableHeader label="Cuenta" sortKey="account" sort={movements.sort} onSort={movements.toggle} />
                    <SortableHeader label="Tipo" sortKey="direction" sort={movements.sort} onSort={movements.toggle} />
                    <SortableHeader label="Monto" sortKey="amount" sort={movements.sort} onSort={movements.toggle} align="right" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {movementPages.items.map((m) => (
                    <tr key={m.id}>
                      <td className="px-4 py-3 text-muted-foreground">{formatDateTime(m.createdAt)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{SOURCE_LABELS[m.sourceType]}</td>
                      <td className="px-4 py-3 text-foreground">{movementConcept(m)}</td>
                      <td className="px-4 py-3 text-muted-foreground">
                        {m.paymentMethod ? paymentMethodLabel(m.paymentMethod) : '—'}
                      </td>
                      <td className="px-4 py-3 text-muted-foreground">{m.account.name}</td>
                      <td className="px-4 py-3 text-muted-foreground">{DIRECTION_LABELS[m.direction]}</td>
                      <td
                        className={`px-4 py-3 text-right tabular-nums ${m.direction === 'OUT' ? 'text-destructive' : 'text-foreground'}`}
                      >
                        {m.direction === 'OUT' ? '− ' : ''}
                        {formatAmount(m.amount, currency)}
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination {...movementPages.controls} label="movimientos" className="border-t border-border px-4 py-3" />
          </>
        )}
      </Card>
    </div>
  );
}

function Figure({ label, value, detail }: Readonly<{ label: string; value: string; detail?: string }>) {
  return (
    <Card className="p-4">
      <p className="text-xs font-semibold uppercase tracking-wider text-muted-foreground">{label}</p>
      <p className="mt-1 text-lg font-semibold tabular-nums text-foreground">{value}</p>
      {detail && <p className="text-xs text-destructive">{detail}</p>}
    </Card>
  );
}
