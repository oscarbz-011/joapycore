'use client';

import { RequirePermission } from '@/components/require-permission';

import { HrNav } from '../_nav';

import { apiErrorMessage } from '@/lib/api/api-error';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Play, CheckCircle, ChevronDown, ChevronRight, Settings } from 'lucide-react';
import { hrApi, type PayrollRecord, type PayrollRecordItem } from '../../../../../lib/api/hr';
import { NumericInput } from '../../../../../components/numeric-input';
import { money, type MoneyValue } from '@/lib/money';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Label } from '@/components/ui/label';
import { TablePagination } from '@/components/table-pagination';
import { usePagination } from '@/lib/use-pagination';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { TreasuryAccountField, useTreasuryAccount } from '@/components/treasury/treasury-account-field';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS, type PaymentMethod } from '@/lib/payment-methods';

const NUM_CLS = 'h-9 w-full min-w-0 rounded-3xl border border-transparent bg-input/50 px-3 text-sm outline-none transition-[color,box-shadow,background-color] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';

const STATUS_LABELS: Record<string, string> = {
  PENDING:   'Borrador',
  PROCESSED: 'Procesado',
  PAID:      'Pagado',
};

function StatusBadge({ status }: { status: string }) {
  if (status === 'PAID') {
    return <Badge variant="outline" className="bg-accent-subtle text-accent-on border-accent-on/20">{STATUS_LABELS[status] ?? status}</Badge>;
  }
  if (status === 'PROCESSED') {
    return <Badge variant="outline" className="bg-warn-subtle text-warn border-warn/30">{STATUS_LABELS[status] ?? status}</Badge>;
  }
  return <Badge variant="outline" className="bg-muted/30 text-muted-foreground border-border">{STATUS_LABELS[status] ?? status}</Badge>;
}

function formatPYG(n: MoneyValue) {
  return new Intl.NumberFormat('es-PY', { style: 'currency', currency: 'PYG', maximumFractionDigits: 0 }).format(money(n).toNumber());
}

// ── Config panel ───────────────────────────────────────────────────────────────

function ConfigPanel() {
  const queryClient = useQueryClient();
  const { data: config, isLoading } = useQuery({ queryKey: ['hr-payroll-config'], queryFn: hrApi.getPayrollConfig });
  const [open, setOpen] = useState(false);
  const [form, setForm] = useState({ minimumWage: 0, ipsEmployeeRate: 0.09, ipsEmployerRate: 0.165 });
  const [saved, setSaved] = useState(false);

  const saveMutation = useMutation({
    mutationFn: () => hrApi.updatePayrollConfig(form),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr-payroll-config'] });
      setSaved(true);
      setTimeout(() => setSaved(false), 2000);
    },
  });

  function handleOpen() {
    if (!open && config) {
      setForm({
        minimumWage: money(config.minimumWage).toNumber(),
        ipsEmployeeRate: money(config.ipsEmployeeRate).toNumber(),
        ipsEmployerRate: money(config.ipsEmployerRate).toNumber(),
      });
    }
    setOpen((v) => !v);
  }

  if (isLoading) return null;

  return (
    <div className="mb-6 rounded-xl border border-border bg-card">
      <button
        type="button"
        onClick={handleOpen}
        className="flex w-full items-center justify-between px-5 py-4 text-left"
      >
        <div className="flex items-center gap-2 text-sm font-semibold text-muted-foreground">
          <Settings size={16} />
          Parámetros de nómina
        </div>
        {open
          ? <ChevronDown size={15} className="text-muted-foreground/60" />
          : <ChevronRight size={15} className="text-muted-foreground/60" />}
      </button>

      {open && (
        <div className="border-t border-border px-5 pb-5">
          <div className="mt-4 grid grid-cols-3 gap-4">
            <div className="space-y-1.5">
              <Label>Salario mínimo (PYG)</Label>
              <NumericInput
                value={form.minimumWage}
                onChange={(v) => setForm((f) => ({ ...f, minimumWage: Math.round(v) }))}
                className={NUM_CLS}
              />
            </div>
            <div className="space-y-1.5">
              <Label>Aporte IPS empleado (%)</Label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.001}
                className={NUM_CLS}
                value={form.ipsEmployeeRate}
                onChange={(e) => setForm((f) => ({ ...f, ipsEmployeeRate: parseFloat(e.target.value) || 0 }))}
              />
              <p className="text-xs text-muted-foreground/60">Default: 0.09 (9%)</p>
            </div>
            <div className="space-y-1.5">
              <Label>Aporte IPS empleador (%)</Label>
              <input
                type="number"
                min={0}
                max={1}
                step={0.001}
                className={NUM_CLS}
                value={form.ipsEmployerRate}
                onChange={(e) => setForm((f) => ({ ...f, ipsEmployerRate: parseFloat(e.target.value) || 0 }))}
              />
              <p className="text-xs text-muted-foreground/60">Default: 0.165 (16.5%)</p>
            </div>
          </div>
          <div className="mt-4 flex items-center gap-3">
            <RequirePermission permission="hr:config:manage">
              <Button
                onClick={() => saveMutation.mutate()}
                disabled={saveMutation.isPending}
                size="sm"
              >
                {saveMutation.isPending ? 'Guardando...' : 'Guardar parámetros'}
              </Button>
            </RequirePermission>
            {saved && <span className="text-sm text-emerald-600">Guardado</span>}
          </div>
        </div>
      )}
    </div>
  );
}

