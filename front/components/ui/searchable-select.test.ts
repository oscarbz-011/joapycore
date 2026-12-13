import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { SearchableSelect, matchesOption } from './searchable-select';

const GROUPS = [
  { label: 'De la región', options: [{ value: 'USD', label: 'Dólar estadounidense (USD)' }] },
  { label: 'Todas', options: [{ value: 'JPY', label: 'Yen japonés (JPY)' }] },
];

const render = (value: string) =>
  renderToStaticMarkup(
    createElement(SearchableSelect, {
      groups: GROUPS,
      value,
      onValueChange: () => undefined,
      placeholder: 'Elegí una moneda',
      searchPlaceholder: 'Buscar',
      emptyText: 'Nada',
      'aria-label': 'Moneda',
    }),
  );

describe('searchable select', () => {
  it('finds options by name or code, ignoring accents and capitals', () => {
    const yen = GROUPS[1].options[0];
    expect(matchesOption(yen, 'japones')).toBe(true);
    expect(matchesOption(yen, ' jpy ')).toBe(true);
    expect(matchesOption(GROUPS[0].options[0], 'DÓLAR')).toBe(true);
    expect(matchesOption(yen, 'dolar')).toBe(false);
  });

  it('shows the placeholder until something is chosen, then the chosen label', () => {
    expect(render('')).toContain('Elegí una moneda');
    expect(render('JPY')).toContain('Yen japonés (JPY)');
    expect(render('JPY')).toContain('aria-label="Moneda"');
  });
});
