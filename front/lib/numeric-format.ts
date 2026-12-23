/**
 * Formato en vivo de los campos numéricos (es-PY: 1.234.567,89). Mientras se
 * tipea, el punto es siempre separador de miles y la coma el decimal.
 */

export interface TypedNumber {
  text: string;
  caret: number;
  value: number;
}

const isSignificant = (ch: string) => /[\d,]/.test(ch);

/** Lo que el campo muestra al salir: sin coma colgando ni ceros de más. */
export function formatNumber(value: number, decimals: number): string {
  if (value === 0) return '';
  return new Intl.NumberFormat('es-PY', {
    minimumFractionDigits: 0,
    maximumFractionDigits: decimals,
  }).format(value);
}

/**
 * Reformatea lo que quedó en el campo después de una tecla o un pegado.
 * `previous` es el texto anterior y `key` la última tecla, para que Borrar o
 * Suprimir sobre un punto borren el dígito vecino en vez del separador.
 */
export function formatTyping(
  raw: string,
  caret: number,
  decimals: number,
  previous: string,
  key: string | null,
): TypedNumber {
  let text = raw;
  let at = caret;

  const removedOneChar = previous.length === text.length + 1;
  if (removedOneChar && previous[at] === '.') {
    if (key === 'Backspace' && at > 0) {
      text = text.slice(0, at - 1) + text.slice(at);
      at -= 1;
    } else if (key === 'Delete') {
      text = text.slice(0, at) + text.slice(at + 1);
    }
  }

  // Con decimales, un punto recién tipeado es la coma decimal (teclado numérico).
  const typedOneChar = text.length === previous.length + 1;
  if (decimals > 0 && typedOneChar && text[at - 1] === '.' && !previous.includes(',')) {
    text = `${text.slice(0, at - 1)},${text.slice(at)}`;
  }

  let significantBefore = [...text.slice(0, at)].filter(isSignificant).length;

  let integer = '';
  let fraction = '';
  let hasComma = false;
  for (const ch of text) {
    if (/\d/.test(ch)) {
      if (hasComma) fraction += ch;
      else integer += ch;
    } else if (ch === ',' && decimals > 0 && !hasComma) {
      hasComma = true;
    } else if (ch === ',' && significantBefore > integer.length) {
      significantBefore -= 1;
    }
  }

  const leadingZeros = integer.length - integer.replace(/^0+/, '').length;
  integer = integer.replace(/^0+/, '');
  if (integer === '' && (hasComma || leadingZeros > 0)) {
    integer = '0';
    significantBefore = Math.max(1, significantBefore - leadingZeros + 1);
  } else {
    significantBefore = Math.max(0, significantBefore - leadingZeros);
  }
  fraction = fraction.slice(0, decimals);

  const grouped = integer.replace(/\B(?=(\d{3})+(?!\d))/g, '.');
  const formatted = hasComma ? `${grouped},${fraction}` : grouped;

  let caretOut = formatted.length;
  let seen = 0;
  if (significantBefore === 0) caretOut = 0;
  else {
    for (let i = 0; i < formatted.length; i++) {
      if (isSignificant(formatted[i])) seen++;
      if (seen === significantBefore) {
        caretOut = i + 1;
        break;
      }
    }
  }

  const value = integer === '' ? 0 : Number(`${integer}.${fraction || '0'}`);
  return { text: formatted, caret: caretOut, value };
}

/** Para pantallas que guardan el monto como texto: '' es "sin dato". */
export function numberFromText(text: string): number {
  return Number(text) || 0;
}

export function textFromNumber(value: number): string {
  return value ? String(value) : '';
}
