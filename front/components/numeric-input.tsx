'use client';

import { useEffect, useLayoutEffect, useRef, useState } from 'react';
import { Input } from '@/components/ui/input';
import { formatNumber, formatTyping } from '@/lib/numeric-format';

export interface NumericInputProps
  extends Omit<React.InputHTMLAttributes<HTMLInputElement>, 'value' | 'onChange' | 'type'> {
  value: number;
  onChange: (value: number) => void;
  /** Decimal places to display when formatted. 0 = integer (default). */
  decimals?: number;
}

function useNumericInput({
  value,
  onChange,
  decimals = 0,
  onFocus,
  onBlur,
  onKeyDown,
  ...props
}: NumericInputProps) {
  const ref = useRef<HTMLInputElement>(null);
  const isFocused = useRef(false);
  const lastKey = useRef<string | null>(null);
  const pendingCaret = useRef<number | null>(null);
  const [display, setDisplay] = useState(() => formatNumber(value, decimals));

  useEffect(() => {
    if (!isFocused.current) setDisplay(formatNumber(value, decimals));
  }, [value, decimals]);

  useLayoutEffect(() => {
    if (pendingCaret.current == null || !ref.current) return;
    ref.current.setSelectionRange(pendingCaret.current, pendingCaret.current);
    pendingCaret.current = null;
  }, [display]);

  return {
    ...props,
    ref,
    type: 'text',
    inputMode: decimals > 0 ? ('decimal' as const) : ('numeric' as const),
    value: display,
    onKeyDown: (e: React.KeyboardEvent<HTMLInputElement>) => {
      lastKey.current = e.key;
      onKeyDown?.(e);
    },
    onChange: (e: React.ChangeEvent<HTMLInputElement>) => {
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
    },
    onFocus: (e: React.FocusEvent<HTMLInputElement>) => {
      isFocused.current = true;
      onFocus?.(e);
    },
    onBlur: (e: React.FocusEvent<HTMLInputElement>) => {
      isFocused.current = false;
      setDisplay(formatNumber(value, decimals));
      onBlur?.(e);
    },
  };
}

/** Campo numérico con separador de miles (es-PY: 850.000) mientras se tipea. */
export function NumericInput(props: NumericInputProps) {
  return <input {...useNumericInput(props)} />;
}

/** El mismo campo con el aspecto de `Input` de shadcn. */
export function NumericField(props: NumericInputProps) {
  return <Input {...useNumericInput(props)} />;
}
