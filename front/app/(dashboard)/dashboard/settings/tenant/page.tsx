'use client';

import { useState } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { ArrowRight } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { CompanyLogo } from '@/components/settings/company/company-logo';
import {
  focusFirstInvalid,
  SaveStatus,
  Section,
  SelectField,
  TextField,
} from '@/components/settings/company/form-fields';
import { apiErrorMessage } from '@/lib/api/api-error';
import { tenantsApi, type TenantResponse } from '@/lib/api/tenants';
import { useAuth } from '@/lib/auth-context';
import {
  companyFromTenant,
  companyPayload,
  companyProblems,
  problemCount,
  samePayload,
  savedRucWarning,
  type CompanyForm,
} from '@/lib/company-profile';
import { useActiveModules } from '@/lib/use-active-modules';

const EMPLOYEE_RANGES = [
  { value: 'RANGE_1_5', label: '1 a 5 empleados' },
  { value: 'RANGE_6_20', label: '6 a 20 empleados' },
  { value: 'RANGE_21_50', label: '21 a 50 empleados' },
  { value: 'RANGE_51_200', label: '51 a 200 empleados' },
  { value: 'RANGE_201', label: 'Más de 200 empleados' },
] as const;

const CURRENCIES = [
  { value: 'PYG', label: 'PYG – Guaraní' },
  { value: 'USD', label: 'USD – Dólar' },
  { value: 'BRL', label: 'BRL – Real' },
  { value: 'ARS', label: 'ARS – Peso argentino' },
  { value: 'EUR', label: 'EUR – Euro' },
];

const FISCAL_DATA_HREF = '/dashboard/settings?tab=billing';

export default function CompanyPage() {
  const queryClient = useQueryClient();
  const { jwtPayload } = useAuth();
  const canEdit = jwtPayload?.permissions.includes('tenants:update') ?? false;
  const { hasModule } = useActiveModules();

  const { data: tenant, isLoading, error, refetch } = useQuery({
    queryKey: ['tenant'],
    queryFn: tenantsApi.getMe,
  });

  if (isLoading) {
    return <p className="p-6 text-sm text-muted-foreground">Cargando los datos de la empresa...</p>;
  }
  if (error || !tenant) {
    return (
      <div role="alert" className="mx-auto max-w-4xl space-y-3 rounded-xl border border-destructive/30 bg-destructive/10 p-4">
        <p className="text-sm text-destructive">{apiErrorMessage(error, 'No se pudieron cargar los datos de la empresa')}</p>
        <Button variant="outline" size="sm" onClick={() => void refetch()}>
          Reintentar
        </Button>
      </div>
    );
  }
  return (
    <CompanyEditor
      tenant={tenant}
      canEdit={canEdit}
      showFiscalLink={hasModule('billing')}
      onSaved={() => queryClient.invalidateQueries({ queryKey: ['tenant'] })}
    />
  );
}

interface Saved {
  tenant: TenantResponse;
  form: CompanyForm;
}

