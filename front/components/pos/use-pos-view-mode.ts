'use client';

import { useCallback, useSyncExternalStore } from 'react';
import { resolvePosViewMode, type PosViewMode } from '@/lib/pos-view-mode';

const STORAGE_KEY = 'joappy-pos-view';
const TOUCH_QUERY = '(pointer: coarse)';
const listeners = new Set<() => void>();

function subscribe(onChange: () => void) {
  listeners.add(onChange);
  const media = window.matchMedia(TOUCH_QUERY);
  media.addEventListener('change', onChange);
  window.addEventListener('storage', onChange);
  return () => {
    listeners.delete(onChange);
    media.removeEventListener('change', onChange);
    window.removeEventListener('storage', onChange);
  };
}

const readDevice = () => `${localStorage.getItem(STORAGE_KEY) ?? ''}|${window.matchMedia(TOUCH_QUERY).matches}`;

/** Vista del POS en este equipo; la elección del cajero queda guardada en el navegador. */
export function usePosViewMode(fixed: PosViewMode | null | undefined) {
  const device = useSyncExternalStore(subscribe, readDevice, () => '|false');
  const [chosen, touch] = device.split('|');
  const resolved = resolvePosViewMode({ fixed, chosen, touchDevice: touch === 'true' });

  const choose = useCallback((mode: PosViewMode) => {
    localStorage.setItem(STORAGE_KEY, mode);
    listeners.forEach((notify) => notify());
  }, []);

  return { ...resolved, choose };
}
