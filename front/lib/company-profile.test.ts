import { describe, expect, it } from 'vitest';
import type { TenantResponse } from './api/tenants';
import {
  activitiesFromTenant,
  activityProblems,
  companyFromTenant,
  companyPayload,
  companyProblems,
  fiscalFromTenant,
  fiscalPayload,
  makePrincipal,
  onlyDigits,
  problemCount,
  samePayload,
  savedRucWarning,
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

describe('Mi empresa', () => {
  it('shows the trade name, or the company name when there is none', () => {
    expect(companyFromTenant(tenant({ nombreFantasia: 'Electro Sur' })).nombreComercial).toBe('Electro Sur');
    expect(companyFromTenant(tenant()).nombreComercial).toBe('Mi Empresa');
  });

  it('saves the trade name in both names, and falls back to the legal name', () => {
    const form = companyFromTenant(tenant());
    expect(companyPayload({ ...form, nombreComercial: ' Electro Sur ' })).toMatchObject({
      name: 'Electro Sur',
      nombreFantasia: 'Electro Sur',
      razonSocial: 'Mi Empresa S.A.',
    });
    expect(companyPayload({ ...form, nombreComercial: '' })).toMatchObject({
      name: 'Mi Empresa S.A.',
      nombreFantasia: null,
    });
  });

  it('sends a cleared field as null so the server empties it', () => {
    const payload = companyPayload({ ...companyFromTenant(tenant()), phone: '  ' });
    expect(payload.phone).toBeNull();
  });

  it('does not send fiscal data: it is saved from Facturación', () => {
    const payload = companyPayload(companyFromTenant(tenant()));
    expect(payload).not.toHaveProperty('actividadesEconomicas');
    expect(payload).not.toHaveProperty('tipoRegimen');
  });

  it('requires the legal name and a valid email', () => {
    const form = companyFromTenant(tenant());
    const problems = companyProblems({ ...form, razonSocial: ' ', email: 'ana@' }, form.ruc);
    expect(problems.razonSocial).toBe('Poné la razón social');
    expect(problems.email).toBe('El correo no es válido');
    expect(problemCount(problems)).toBe(2);
  });

  it('blocks a new RUC with a wrong check digit but only warns about the saved one', () => {
    const saved = companyFromTenant(tenant({ ruc: '8000123-5' }));
    expect(companyProblems(saved, '8000123-5').ruc).toBeUndefined();
    expect(savedRucWarning(saved, '8000123-5')).toBe('El dígito verificador del RUC no es correcto');

    const changed = { ...saved, ruc: '80012345-7' };
    expect(companyProblems(changed, '8000123-5').ruc).toBe('El dígito verificador del RUC no es correcto');
    expect(savedRucWarning(changed, '8000123-5')).toBeNull();
  });
});

describe('Datos fiscales', () => {
  it('reads activity codes saved as numbers before', () => {
    const rows = activitiesFromTenant(
      tenant({ actividadesEconomicas: [{ codigo: 47111, descripcion: 'Venta' }] }),
    );
    expect(rows.map(({ codigo, descripcion }) => ({ codigo, descripcion }))).toEqual([
      { codigo: '47111', descripcion: 'Venta' },
    ]);
  });

  it('keeps leading zeros, skips empty rows and sends only fiscal fields', () => {
    const payload = fiscalPayload(fiscalFromTenant(tenant()), [row('01110', ' Cultivo '), row('', '', 'blank')]);
    expect(payload.actividadesEconomicas).toEqual([{ codigo: '01110', descripcion: 'Cultivo' }]);
    expect(payload.departamentoCodigo).toBe(11);
    expect(payload.distritoCodigo).toBeNull();
    expect(payload).not.toHaveProperty('razonSocial');
  });

  it('flags an activity with only the code instead of dropping it', () => {
    const problems = activityProblems([row('47111', '')]);
    expect(problems).toEqual([{ descripcion: 'Falta la descripción' }]);
    expect(problemCount(problems)).toBe(1);
  });

  it('flags a repeated code and a missing code, and ignores an empty row', () => {
    expect(
      activityProblems([row('47111', 'Venta', 'a'), row('47111', 'Otra', 'b'), row('', 'Sin código', 'c'), row('', '', 'd')]),
    ).toEqual([{}, { codigo: 'Código repetido' }, { codigo: 'Falta el código' }, {}]);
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
    const form = fiscalFromTenant(tenant());
    const saved = fiscalPayload(form, []);
    expect(samePayload(fiscalPayload(form, [row('', '', 'blank')]), saved)).toBe(true);
    expect(samePayload(fiscalPayload({ ...form, ciudadDesc: 'LUQUE' }, []), saved)).toBe(false);
  });
});