// ── Record detail ──────────────────────────────────────────────────────────────

function PayPayrollForm({ record, onDone }: { record: PayrollRecord; onDone: () => void }) {
  const queryClient = useQueryClient();
  const [method, setMethod] = useState<PaymentMethod>('BANK_TRANSFER');
  const account = useTreasuryAccount(method);
  const pay = useMutation({
    mutationFn: () => hrApi.markPaid(record.id, { paymentMethod: method, financialAccountId: account.financialAccountId }),
    onSuccess: async () => {
      await queryClient.invalidateQueries({ queryKey: ['hr-payroll-records'] });
      await queryClient.invalidateQueries({ queryKey: ['hr-payroll-record', record.id] });
      onDone();
    },
  });

  return (
    <div className="space-y-3">
      <div className="grid gap-3 sm:grid-cols-2">
        <div className="space-y-1.5">
          <Label htmlFor={`payroll-method-${record.id}`}>Medio de pago *</Label>
          <Select value={method} onValueChange={(v) => v && setMethod(v as PaymentMethod)}>
            <SelectTrigger id={`payroll-method-${record.id}`} className="w-full">
              <span className="flex-1 truncate text-left text-sm">{PAYMENT_METHOD_LABELS[method]}</span>
            </SelectTrigger>
            <SelectContent>
              {PAYMENT_METHODS.map((m) => (
                <SelectItem key={m} value={m}>
                  {PAYMENT_METHOD_LABELS[m]}
                </SelectItem>
              ))}
            </SelectContent>
          </Select>
        </div>
        <TreasuryAccountField account={account} direction="OUT" id={`payroll-account-${record.id}`} />
      </div>
      {pay.isError && (
        <p role="alert" className="text-xs text-destructive">
          {apiErrorMessage(pay.error, 'No se pudo registrar el pago de la nómina')}
        </p>
      )}
      <div className="flex gap-2">
        <Button size="sm" disabled={pay.isPending || account.blocked} onClick={() => pay.mutate()}>
          <CheckCircle size={13} />
          {pay.isPending ? 'Registrando...' : `Pagar ${formatPYG(record.totalNet)}`}
        </Button>
        <Button size="sm" variant="outline" onClick={onDone} disabled={pay.isPending}>
          Cancelar
        </Button>
      </div>
    </div>
  );
}

function RecordDetail({ record }: { record: PayrollRecord }) {
  const [paying, setPaying] = useState(false);
  const { data: detail, isLoading } = useQuery({
    queryKey: ['hr-payroll-record', record.id],
    queryFn: () => hrApi.getPayrollRecord(record.id),
  });

  if (isLoading) return <div className="py-4 text-center text-xs text-muted-foreground/60">Cargando detalle...</div>;
  if (!detail?.items?.length) return <div className="py-4 text-center text-xs text-muted-foreground/60">Sin items</div>;

  return (
    <div className="mt-3 overflow-hidden rounded-lg border border-border">
      <table className="w-full text-xs">
        <thead className="border-b border-border bg-muted/30 text-muted-foreground">
          <tr>
            <th className="px-3 py-2 text-left">Empleado</th>
            <th className="px-3 py-2 text-right">Salario bruto</th>
            <th className="px-3 py-2 text-right">IPS empleado</th>
            <th className="px-3 py-2 text-right">Aguinaldo</th>
            <th className="px-3 py-2 text-right">Neto</th>
          </tr>
        </thead>
        <tbody className="divide-y divide-border">
          {detail.items.map((item: PayrollRecordItem) => (
            <tr key={item.id}>
              <td className="px-3 py-2 text-muted-foreground">
                #{String(item.employee.employeeNumber).padStart(4, '0')} {item.employee.firstName} {item.employee.lastName}
              </td>
              <td className="px-3 py-2 text-right font-mono text-muted-foreground">{formatPYG(item.grossSalary)}</td>
              <td className="px-3 py-2 text-right font-mono text-destructive">-{formatPYG(item.ipsEmployee)}</td>
              <td className="px-3 py-2 text-right font-mono text-amber-600">{formatPYG(item.aguinaldo)}</td>
              <td className="px-3 py-2 text-right font-mono font-semibold text-foreground">{formatPYG(item.netSalary)}</td>
            </tr>
          ))}
        </tbody>
      </table>
      {record.status === 'PENDING' && (
        <div className="border-t border-border px-3 py-2">
          <RequirePermission permission="hr:payroll:pay">
            {paying ? (
              <PayPayrollForm record={record} onDone={() => setPaying(false)} />
            ) : (
              <Button size="sm" className="bg-emerald-600 hover:bg-emerald-700" onClick={() => setPaying(true)}>
                <CheckCircle size={13} />
                Registrar el pago
              </Button>
            )}
          </RequirePermission>
        </div>
      )}
    </div>
  );
}

