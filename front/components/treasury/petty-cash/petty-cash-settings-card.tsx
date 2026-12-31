'use client';

import { useState } from 'react';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { apiErrorMessage } from '@/lib/api/api-error';
import { pettyCashApi, type ExpenseCategory, type PettyCashSettings } from '@/lib/api/petty-cash';
import { useTableSort } from '@/lib/use-table-sort';
import { usePagination } from '@/lib/use-pagination';
import { NumericInput } from '@/components/numeric-input';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import { Checkbox } from '@/components/ui/checkbox';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';

const SECTION_LABEL = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground/60';

export function PettyCashSettingsCard() {
  const queryClient = useQueryClient();
  const { data, isLoading, error } = useQuery({ queryKey: ['petty-cash-settings'], queryFn: pettyCashApi.settings });
  const save = useMutation({
    mutationFn: (dto: Partial<PettyCashSettings>) => pettyCashApi.updateSettings(dto),
    onSuccess: (next) => queryClient.setQueryData(['petty-cash-settings'], next),
  });

  return (
    <Card className="space-y-4 p-6">
      <div>
        <p className={SECTION_LABEL}>Caja chica</p>
        <p className="mt-1 text-sm text-muted-foreground">
          Fondos fijos para gastos menores, a cargo de una persona que los rinde con comprobantes para reponerlos.
        </p>
      </div>
      {isLoading ? (
        <div className="h-20 animate-pulse rounded-lg bg-muted/30" />
      ) : error || !data ? (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudo cargar la configuración de caja chica')}
        </p>
      ) : (
        <>
          <div className="grid gap-4 md:grid-cols-2">
            <div className="flex items-start gap-3">
              <Checkbox
                id="petty-cash-enabled"
                checked={data.enabled}
                disabled={save.isPending}
                onCheckedChange={(checked) => save.mutate({ enabled: checked === true })}
              />
              <div className="space-y-1">
                <Label htmlFor="petty-cash-enabled">Usar caja chica</Label>
                <p className="text-xs text-muted-foreground">Las cajas chicas que ya existan se siguen viendo aunque se desactive.</p>
              </div>
            </div>
            <div className="flex items-start gap-3">
              <Checkbox
                id="petty-cash-photo"
                checked={data.photoRequired}
                disabled={save.isPending || !data.enabled}
                onCheckedChange={(checked) => save.mutate({ photoRequired: checked === true })}
              />
              <div className="space-y-1">
                <Label htmlFor="petty-cash-photo">Exigir la foto del comprobante</Label>
                <p className="text-xs text-muted-foreground">Los gastos sin comprobante igual necesitan aprobación.</p>
              </div>
            </div>
            <NumberSetting
              id="petty-cash-max"
              label="Cajas chicas por sucursal"
              hint="Entre 1 y 50."
              value={data.maxPerBranch}
              min={1}
              max={50}
              disabled={save.isPending || !data.enabled}
              onSave={(v) => save.mutate({ maxPerBranch: v })}
            />
            <NumberSetting
              id="petty-cash-hours"
              label="Plazo para rendir un vale (horas)"
              hint="Pasado el plazo, quien lo recibió no puede llevarse otro hasta rendirlo."
              value={data.advanceHours}
              min={1}
              max={24 * 60}
              disabled={save.isPending || !data.enabled}
              onSave={(v) => save.mutate({ advanceHours: v })}
            />
          </div>
          {data.enabled && <CategoriesEditor />}
        </>
      )}
      {save.error && (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(save.error, 'No se pudo guardar la configuración de caja chica')}
        </p>
      )}
    </Card>
  );
}

function NumberSetting({
  id,
  label,
  hint,
  value,
  min,
  max,
  disabled,
  onSave,
}: Readonly<{
  id: string;
  label: string;
  hint: string;
  value: number;
  min: number;
  max: number;
  disabled: boolean;
  onSave: (value: number) => void;
}>) {
  const [draft, setDraft] = useState<number | null>(value);
  const valid = draft !== null && Number.isInteger(draft) && draft >= min && draft <= max;
  return (
    <div className="space-y-1.5">
      <Label htmlFor={id}>{label}</Label>
      <div className="flex gap-2">
        <NumericInput id={id} className="w-32" value={draft ?? 0} decimals={0} onChange={setDraft} disabled={disabled} />
        <Button type="button" variant="outline" size="sm" disabled={disabled || !valid || draft === value} onClick={() => draft !== null && onSave(draft)}>
          Guardar
        </Button>
      </div>
      <p className="text-xs text-muted-foreground">{hint}</p>
    </div>
  );
}

const CATEGORY_SORT = {
  name: (c: ExpenseCategory) => c.name,
  status: (c: ExpenseCategory) => (c.isActive ? 1 : 0),
};

function CategoriesEditor() {
  const queryClient = useQueryClient();
  const [name, setName] = useState('');
  const { data = [], isLoading, error } = useQuery({ queryKey: ['petty-cash-categories'], queryFn: pettyCashApi.categories });
  const refresh = () => queryClient.invalidateQueries({ queryKey: ['petty-cash-categories'] });
  const create = useMutation({
    mutationFn: () => pettyCashApi.createCategory(name.trim()),
    onSuccess: async () => {
      setName('');
      await refresh();
    },
  });
  const toggle = useMutation({
    mutationFn: (c: ExpenseCategory) => pettyCashApi.updateCategory(c.id, { isActive: !c.isActive }),
    onSuccess: refresh,
  });
  const { sorted, sort, toggle: toggleSort } = useTableSort(data, CATEGORY_SORT);
  const pagination = usePagination(sorted);

  return (
    <div className="space-y-3 border-t border-border pt-4">
      <p className="text-sm font-medium text-foreground">Categorías de gasto</p>
      {isLoading ? (
        <div className="h-20 animate-pulse rounded-lg bg-muted/30" />
      ) : error ? (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudieron cargar las categorías')}
        </p>
      ) : (
        <div className="overflow-hidden rounded-lg border border-border">
          <table className="w-full text-sm">
            <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
              <tr>
                <SortableHeader label="Categoría" sortKey="name" sort={sort} onSort={toggleSort} />
                <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggleSort} />
                <th className="px-4 py-3 text-right">Acción</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-border">
              {pagination.items.map((c) => (
                <tr key={c.id}>
                  <td className="px-4 py-2 text-foreground">{c.name}</td>
                  <td className="px-4 py-2 text-muted-foreground">{c.isActive ? 'Activa' : 'Dada de baja'}</td>
                  <td className="px-4 py-2 text-right">
                    <Button size="sm" variant="ghost" disabled={toggle.isPending} onClick={() => toggle.mutate(c)}>
                      {c.isActive ? 'Dar de baja' : 'Reactivar'}
                    </Button>
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          <TablePagination {...pagination.controls} label="categorías" className="border-t border-border px-4 py-3" />
        </div>
      )}
      <form
        className="flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (name.trim().length >= 2) create.mutate();
        }}
      >
        <Input aria-label="Nueva categoría" placeholder="Nueva categoría" value={name} maxLength={60} onChange={(e) => setName(e.target.value)} className="max-w-xs" />
        <Button type="submit" variant="outline" disabled={create.isPending || name.trim().length < 2}>
          Agregar
        </Button>
      </form>
      {(create.error || toggle.error) && (
        <p role="alert" className="text-sm text-destructive">
          {apiErrorMessage(create.error ?? toggle.error, 'No se pudo guardar la categoría')}
        </p>
      )}
    </div>
  );
}
