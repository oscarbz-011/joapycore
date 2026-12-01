'use client';

import { useParams, useRouter } from 'next/navigation';
import { useQuery } from '@tanstack/react-query';
import { ArrowLeft } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { ACCESS_REQUESTS_PATH, accessRequestsApi } from '@/lib/api/access-requests';
import { apiErrorMessage } from '@/lib/api/api-error';
import { AccessRequestDetail } from '../_detail';

export default function AccessRequestPage() {
  const { id } = useParams<{ id: string }>();
  const router = useRouter();
  const back = () => router.push(ACCESS_REQUESTS_PATH);

  const { data: request, isLoading, error } = useQuery({
    queryKey: ['access-requests', id],
    queryFn: () => accessRequestsApi.getById(id),
  });

  return (
    <div>
      <div className="mb-6 flex items-center gap-3">
        <Button variant="ghost" size="icon" className="h-8 w-8" onClick={back} aria-label="Volver a solicitudes">
          <ArrowLeft size={18} />
        </Button>
        <h1 className="text-2xl font-semibold text-foreground">Solicitud de acceso</h1>
      </div>

      {isLoading ? (
        <p className="py-16 text-center text-sm text-muted-foreground">Cargando solicitud…</p>
      ) : !request ? (
        <p role="alert" className="py-16 text-center text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudo cargar la solicitud')}
        </p>
      ) : (
        <AccessRequestDetail key={request.id} request={request} onDone={back} />
      )}
    </div>
  );
}
