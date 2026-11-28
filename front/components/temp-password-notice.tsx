'use client';

import { useState } from 'react';
import { AlertCircle, Check, CheckCircle2, Copy } from 'lucide-react';
import { Button } from '@/components/ui/button';
import { deliveryMessage } from '@/lib/account-policy';
import type { TempPasswordDelivery } from '@/lib/api/users';

interface Props {
  password: string;
  email: string;
  delivery?: TempPasswordDelivery;
  /** Lo que quedó sin hacer, p. ej. un rol que no se pudo asignar. */
  warning?: string;
}

/** La clave temporal recién generada. El backend no la vuelve a mostrar. */
export function TempPasswordNotice({ password, email, delivery, warning }: Props) {
  const [copied, setCopied] = useState(false);
  const message = deliveryMessage(delivery, email);

  async function copy() {
    try {
      await navigator.clipboard.writeText(password);
      setCopied(true);
      setTimeout(() => setCopied(false), 2000);
    } catch {
      // Sin permiso para el portapapeles queda a la vista para copiarla a mano.
    }
  }

  return (
    <div className="space-y-2 text-left" role="status">
      <div className="rounded-xl border border-amber-200 bg-amber-50 px-4 py-3 dark:border-amber-800 dark:bg-amber-950">
        <p className="text-xs font-medium text-amber-800 dark:text-amber-200">Contraseña temporal</p>
        <div className="mt-1 flex items-center justify-between gap-2">
          <span className="font-mono text-sm font-semibold text-amber-900 dark:text-amber-100">{password}</span>
          <Button
            type="button"
            variant="ghost"
            size="icon"
            onClick={() => void copy()}
            aria-label="Copiar contraseña temporal"
          >
            {copied ? <Check size={15} /> : <Copy size={15} />}
          </Button>
        </div>
        <p className="mt-1 text-xs text-amber-700 dark:text-amber-300">
          Guardala ahora: no se vuelve a mostrar. Vence en 24 horas y hay que cambiarla al ingresar.
        </p>
      </div>
      <p
        className={`flex items-start gap-2 text-xs ${message.ok ? 'text-emerald-700 dark:text-emerald-400' : 'text-destructive'}`}
      >
        {message.ok ? (
          <CheckCircle2 size={14} className="mt-0.5 shrink-0" aria-hidden />
        ) : (
          <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
        )}
        {message.text}
      </p>
      {warning && (
        <p className="flex items-start gap-2 text-xs text-destructive">
          <AlertCircle size={14} className="mt-0.5 shrink-0" aria-hidden />
          {warning}
        </p>
      )}
    </div>
  );
}
