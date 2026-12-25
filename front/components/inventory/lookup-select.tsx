'use client';

import { useState } from 'react';
import { useMutation, useQueryClient } from '@tanstack/react-query';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { SearchSelect } from '@/app/(dashboard)/dashboard/components/search-select';
import { apiErrorMessage } from '@/lib/api/api-error';
import {
  activeLookups,
  lookupMatches,
  resolveNewLookup,
  type Lookup,
} from '@/lib/inventory-lookup';
import { usePermission } from '@/lib/permissions';

interface LookupSelectProps {
  /** "Categoría", "Marca": rotula el campo y los textos de alta. */
  label: string;
  required?: boolean;
  items: readonly Lookup[];
  loading?: boolean;
  value: string;
  onChange: (id: string) => void;
  /** Alta en el momento; solo se ofrece a quien tiene `managePermission`. */
  create: (name: string) => Promise<Lookup>;
  managePermission: string;
  queryKey: readonly string[];
  disabled?: boolean;
}

/** Selector de categoría o marca que permite dar de alta una sin salir del formulario. */
export function LookupSelect({
  label,
  required,
  items,
  loading,
  value,
  onChange,
  create,
  managePermission,
  queryKey,
  disabled,
}: LookupSelectProps) {
  const queryClient = useQueryClient();
  const canManage = usePermission(managePermission);
  const [adding, setAdding] = useState(false);
  const [name, setName] = useState('');
  const [error, setError] = useState('');

  const lower = label.toLowerCase();
  function close() {
    setAdding(false);
    setName('');
    setError('');
  }

  const mutation = useMutation({
    mutationFn: () => create(name.trim()),
    onSuccess: async (created) => {
      await queryClient.invalidateQueries({ queryKey: [...queryKey] });
      onChange(created.id);
      close();
    },
    onError: (err) => setError(apiErrorMessage(err, `No se pudo crear la ${lower}`)),
  });

  function startAdding(query: string) {
    setName(query.trim());
    setAdding(true);
  }

  function add() {
    if (!name.trim() || mutation.isPending) return;
    // Si ya existe, alcanza con elegirla.
    const resolved = resolveNewLookup(items, name, label);
    if (resolved.action === 'select') {
      onChange(resolved.id);
      close();
      return;
    }
    if (resolved.action === 'inactive') {
      setError(resolved.message);
      return;
    }
    setError('');
    mutation.mutate();
  }

  return (
    <div className="space-y-1.5">
      <Label>
        {label}
        {required ? ' *' : ''}
      </Label>

      {adding ? (
        <>
          <div className="flex items-center gap-1.5">
            <Input
              autoFocus
              aria-label={`Nombre de la nueva ${lower}`}
              placeholder={`Nueva ${lower}...`}
              value={name}
              disabled={mutation.isPending}
              onChange={(e) => setName(e.target.value)}
              onKeyDown={(e) => {
                // Enter no debe enviar el formulario que contiene al selector.
                if (e.key === 'Enter') {
                  e.preventDefault();
                  add();
                }
                if (e.key === 'Escape') {
                  e.stopPropagation();
                  close();
                }
              }}
            />
            <Button
              type="button"
              size="sm"
              onClick={add}
              disabled={!name.trim() || mutation.isPending}
            >
              {mutation.isPending ? 'Agregando...' : 'Agregar'}
            </Button>
            <Button
              type="button"
              size="sm"
              variant="ghost"
              onClick={close}
              disabled={mutation.isPending}
            >
              Cancelar
            </Button>
          </div>
          {error && (
            <p role="alert" className="text-xs text-destructive">
              {error}
            </p>
          )}
        </>
      ) : (
        <SearchSelect
          items={activeLookups(items, value)}
          value={value}
          onChange={(id) => onChange(id)}
          getKey={(item) => item.id}
          getLabel={(item) => item.name}
          filterFn={lookupMatches}
          placeholder={loading ? 'Cargando...' : `Buscar ${lower}...`}
          emptyMessage={canManage ? 'No se encontró. Podés crearla abajo.' : 'No se encontró.'}
          onCreate={canManage ? startAdding : undefined}
          createLabel={` Crear ${lower} nueva`}
          required={required}
          disabled={disabled}
          ariaLabel={label}
        />
      )}
    </div>
  );
}
