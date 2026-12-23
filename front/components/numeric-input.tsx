'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { formatNumber, formatTyping } from '@/lib/numeric-format';

export interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
  /** Decimal places to display when formatted. 0 = integer (default). */
  decimals?: number;
}

/** Campo numérico con separador de miles (es-PY: 850.000) mientras se tipea. */
export function NumericInput({
  value,
  onChange,
  decimals = 0,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: NumericInputProps) {
  const input = useRef<HTMLInputElement>(null);
  const isFocused = useRef(false);
  const lastKey = useRef<string | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const [display, setDisplay] = useState(() => formatNumber(value, decimals));

  useEffect(() => {
    if (!isFocused.current) setDisplay(formatNumber(value, decimals));
  }, [value, decimals]);

  useLayoutEffect(() => {
    if (pendingCaret.current == null || !input.current) return;
    input.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [display]);

  return (
    <input
      {...props}
      ref={input}
      type="text"
      inputMode={decimals > 0 ? 'decimal' : 'numeric'}
      value={display}
      onKeyDown={(e) => {
        lastKey.current = e.key;
        onKeyDown?.(e);
      }}
      onChange={(e) => {
        const typed = formatTyping(
          e.target.value,
          e.target.selectionStart ?? e.target.value.length,
          decimals,
          display,
          lastKey.current,
        );
        lastKey.current = null;
        pendingCaret.current = typed.caret;
        setDisplay(typed.text);
        onChange(typed.value);
      }}
      onFocus={(e) => {
        isFocused.current = true;
        onFocus?.(e);
      }}
      onBlur={(e) => {
        isFocused.current = false;
        setDisplay(formatNumber(value, decimals));
        onBlur?.(e);
      }}
    />
  );
}
