'use client';

import { useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { NumericInput } from '@/components/numeric-input';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { DatePicker } from '@/components/ui/date-picker';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { apiErrorMessage } from '@/lib/api/api-error';
import { branchesApi } from '@/lib/api/branches';
import { hrApi, type Employee, type RehirePayload } from '@/lib/api/hr';
import { formatDatePY } from '@/lib/date';
import { CONTRACT_LABELS, canRehire, rehireDateProblem, rehireDefaults } from '@/lib/employment';
import { usePermission } from '@/lib/permissions';
import { AccessFields } from '../../_access-section';

const NUM_CLS =
  'h-9 w-full min-w-0 rounded-3xl border border-transparent bg-input/50 px-3 text-sm outline-none transition-[color,box-shadow,background-color] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';
const SECTION_LABEL = 'text-xs font-semibold uppercase tracking-wider text-muted-foreground/60';

function RehireForm({ employee, onDone }: Readonly<{ employee: Employee; onDone: () => void }>) {
  const queryClient = useQueryClient();
  const [form, setForm] = useState<RehirePayload>(() => rehireDefaults(employee));
  const [error, setError] = useState('');

  const { data: areas = [] } = useQuery({ queryKey: ['hr-areas'], queryFn: hrApi.listAreas });
  const { data: positions = [] } = useQuery({ queryKey: ['hr-positions'], queryFn: hrApi.listPositions });
  const { data: branches = [] } = useQuery({ queryKey: ['branches'], queryFn: branchesApi.listBranches });

  function set<K extends keyof RehirePayload>(key: K, value: RehirePayload[K]) {
    setForm((f) => ({ ...f, [key]: value }));
  }

  const rehire = useMutation({
    mutationFn: () =>
      hrApi.rehireEmployee(employee.id, {
        ...form,
        bankName: form.bankName?.trim() || undefined,
        bankAccount: form.bankAccount?.trim() || undefined,
        accessNote: form.requestAccess ? form.accessNote?.trim() || undefined : undefined,
      }),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['hr-employees'] });
      void queryClient.invalidateQueries({ queryKey: ['hr-employee', employee.id] });
      void queryClient.invalidateQueries({ queryKey: ['access-requests'] });
      onDone();
    },
    onError: (err: Error) => setError(apiErrorMessage(err, 'No se pudo reingresar')),
  });

  return (
    <form
      onSubmit={(e) => {
        e.preventDefault();
        const problem = rehireDateProblem(form.hireDate, employee.terminationDate);
        setError(problem ?? '');
        if (!problem) rehire.mutate();
      }}
      className="rounded-xl border border-border bg-card overflow-hidden"
    >
      <section className="p-6 space-y-4">
        <p className={SECTION_LABEL}>Nuevo ingreso</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>
              Fecha de reingreso <span className="text-destructive">*</span>
            </Label>
            <DatePicker value={form.hireDate} onChange={(v) => set('hireDate', v)} />
          </div>
          <div className="space-y-1.5">
            <Label>Tipo de contrato</Label>
            <Select
              value={form.contractType ?? 'PERMANENT'}
              onValueChange={(v) => v && set('contractType', v as RehirePayload['contractType'])}
            >
              <SelectTrigger className="w-full">
                <span className="flex-1 text-left text-sm truncate">
                  {CONTRACT_LABELS[form.contractType ?? 'PERMANENT']}
                </span>
              </SelectTrigger>
              <SelectContent>
                {Object.entries(CONTRACT_LABELS).map(([k, label]) => (
                  <SelectItem key={k} value={k}>
                    {label}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Área</Label>
            <Select value={form.areaId ?? 'none'} onValueChange={(v) => set('areaId', v && v !== 'none' ? v : undefined)}>
              <SelectTrigger className="w-full">
                <span className="flex-1 text-left text-sm truncate">
                  {areas.find((a) => a.id === form.areaId)?.name ?? '— Sin área —'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Sin área —</SelectItem>
                {areas
                  .filter((a) => a.isActive || a.id === form.areaId)
                  .map((a) => (
                    <SelectItem key={a.id} value={a.id}>
                      {a.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Cargo</Label>
            <Select
              value={form.positionId ?? 'none'}
              onValueChange={(v) => set('positionId', v && v !== 'none' ? v : undefined)}
            >
              <SelectTrigger className="w-full">
                <span className="flex-1 text-left text-sm truncate">
                  {positions.find((p) => p.id === form.positionId)?.name ?? '— Sin cargo —'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Sin cargo —</SelectItem>
                {positions
                  .filter((p) => p.isActive || p.id === form.positionId)
                  .map((p) => (
                    <SelectItem key={p.id} value={p.id}>
                      {p.name}
                    </SelectItem>
                  ))}
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Sucursal</Label>
            <Select
              value={form.branchId ?? 'none'}
              onValueChange={(v) => set('branchId', v && v !== 'none' ? v : undefined)}
            >
              <SelectTrigger className="w-full">
                <span className="flex-1 text-left text-sm truncate">
                  {branches.find((b) => b.id === form.branchId)?.name ?? '— Sin sucursal —'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="none">— Sin sucursal —</SelectItem>
                {branches.map((b) => (
                  <SelectItem key={b.id} value={b.id}>
                    {b.name}
                  </SelectItem>
                ))}
              </SelectContent>
            </Select>
          </div>
        </div>
      </section>

      <section className="p-6 space-y-4 border-t border-border">
        <p className={SECTION_LABEL}>Nómina</p>
        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <div className="space-y-1.5">
            <Label>
              Salario base (PYG) <span className="text-destructive">*</span>
            </Label>
            <NumericInput
              value={form.baseSalary}
              onChange={(v) => set('baseSalary', Math.round(v))}
              className={NUM_CLS}
              required
            />
          </div>
          <div className="space-y-1.5">
            <Label>Forma de pago</Label>
            <Select
              value={form.paymentMethod ?? 'BANK_TRANSFER'}
              onValueChange={(v) => v && set('paymentMethod', v as RehirePayload['paymentMethod'])}
            >
              <SelectTrigger className="w-full">
                <span className="flex-1 text-left text-sm truncate">
                  {form.paymentMethod === 'CASH' ? 'Efectivo' : 'Transferencia bancaria'}
                </span>
              </SelectTrigger>
              <SelectContent>
                <SelectItem value="BANK_TRANSFER">Transferencia bancaria</SelectItem>
                <SelectItem value="CASH">Efectivo</SelectItem>
              </SelectContent>
            </Select>
          </div>
          <div className="space-y-1.5">
            <Label>Banco</Label>
            <Input value={form.bankName ?? ''} onChange={(e) => set('bankName', e.target.value)} />
          </div>
          <div className="space-y-1.5">
            <Label>Número de cuenta</Label>
            <Input value={form.bankAccount ?? ''} onChange={(e) => set('bankAccount', e.target.value)} />
          </div>
        </div>
      </section>

      <section className="p-6 space-y-3 border-t border-border">
        <p className={SECTION_LABEL}>Acceso al sistema</p>
        <label className="flex cursor-pointer items-center gap-2.5">
          <Checkbox checked={form.requestAccess ?? false} onCheckedChange={(checked) => set('requestAccess', checked)} />
          <span className="text-sm font-medium text-foreground">Pedir acceso al sistema</span>
        </label>
        {form.requestAccess && (
          <>
            {employee.user && (
              <p className="text-sm text-muted-foreground">
                Tuvo la cuenta {employee.user.email}: el administrador decide si la reactiva o le da otra.
              </p>
            )}
            <AccessFields note={form.accessNote ?? ''} onNote={(v) => set('accessNote', v)} />
          </>
        )}
      </section>

      <div className="flex items-center justify-between gap-3 border-t border-border px-6 py-4 bg-muted/10">
        <div className="flex-1 min-w-0">
          {error && (
            <p role="alert" className="text-sm text-destructive">
              {error}
            </p>
          )}
        </div>
        <Button type="submit" disabled={rehire.isPending} className="shrink-0">
          {rehire.isPending ? 'Guardando...' : 'Reingresar'}
        </Button>
      </div>
    </form>
  );
}

export default function RehireEmployeePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const canCreate = usePermission('hr:employees:create');
  const toFile = () => router.push(`/dashboard/hr/${id}/edit`);

  const { data: employee, isLoading, error } = useQuery({
    queryKey: ['hr-employee', id],
    queryFn: () => hrApi.getEmployee(id),
  });

  if (isLoading) {
    return <div className="py-16 text-center text-sm text-muted-foreground/60">Cargando...</div>;
  }
  if (error || !employee) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm text-muted-foreground/60">
          {error ? apiErrorMessage(error, 'No se pudo cargar el legajo') : 'Empleado no encontrado.'}
        </p>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={toFile} aria-label="Volver al legajo">
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            Reingreso de {employee.firstName} {employee.lastName}
          </h1>
          <p className="mt-0.5 text-sm text-muted-foreground">
            Mismo legajo{employee.employeeCode ? ` (${employee.employeeCode})` : ''}: los datos personales no cambian
            y el período anterior queda en el historial.
          </p>
        </div>
      </div>

      {!canCreate ? (
        <p className="text-sm text-muted-foreground">No tenés permiso para reingresar empleados.</p>
      ) : !canRehire(employee) ? (
        <p className="text-sm text-muted-foreground">
          {employee.terminationDate
            ? `La baja es el ${formatDatePY(employee.terminationDate)}: hasta entonces sigue activo.`
            : 'El empleado está activo: solo se reingresa a quien fue dado de baja.'}
        </p>
      ) : (
        <RehireForm employee={employee} onDone={toFile} />
      )}
    </div>
  );
}
