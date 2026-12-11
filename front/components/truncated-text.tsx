'use client';

import { useRef, useState } from 'react';
import { Tooltip, TooltipContent, TooltipTrigger } from '@/components/ui/tooltip';
import { isTruncated } from '@/lib/truncation';
import { cn } from '@/lib/utils';

/** Una línea recortada con "…" que muestra el texto completo al pasar el mouse. */
export function TruncatedText({ text, className }: { text: string; className?: string }) {
  const ref = useRef<HTMLSpanElement>(null);
  const [open, setOpen] = useState(false);
  return (
    <Tooltip open={open} onOpenChange={(next) => setOpen(next && isTruncated(ref.current))}>
      <TooltipTrigger
        delay={300}
        render={<span ref={ref} />}
        className={cn('block min-w-0 truncate', className)}
      >
        {text}
      </TooltipTrigger>
      <TooltipContent>{text}</TooltipContent>
    </Tooltip>
  );
}
