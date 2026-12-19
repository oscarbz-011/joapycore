import { createElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { describe, expect, it } from 'vitest';
import { BankField } from '@/components/treasury/bank-field';
import { accountLabel, isListedBank, PARAGUAY_BANKS } from '@/lib/treasury';

const render = (value: string) => renderToStaticMarkup(createElement(BankField, { value, onChange: () => undefined }));

describe('bancos del país', () => {
  it('lists each bank once, in alphabetical order', () => {
    const sorted = [...PARAGUAY_BANKS].sort((a, b) => a.localeCompare(b, 'es', { sensitivity: 'base' }));
    expect([...PARAGUAY_BANKS]).toEqual(sorted);
    expect(new Set(PARAGUAY_BANKS.map((b) => b.toLowerCase())).size).toBe(PARAGUAY_BANKS.length);
  });

  it('recognizes a listed bank regardless of case and spaces', () => {
    expect(isListedBank(' banco itaú ')).toBe(true);
    expect(isListedBank('Bank of America')).toBe(false);
  });

  it('shows a listed bank in the selector without the free text field', () => {
    const html = render('Banco Itaú');
    expect(html).toContain('Banco Itaú');
    expect(html).not.toContain('Nombre del banco');
  });

  it('keeps a bank outside the list as "otro banco" with its name', () => {
    const html = render('Bank of America');
    expect(html).toContain('Otro banco');
    expect(html).toContain('value="Bank of America"');
  });

  it('asks to choose when there is no bank yet', () => {
    const html = render('');
    expect(html).toContain('Elegí el banco');
    expect(html).not.toContain('Nombre del banco');
  });
});

describe('accountLabel', () => {
  it('adds the branch so equal names in two branches can be told apart', () => {
    expect(accountLabel({ name: 'Caja 1', branch: { name: 'Casa Matriz' } })).toBe('Caja 1 · Casa Matriz');
    expect(accountLabel({ name: 'Banco Itaú', branch: null })).toBe('Banco Itaú');
  });
});
