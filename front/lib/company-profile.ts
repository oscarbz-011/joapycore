import type { TenantResponse, UpdateTenantPayload } from './api/tenants';
import { rucProblem } from './ruc';

export interface CompanyForm {
  razonSocial: string;
  nombreComercial: string;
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
}

export interface FiscalForm {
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
  razonSocial?: string;
  nombreComercial?: string;
  ruc?: string;
  email?: string;
}

const text = (value: string | null | undefined) => value ?? '';
const code = (value: number | null | undefined) => (value == null ? '' : String(value));
const nullable = (value: string) => value.trim() || null;
const nullableNumber = (value: string) => (value.trim() ? Number(value) : null);

// ── Mi empresa ──────────────────────────────────────────────────────────────

// El nombre comercial es el que se muestra en el menú, los correos y los
// comprobantes: el de fantasía si se cargó, si no el nombre de la empresa.
export function companyFromTenant(tenant: TenantResponse): CompanyForm {
  return {
    razonSocial: text(tenant.razonSocial),
    nombreComercial: tenant.nombreFantasia?.trim() || text(tenant.name),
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
  };
}

export function companyPayload(form: CompanyForm): UpdateTenantPayload {
  const comercial = form.nombreComercial.trim();
  return {
    razonSocial: form.razonSocial.trim(),
    name: comercial || form.razonSocial.trim(),
    nombreFantasia: comercial || null,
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
  };
}

const EMAIL = /^[^\s@]+@[^\s@]+\.[^\s@]+$/;

/** Problemas que impiden guardar los datos de la empresa. */
export function companyProblems(form: CompanyForm, savedRuc: string | null): CompanyProblems {
  const problems: CompanyProblems = {};
  if (form.razonSocial.trim().length < 2) problems.razonSocial = 'Poné la razón social';
  const comercial = form.nombreComercial.trim();
  if (comercial && comercial.length < 2) problems.nombreComercial = 'El nombre comercial tiene al menos 2 letras';
  const ruc = form.ruc.trim();
  if (ruc && ruc !== (savedRuc ?? '').trim()) problems.ruc = rucProblem(ruc) ?? undefined;
  if (form.email.trim() && !EMAIL.test(form.email.trim())) problems.email = 'El correo no es válido';
  return problems;
}

/** Aviso, sin bloquear, si el RUC que ya estaba guardado no es válido. */
export function savedRucWarning(form: CompanyForm, savedRuc: string | null): string | null {
  const ruc = form.ruc.trim();
  if (!ruc || ruc !== (savedRuc ?? '').trim()) return null;
  return rucProblem(ruc);
}

// ── Datos fiscales ──────────────────────────────────────────────────────────

export function fiscalFromTenant(tenant: TenantResponse): FiscalForm {
  return {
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

export function fiscalPayload(form: FiscalForm, activities: ActivityRow[]): UpdateTenantPayload {
  return {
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

/** Problemas de cada fila de actividad. Una fila vacía se ignora. */
export function activityProblems(activities: ActivityRow[]): ActivityProblem[] {
  const seen = new Set<string>();
  return activities.map((row) => {
    if (isBlank(row)) return {};
    const problem: ActivityProblem = {};
    const codigo = row.codigo.trim();
    if (!codigo) problem.codigo = 'Falta el código';
    else if (seen.has(codigo)) problem.codigo = 'Código repetido';
    seen.add(codigo);
    if (!row.descripcion.trim()) problem.descripcion = 'Falta la descripción';
    return problem;
  });
}

/** La primera actividad es la que se imprime en los documentos. */
export function makePrincipal(rows: ActivityRow[], key: string): ActivityRow[] {
  const row = rows.find((item) => item.key === key);
  return row ? [row, ...rows.filter((item) => item.key !== key)] : rows;
}

/** Cuántos datos hay que corregir: cada mensaje cuenta uno. */
export function problemCount(problems: object | object[]): number {
  const list = Array.isArray(problems) ? problems : [problems];
  return list.reduce<number>(
    (total, item) => total + Object.values(item).filter(Boolean).length,
    0,
  );
}

export const samePayload = (a: UpdateTenantPayload, b: UpdateTenantPayload) =>
  JSON.stringify(a) === JSON.stringify(b);
