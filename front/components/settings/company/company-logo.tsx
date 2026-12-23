'use client';

import { useEffect, useRef, useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Building2 } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { filesApi } from '@/lib/api/files';
import { tenantsApi, type TenantResponse } from '@/lib/api/tenants';

// La descarga va con el token, así que no sirve <img src> directo al archivo:
// se baja el blob y se arma una URL local (como en lib/blob-file.ts).
export function CompanyLogo({ tenant, canEdit }: { tenant: TenantResponse; canEdit: boolean }) {
  const queryClient = useQueryClient();
  const inputRef = useRef<HTMLInputElement>(null);
  const [preview, setPreview] = useState<{ fileId: string; url: string | null } | null>(null);
  const logoFileId = tenant.logoFileId;
  const previewUrl = logoFileId && preview?.fileId === logoFileId ? preview.url : null;
  const loadingPreview = !!logoFileId && preview?.fileId !== logoFileId;

  useEffect(() => {
    if (!logoFileId) return;
    let objectUrl: string | null = null;
    let cancelled = false;
    filesApi
      .downloadBlob(logoFileId)
      .then((blob) => {
        if (cancelled) return;
        objectUrl = URL.createObjectURL(blob);
        setPreview({ fileId: logoFileId, url: objectUrl });
      })
      .catch(() => {
        if (!cancelled) setPreview({ fileId: logoFileId, url: null });
      });
    return () => {
      cancelled = true;
      if (objectUrl) URL.revokeObjectURL(objectUrl);
    };
  }, [logoFileId]);

  const refresh = () => void queryClient.invalidateQueries({ queryKey: ['tenant'] });

  const upload = useMutation({
    mutationFn: async (file: File) => {
      const record = await filesApi.upload(file, {
        module: 'tenants',
        entityType: 'tenant',
        entityId: tenant.id,
      });
      return tenantsApi.updateMe({ logoFileId: record.id });
    },
    onSuccess: refresh,
  });

  const remove = useMutation({
    mutationFn: () => tenantsApi.updateMe({ logoFileId: null }),
    onSuccess: refresh,
  });

  return (
    <div className="space-y-2">
      <p className="text-sm font-medium text-foreground">Logo</p>
      <div className="flex items-center gap-4">
        <div className="flex size-16 shrink-0 items-center justify-center overflow-hidden rounded-xl border border-border bg-muted/20">
          {loadingPreview ? (
            <span className="text-xs text-muted-foreground">…</span>
          ) : previewUrl ? (
            // eslint-disable-next-line @next/next/no-img-element
            <img src={previewUrl} alt="Logo de la empresa" className="size-full object-contain" />
          ) : (
            <Building2 aria-hidden className="size-5 text-muted-foreground/50" />
          )}
        </div>
        <div className="space-y-1">
          {canEdit && (
            <div className="flex items-center gap-2">
              <Button
                type="button"
                variant="outline"
                size="sm"
                onClick={() => inputRef.current?.click()}
                disabled={upload.isPending}
              >
                {upload.isPending ? 'Subiendo...' : previewUrl ? 'Cambiar logo' : 'Subir logo'}
              </Button>
              {previewUrl && (
                <Button
                  type="button"
                  variant="ghost"
                  size="sm"
                  className="text-destructive hover:bg-destructive/10 hover:text-destructive"
                  onClick={() => remove.mutate()}
                  disabled={remove.isPending}
                >
                  Quitar
                </Button>
              )}
              <input
                ref={inputRef}
                type="file"
                accept="image/png,image/jpeg,image/svg+xml,image/webp"
                className="hidden"
                aria-label="Archivo del logo"
                onChange={(event) => {
                  const file = event.target.files?.[0];
                  if (file) upload.mutate(file);
                  event.target.value = '';
                }}
              />
            </div>
          )}
          <p className="text-xs text-muted-foreground">PNG, JPG, SVG o WEBP. Se usa en los documentos.</p>
          {(upload.isError || remove.isError) && (
            <p role="alert" className="text-xs text-destructive">
              No se pudo actualizar el logo. Intentá de nuevo.
            </p>
          )}
        </div>
      </div>
    </div>
  );
}
