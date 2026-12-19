import { CURRENCIES, isCurrency, roundIn } from './currencies';

describe('currencies', () => {
  it('admite las monedas ISO 4217 y nada más', () => {
    expect(isCurrency('UYU')).toBe(true);
    expect(isCurrency('CLP')).toBe(true);
    expect(isCurrency('XYZ')).toBe(false);
    expect(isCurrency('constructor')).toBe(false);
    expect(isCurrency('XDR')).toBe(false);
  });

  it('conserva los símbolos que ya se mostraban', () => {
    expect(CURRENCIES.PYG.symbol).toBe('Gs.');
    expect(CURRENCIES.USD.symbol).toBe('US$');
    expect(CURRENCIES.PYG.name).toBe('Guaraní paraguayo');
  });

  it('redondea con los decimales de cada moneda', () => {
    expect(roundIn('PYG', '1234.5').toString()).toBe('1235');
    expect(roundIn('CLP', '10.4').toString()).toBe('10');
    expect(roundIn('KWD', '1.23456').toString()).toBe('1.235');
    expect(roundIn('USD', '1.005').toString()).toBe('1.01');
  });
});
