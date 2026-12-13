import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it, vi } from 'vitest';

const state = vi.hoisted(() => ({
  permissions: [] as string[],
  enabled: ['USD'] as string[],
  rates: { USD: { currency: 'USD', date: '2026-12-10', rate: '7300' } } as Record<string, unknown>,
}));

vi.mock('@/lib/auth-context', () => ({
  useAuth: () => ({ jwtPayload: { sub: 'me', tenantId: 'tenant-1', permissions: state.permissions } }),
}));

vi.mock('@tanstack/react-query', () => ({
  useQueryClient: () => ({ invalidateQueries: async () => undefined }),
  useMutation: () => ({ mutate: () => undefined, isPending: false }),
  useQuery: ({ queryKey }: { queryKey: string[] }) => {
    if (queryKey[0] === 'treasury-settings') {
      return {
        isLoading: false,
        error: null,
        data: {
          baseCurrency: 'PYG',
          enabledCurrencies: state.enabled,
          currencies: [
            { code: 'PYG', name: 'Guaraní paraguayo', symbol: 'Gs.', decimals: 0 },
            { code: 'USD', name: 'Dólar estadounidense', symbol: 'US$', decimals: 2 },
            { code: 'BRL', name: 'Real brasileño', symbol: 'R$', decimals: 2 },
          ],
        },
      };
    }
    return { isLoading: false, error: null, data: [] };
  },
  useQueries: ({ queries }: { queries: { queryKey: string[] }[] }) =>
    queries.map((q) => ({ data: state.rates[q.queryKey[1]] ?? null })),
}));

const { default: TreasurySettingsPage } = await import('@/app/(dashboard)/dashboard/treasury/settings/page');
const render = () => renderToStaticMarkup(createElement(TreasurySettingsPage));

describe('treasury settings currencies', () => {
  it('shows each enabled currency with its current rate and since when', () => {
    state.permissions = [];
    const html = render();
    expect(html).toContain('Guaraní paraguayo (PYG)');
    expect(html).toContain('Dólar estadounidense');
    expect(html).toContain('Gs. 7.300');
    expect(html).toContain('10/12/2026');
  });

  it('lets only who manages treasury add currencies and load the rate of the day', () => {
    state.permissions = [];
    expect(render()).not.toContain('Agregar moneda');
    expect(render()).not.toContain('Cotización de hoy');
    state.permissions = ['treasury:manage'];
    expect(render()).toContain('Agregar moneda');
    expect(render()).toContain('Cotización de hoy de Dólar estadounidense');
  });

  it('offers the regional currencies as buttons and a search for any other', () => {
    state.permissions = ['treasury:manage'];
    const html = render();
    expect(html).toContain('aria-label="Monedas de la región"');
    expect(html).toContain('Real brasileño (BRL)');
    expect(html).not.toMatch(/Monedas de la región[^]*Dólar estadounidense \(USD\)/);
    expect(html).toContain('Buscar por nombre o código');
    expect(html).not.toContain('role="listbox"');
    expect(html).toContain('Elegí una moneda de la región o buscá otra.');
  });

  it('warns about a currency without any rate', () => {
    state.permissions = [];
    state.rates = {};
    expect(render()).toContain('Sin cotización');
  });

  it('explains how to start when only the base currency is used', () => {
    state.enabled = [];
    expect(render()).toContain('Solo se trabaja en Guaraní paraguayo (PYG)');
  });
});