function CompanyEditor({
  tenant,
  canEdit,
  showFiscalLink,
  onSaved,
}: {
  tenant: TenantResponse;
  canEdit: boolean;
  showFiscalLink: boolean;
  onSaved: () => Promise<void>;
}) {
  const [saved, setSaved] = useState<Saved>(() => ({ tenant, form: companyFromTenant(tenant) }));
  const [form, setForm] = useState(saved.form);
  const [attempted, setAttempted] = useState(false);
  const [justSaved, setJustSaved] = useState(false);
  const [serverError, setServerError] = useState('');

  // Al volver a leer la empresa (después de guardar o al subir el logo) se
  // toman los valores del servidor.
  if (tenant !== saved.tenant) {
    const next = { tenant, form: companyFromTenant(tenant) };
    setSaved(next);
    setForm(next.form);
  }

  const payload = companyPayload(form);
  const dirty = !samePayload(payload, companyPayload(saved.form));
  const savedRuc = saved.form.ruc;
  const problems = companyProblems(form, savedRuc);
  const pendingProblems = problemCount(problems);
  const rucWarning = savedRucWarning(form, savedRuc);
  const show = (message: string | undefined) => (attempted ? message : undefined);

  const mutation = useMutation({
    mutationFn: () => tenantsApi.updateMe(payload),
    onSuccess: async () => {
      setAttempted(false);
      setServerError('');
      await onSaved();
      setJustSaved(true);
      setTimeout(() => setJustSaved(false), 3000);
    },
    onError: (err: Error) => setServerError(apiErrorMessage(err, 'No se pudieron guardar los cambios')),
  });

  const change = (field: keyof CompanyForm) => (value: string) => {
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
    setAttempted(false);
    setServerError('');
  };

  return (
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-foreground">Mi empresa</h1>
          <Badge variant="outline">Plan {tenant.plan}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">Datos legales y de contacto de tu empresa.</p>
        {!canEdit && (
          <p className="text-sm text-muted-foreground">
            Solo podés ver estos datos: para cambiarlos hace falta el permiso de editar la empresa.
          </p>
        )}
      </header>

      <form noValidate onSubmit={submit} className="space-y-6">
        <Section title="Identidad">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              id="razonSocial"
              label="Razón social"
              required
              value={form.razonSocial}
              onChange={change('razonSocial')}
              disabled={!canEdit}
              placeholder="Mi Empresa S.A."
              hint="Tal como figura en tu RUC."
              error={show(problems.razonSocial)}
            />
            <TextField
              id="nombreComercial"
              label="Nombre comercial"
              value={form.nombreComercial}
              onChange={change('nombreComercial')}
              disabled={!canEdit}
              placeholder="Electro Sur"
              hint="Se muestra en el menú, los correos y los comprobantes. Si lo dejás vacío se usa la razón social."
              error={show(problems.nombreComercial)}
            />
            <TextField
              id="ruc"
              label="RUC"
              value={form.ruc}
              onChange={change('ruc')}
              disabled={!canEdit}
              placeholder="80012345-6"
              hint="Con el dígito verificador separado por un guion."
              error={problems.ruc}
              warning={rucWarning ? `${rucWarning}. Corregilo antes de emitir documentos.` : undefined}
            />
          </div>
          <CompanyLogo tenant={tenant} canEdit={canEdit} />
        </Section>

        <Section title="Contacto y dirección">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              id="email"
              label="Correo"
              type="email"
              value={form.email}
              onChange={change('email')}
              disabled={!canEdit}
              placeholder="contacto@empresa.com.py"
              error={show(problems.email)}
            />
            <TextField
              id="phone"
              label="Teléfono"
              type="tel"
              value={form.phone}
              onChange={change('phone')}
              disabled={!canEdit}
              placeholder="021 000 000"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-[minmax(0,1fr)_10rem]">
            <TextField
              id="address"
              label="Calle"
              value={form.address}
              onChange={change('address')}
              disabled={!canEdit}
              placeholder="Av. Mcal. López"
            />
            <TextField
              id="numeroCasa"
              label="Número"
              value={form.numeroCasa}
              onChange={change('numeroCasa')}
              disabled={!canEdit}
              placeholder="1234"
            />
          </div>
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2 lg:grid-cols-4">
            <TextField id="city" label="Ciudad" value={form.city} onChange={change('city')} disabled={!canEdit} placeholder="Asunción" />
            <TextField
              id="department"
              label="Departamento"
              value={form.department}
              onChange={change('department')}
              disabled={!canEdit}
              placeholder="Central"
            />
            <TextField
              id="postalCode"
              label="Código postal"
              value={form.postalCode}
              onChange={change('postalCode')}
              disabled={!canEdit}
              placeholder="1001"
            />
            <TextField id="country" label="País" value={form.country} onChange={change('country')} disabled={!canEdit} />
          </div>
        </Section>

        <Section title="Configuración general">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <SelectField
              id="employeeCount"
              label="Tamaño de la empresa"
              value={form.employeeCount}
              options={EMPLOYEE_RANGES}
              onChange={change('employeeCount')}
              disabled={!canEdit}
            />
            <SelectField
              id="currency"
              label="Moneda base"
              value={form.currency}
              options={CURRENCIES}
              onChange={change('currency')}
              disabled={!canEdit}
            />
          </div>
        </Section>

        {showFiscalLink && (
          <Link
            href={FISCAL_DATA_HREF}
            className="flex items-center justify-between gap-3 rounded-xl border border-border bg-card px-4 py-3 text-sm transition-colors hover:bg-muted/40 focus-visible:ring-3 focus-visible:ring-ring/30 focus-visible:outline-none"
          >
            <span>
              <span className="block font-medium text-foreground">Datos fiscales</span>
              <span className="block text-muted-foreground">
                Régimen, ubicación SET y actividades económicas se cargan en Configuración → Facturación.
              </span>
            </span>
            <ArrowRight aria-hidden className="size-4 shrink-0 text-muted-foreground" />
          </Link>
        )}

        {canEdit && (
          <div className="sticky bottom-0 z-10 -mx-4 flex flex-wrap items-center justify-between gap-3 border-t border-border bg-background/95 px-4 py-3 backdrop-blur">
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
                {mutation.isPending ? 'Guardando...' : 'Guardar cambios'}
              </Button>
            </div>
          </div>
        )}
      </form>
    </div>
  );
}
