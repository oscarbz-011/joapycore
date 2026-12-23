'use client';

import { Maximize2, Minimize2 } from 'lucide-react';
import { Button } from '@/components/ui/button';

export function PosFullscreenButton({ on, onToggle }: Readonly<{ on: boolean; onToggle: () => void }>) {
  return (
    <Button
      type="button"
      variant="outline"
      aria-pressed={on}
      title={on ? 'Salir de pantalla completa (Esc)' : 'Mostrar solo el POS, sin el menú'}
      onClick={onToggle}
    >
      {on ? <Minimize2 size={15} /> : <Maximize2 size={15} />}
      {on ? 'Salir de pantalla completa' : 'Pantalla completa'}
    </Button>
  );
}
