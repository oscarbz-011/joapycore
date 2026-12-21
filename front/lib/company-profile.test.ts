import { describe, expect, it } from 'vitest';
import type { TenantResponse } from './api/tenants';
import {
  activitiesFromTenant,
  companyProblems,
  formFromTenant,
  isDirty,
  makePrincipal,
  onlyDigits,
  problemCount,
  savedRucWarning,
  toPayload,
  type ActivityRow,
} from './company-profile';

const tenant = (overrides: Partial<TenantResponse> = {}): TenantResponse => ({
  id: 't1',
  name: 'Mi Empresa',
  industry: null,
  plan: 'trial',
  status: 'ACTIVE',
  razonSocial: 'Mi Empresa S.A.',
  nombreFantasia: null,
  ruc: '80012345-6',
  address: null,
  numeroCasa: null,
  postalCode: null,
  city: null,
  department: null,
  country: 'Paraguay',
  phone: '021 000 000',
  email: null,
  logoFileId: null,
  employeeCount: null,
  currency: 'PYG',
  tipoContribuyente: 2,
  tipoRegimen: 8,
  actividadesEconomicas: null,
  departamentoCodigo: 11,
  departamentoDesc: 'CAPITAL',
  distritoCodigo: null,
  distritoDesc: null,
  ciudadCodigo: null,
  ciudadDesc: null,
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
  ...overrides,
});

const row = (codigo: string, descripcion: string, key = codigo || descripcion): ActivityRow => ({
  key,
  codigo,
  descripcion,
});

describe('activitiesFromTenant', () => {
  it('reads codes saved as numbers before', () => {
    const rows = activitiesFromTenant(
      tenant({ actividadesEconomicas: [{ codigo: 47111, descripcion: 'Venta' }] }),
    );
    expect(rows.map(({ codigo, descripcion }) => ({ codigo, descripcion }))).toEqual([
      { codigo: '47111', descripcion: 'Venta' },
    ]);
  });
});

describe('toPayload', () => {
  it('sends a cleared field as null so the server empties it', () => {
    const form = { ...formFromTenant(tenant()), phone: '  ', departamentoCodigo: '' };
    const payload = toPayload(form, []);
    expect(payload.phone).toBeNull();
    expect(payload.departamentoCodigo).toBeNull();
    expect(payload.razonSocial).toBe('Mi Empresa S.A.');
  });

  it('keeps leading zeros of activity codes and skips empty rows', () => {
    const payload = toPayload(formFromTenant(tenant()), [row('01110', ' Cultivo '), row('', '', 'blank')]);
    expect(payload.actividadesEconomicas).toEqual([{ codigo: '01110', descripcion: 'Cultivo' }]);
  });
});

describe('companyProblems', () => {
  const form = formFromTenant(tenant());

  it('flags an activity with only the code instead of dropping it', () => {
    const problems = companyProblems(form, [row('47111', '')], form.ruc);
    expect(problems.activities).toEqual([{ descripcion: 'Falta la descripción' }]);
    expect(problemCount(problems)).toBe(1);
  });

  it('flags a repeated code and a missing code', () => {
    const problems = companyProblems(
      form,
      [row('47111', 'Venta', 'a'), row('47111', 'Otra', 'b'), row('', 'Sin código', 'c')],
      form.ruc,
    );
    expect(problems.activities).toEqual([{}, { codigo: 'Código repetido' }, { codigo: 'Falta el código' }]);
  });

  it('ignores an empty activity row', () => {
    expect(problemCount(companyProblems(form, [row('', '', 'blank')], form.ruc))).toBe(0);
  });

  it('blocks a new RUC with a wrong check digit but only warns about the saved one', () => {
    const saved = formFromTenant(tenant({ ruc: '8000123-5' }));
    expect(companyProblems(saved, [], '8000123-5').ruc).toBeUndefined();
    expect(savedRucWarning(saved, '8000123-5')).toBe('El dígito verificador del RUC no es correcto');

    const changed = { ...saved, ruc: '80012345-7' };
    expect(companyProblems(changed, [], '8000123-5').ruc).toBe('El dígito verificador del RUC no es correcto');
    expect(savedRucWarning(changed, '8000123-5')).toBeNull();
  });

  it('requires the name and a valid email', () => {
    const problems = companyProblems({ ...form, name: ' ', email: 'ana@' }, [], form.ruc);
    expect(problems.name).toBe('Poné el nombre de la empresa');
    expect(problems.email).toBe('El correo no es válido');
  });
});

describe('helpers', () => {
  it('keeps only digits up to the limit', () => {
    expect(onlyDigits('47-1a1b1', 4)).toBe('4711');
  });

  it('moves the chosen activity to the front', () => {
    const rows = [row('1', 'A'), row('2', 'B'), row('3', 'C')];
    expect(makePrincipal(rows, '3').map((item) => item.codigo)).toEqual(['3', '1', '2']);
  });

  it('is not dirty after adding an empty row, and is after editing', () => {
    const saved = { form: formFromTenant(tenant()), activities: [] as ActivityRow[] };
    expect(isDirty(saved.form, [row('', '', 'blank')], saved)).toBe(false);
    expect(isDirty({ ...saved.form, city: 'Luque' }, [], saved)).toBe(true);
  });
});
