'use client';

import { useState, type FormEvent } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Pencil, Plus } from 'lucide-react';
import { SortableHeader } from '@/components/sortable-header';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { apiErrorMessage } from '@/lib/api/api-error';
import { posApi, type PosPaymentMethod, type PosPaymentOption } from '@/lib/api/pos';
import { PAYMENT_METHODS, PAYMENT_METHOD_LABELS } from '@/lib/payment-methods';
import { usePermission } from '@/lib/permissions';
import { useTableSort } from '@/lib/use-table-sort';

const SORT = {
  name: (m: PosPaymentOption) => m.name,
  type: (m: PosPaymentOption) => PAYMENT_METHOD_LABELS[m.type],
  status: (m: PosPaymentOption) => (m.isActive ? 0 : 1),
};

const byPosition = (a: PosPaymentOption, b: PosPaymentOption) => a.position - b.position;

function TypeSelect({
  id,
  value,
  onChange,
  disabled,
}: Readonly<{ id: string; value: PosPaymentMethod | null; onChange: (v: PosPaymentMethod) => void; disabled?: boolean }>) {
  return (
    <Select value={value ?? ''} onValueChange={(v) => v && onChange(v as PosPaymentMethod)} disabled={disabled}>
      <SelectTrigger id={id} className="w-full">
        <span className="flex-1 truncate text-left text-sm">
          {value ? PAYMENT_METHOD_LABELS[value] : 'Elegí el tipo'}
        </span>
      </SelectTrigger>
      <SelectContent>
        {PAYMENT_METHODS.map((m) => (
          <SelectItem key={m} value={m}>
            {PAYMENT_METHOD_LABELS[m]}
          </SelectItem>
        ))}
      </SelectContent>
    </Select>
  );
}

/** Problema del formulario, o null si se puede guardar. */
export function paymentMethodProblem(
  name: string,
  type: PosPaymentMethod | null,
  others: readonly PosPaymentOption[],
): string | null {
  const clean = name.trim().replace(/\s+/g, ' ');
  if (!clean) return 'Escribí el nombre del medio de pago';
  if (!type) return 'Elegí el tipo del medio de pago';
  const same = others.find((m) => m.name.toLocaleLowerCase('es') === clean.toLocaleLowerCase('es'));
  return same ? `Ya hay un medio de pago llamado ${same.name}` : null;
}

