import type { TenantResponse, UpdateTenantPayload } from './api/tenants';
import { rucProblem } from './ruc';

export interface CompanyForm {
  name: string;
  razonSocial: string;
  nombreFantasia: string;
  ruc: string;
  email: string;
  phone: string;
  address: string;
  numeroCasa: string;
  postalCode: string;
  city: string;
  department: string;
  country: string;
  employeeCount: NonNullable<TenantResponse['employeeCount']>;
  currency: string;
  tipoContribuyente: string;
  tipoRegimen: string;
  departamentoCodigo: string;
  departamentoDesc: string;
  distritoCodigo: string;
  distritoDesc: string;
  ciudadCodigo: string;
  ciudadDesc: string;
}

export interface ActivityRow {
  key: string;
  codigo: string;
  descripcion: string;
}

export interface ActivityProblem {
  codigo?: string;
  descripcion?: string;
}

export interface CompanyProblems {
  name?: string;
  ruc?: string;
  email?: string;
  activities: ActivityProblem[];
}

const text = (value: string | null | undefined) => value ?? '';
const code = (value: number | null | undefined) => (value == null ? '' : String(value));

export function formFromTenant(tenant: TenantResponse): CompanyForm {
  return {
    name: text(tenant.name),
    razonSocial: text(tenant.razonSocial),
    nombreFantasia: text(tenant.nombreFantasia),
    ruc: text(tenant.ruc),
    email: text(tenant.email),
    phone: text(tenant.phone),
    address: text(tenant.address),
    numeroCasa: text(tenant.numeroCasa),
    postalCode: text(tenant.postalCode),
    city: text(tenant.city),
    department: text(tenant.department),
    country: tenant.country || 'Paraguay',
    employeeCount: tenant.employeeCount ?? 'RANGE_1_5',
    currency: tenant.currency || 'PYG',
    tipoContribuyente: code(tenant.tipoContribuyente),
    tipoRegimen: code(tenant.tipoRegimen),
    departamentoCodigo: code(tenant.departamentoCodigo),
    departamentoDesc: text(tenant.departamentoDesc),
    distritoCodigo: code(tenant.distritoCodigo),
    distritoDesc: text(tenant.distritoDesc),
    ciudadCodigo: code(tenant.ciudadCodigo),
    ciudadDesc: text(tenant.ciudadDesc),
  };
}

let nextKey = 0;
export const newActivityKey = () => `activity-${++nextKey}`;

export function blankActivity(): ActivityRow {
  return { key: newActivityKey(), codigo: '', descripcion: '' };
}

// Las empresas guardadas antes tienen el código como número.
export function activitiesFromTenant(tenant: TenantResponse): ActivityRow[] {
  return (tenant.actividadesEconomicas ?? []).map((activity) => ({
    key: newActivityKey(),
    codigo: activity.codigo == null ? '' : String(activity.codigo),
    descripcion: activity.descripcion ?? '',
  }));
}

/** Deja solo dígitos: los códigos de la SET y de la DNIT son numéricos. */
export const onlyDigits = (value: string, max: number) => value.replace(/\D/g, '').slice(0, max);

const isBlank = (row: ActivityRow) => !row.codigo.trim() && !row.descripcion.trim();

const nullable = (value: string) => value.trim() || null;
const nullableNumber = (value: string) => (value.trim() ? Number(value) : null);

export function toPayload(form: CompanyForm, activities: ActivityRow[]): UpdateTenantPayload {
  return {
    name: form.name.trim(),
    razonSocial: nullable(form.razonSocial),
    nombreFantasia: nullable(form.nombreFantasia),
    ruc: nullable(form.ruc),
    email: nullable(form.email),
    phone: nullable(form.phone),
    address: nullable(form.address),
    numeroCasa: nullable(form.numeroCasa),
    postalCode: nullable(form.postalCode),
    city: nullable(form.city),
    department: nullable(form.department),
    country: form.country.trim() || 'Paraguay',
    employeeCount: form.employeeCount,
    currency: form.currency,
    tipoContribuyente: nullableNumber(form.tipoContribuyente),
    tipoRegimen: nullableNumber(form.tipoRegimen),
    departamentoCodigo: nullableNumber(form.departamentoCodigo),
    departamentoDesc: nullable(form.departamentoDesc),
    distritoCodigo: nullableNumber(form.distritoCodigo),
    distritoDesc: nullable(form.distritoDesc),
    ciudadCodigo: nullableNumber(form.ciudadCodigo),
    ciudadDesc: nullable(form.ciudadDesc),
    actividadesEconomicas: activities
      .filter((row) => !isBlank(row))
      .map((row) => ({ codigo: row.codigo.trim(), descripcion: row.descripcion.trim() })),
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Problemas que impiden guardar. Una fila de actividad vacía se ignora. */
export function companyProblems(
  form: CompanyForm,
  activities: ActivityRow[],
  savedRuc: string | null,
): CompanyProblems {
  const problems: CompanyProblems = { activities: [] };
  if (form.name.trim().length < 2) problems.name = 'Poné el nombre de la empresa';
  const ruc = form.ruc.trim();
  if (ruc && ruc !== (savedRuc ?? '').trim()) problems.ruc = rucProblem(ruc) ?? undefined;
  if (form.email.trim() && !EMAIL.test(form.email.trim())) {
    problems.email = 'El correo no es válido';
  }
  const seen = new Set<string>();
  problems.activities = activities.map((row) => {
    if (isBlank(row)) return {};
    const problem: ActivityProblem = {};
    const codigo = row.codigo.trim();
    if (!codigo) problem.codigo = 'Falta el código';
    else if (seen.has(codigo)) problem.codigo = 'Código repetido';
    seen.add(codigo);
    if (!row.descripcion.trim()) problem.descripcion = 'Falta la descripción';
    return problem;
  });
  return problems;
}

export function problemCount(problems: CompanyProblems): number {
  const fields = [problems.name, problems.ruc, problems.email].filter(Boolean).length;
  return fields + problems.activities.reduce((total, row) => total + Object.keys(row).length, 0);
}

/** Aviso, sin bloquear, si el RUC que ya estaba guardado no es válido. */
export function savedRucWarning(form: CompanyForm, savedRuc: string | null): string | null {
  const ruc = form.ruc.trim();
  if (!ruc || ruc !== (savedRuc ?? '').trim()) return null;
  return rucProblem(ruc);
}

/** La primera actividad es la que se imprime en los documentos. */
export function makePrincipal(rows: ActivityRow[], key: string): ActivityRow[] {
  const row = rows.find((item) => item.key === key);
  return row ? [row, ...rows.filter((item) => item.key !== key)] : rows;
}

export function isDirty(
  form: CompanyForm,
  activities: ActivityRow[],
  saved: { form: CompanyForm; activities: ActivityRow[] },
): boolean {
  return (
    JSON.stringify(toPayload(form, activities)) !==
    JSON.stringify(toPayload(saved.form, saved.activities))
  );
}
