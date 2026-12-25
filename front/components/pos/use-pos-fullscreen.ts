'use client';

import { useCallback, useEffect, useState } from 'react';

/** Exits the browser full screen if the POS put it there. */
function leaveBrowserFullscreen() {
  if (typeof document !== 'undefined' && document.fullscreenElement) {
    void document.exitFullscreen().catch(() => undefined);
  }
}

/**
 * Pantalla completa del POS: oculta el menú y la barra superior y, si el
 * navegador lo permite, ocupa toda la pantalla. Salir con Esc también la apaga.
 */
export function usePosFullscreen() {
  const [on, setOn] = useState(false);

  useEffect(() => {
    const onChange = () => {
      if (!document.fullscreenElement) setOn(false);
    };
    document.addEventListener('fullscreenchange', onChange);
    return () => {
      document.removeEventListener('fullscreenchange', onChange);
      leaveBrowserFullscreen();
    };
  }, []);

  const enter = useCallback(() => {
    setOn(true);
    // Sin soporte (por ejemplo, Safari en iPhone) igual se ocultan el menú y la barra.
    void document.documentElement.requestFullscreen?.().catch(() => undefined);
  }, []);

  const exit = useCallback(() => {
    setOn(false);
    leaveBrowserFullscreen();
  }, []);

  return { on, enter, exit, toggle: on ? exit : enter };
}

export type PosFullscreen = ReturnType<typeof usePosFullscreen>;
