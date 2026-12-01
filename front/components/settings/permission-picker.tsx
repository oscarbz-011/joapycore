'use client';

import { useState } from 'react';
import { ChevronDown, ChevronRight } from 'lucide-react';
import { Checkbox } from '@/components/ui/checkbox';
import { canGrant } from '@/lib/account-policy';
import { PERMISSION_GROUPS } from '@/lib/permissions';

interface Props {
  /** Lo que ya dan los roles: se ve marcado y no se puede quitar. */
  rolePermissions: readonly string[];
  selected: ReadonlySet<string>;
  onToggle: (key: string) => void;
  /** Los permisos de quien está eligiendo: no puede dar otros. */
  held: readonly string[];
  /** Los que la cuenta ya tenía: se pueden quitar aunque no se puedan dar. */
  current?: readonly string[];
}

/** Permisos extra sobre los de los roles, agrupados por módulo. */
export function PermissionPicker({ rolePermissions, selected, onToggle, held, current = [] }: Props) {
  const [openGroups, setOpenGroups] = useState<Set<string>>(new Set());

  const toggleGroup = (module: string) =>
    setOpenGroups((prev) => {
      const next = new Set(prev);
      if (!next.delete(module)) next.add(module);
      return next;
    });

  return (
    <div className="space-y-1">
      {PERMISSION_GROUPS.map((group) => {
        const isOpen = openGroups.has(group.module);
        const extras = group.permissions.filter((p) => selected.has(p.key)).length;
        return (
          <div key={group.module} className="rounded-lg border border-border">
            <button
              type="button"
              onClick={() => toggleGroup(group.module)}
              aria-expanded={isOpen}
              className="flex w-full items-center justify-between px-3 py-2 text-left"
            >
              <span className="text-sm font-medium text-muted-foreground">{group.label}</span>
              <span className="flex items-center gap-2">
                {extras > 0 && (
                  <span className="rounded-full bg-primary px-1.5 py-0.5 text-xs font-medium text-primary-foreground">
                    +{extras}
                  </span>
                )}
                {isOpen ? (
                  <ChevronDown size={14} className="text-muted-foreground/60" aria-hidden />
                ) : (
                  <ChevronRight size={14} className="text-muted-foreground/60" aria-hidden />
                )}
              </span>
            </button>
            {isOpen && (
              <div className="space-y-1.5 border-t border-border px-3 py-2">
                {group.permissions.map((perm) => {
                  const fromRole = rolePermissions.includes(perm.key);
                  const isExtra = selected.has(perm.key);
                  const blocked = !fromRole && !current.includes(perm.key) && !canGrant(held, [perm.key]);
                  return (
                    <label
                      key={perm.key}
                      className={`flex items-center gap-2.5 ${fromRole || blocked ? 'opacity-60' : 'cursor-pointer'}`}
                    >
                      <Checkbox
                        checked={fromRole || isExtra}
                        disabled={fromRole || blocked}
                        onCheckedChange={() => onToggle(perm.key)}
                      />
                      <span className="flex-1 text-sm text-muted-foreground">{perm.label}</span>
                      {fromRole && <span className="text-xs text-muted-foreground/60">por rol</span>}
                      {blocked && <span className="text-xs text-muted-foreground/60">no lo tenés</span>}
                      {!fromRole && isExtra && (
                        <span className="text-xs text-emerald-600 dark:text-emerald-400">extra</span>
                      )}
                    </label>
                  );
                })}
              </div>
            )}
          </div>
        );
      })}
    </div>
  );
}
