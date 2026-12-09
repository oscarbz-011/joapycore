'use client';

import { useState } from 'react';
import type { Branch } from '@/lib/api/branches';
import { Button } from '@/components/ui/button';
import { Checkbox } from '@/components/ui/checkbox';
import { Label } from '@/components/ui/label';

interface Props {
  branches: Branch[];
  isLoading: boolean;
  /** La sucursal del usuario: la ve siempre. */
  ownBranchId: string | null;
  visibleBranchIds: string[];
  onSave: (branchIds: string[]) => void;
  saving: boolean;
}

const sameSet = (a: Iterable<string>, b: Iterable<string>) =>
  JSON.stringify([...a].sort()) === JSON.stringify([...b].sort());

export function VisibleBranchesSection({
  branches,
  isLoading,
  ownBranchId,
  visibleBranchIds,
  onSave,
  saving,
}: Props) {
  const [selected, setSelected] = useState(() => new Set(visibleBranchIds));
  const others = branches.filter((b) => b.id !== ownBranchId);
  const own = branches.find((b) => b.id === ownBranchId);
  // Una sucursal dada de baja sigue a la vista mientras esté asignada.
  const offered = others.filter((b) => b.isActive || selected.has(b.id));

  const toggle = (id: string) =>
    setSelected((prev) => {
      const next = new Set(prev);
      if (!next.delete(id)) next.add(id);
      return next;
    });

  return (
    <div className="border-b border-border px-6 py-4">
      <p className="text-sm font-semibold text-foreground">Sucursales que ve</p>
      <p className="mt-1 text-xs text-muted-foreground">
        Para los permisos que muestran solo lo de sus sucursales.
        {own ? ` Siempre ve la suya, ${own.name}.` : ' No tiene una sucursal asignada.'}
      </p>
      {isLoading ? (
        <p className="mt-3 text-sm text-muted-foreground/60">Cargando sucursales…</p>
      ) : offered.length === 0 ? (
        <p className="mt-3 text-sm text-muted-foreground/60">No hay otras sucursales para agregar</p>
      ) : (
        <div className="mt-3 space-y-2">
          {offered.map((branch) => (
            <div key={branch.id} className="flex items-center gap-2.5">
              <Checkbox
                id={`visible-branch-${branch.id}`}
                checked={selected.has(branch.id)}
                onCheckedChange={() => toggle(branch.id)}
              />
              <Label htmlFor={`visible-branch-${branch.id}`} className="font-normal text-muted-foreground">
                {branch.name}
                {!branch.isActive && ' (inactiva)'}
              </Label>
            </div>
          ))}
        </div>
      )}
      {!sameSet(selected, visibleBranchIds) && (
        <Button
          type="button"
          size="sm"
          className="mt-3 w-full"
          disabled={saving}
          onClick={() => onSave([...selected])}
        >
          {saving ? 'Guardando…' : 'Guardar sucursales'}
        </Button>
      )}
    </div>
  );
}