/** Medios de pago que el POS de la empresa ofrece al cobrar. */
export function PosPaymentMethodsCard() {
  const canEdit = usePermission('pos:terminals:manage');
  const queryClient = useQueryClient();
  const query = useQuery({ queryKey: ['pos-payment-methods'], queryFn: posApi.listPaymentMethods });
  const methods = query.data ?? [];
  const { sorted, sort, toggle } = useTableSort(methods, SORT, byPosition);

  const [name, setName] = useState('');
  const [type, setType] = useState<PosPaymentMethod | null>(null);
  const [tried, setTried] = useState(false);
  const [editing, setEditing] = useState<{ id: string; name: string; type: PosPaymentMethod } | null>(null);
  const [error, setError] = useState('');

  const refresh = () => queryClient.invalidateQueries({ queryKey: ['pos-payment-methods'] });

  const create = useMutation({
    mutationFn: posApi.createPaymentMethod,
    onSuccess: () => {
      setName('');
      setType(null);
      setTried(false);
      setError('');
      void refresh();
    },
    onError: (err: Error) => setError(apiErrorMessage(err, 'No se pudo agregar el medio de pago')),
  });

  const update = useMutation({
    mutationFn: (v: { id: string; dto: Parameters<typeof posApi.updatePaymentMethod>[1] }) =>
      posApi.updatePaymentMethod(v.id, v.dto),
    onSuccess: () => {
      setEditing(null);
      setError('');
      void refresh();
    },
    onError: (err: Error) => setError(apiErrorMessage(err, 'No se pudo guardar el medio de pago')),
  });

  const newProblem = paymentMethodProblem(name, type, methods);
  const editProblem = editing
    ? paymentMethodProblem(editing.name, editing.type, methods.filter((m) => m.id !== editing.id))
    : null;
  const activeCount = methods.filter((m) => m.isActive).length;
  const busy = create.isPending || update.isPending;

  function submitNew(e: FormEvent) {
    e.preventDefault();
    setTried(true);
    if (newProblem || !type) return;
    create.mutate({ name: name.trim().replace(/\s+/g, ' '), type });
  }

  return (
    <Card className="overflow-hidden p-0">
      <div className="space-y-1 px-6 pt-5 pb-3">
        <h3 className="text-sm font-semibold text-foreground">Medios de pago del POS</h3>
        <p className="text-xs text-muted-foreground">
          Los que el cajero puede elegir al cobrar en cualquier caja de la empresa. El tipo define cómo sale en la
          factura y a qué cuenta de Tesorería entra el dinero.
        </p>
      </div>

      {query.isLoading ? (
        <p className="px-6 pb-5 text-sm text-muted-foreground">Cargando los medios de pago…</p>
      ) : query.isError ? (
        <p role="alert" className="px-6 pb-5 text-sm text-destructive">
          {apiErrorMessage(query.error, 'No se pudieron cargar los medios de pago')}
        </p>
      ) : (
        <div className="overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="border-y border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <SortableHeader label="Nombre" sortKey="name" sort={sort} onSort={toggle} />
                <SortableHeader label="Tipo" sortKey="type" sort={sort} onSort={toggle} />
                <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                {canEdit && (
                  <th className="px-4 py-3 text-right">
                    <span className="sr-only">Acciones</span>
                  </th>
                )}
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {sorted.map((m) =>
                editing?.id === m.id ? (
                  <tr key={m.id} className="bg-muted/20">
                    <td className="px-4 py-2">
                      <Input
                        aria-label="Nombre del medio de pago"
                        value={editing.name}
                        maxLength={60}
                        onChange={(e) => setEditing({ ...editing, name: e.target.value })}
                        aria-invalid={editProblem !== null}
                        autoFocus
                      />
                    </td>
                    <td className="px-4 py-2">
                      <TypeSelect
                        id={`pm-type-${m.id}`}
                        value={editing.type}
                        onChange={(t) => setEditing({ ...editing, type: t })}
                      />
                    </td>
                    <td className="px-4 py-2 text-xs text-destructive" aria-live="polite">
                      {editProblem}
                    </td>
                    <td className="px-4 py-2">
                      <div className="flex justify-end gap-2">
                        <Button type="button" variant="ghost" size="sm" onClick={() => setEditing(null)} disabled={busy}>
                          Cancelar
                        </Button>
                        <Button
                          type="button"
                          size="sm"
                          disabled={busy || editProblem !== null}
                          onClick={() =>
                            update.mutate({
                              id: m.id,
                              dto: { name: editing.name.trim().replace(/\s+/g, ' '), type: editing.type },
                            })
                          }
                        >
                          Guardar
                        </Button>
                      </div>
                    </td>
                  </tr>
                ) : (
                  <tr key={m.id}>
                    <td className="px-4 py-3 font-medium text-foreground">{m.name}</td>
                    <td className="px-4 py-3 text-muted-foreground">{PAYMENT_METHOD_LABELS[m.type]}</td>
                    <td className="px-4 py-3">
                      <Badge variant={m.isActive ? 'secondary' : 'outline'}>{m.isActive ? 'Activo' : 'De baja'}</Badge>
                    </td>
                    {canEdit && (
                      <td className="px-4 py-3">
                        <div className="flex justify-end gap-2">
                          <Button
                            type="button"
                            variant="ghost"
                            size="sm"
                            disabled={busy}
                            onClick={() => {
                              setError('');
                              setEditing({ id: m.id, name: m.name, type: m.type });
                            }}
                          >
                            <Pencil size={13} /> Editar
                          </Button>
                          <Button
                            type="button"
                            variant="outline"
                            size="sm"
                            disabled={busy || (m.isActive && activeCount <= 1)}
                            title={m.isActive && activeCount <= 1 ? 'El POS necesita al menos un medio de pago activo' : undefined}
                            onClick={() => update.mutate({ id: m.id, dto: { isActive: !m.isActive } })}
                          >
                            {m.isActive ? 'Dar de baja' : 'Reactivar'}
                          </Button>
                        </div>
                      </td>
                    )}
                  </tr>
                ),
              )}
            </tbody>
          </table>
        </div>
      )}

      {error && (
        <p role="alert" className="px-6 pt-3 text-sm text-destructive">
          {error}
        </p>
      )}

      {canEdit && query.isSuccess && (
        <form onSubmit={submitNew} className="space-y-3 border-t border-border px-6 py-5" noValidate>
          <p className="text-sm font-medium text-foreground">Nuevo medio de pago</p>
          <div className="grid gap-3 md:grid-cols-[1fr_16rem_auto] md:items-end">
            <div className="space-y-1.5">
              <Label htmlFor="pm-new-name">Nombre</Label>
              <Input
                id="pm-new-name"
                placeholder="Ej.: Bancard QR, Tigo Money, Tarjeta Visa"
                value={name}
                maxLength={60}
                onChange={(e) => setName(e.target.value)}
                aria-invalid={tried && newProblem !== null}
              />
            </div>
            <div className="space-y-1.5">
              <Label htmlFor="pm-new-type">Tipo</Label>
              <TypeSelect id="pm-new-type" value={type} onChange={setType} />
            </div>
            <Button type="submit" disabled={busy}>
              <Plus size={14} /> {create.isPending ? 'Agregando…' : 'Agregar'}
            </Button>
          </div>
          {tried && newProblem && (
            <p role="alert" className="text-xs text-destructive">
              {newProblem}
            </p>
          )}
        </form>
      )}
    </Card>
  );
}
