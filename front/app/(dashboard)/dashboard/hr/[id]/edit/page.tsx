'use client';

import Link from 'next/link';
import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { hrApi } from '../../../../../../lib/api/hr';
import { Button } from '@/components/ui/button';
import { formatDatePY } from '@/lib/date';
import { canRehire } from '@/lib/employment';
import { usePermission } from '@/lib/permissions';
import { AccessSection } from '../../_access-section';
import { EmployeeForm } from '../../_form';
import { EmploymentHistory } from '../../_periods';

export default function EditEmployeePage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const back = () => router.push('/dashboard/hr');
  const canCreate = usePermission('hr:employees:create');

  const { data: employee, isLoading } = useQuery({
    queryKey: ['hr-employee', id],
    queryFn: () => hrApi.getEmployee(id),
  });

  if (isLoading) {
    return <div className="py-16 text-center text-sm text-muted-foreground/60">Cargando...</div>;
  }

  if (!employee) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm text-muted-foreground/60">Empleado no encontrado.</p>
        <button type="button" onClick={back} className="mt-3 text-sm font-medium text-foreground underline underline-offset-2">
          Volver a empleados
        </button>
      </div>
    );
  }

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back}>
          <ArrowLeft size={18} />
        </Button>
        <div>
          <h1 className="text-2xl font-semibold text-foreground">
            {employee.firstName} {employee.lastName}
          </h1>
          {employee.employeeCode && (
            <p className="mt-0.5 text-sm text-muted-foreground font-mono">{employee.employeeCode}</p>
          )}
        </div>
      </div>

      <div className="space-y-4">
        {canRehire(employee) && (
          <div
            role="status"
            className="flex flex-wrap items-center justify-between gap-3 rounded-xl border border-border bg-muted/30 px-4 py-3"
          >
            <p className="text-sm text-foreground">
              Dado de baja{employee.terminationDate ? ` el ${formatDatePY(employee.terminationDate)}` : ''}.
            </p>
            {canCreate && (
              <Link
                href={`/dashboard/hr/${employee.id}/rehire`}
                className="inline-flex h-9 items-center rounded-3xl bg-primary px-4 text-sm font-medium text-primary-foreground hover:bg-primary/90"
              >
                Reingresar
              </Link>
            )}
          </div>
        )}
        <AccessSection employee={employee} />
        <EmployeeForm key={employee.id} initial={employee} onDone={back} />
        <EmploymentHistory periods={employee.periods ?? []} />
      </div>
    </div>
  );
}
