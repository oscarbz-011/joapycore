import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { beforeEach, describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  permissions: ['tenants:update'] as string[],
  tenant: null as unknown,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { sub: 'me', tenantId: 't1', permissions: state.permissions } }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQuery: () => ({ data: state.tenant, isLoading: false, error: null, refetch: () => undefined }),
  useQueryClient: () => ({ invalidateQueries: () => Promise.resolve() }),
  useMutation: () => ({ isPending: false, mutate: () => undefined }),
}));

const { default: CompanyPage } = await import('@/app/(dashboard)/dashboard/settings/tenant/page');
const { EconomicActivities } = await import('@/components/settings/company/economic-activities');

const baseTenant = {
  id: 't1',
  name: 'Mi Empresa',
  industry: null,
  plan: 'trial',
  status: 'ACTIVE',
  razonSocial: null,
  nombreFantasia: null,
  ruc: '8000123-5',
  address: null,
  numeroCasa: null,
  postalCode: null,
  city: null,
  department: null,
  country: 'Paraguay',
  phone: null,
  email: null,
  logoFileId: null,
  employeeCount: 'RANGE_1_5',
  currency: 'PYG',
  tipoContribuyente: 2,
  tipoRegimen: 8,
  actividadesEconomicas: [
    { codigo: 47111, descripcion: 'Venta al por menor' },
    { codigo: '01110', descripcion: 'Cultivo de cereales' },
  ],
  departamentoCodigo: 11,
  departamentoDesc: 'CAPITAL',
  distritoCodigo: 143,
  distritoDesc: 'ASUNCION',
  ciudadCodigo: 1,
  ciudadDesc: 'ASUNCION (DISTRITO)',
  createdAt: '2026-01-01T00:00:00Z',
  updatedAt: '2026-01-01T00:00:00Z',
};

const render = () => renderToStaticMarkup(createElement(CompanyPage));

describe('Mi empresa', () => {
  beforeEach(() => {
    state.permissions = ['tenants:update'];
    state.tenant = baseTenant;
  });

  it('shows each activity with its code and description, the first as principal', () => {
    const html = render();
    expect(html).toContain('value="47111"');
    expect(html).toContain('value="Venta al por menor"');
    expect(html).toContain('value="01110"');
    expect(html.match(/>Principal</g)).toHaveLength(1);
    expect(html).toContain('Hacer principal la actividad 2');
  });

  it('warns about a saved RUC with a wrong check digit without blocking', () => {
    expect(render()).toContain('El dígito verificador del RUC no es correcto. Corregilo antes de emitir');
  });

  it('shows the save bar with discard and save', () => {
    const html = render();
    expect(html).toContain('Guardar cambios');
    expect(html).toContain('Descartar');
    expect(html).toContain('Todo guardado');
  });

  it('is read-only without the permission to edit the company', () => {
    state.permissions = [];
    const html = render();
    expect(html).toContain('Solo podés ver estos datos');
    expect(html).not.toContain('Guardar cambios');
    expect(html).not.toContain('Agregar actividad');
  });
});

describe('EconomicActivities', () => {
  it('asks for an activity when there is none', () => {
    const html = renderToStaticMarkup(
      createElement(EconomicActivities, {
        rows: [],
        problems: [],
        showProblems: false,
        canEdit: true,
        onChange: () => undefined,
      }),
    );
    expect(html).toContain('Sin actividades cargadas');
    expect(html).toContain('Agregar actividad');
  });

  it('marks the missing description once the user tried to save', () => {
    const props = {
      rows: [{ key: 'a', codigo: '47111', descripcion: '' }],
      problems: [{ descripcion: 'Falta la descripción' }],
      canEdit: true,
      onChange: () => undefined,
    };
    expect(renderToStaticMarkup(createElement(EconomicActivities, { ...props, showProblems: false }))).not.toContain(
      'Falta la descripción',
    );
    const shown = renderToStaticMarkup(createElement(EconomicActivities, { ...props, showProblems: true }));
    expect(shown).toContain('Falta la descripción');
    expect(shown).toContain('aria-invalid="true"');
  });
});
