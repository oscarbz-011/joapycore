'use client';

import { useState, type ReactNode } from 'react';
import Link from 'next/link';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { CompanyLogo } from '@/components/settings/company/company-logo';
import { EconomicActivities } from '@/components/settings/company/economic-activities';
import { apiErrorMessage } from '@/lib/api/api-error';
import { tenantsApi, type TenantResponse } from '@/lib/api/tenants';
import { useAuth } from '@/lib/auth-context';
import {
  activitiesFromTenant,
  companyProblems,
  formFromTenant,
  isDirty,
  onlyDigits,
  problemCount,
  savedRucWarning,
  toPayload,
  type ActivityRow,
  type CompanyForm,
} from '@/lib/company-profile';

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

const TIPOS_CONTRIBUYENTE = [
  { value: '1', label: 'Persona física' },
  { value: '2', label: 'Persona jurídica' },
];

const TIPOS_REGIMEN = [
  { value: '8', label: 'IVA General' },
  { value: '1', label: 'Simplificado' },
];

interface Saved {
  tenant: TenantResponse;
  form: CompanyForm;
  activities: ActivityRow[];
}

function snapshot(tenant: TenantResponse): Saved {
  return { tenant, form: formFromTenant(tenant), activities: activitiesFromTenant(tenant) };
}

export default function CompanyPage() {
  const queryClient = useQueryClient();
  const { jwtPayload } = useAuth();
  const canEdit = jwtPayload?.permissions.includes('tenants:update') ?? false;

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
      onSaved={() => queryClient.invalidateQueries({ queryKey: ['tenant'] })}
    />
  );
}

