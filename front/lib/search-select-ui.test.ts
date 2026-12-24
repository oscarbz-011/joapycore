import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { fieldCls, FIELD_CLS } from './field-styles';

const { SearchSelect, searchText } = await import('@/app/(dashboard)/dashboard/components/search-select');

const suppliers = [
  { id: 's1', name: 'Distribuidora Ñandutí' },
  { id: 's2', name: 'Electro Sur' },
];

function render(props: Record<string, unknown> = {}) {
  return renderToStaticMarkup(
    createElement(SearchSelect<{ id: string; name: string }>, {
      items: suppliers,
      value: '',
      onChange: () => undefined,
      getKey: (s) => s.id,
      getLabel: (s) => s.name,
      placeholder: 'Buscar proveedor...',
      ariaLabel: 'Proveedor',
      ...props,
    }),
  );
}

describe('SearchSelect', () => {
  it('shows the placeholder while nothing is chosen', () => {
    const html = render();
    expect(html).toContain('Buscar proveedor...');
    expect(html).not.toContain('Quitar la selección');
  });

  it('shows the chosen item and lets it be cleared', () => {
    const html = render({ value: 's2' });
    expect(html).toContain('Electro Sur');
    expect(html).toContain('aria-label="Quitar la selección"');
  });

  it('hides the clear button when the field cannot be emptied', () => {
    expect(render({ value: 's2', clearable: false })).not.toContain('Quitar la selección');
  });

  it('keeps the form validation of a required field', () => {
    expect(render({ required: true })).toMatch(/<input[^>]*required/);
  });

  it('uses the same rounded, filled look as the other fields', () => {
    const html = render();
    expect(html).toContain('rounded-3xl');
    expect(html).toContain('bg-input/50');
    expect(html).toContain('aria-label="Proveedor"');
  });

  it('searches without caring about accents or capitals', () => {
    expect(searchText('Ñandutí')).toBe('nanduti');
    expect(searchText('ELECTRO')).toBe('electro');
  });
});

describe('fieldCls', () => {
  it('adds the shared field look to the extra classes', () => {
    expect(fieldCls('w-full px-3')).toBe(`${FIELD_CLS} w-full px-3`);
    expect(FIELD_CLS).toContain('rounded-3xl');
  });
});