// ── Main page ──────────────────────────────────────────────────────────────────

export default function HrPayrollPage() {
  const queryClient = useQueryClient();
  const [period, setPeriod] = useState(() => {
    const now = new Date();
    return `${now.getFullYear()}-${String(now.getMonth() + 1).padStart(2, '0')}`;
  });
  const [expandedId, setExpandedId] = useState<string | null>(null);
  const [runError, setRunError] = useState('');

  const { data: records = [], isLoading } = useQuery({
    queryKey: ['hr-payroll-records'],
    queryFn: hrApi.listPayrollRecords,
  });
  const pagination = usePagination(records);

  const runMutation = useMutation({
    mutationFn: () => hrApi.runPayroll(period),
    onSuccess: (data) => {
      void queryClient.invalidateQueries({ queryKey: ['hr-payroll-records'] });
      setRunError('');
      setExpandedId(data.id);
    },
    onError: (err: Error) => {
      setRunError(apiErrorMessage(err, 'Error al liquidar nómina'));
    },
  });

  return (
    <div>
      <div className="mb-6">
        <h1 className="text-2xl font-semibold text-foreground">RRHH</h1>
        <p className="mt-1 text-sm text-muted-foreground">Gestión de empleados, áreas y nómina</p>
      </div>

      <HrNav active="payroll" />

      <ConfigPanel />

      {/* Run payroll */}
      <div className="mb-6 flex items-start gap-3 rounded-xl border border-border bg-card p-5">
        <div className="flex-1">
          <p className="text-sm font-semibold text-foreground">Liquidar nómina</p>
          <p className="mt-0.5 text-xs text-muted-foreground">
            Calcula sueldos, IPS y aguinaldo (diciembre) para todos los empleados activos del período.
          </p>
        </div>
        <div className="flex items-center gap-2 shrink-0">
          <input
            type="month"
            className={NUM_CLS}
            style={{ width: '160px' }}
            value={period}
            onChange={(e) => setPeriod(e.target.value)}
          />
          <Button
            onClick={() => { setRunError(''); runMutation.mutate(); }}
            disabled={runMutation.isPending}
            size="sm"
          >
            <Play size={14} />
            {runMutation.isPending ? 'Liquidando...' : 'Liquidar'}
          </Button>
        </div>
      </div>
      {runError && (
        <div className="mb-4 rounded-lg border border-destructive/30 bg-destructive/10 px-4 py-3 text-sm text-destructive">
          {runError}
        </div>
      )}

      {/* Records list */}
      {isLoading ? (
        <div className="py-10 text-center text-sm text-muted-foreground/60">Cargando historial...</div>
      ) : records.length === 0 ? (
        <div className="py-10 text-center text-sm text-muted-foreground/60">No hay liquidaciones generadas.</div>
      ) : (
        <div className="space-y-3">
          {pagination.items.map((rec: PayrollRecord) => (
            <div key={rec.id} className="rounded-xl border border-border bg-card">
              <button
                type="button"
                onClick={() => setExpandedId(expandedId === rec.id ? null : rec.id)}
                className="flex w-full items-center justify-between px-5 py-4"
              >
                <div className="flex items-center gap-4">
                  <span className="font-mono text-sm font-semibold text-foreground">{rec.period}</span>
                  <StatusBadge status={rec.status} />
                </div>
                <div className="flex items-center gap-6">
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground/60">Total neto</p>
                    <p className="font-mono text-sm font-semibold text-foreground">{formatPYG(rec.totalNet)}</p>
                  </div>
                  <div className="text-right">
                    <p className="text-xs text-muted-foreground/60">IPS empleador</p>
                    <p className="font-mono text-sm text-muted-foreground">{formatPYG(rec.totalIpsEmployer)}</p>
                  </div>
                  {expandedId === rec.id
                    ? <ChevronDown size={15} className="text-muted-foreground/60" />
                    : <ChevronRight size={15} className="text-muted-foreground/60" />}
                </div>
              </button>

              {expandedId === rec.id && (
                <div className="border-t border-border px-5 pb-4">
                  <RecordDetail record={rec} />
                </div>
              )}
            </div>
          ))}
        <TablePagination
          {...pagination.controls}
          label="liquidaciones"
        />
        </div>
      )}
    </div>
  );
}
