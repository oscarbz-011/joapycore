import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import type { Branch } from '@/lib/api/branches';
import { VisibleBranchesSection } from '@/app/(dashboard)/dashboard/settings/users/_components/visible-branches-section';

const branch = (id: string, name: string, isActive = true) =>
  ({ id, name, isActive }) as Branch;

const BRANCHES = [
  branch('central', 'Central'),
  branch('norte', 'Norte'),
  branch('vieja', 'Vieja', false),
];

const render = (props: Partial<Parameters<typeof VisibleBranchesSection>[0]> = {}) =>
  renderToStaticMarkup(
    createElement(VisibleBranchesSection, {
      branches: BRANCHES,
      isLoading: false,
      ownBranchId: 'central',
      visibleBranchIds: [],
      onSave: () => undefined,
      saving: false,
      ...props,
    }),
  );

describe('VisibleBranchesSection', () => {
  it('says the own branch is always visible and offers the other active ones', () => {
    const html = render();

    expect(html).toContain('Siempre ve la suya, Central.');
    expect(html).toContain('Norte');
    expect(html).not.toContain('visible-branch-central');
    expect(html).not.toContain('Vieja');
  });

  it('keeps an inactive branch on screen while it is assigned', () => {
    expect(render({ visibleBranchIds: ['vieja'] })).toContain('Vieja (inactiva)');
  });

  it('tells when the user has no branch of their own', () => {
    expect(render({ ownBranchId: null })).toContain('No tiene una sucursal asignada.');
  });

  it('has nothing to save until something changes', () => {
    expect(render({ visibleBranchIds: ['norte'] })).not.toContain('Guardar sucursales');
  });

  it('shows the loading and the empty states', () => {
    expect(render({ isLoading: true })).toContain('Cargando sucursales');
    expect(render({ branches: [branch('central', 'Central')] })).toContain(
      'No hay otras sucursales para agregar',
    );
  });
});
