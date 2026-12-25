'use client';

import { Monitor, Pointer } from 'lucide-react';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { POS_VIEW_MODE_LABELS, type PosViewMode } from '@/lib/pos-view-mode';

const ICONS = { TOUCH: Pointer, DESKTOP: Monitor } as const;

export function PosViewSwitch({
  mode,
  locked,
  onChange,
}: Readonly<{ mode: PosViewMode; locked: boolean; onChange: (mode: PosViewMode) => void }>) {
  if (locked) {
    return (
      <Badge variant="outline" title="La vista está fijada en la configuración de la caja">
        Vista {POS_VIEW_MODE_LABELS[mode].toLowerCase()}
      </Badge>
    );
  }
  return (
    <div role="group" aria-label="Vista del POS" className="inline-flex rounded-lg border border-border p-0.5">
      {(['TOUCH', 'DESKTOP'] as const).map((option) => {
        const Icon = ICONS[option];
        return (
          <Button
            key={option}
            type="button"
            size="sm"
            variant={mode === option ? 'secondary' : 'ghost'}
            aria-pressed={mode === option}
            onClick={() => onChange(option)}
          >
            <Icon size={14} /> {POS_VIEW_MODE_LABELS[option]}
          </Button>
        );
      })}
    </div>
  );
}
