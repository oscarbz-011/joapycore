'use client';

import { use, useState } from 'react';
import { useRouter, useSearchParams } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Paperclip, X } from 'lucide-react';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi, type PettyCashReceiptType } from '@/lib/api/petty-cash';
import { todayISODate } from '@/lib/date';
import { usePermission } from '@/lib/permissions';
import {
  RECEIPT_TYPES,
  RECEIPT_TYPE_LABELS,
  advancePath,
  emptyExpense,
  expenseNeedsApproval,
  expensePayload,
  expenseProblem,
  fundPath,
  type ExpenseForm,
} from '@/lib/petty-cash';
import { AMOUNT_INPUT_CLASS, currencyDecimals, formatAmount } from '@/lib/treasury';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { Textarea } from '@/components/ui/textarea';
import { ErrorNotice, LoadingRows, PageHeader } from '@/components/treasury/petty-cash/petty-cash-ui';

export default function NewPettyCashExpensePage({ params }: { params: Promise<{ id: string }> }) {
  const { id } = use(params);
  const router = useRouter();
  const advanceId = useSearchParams().get('advance') ?? undefined;
  const queryClient = useQueryClient();
  const canApprove = usePermission('treasury:petty-cash:approve');
  const today = todayISODate();
  const [form, setForm] = useState<ExpenseForm>(() => emptyExpense(today));
  const [fileName, setFileName] = useState('');
  const [touched, setTouched] = useState(false);
  const set = <K extends keyof ExpenseForm>(key: K, value: ExpenseForm[K]) => setForm((f) => ({ ...f, [key]: value }));

  const fund = useQuery({ queryKey: ['petty-cash-fund', id], queryFn: () => pettyCashApi.fund(id) });
  const settings = useQuery({ queryKey: ['petty-cash-settings'], queryFn: pettyCashApi.settings });
  const categories = useQuery({ queryKey: ['petty-cash-categories'], queryFn: pettyCashApi.categories });
  const advance = useQuery({
    queryKey: ['petty-cash-advance', advanceId],
    queryFn: () => pettyCashApi.advance(advanceId ?? ''),
    enabled: !!advanceId,
  });

  const back = advanceId ? advancePath(advanceId) : fundPath(id);
  const upload = useMutation({
    mutationFn: (file: File) => pettyCashApi.uploadReceipt(file),
    onSuccess: (record) => {
      set('receiptFileId', record.id);
      setFileName(record.originalName);
    },
  });
  const save = useMutation({
    mutationFn: () => pettyCashApi.createExpense(id, expensePayload(form, advanceId)),
    onSuccess: async () => {
      await Promise.all(
        [['petty-cash-fund', id], ['petty-cash-expenses', id], ['petty-cash-funds'], ['petty-cash-advance', advanceId], ['petty-cash-advances', id]].map(
          (queryKey) => queryClient.invalidateQueries({ queryKey }),
        ),
      );
      router.push(back);
    },
  });

  if (fund.isLoading || settings.isLoading) {
    return (
      <div className="space-y-6">
        <PageHeader title="Nuevo gasto" backHref={back} />
        <LoadingRows />
      </div>
    );
  }
  if (fund.error || !fund.data) {
    return (
      <div className="space-y-6">
        <PageHeader title="Nuevo gasto" backHref={back} />
        <ErrorNotice>{apiErrorMessage(fund.error, 'No se pudo cargar la caja chica')}</ErrorNotice>
      </div>
    );
  }

  const f = fund.data;
  const decimals = currencyDecimals(f.currency);
  const active = (categories.data ?? []).filter((c) => c.isActive);
  const category = active.find((c) => c.id === form.categoryId) ?? null;
  const problem = expenseProblem(form, { today, photoRequired: settings.data?.photoRequired ?? false });
  const waits = !advanceId && expenseNeedsApproval(form, f.expenseCap, canApprove);
  const fiscal = form.receiptType !== 'NONE';
  const invoice = form.receiptType === 'INVOICE';

  return (
    <div className="space-y-6">
      <PageHeader
        title={advance.data ? `Comprobante del vale: ${advance.data.purpose}` : `Nuevo gasto · ${f.name}`}
        description={
          advance.data
            ? `Se descuenta de lo entregado (${formatAmount(advance.data.outstanding, f.currency)} sin comprobar); el efectivo de la caja no cambia.`
            : `Sale del efectivo de la caja (${formatAmount(f.balance, f.currency)}).`
        }
        backHref={back}
      />
      <form
        className="space-y-6"
        onSubmit={(e) => {
          e.preventDefault();
          setTouched(true);
          if (!problem) save.mutate();
        }}
      >
        <Card className="grid gap-4 p-6 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="expense-category">Categoría *</Label>
            <Select value={form.categoryId} onValueChange={(v) => set('categoryId', v ?? '')}>
              <SelectTrigger id="expense-category" className="w-full" aria-label="Categoría">
                <span className="flex-1 truncate text-left text-sm">{category?.name ?? 'Elegir categoría'}</span>
              </SelectTrigger>
              <SelectContent>
                {active.map((c) => (
                  <SelectItem key={c.id} value={c.id}>
                    {c.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-date">Fecha *</Label>
            <DatePicker id="expense-date" value={form.date} onChange={(v) => set('date', v)} />
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-amount">Monto ({f.currency}) *</Label>
            <NumericInput
              id="expense-amount"
              className={AMOUNT_INPUT_CLASS}
              value={form.amount ?? 0}
              decimals={decimals}
              onChange={(v) => setForm((prev) => ({ ...prev, amount: v, taxed10: prev.receiptType === 'INVOICE' && !prev.taxed5 && !prev.exempt ? v : prev.taxed10 }))}
            />
          </div>
          <div className="space-y-1.5 md:col-span-3">
            <Label htmlFor="expense-description">Descripción *</Label>
            <Textarea id="expense-description" rows={2} maxLength={500} value={form.description} onChange={(e) => set('description', e.target.value)} placeholder="Qué se compró o pagó y para qué" />
          </div>
        </Card>

        <Card className="grid gap-4 p-6 md:grid-cols-3">
          <div className="space-y-1.5">
            <Label htmlFor="expense-receipt">Comprobante *</Label>
            <Select value={form.receiptType} onValueChange={(v) => set('receiptType', (v ?? 'INVOICE') as PettyCashReceiptType)}>
              <SelectTrigger id="expense-receipt" className="w-full" aria-label="Comprobante">
                <span className="flex-1 truncate text-left text-sm">{RECEIPT_TYPE_LABELS[form.receiptType]}</span>
              </SelectTrigger>
              <SelectContent>
                {RECEIPT_TYPES.map((t) => (
                  <SelectItem key={t} value={t}>
                    {RECEIPT_TYPE_LABELS[t]}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label htmlFor="expense-supplier">Proveedor {invoice && '*'}</Label>
            <Input id="expense-supplier" value={form.supplierName} maxLength={200} onChange={(e) => set('supplierName', e.target.value)} />
          </div>
          {fiscal && (
            <div className="space-y-1.5">
              <Label htmlFor="expense-ruc">RUC {invoice && '*'}</Label>
              <Input id="expense-ruc" value={form.supplierRuc} maxLength={20} onChange={(e) => set('supplierRuc', e.target.value)} placeholder="80012345-6" />
            </div>
          )}
          {fiscal && (
            <div className="space-y-1.5">
              <Label htmlFor="expense-number">Número {invoice && '*'}</Label>
              <Input id="expense-number" value={form.receiptNumber} maxLength={30} onChange={(e) => set('receiptNumber', e.target.value)} placeholder={invoice ? '001-001-0001234' : ''} />
            </div>
          )}
          {invoice && (
            <div className="space-y-1.5">
              <Label htmlFor="expense-timbrado">Timbrado *</Label>
              <Input id="expense-timbrado" inputMode="numeric" value={form.timbrado} maxLength={8} onChange={(e) => set('timbrado', e.target.value.replace(/\D/g, ''))} />
            </div>
          )}
          {invoice && (
            <div className="grid gap-4 md:col-span-3 md:grid-cols-3">
              <div className="space-y-1.5">
                <Label htmlFor="expense-taxed10">Gravado 10 %</Label>
                <NumericInput id="expense-taxed10" className={AMOUNT_INPUT_CLASS} value={form.taxed10 ?? 0} decimals={decimals} onChange={(v) => set('taxed10', v)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-taxed5">Gravado 5 %</Label>
                <NumericInput id="expense-taxed5" className={AMOUNT_INPUT_CLASS} value={form.taxed5 ?? 0} decimals={decimals} onChange={(v) => set('taxed5', v)} />
              </div>
              <div className="space-y-1.5">
                <Label htmlFor="expense-exempt">Exento</Label>
                <NumericInput id="expense-exempt" className={AMOUNT_INPUT_CLASS} value={form.exempt ?? 0} decimals={decimals} onChange={(v) => set('exempt', v)} />
              </div>
            </div>
          )}
          {fiscal && (
            <div className="space-y-1.5 md:col-span-3">
              <Label htmlFor="expense-photo">Foto del comprobante {settings.data?.photoRequired && '*'}</Label>
              {form.receiptFileId ? (
                <div className="flex items-center gap-2 text-sm text-foreground">
                  <Paperclip size={15} className="text-muted-foreground" />
                  <span className="truncate">{fileName}</span>
                  <Button type="button" variant="ghost" size="icon" className="h-7 w-7" aria-label="Quitar foto" onClick={() => set('receiptFileId', null)}>
                    <X size={14} />
                  </Button>
                </div>
              ) : (
                <Input
                  id="expense-photo"
                  type="file"
                  accept="image/*,application/pdf"
                  disabled={upload.isPending}
                  onChange={(e) => {
                    const file = e.target.files?.[0];
                    if (file) upload.mutate(file);
                  }}
                />
              )}
              {upload.isPending && <p className="text-xs text-muted-foreground">Subiendo...</p>}
              {upload.error && <p className="text-xs text-destructive">{apiErrorMessage(upload.error, 'No se pudo subir la foto')}</p>}
            </div>
          )}
          {form.receiptType === 'NONE' && (
            <p className="text-sm text-muted-foreground md:col-span-3">Un gasto sin comprobante necesita la aprobación de un supervisor.</p>
          )}
        </Card>

        {waits && (
          <Card className="p-4 text-sm text-muted-foreground">
            Este gasto queda esperando aprobación: no sale de la caja hasta que un supervisor lo apruebe.
          </Card>
        )}
        {(save.error || (touched && problem)) && (
          <ErrorNotice>{save.error ? apiErrorMessage(save.error, 'No se pudo guardar el gasto') : problem}</ErrorNotice>
        )}

        <div className="flex justify-end gap-2 border-t border-border pt-4">
          <Button type="button" variant="outline" onClick={() => router.push(back)}>
            Cancelar
          </Button>
          <Button type="submit" disabled={save.isPending || upload.isPending}>
            {save.isPending ? 'Guardando...' : waits ? 'Enviar a aprobación' : 'Guardar gasto'}
          </Button>
        </div>
      </form>
    </div>
  );
}
