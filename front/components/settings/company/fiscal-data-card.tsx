'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { apiErrorMessage } from '@/lib/api/api-error';
import { tenantsApi, type TenantResponse } from '@/lib/api/tenants';
import {
  activitiesFromTenant,
  activityProblems,
  fiscalFromTenant,
  fiscalPayload,
  onlyDigits,
  problemCount,
  samePayload,
  type ActivityRow,
  type FiscalForm,
} from '@/lib/company-profile';
import { EconomicActivities } from './economic-activities';
import { focusFirstInvalid, SaveStatus, Section, SelectField } from './form-fields';

const TIPOS_CONTRIBUYENTE = [
  { value: '1', label: 'Persona física' },
  { value: '2', label: 'Persona jurídica' },
];

const TIPOS_REGIMEN = [
  { value: '8', label: 'IVA General' },
  { value: '1', label: 'Simplificado' },
];

const SET_LOCATION = [
  ['departamento', 'Departamento', '11', 'CAPITAL'],
  ['distrito', 'Distrito', '143', 'ASUNCION'],
  ['ciudad', 'Ciudad', '1', 'ASUNCION (DISTRITO)'],
] as const;

/** Régimen, ubicación SET y actividades: los pide la DNIT en cada documento. */
export function FiscalDataCard({ canEdit }: { canEdit: boolean }) {
  const queryClient = useQueryClient();
  const { data: tenant, isLoading, error, refetch } = useQuery({
    queryKey: ['tenant'],
    queryFn: tenantsApi.getMe,
  });

  if (isLoading) {
    return <p className="py-8 text-center text-sm text-muted-foreground">Cargando los datos fiscales...</p>;
  }
  if (error || !tenant) {
    return (
      <div role="alert" className="space-y-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4">
        <p className="text-sm text-destructive">
          {apiErrorMessage(error, 'No se pudieron cargar los datos fiscales')}
        </p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }
  return (
    <FiscalEditor
      tenant={tenant}
      canEdit={canEdit}
      onSaved={() => queryClient.invalidateQueries({ queryKey: ['tenant'] })}
    />
  );
}

interface Saved {
  tenant: TenantResponse;
  form: FiscalForm;
  activities: ActivityRow[];
}

const snapshot = (tenant: TenantResponse): Saved => ({
  tenant,
  form: fiscalFromTenant(tenant),
  activities: activitiesFromTenant(tenant),
});

function FiscalEditor({
  tenant,
  canEdit,
  onSaved,
}: {
  tenant: TenantResponse;
  canEdit: boolean;
  onSaved: () => Promise<void>;
}) {
  const [saved, setSaved] = useState<Saved>(() => snapshot(tenant));
  const [form, setForm] = useState(saved.form);
  const [activities, setActivities] = useState(saved.activities);
  const [attempted, setAttempted] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [serverError, setServerError] = useState('');

  if (tenant !== saved.tenant) {
    const next = snapshot(tenant);
    setSaved(next);
    setForm(next.form);
    setActivities(next.activities);
  }

  const payload = fiscalPayload(form, activities);
  const dirty = !samePayload(payload, fiscalPayload(saved.form, saved.activities));
  const problems = activityProblems(activities);
  const pendingProblems = problemCount(problems);

  const mutation = useMutation({
    mutationFn: () => tenantsApi.updateMe(payload),
    onSuccess: async () => {
      setAttempted(false);
      setServerError('');
      await onSaved();
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 3000);
    },
    onError: (err: Error) => setServerError(apiErrorMessage(err, 'No se pudieron guardar los datos fiscales')),
  });

  const change = (field: keyof FiscalForm) => (value: string) => {
    setJustSaved(false);
    setForm((current) => ({ ...current, [field]: value }));
  };

  const submit = (event: React.FormEvent<HTMLFormElement>) => {
    event.preventDefault();
    setServerError('');
    if (pendingProblems > 0) {
      setAttempted(true);
      focusFirstInvalid(event.currentTarget);
      return;
    }
    mutation.mutate();
  };

  const discard = () => {
    setForm(saved.form);
    setActivities(saved.activities);
    setAttempted(false);
    setServerError('');
  };

  return (
    <form noValidate onSubmit={submit}>
      <Section
        title="Datos fiscales"
        description={
          <>
            Los pide la DNIT en las facturas, notas de crédito y notas de remisión. Copialos tal cual figuran en
            tu RUC. El RUC y la razón social se cargan en{' '}
            <Link href="/dashboard/settings/tenant" className="font-medium text-foreground underline underline-offset-2">
              Mi empresa
            </Link>
            .
          </>
        }
      >
        {!canEdit && (
          <p className="text-sm text-muted-foreground">
            Solo podés ver estos datos: para cambiarlos hace falta el permiso de editar la empresa.
          </p>
        )}

        <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
          <SelectField
            id="tipoContribuyente"
            label="Tipo de contribuyente"
            value={form.tipoContribuyente}
            options={TIPOS_CONTRIBUYENTE}
            onChange={change('tipoContribuyente')}
            disabled={!canEdit}
          />
          <SelectField
            id="tipoRegimen"
            label="Régimen"
            value={form.tipoRegimen}
            options={TIPOS_REGIMEN}
            onChange={change('tipoRegimen')}
            disabled={!canEdit}
          />
        </div>

        <section aria-labelledby="set-address-title" className="space-y-3">
          <div>
            <h3 id="set-address-title" className="text-sm font-medium text-foreground">
              Ubicación según el catálogo de la SET
            </h3>
            <p className="mt-1 text-xs text-muted-foreground">
              Código y nombre tal como figuran en la tabla de referencias geográficas de la SET.
            </p>
          </div>
          {SET_LOCATION.map(([key, label, codePlaceholder, namePlaceholder]) => (
            <div key={key} role="group" aria-labelledby={`${key}-label`} className="space-y-1.5">
              <p id={`${key}-label`} className="text-sm font-medium text-foreground">
                {label}
              </p>
              <div className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                <Input
                  aria-label={`Código de ${label.toLowerCase()}`}
                  inputMode="numeric"
                  maxLength={4}
                  value={form[`${key}Codigo`]}
                  onChange={(event) => change(`${key}Codigo`)(onlyDigits(event.target.value, 4))}
                  disabled={!canEdit}
                  placeholder={codePlaceholder}
                />
                <Input
                  aria-label={`Nombre de ${label.toLowerCase()}`}
                  value={form[`${key}Desc`]}
                  onChange={(event) => change(`${key}Desc`)(event.target.value)}
                  disabled={!canEdit}
                  placeholder={namePlaceholder}
                />
              </div>
            </div>
          ))}
        </section>

        <EconomicActivities
          rows={activities}
          problems={problems}
          showProblems={attempted}
          canEdit={canEdit}
          onChange={(rows) => {
            setJustSaved(false);
            setActivities(rows);
          }}
        />

        {canEdit && (
          <div className="flex flex-wrap items-center justify-between gap-3 border-t border-border pt-4">
            <SaveStatus
              pending={mutation.isPending}
              serverError={serverError}
              problems={attempted ? pendingProblems : 0}
              dirty={dirty}
              justSaved={justSaved}
            />
            <div className="flex gap-2">
              <Button type="button" variant="outline" onClick={discard} disabled={!dirty || mutation.isPending}>
                Descartar
              </Button>
              <Button type="submit" disabled={!dirty || mutation.isPending}>
                {mutation.isPending ? 'Guardando...' : 'Guardar datos fiscales'}
              </Button>
            </div>
          </div>
        )}
      </Section>
    </form>
  );
}
