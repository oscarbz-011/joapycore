'use client';

import { useState } from 'react';
import { useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { CheckCircle2 } from 'lucide-react';
import { SortableHeader } from '@/components/sortable-header';
import { TablePagination } from '@/components/table-pagination';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { ACCESS_STATUS_LABEL, KIND_LABEL, employeeName, fullName } from '@/lib/access-requests';
import {
  ACCESS_REQUESTS_PATH,
  accessRequestsApi,
  type AccessRequest,
  type AccessRequestStatus,
} from '@/lib/api/access-requests';
import { apiErrorMessage } from '@/lib/api/api-error';
import { usePagination } from '@/lib/use-pagination';
import { useTableSort } from '@/lib/use-table-sort';

const SORT = {
  employee: (r: AccessRequest) => employeeName(r),
  kind: (r: AccessRequest) => KIND_LABEL[r.kind],
  position: (r: AccessRequest) => r.employee?.position ?? '',
  area: (r: AccessRequest) => r.employee?.area ?? '',
  branch: (r: AccessRequest) => r.employee?.branch ?? '',
  requestedBy: (r: AccessRequest) => fullName(r.requestedBy),
  createdAt: (r: AccessRequest) => new Date(r.createdAt),
  status: (r: AccessRequest) => ACCESS_STATUS_LABEL[r.status],
};

const formatDate = (iso: string) =>
  new Date(iso).toLocaleDateString('es-PY', {
    day: '2-digit',
    month: '2-digit',
    year: '2-digit',
    timeZone: 'America/Asuncion',
  });

const STATUS_VARIANT = {
  PENDING: 'default',
  APPROVED: 'outline',
  REJECTED: 'destructive',
  CANCELLED: 'secondary',
} as const;

type Filter = AccessRequestStatus | 'all';

export default function AccessRequestsPage() {
  const router = useRouter();
  const [filter, setFilter] = useState<Filter>('PENDING');

  const { data: requests = [], isLoading, error } = useQuery({
    queryKey: ['access-requests'],
    queryFn: accessRequestsApi.list,
  });
  const { sorted, sort, toggle } = useTableSort(requests, SORT);
  const shown = filter === 'all' ? sorted : sorted.filter((r) => r.status === filter);
  const pagination = usePagination(shown);

  return (
    <div>
      <div className="mb-6 flex flex-wrap items-end justify-between gap-4">
        <div>
          <h1 className="text-2xl font-semibold text-foreground">Solicitudes de acceso</h1>
          <p className="mt-1 text-sm text-muted-foreground">
            Empleados que RRHH cargó y necesitan entrar al sistema, los que cambiaron de puesto, área o sucursal, y los
            avisos de baja. Vos elegís qué pueden hacer.
          </p>
        </div>
        <Select value={filter} onValueChange={(v) => v && setFilter(v as Filter)}>
          <SelectTrigger className="w-44" aria-label="Filtrar por estado">
            <span className="flex-1 text-left text-sm">
              {filter === 'all' ? 'Todas' : ACCESS_STATUS_LABEL[filter]}
            </span>
          </SelectTrigger>
          <SelectContent>
            <SelectItem value="all">Todas</SelectItem>
            {(Object.keys(ACCESS_STATUS_LABEL) as AccessRequestStatus[]).map((status) => (
              <SelectItem key={status} value={status}>
                {ACCESS_STATUS_LABEL[status]}
              </SelectItem>
            ))}
          </SelectContent>
        </Select>
      </div>

      <div className="overflow-hidden rounded-xl border border-border bg-card">
        {isLoading ? (
          <p className="py-16 text-center text-sm text-muted-foreground">Cargando solicitudes…</p>
        ) : error ? (
          <p role="alert" className="py-16 text-center text-sm text-destructive">
            {apiErrorMessage(error, 'No se pudieron cargar las solicitudes')}
          </p>
        ) : shown.length === 0 ? (
          <div className="flex flex-col items-center gap-2 py-16 text-center">
            <CheckCircle2 className="text-accent-on" size={28} aria-hidden />
            <p className="text-sm font-medium text-foreground">
              {filter === 'PENDING' ? 'No hay solicitudes pendientes' : 'No hay solicitudes con ese estado'}
            </p>
          </div>
        ) : (
          <>
            <div className="overflow-x-auto">
              <table className="w-full text-sm">
                <thead className="border-b border-border bg-muted/30 text-xs font-bold uppercase tracking-wider text-muted-foreground">
                  <tr>
                    <SortableHeader label="Empleado" sortKey="employee" sort={sort} onSort={toggle} />
                    <SortableHeader label="Tipo" sortKey="kind" sort={sort} onSort={toggle} />
                    <SortableHeader label="Puesto" sortKey="position" sort={sort} onSort={toggle} />
                    <SortableHeader label="Área" sortKey="area" sort={sort} onSort={toggle} />
                    <SortableHeader label="Sucursal" sortKey="branch" sort={sort} onSort={toggle} />
                    <SortableHeader label="Pidió" sortKey="requestedBy" sort={sort} onSort={toggle} />
                    <SortableHeader label="Fecha" sortKey="createdAt" sort={sort} onSort={toggle} />
                    <SortableHeader label="Estado" sortKey="status" sort={sort} onSort={toggle} />
                    <th className="px-4 py-3" aria-label="Acciones" />
                  </tr>
                </thead>
                <tbody className="divide-y divide-border">
                  {pagination.items.map((request) => (
                    <tr key={request.id}>
                      <td className="px-4 py-3 font-medium text-foreground">{employeeName(request)}</td>
                      <td className="px-4 py-3 text-muted-foreground">{KIND_LABEL[request.kind]}</td>
                      <td className="px-4 py-3 text-muted-foreground">{request.employee?.position ?? '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{request.employee?.area ?? '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{request.employee?.branch ?? '—'}</td>
                      <td className="px-4 py-3 text-muted-foreground">{fullName(request.requestedBy)}</td>
                      <td className="px-4 py-3 whitespace-nowrap text-muted-foreground">
                        {formatDate(request.createdAt)}
                      </td>
                      <td className="px-4 py-3">
                        <Badge variant={STATUS_VARIANT[request.status]}>{ACCESS_STATUS_LABEL[request.status]}</Badge>
                      </td>
                      <td className="px-4 py-3 text-right">
                        <Button
                          size="sm"
                          variant={request.status === 'PENDING' ? 'default' : 'outline'}
                          onClick={() => router.push(`${ACCESS_REQUESTS_PATH}/${request.id}`)}
                        >
                          {request.status !== 'PENDING' ? 'Ver' : request.kind === 'TERMINATION' ? 'Ver aviso' : 'Resolver'}
                        </Button>
                      </td>
                    </tr>
                  ))}
                </tbody>
              </table>
            </div>
            <TablePagination {...pagination.controls} label="solicitudes" className="border-t border-border px-4 py-3" />
          </>
        )}
      </div>
    </div>
  );
}
