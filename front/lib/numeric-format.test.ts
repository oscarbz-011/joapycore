import { describe, expect, it } from 'vitest';
import { formatNumber, formatTyping } from './numeric-format';

/** Simula tipear `ch` al final de `previous`. */
const typeAtEnd = (previous: string, ch: string, decimals = 0) =>
  formatTyping(previous + ch, previous.length + 1, decimals, previous, ch);

describe('formatTyping', () => {
  it('adds the thousands separator while typing', () => {
    let text = '';
    for (const ch of '1250000') text = typeAtEnd(text, ch).text;
    expect(text).toBe('1.250.000');
    expect(typeAtEnd('1.250.00', '0')).toEqual({ text: '1.250.000', caret: 9, value: 1250000 });
  });

  it('keeps the caret next to the digit just typed in the middle', () => {
    // "1.250|.000" + "5" → "12.505.000", caret after the 5
    const result = formatTyping('1.2505.000', 6, 0, '1.250.000', '5');
    expect(result.text).toBe('12.505.000');
    expect(result.text.slice(0, result.caret)).toBe('12.505');
  });

  it('deletes the digit before a dot instead of the dot on Backspace', () => {
    // "1.|250" Backspace removes the "." → removes the "1"
    const result = formatTyping('1250', 1, 0, '1.250', 'Backspace');
    expect(result).toEqual({ text: '250', caret: 0, value: 250 });
  });

  it('deletes the digit after a dot on Delete', () => {
    // "1|.250" Delete removes the "." → removes the "2"
    const result = formatTyping('1250', 1, 0, '1.250', 'Delete');
    expect(result.text).toBe('150');
    expect(result.caret).toBe(1);
  });

  it('accepts a decimal comma and limits the decimals', () => {
    expect(typeAtEnd('1.234', ',', 2)).toEqual({ text: '1.234,', caret: 6, value: 1234 });
    expect(typeAtEnd('1.234,5', '6', 2).value).toBe(1234.56);
    expect(typeAtEnd('1.234,56', '7', 2).text).toBe('1.234,56');
  });

  it('turns a typed dot into the decimal comma when decimals are allowed', () => {
    expect(typeAtEnd('7350', '.', 4).text).toBe('7.350,');
  });

  it('ignores the comma when the field takes whole numbers only', () => {
    expect(typeAtEnd('1.234', ',').text).toBe('1.234');
  });

  it('drops letters and leading zeros', () => {
    expect(formatTyping('00a12', 5, 0, '00a1', '2')).toEqual({ text: '12', caret: 2, value: 12 });
    expect(typeAtEnd('', ',', 2).text).toBe('0,');
    expect(typeAtEnd('0,', '5', 2).value).toBe(0.5);
  });

  it('reformats a pasted amount', () => {
    expect(formatTyping('2500000', 7, 0, '', null).text).toBe('2.500.000');
    expect(formatTyping('2.500.000', 9, 0, '', null).value).toBe(2500000);
  });

  it('is empty when everything is erased', () => {
    expect(formatTyping('', 0, 0, '5', 'Backspace')).toEqual({ text: '', caret: 0, value: 0 });
  });
});

describe('formatNumber', () => {
  it('shows the final value with separators and without a hanging comma', () => {
    expect(formatNumber(1234.5, 2)).toBe('1.234,5');
    expect(formatNumber(1250000, 0)).toBe('1.250.000');
    expect(formatNumber(0, 0)).toBe('');
  });
});

describe('text adapters', () => {
  it('round-trip the values screens keep as text', async () => {
    const { numberFromText, textFromNumber } = await import('./numeric-format');
    expect(numberFromText('7350.0000')).toBe(7350);
    expect(numberFromText('')).toBe(0);
    expect(textFromNumber(1234.5)).toBe('1234.5');
    expect(textFromNumber(0)).toBe('');
  });
});