function CompanyEditor({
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

  // Al volver a leer la empresa (después de guardar o al subir el logo) se
  // toman los valores del servidor.
  if (tenant !== saved.tenant) {
    const next = snapshot(tenant);
    setSaved(next);
    setForm(next.form);
    setActivities(next.activities);
  }

  const dirty = isDirty(form, activities, saved);
  const problems = companyProblems(form, activities, saved.form.ruc);
  const pendingProblems = problemCount(problems);
  const rucWarning = savedRucWarning(form, saved.form.ruc);
  const show = (message: string | undefined) => (attempted ? message : undefined);

  const mutation = useMutation({
    mutationFn: () => tenantsApi.updateMe(toPayload(form, activities)),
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
      const formElement = event.currentTarget;
      requestAnimationFrame(() =>
        formElement.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus(),
      );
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
    <div className="mx-auto max-w-4xl space-y-6">
      <header className="space-y-1">
        <div className="flex flex-wrap items-center gap-2">
          <h1 className="text-xl font-semibold text-foreground">Mi empresa</h1>
          <Badge variant="outline">Plan {tenant.plan}</Badge>
        </div>
        <p className="text-sm text-muted-foreground">
          Datos legales, de contacto y fiscales. Se usan en las facturas y en los demás documentos.
        </p>
        {!canEdit && (
          <p className="text-sm text-muted-foreground">
            Solo podés ver estos datos: para cambiarlos hace falta el permiso de editar la empresa.
          </p>
        )}
      </header>

      <form noValidate onSubmit={submit} className="space-y-6">
        <Section title="Identidad" description="Cómo se llama la empresa ante la SET y cómo aparece en el sistema.">
          <div className="grid grid-cols-1 gap-4 sm:grid-cols-2">
            <TextField
              id="name"
              label="Nombre comercial"
              required
              value={form.name}
              onChange={change('name')}
              disabled={!canEdit}
              placeholder="Mi Empresa"
              error={show(problems.name)}
            />
            <TextField
              id="razonSocial"
              label="Razón social"
              value={form.razonSocial}
              onChange={change('razonSocial')}
              disabled={!canEdit}
              placeholder="Mi Empresa S.A."
            />
            <TextField
              id="nombreFantasia"
              label="Nombre de fantasía"
              value={form.nombreFantasia}
              onChange={change('nombreFantasia')}
              disabled={!canEdit}
              placeholder="Electro Sur"
              hint="Si lo cargás, es el nombre que se muestra en el menú."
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
              warning={rucWarning ? `${rucWarning}. Corregilo antes de emitir documentos electrónicos.` : undefined}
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
              onChange={(value) => change('employeeCount')(value)}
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

        <Section
          title="Datos fiscales (SIFEN)"
          description="Los pide la SET para emitir documentos electrónicos. Copialos tal cual figuran en tu RUC."
        >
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
            {(
              [
                ['departamento', 'Departamento', '11', 'CAPITAL'],
                ['distrito', 'Distrito', '143', 'ASUNCION'],
                ['ciudad', 'Ciudad', '1', 'ASUNCION (DISTRITO)'],
              ] as const
            ).map(([key, label, codePlaceholder, namePlaceholder]) => (
              <div key={key} className="grid grid-cols-[7rem_minmax(0,1fr)] gap-3">
                <TextField
                  id={`${key}Codigo`}
                  label={`Código de ${label.toLowerCase()}`}
                  inputMode="numeric"
                  maxLength={4}
                  value={form[`${key}Codigo`]}
                  onChange={(value) => change(`${key}Codigo`)(onlyDigits(value, 4))}
                  disabled={!canEdit}
                  placeholder={codePlaceholder}
                />
                <TextField
                  id={`${key}Desc`}
                  label={label}
                  value={form[`${key}Desc`]}
                  onChange={change(`${key}Desc`)}
                  disabled={!canEdit}
                  placeholder={namePlaceholder}
                />
              </div>
            ))}
          </section>

          <EconomicActivities
            rows={activities}
            problems={problems.activities}
            showProblems={attempted}
            canEdit={canEdit}
            onChange={(rows) => {
              setJustSaved(false);
              setActivities(rows);
            }}
          />

          <p className="text-sm text-muted-foreground">
            El timbrado y su vigencia se cargan por sucursal y punto de expedición en{' '}
            <Link href="/dashboard/settings/billing-series" className="font-medium text-foreground underline underline-offset-2">
              Series de facturación
            </Link>
            .
          </p>
        </Section>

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

function Section({ title, description, children }: { title: string; description?: string; children: ReactNode }) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-5">{children}</CardContent>
    </Card>
  );
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  error?: string;
  warning?: string;
  type?: 'text' | 'email' | 'tel';
  inputMode?: 'numeric';
  maxLength?: number;
}

function TextField({ id, label, value, onChange, required, hint, error, warning, ...input }: TextFieldProps) {
  const message = error ?? warning ?? hint;
  const messageId = message ? `${id}-message` : undefined;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
        {required && (
          <span aria-hidden className="text-destructive">
            {' '}
            *
          </span>
        )}
      </label>
      <Input
        id={id}
        name={id}
        value={value}
        required={required}
        aria-invalid={!!error}
        aria-describedby={messageId}
        onChange={(event) => onChange(event.target.value)}
        {...input}
      />
      {message && (
        <p
          id={messageId}
          className={
            error
              ? 'text-xs text-destructive'
              : warning
                ? 'text-xs text-amber-700 dark:text-amber-300'
                : 'text-xs text-muted-foreground'
          }
        >
          {message}
        </p>
      )}
    </div>
  );
}

function SelectField({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const current = options.find((option) => option.value === value);
  return (
    <div className="min-w-0 space-y-1.5">
      <label id={`${id}-label`} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      <Select value={value || 'none'} onValueChange={(next) => next && onChange(next === 'none' ? '' : next)} disabled={disabled}>
        <SelectTrigger id={id} aria-labelledby={`${id}-label`} className="w-full">
          <span className={current ? 'flex-1 truncate text-left text-sm' : 'flex-1 truncate text-left text-sm text-muted-foreground'}>
            {current?.label ?? 'Elegí una opción'}
          </span>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

function SaveStatus({
  pending,
  serverError,
  problems,
  dirty,
  justSaved,
}: {
  pending: boolean;
  serverError: string;
  problems: number;
  dirty: boolean;
  justSaved: boolean;
}) {
  if (pending) return <p className="text-sm text-muted-foreground">Guardando...</p>;
  if (serverError) {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
        <AlertTriangle aria-hidden className="size-4" />
        {serverError}
      </p>
    );
  }
  if (problems > 0) {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
        <AlertTriangle aria-hidden className="size-4" />
        {problems === 1 ? 'Corregí el dato marcado para guardar' : `Corregí los ${problems} datos marcados para guardar`}
      </p>
    );
  }
  if (justSaved) {
    return (
      <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 aria-hidden className="size-4" />
        Cambios guardados
      </p>
    );
  }
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {dirty ? 'Tenés cambios sin guardar' : 'Todo guardado'}
    </p>
  );
}
