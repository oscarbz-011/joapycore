'use client';
import { money, sumMoney } from '@/lib/money';

import { useState } from 'react';
import { useMutation, useQuery } from '@tanstack/react-query';
import { Printer, Receipt } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { printReceipt } from '@/lib/pos-receipt';
import { Button } from '@/components/ui/button';
import { posApi, type PosPaymentMethod, type PosSaleOrder, type PosTerminal } from '../../../../../lib/api/pos';
import { useTableSort } from '../../../../../lib/use-table-sort';
import { SortableHeader } from '@/components/sortable-header';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { TablePagination } from '@/components/table-pagination';
import { usePagination } from '@/lib/use-pagination';

const PAYMENT_METHOD_LABELS: Record<PosPaymentMethod, string> = {
  CASH: 'Efectivo',
  BANK_TRANSFER: 'Transferencia',
  CARD: 'Tarjeta',
  PAGO_EXPRESS: 'Pago Express',
  AQUI_PAGO: 'Aquí Pago',
  CHECK: 'Cheque',
  QR: 'QR',
};

function formatPrice(n: number) {
  return new Intl.NumberFormat('es-PY', {
    style: 'currency',
    currency: 'PYG',
    maximumFractionDigits: 0,
  }).format(n || 0);
}

function formatDateTime(iso: string) {
  return new Date(iso).toLocaleString('es-PY', { dateStyle: 'short', timeStyle: 'short' });
}

const saleTotal = (sale: PosSaleOrder) =>
  sumMoney(sale.items.map((i) => money(i.unitPrice).mul(i.quantity))).toNumber();

const POS_SALE_SORT = {
  date: (sale: PosSaleOrder) => new Date(sale.orderDate),
  customer: (sale: PosSaleOrder) =>
    `${sale.customer.firstName} ${sale.customer.lastName}`,
  items: (sale: PosSaleOrder) => sale.items.length,
  payment: (sale: PosSaleOrder) =>
    sale.salePayments.map((p) => PAYMENT_METHOD_LABELS[p.paymentMethod]).join(', '),
  total: saleTotal,
};

export default function PosHistoryPage() {
  const [terminalId, setTerminalId] = useState('');
  const [from, setFrom] = useState('');
  const [to, setTo] = useState('');

  const { data: terminals = [] } = useQuery<PosTerminal[]>({
    queryKey: ['pos-terminals'],
    queryFn: posApi.listTerminals,
  });

  const { data: sales = [], isLoading } = useQuery({
    queryKey: ['pos-sales-history', terminalId, from, to],
    queryFn: () =>
      posApi.listSalesHistory({
        terminalId: terminalId || undefined,
        from: from || undefined,
        to: to || undefined,
      }),
  });

  const reprint = useMutation({
    mutationFn: (saleOrderId: string) => posApi.reprintReceipt(saleOrderId),
    onSuccess: printReceipt,
  });

  const { sorted, sort, toggle } = useTableSort(sales, POS_SALE_SORT);
  const pagination = usePagination(sorted);

  const total = sales.reduce(
    (sum, s) => money(sum).plus(sumMoney(s.items.map((i) => money(i.unitPrice).mul(i.quantity)))).toNumber(),
    0,
  );

  const selectCls =
    'rounded-lg border border-border bg-card px-3 py-2 text-sm text-foreground focus:border-ring focus:outline-none focus:ring-1 focus:ring-ring/30';

  return (
    <div>
      <div className="mb-5 flex items-start justify-between">
        <div>
          <h1 className="text-[25px] font-extrabold tracking-tight text-foreground">Órdenes POS</h1>
          <p className="mt-1 text-[14px] text-muted-foreground">
            Histórico de ventas de mostrador — {sales.length} venta{sales.length !== 1 ? 's' : ''},{' '}
            {formatPrice(total)}
          </p>
        </div>
      </div>

      <div className="mb-4 flex flex-wrap gap-2">
        <select value={terminalId} onChange={(e) => setTerminalId(e.target.value)} className={selectCls}>
          <option value="">Todas las cajas</option>
          {terminals.map((t) => (
            <option key={t.id} value={t.id}>
              {t.name}
            </option>
          ))}
        </select>
        <DatePicker value={from} onChange={setFrom} />
        <DatePicker value={to} onChange={setTo} />
      </div>

      {reprint.isError && (
        <div role="alert" className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {apiErrorMessage(reprint.error, 'No se pudo reimprimir la factura')}
        </div>
      )}

      {isLoading ? (
        <div className="py-16 text-center text-sm text-muted-foreground">Cargando...</div>
      ) : sales.length === 0 ? (
        <div className="flex flex-col items-center justify-center py-20 text-center">
          <Receipt size={32} className="mb-3 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground/60">No hay ventas de POS en este período.</p>
        </div>
      ) : (
        <Card className="overflow-hidden p-0">
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                <tr>
                  <SortableHeader label="Fecha" sortKey="date" sort={sort} onSort={toggle} />
                  <SortableHeader label="Cliente" sortKey="customer" sort={sort} onSort={toggle} />
                  <SortableHeader label="Ítems" sortKey="items" sort={sort} onSort={toggle} />
                  <SortableHeader label="Pago" sortKey="payment" sort={sort} onSort={toggle} />
                  <SortableHeader label="Total" sortKey="total" sort={sort} onSort={toggle} align="right" />
                  <th className="px-4 py-3 text-right">
                    <span className="sr-only">Factura</span>
                  </th>
                </tr>
              </thead>
              <tbody className="divide-y divide-border">
                {pagination.items.map((sale) => (
                  <tr key={sale.id} className="transition-colors hover:bg-muted/20">
                    <td className="px-4 py-3 text-muted-foreground">{formatDateTime(sale.orderDate)}</td>
                    <td className="px-4 py-3 font-medium text-foreground">
                      {sale.customer.firstName} {sale.customer.lastName}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {sale.items.length} ítem{sale.items.length !== 1 ? 's' : ''}
                    </td>
                    <td className="px-4 py-3 text-muted-foreground">
                      {sale.salePayments.map((p) => PAYMENT_METHOD_LABELS[p.paymentMethod]).join(', ') || '—'}
                    </td>
                    <td className="px-4 py-3 text-right font-mono font-medium text-foreground">
                      {formatPrice(saleTotal(sale))}
                    </td>
                    <td className="px-4 py-3 text-right">
                      <Button
                        variant="ghost"
                        size="sm"
                        disabled={reprint.isPending}
                        onClick={() => reprint.mutate(sale.id)}
                        aria-label={`Reimprimir la factura de la venta del ${formatDateTime(sale.orderDate)}`}
                      >
                        <Printer size={13} /> Reimprimir
                      </Button>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
          <TablePagination
            {...pagination.controls}
            label="ventas"
            className="border-t border-border px-4 py-3"
          />
        </Card>
      )}
    </div>
  );
}
