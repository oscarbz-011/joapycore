'use client';

import { AlertTriangle, Plus, Star, Trash2 } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import {
  blankActivity,
  makePrincipal,
  onlyDigits,
  type ActivityProblem,
  type ActivityRow,
} from '@/lib/company-profile';

interface Props {
  rows: ActivityRow[];
  problems: ActivityProblem[];
  showProblems: boolean;
  canEdit: boolean;
  onChange: (rows: ActivityRow[]) => void;
}

export function EconomicActivities({ rows, problems, showProblems, canEdit, onChange }: Props) {
  const update = (key: string, field: 'codigo' | 'descripcion', value: string) =>
    onChange(rows.map((row) => (row.key === key ? { ...row, [field]: value } : row)));

  const add = () => {
    const row = blankActivity();
    onChange([...rows, row]);
    requestAnimationFrame(() => document.getElementById(`${row.key}-codigo`)?.focus());
  };

  return (
    <section aria-labelledby="activities-title" className="space-y-3">
      <div>
        <h3 id="activities-title" className="text-sm font-medium text-foreground">
          Actividades económicas
        </h3>
        <p className="mt-1 text-xs text-muted-foreground">
          Las que figuran en tu RUC. La principal se imprime en las facturas, notas de crédito y
          notas de remisión de impresión propia.
        </p>
      </div>

      {rows.length === 0 ? (
        <div className="flex items-start gap-2 rounded-xl border border-amber-500/30 bg-amber-500/10 px-3 py-2.5 text-sm text-amber-700 dark:text-amber-300">
          <AlertTriangle aria-hidden className="mt-0.5 size-4 shrink-0" />
          <p>Sin actividades cargadas: hace falta al menos una para emitir documentos de impresión propia.</p>
        </div>
      ) : (
        <div className="space-y-3">
          <div
            aria-hidden
            className="hidden grid-cols-[8rem_minmax(0,1fr)_5.5rem] gap-3 px-1 text-xs font-medium text-muted-foreground sm:grid"
          >
            <span>Código</span>
            <span>Descripción</span>
          </div>
          <ul className="space-y-3">
            {rows.map((row, index) => {
              const problem = showProblems ? problems[index] ?? {} : {};
              return (
                <li
                  key={row.key}
                  className="grid grid-cols-1 gap-2 rounded-xl border border-border p-3 sm:grid-cols-[8rem_minmax(0,1fr)_5.5rem] sm:items-start sm:gap-3 sm:border-0 sm:p-0"
                >
                  <div className="space-y-1">
                    <label htmlFor={`${row.key}-codigo`} className="text-xs text-muted-foreground sm:sr-only">
                      Código de la actividad {index + 1}
                    </label>
                    <Input
                      id={`${row.key}-codigo`}
                      inputMode="numeric"
                      autoComplete="off"
                      maxLength={8}
                      placeholder="47411"
                      value={row.codigo}
                      disabled={!canEdit}
                      aria-invalid={!!problem.codigo}
                      aria-describedby={problem.codigo ? `${row.key}-codigo-error` : undefined}
                      onChange={(event) => update(row.key, 'codigo', onlyDigits(event.target.value, 8))}
                    />
                    {problem.codigo && (
                      <p id={`${row.key}-codigo-error`} className="text-xs text-destructive">
                        {problem.codigo}
                      </p>
                    )}
                  </div>
                  <div className="space-y-1">
                    <label htmlFor={`${row.key}-descripcion`} className="text-xs text-muted-foreground sm:sr-only">
                      Descripción de la actividad {index + 1}
                    </label>
                    <Input
                      id={`${row.key}-descripcion`}
                      maxLength={300}
                      placeholder="Comercio al por menor de electrodomésticos"
                      value={row.descripcion}
                      disabled={!canEdit}
                      aria-invalid={!!problem.descripcion}
                      aria-describedby={problem.descripcion ? `${row.key}-descripcion-error` : undefined}
                      onChange={(event) => update(row.key, 'descripcion', event.target.value)}
                    />
                    {problem.descripcion && (
                      <p id={`${row.key}-descripcion-error`} className="text-xs text-destructive">
                        {problem.descripcion}
                      </p>
                    )}
                  </div>
                  <div className="flex h-9 items-center justify-end gap-1">
                    {index === 0 ? (
                      <Badge variant="secondary">Principal</Badge>
                    ) : (
                      canEdit && (
                        <Button
                          type="button"
                          variant="ghost"
                          size="icon-sm"
                          aria-label={`Hacer principal la actividad ${index + 1}`}
                          title="Hacer principal"
                          onClick={() => onChange(makePrincipal(rows, row.key))}
                        >
                          <Star aria-hidden />
                        </Button>
                      )
                    )}
                    {canEdit && (
                      <Button
                        type="button"
                        variant="ghost"
                        size="icon-sm"
                        className="text-muted-foreground hover:text-destructive"
                        aria-label={`Quitar la actividad ${index + 1}`}
                        title="Quitar"
                        onClick={() => onChange(rows.filter((item) => item.key !== row.key))}
                      >
                        <Trash2 aria-hidden />
                      </Button>
                    )}
                  </div>
                </li>
              );
            })}
          </ul>
        </div>
      )}

      {canEdit && (
        <Button type="button" variant="outline" size="sm" onClick={add}>
          <Plus aria-hidden />
          Agregar actividad
        </Button>
      )}
    </section>
  );
}
