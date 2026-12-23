'use client';

import type { ReactNode } from 'react';
import { AlertTriangle, CheckCircle2 } from 'lucide-react';
import { Card, CardContent, CardDescription, CardHeader, CardTitle } from '@/components/ui/card';
import { Input } from '@/components/ui/input';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';

export function Section({
  title,
  description,
  children,
}: {
  title: string;
  description?: ReactNode;
  children: ReactNode;
}) {
  return (
    <Card>
      <CardHeader>
        <CardTitle>{title}</CardTitle>
        {description && <CardDescription>{description}</CardDescription>}
      </CardHeader>
      <CardContent className="space-y-5">{children}</CardContent>
    </Card>
  );
}

interface TextFieldProps {
  id: string;
  label: string;
  value: string;
  onChange: (value: string) => void;
  disabled?: boolean;
  required?: boolean;
  placeholder?: string;
  hint?: string;
  error?: string;
  warning?: string;
  type?: 'text' | 'email' | 'tel';
  inputMode?: 'numeric';
  maxLength?: number;
}

export function TextField({ id, label, value, onChange, required, hint, error, warning, ...input }: TextFieldProps) {
  const message = error ?? warning ?? hint;
  const messageId = message ? `${id}-message` : undefined;
  return (
    <div className="min-w-0 space-y-1.5">
      <label htmlFor={id} className="block text-sm font-medium text-foreground">
        {label}
        {required && (
          <span aria-hidden className="text-destructive">
            {' '}
            *
          </span>
        )}
      </label>
      <Input
        id={id}
        name={id}
        value={value}
        required={required}
        aria-invalid={!!error}
        aria-describedby={messageId}
        onChange={(event) => onChange(event.target.value)}
        {...input}
      />
      {message && (
        <p
          id={messageId}
          className={
            error
              ? 'text-xs text-destructive'
              : warning
                ? 'text-xs text-amber-700 dark:text-amber-300'
                : 'text-xs text-muted-foreground'
          }
        >
          {message}
        </p>
      )}
    </div>
  );
}

export function SelectField({
  id,
  label,
  value,
  options,
  onChange,
  disabled,
}: {
  id: string;
  label: string;
  value: string;
  options: readonly { value: string; label: string }[];
  onChange: (value: string) => void;
  disabled?: boolean;
}) {
  const current = options.find((option) => option.value === value);
  return (
    <div className="min-w-0 space-y-1.5">
      <label id={`${id}-label`} className="block text-sm font-medium text-foreground">
        {label}
      </label>
      <Select
        value={value || 'none'}
        onValueChange={(next) => next && onChange(next === 'none' ? '' : next)}
        disabled={disabled}
      >
        <SelectTrigger id={id} aria-labelledby={`${id}-label`} className="w-full">
          <span
            className={
              current ? 'flex-1 truncate text-left text-sm' : 'flex-1 truncate text-left text-sm text-muted-foreground'
            }
          >
            {current?.label ?? 'Elegí una opción'}
          </span>
        </SelectTrigger>
        <SelectContent>
          {options.map((option) => (
            <SelectItem key={option.value} value={option.value}>
              {option.label}
            </SelectItem>
          ))}
        </SelectContent>
      </Select>
    </div>
  );
}

export function SaveStatus({
  pending,
  serverError,
  problems,
  dirty,
  justSaved,
}: {
  pending: boolean;
  serverError: string;
  problems: number;
  dirty: boolean;
  justSaved: boolean;
}) {
  if (pending) return <p className="text-sm text-muted-foreground">Guardando...</p>;
  if (serverError) {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
        <AlertTriangle aria-hidden className="size-4 shrink-0" />
        {serverError}
      </p>
    );
  }
  if (problems > 0) {
    return (
      <p role="alert" className="flex items-center gap-1.5 text-sm text-destructive">
        <AlertTriangle aria-hidden className="size-4 shrink-0" />
        {problems === 1 ? 'Corregí el dato marcado para guardar' : `Corregí los ${problems} datos marcados para guardar`}
      </p>
    );
  }
  if (justSaved) {
    return (
      <p role="status" className="flex items-center gap-1.5 text-sm text-emerald-600 dark:text-emerald-400">
        <CheckCircle2 aria-hidden className="size-4 shrink-0" />
        Cambios guardados
      </p>
    );
  }
  return (
    <p role="status" className="text-sm text-muted-foreground">
      {dirty ? 'Tenés cambios sin guardar' : 'Todo guardado'}
    </p>
  );
}

/** Lleva el foco al primer campo marcado con error dentro del formulario. */
export function focusFirstInvalid(form: HTMLFormElement) {
  requestAnimationFrame(() => form.querySelector<HTMLElement>('[aria-invalid="true"]')?.focus());
}
