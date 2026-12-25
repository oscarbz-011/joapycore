'use client';

import { useEffect, useId, useRef, useState } from 'react';
import { ChevronDown, Plus, Search, X } from 'lucide-react';
import { cn } from '@/lib/utils';
import { TruncatedText } from '@/components/truncated-text';

/** Mismo aspecto que Input y SelectTrigger: redondeado, relleno y sin borde. */
export const FIELD_CLS =
  'flex h-9 w-full min-w-0 items-center gap-2 rounded-3xl border border-transparent bg-input/50 px-3 text-sm transition-[color,box-shadow,background-color]';

/** Mismo panel que SelectContent: redondeado, translúcido y con sombra. */
export const PANEL_CLS =
  'relative isolate z-50 overflow-hidden rounded-3xl bg-popover/70 p-1.5 text-popover-foreground shadow-lg ring-1 ring-foreground/5 before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:rounded-[inherit] before:backdrop-blur-2xl before:backdrop-saturate-150 dark:ring-foreground/10';

const MAX_SHOWN = 60;

export const searchText = (text: string) =>
  text.normalize('NFD').replace(/[\u0300-\u036f]/g, '').toLowerCase();

interface SearchSelectProps<T> {
  items: T[];
  value: string;
  onChange: (id: string, item: T | null) => void;
  getKey: (item: T) => string;
  getLabel: (item: T) => string;
  getDescription?: (item: T) => string | null | undefined;
  /** Por defecto busca en la etiqueta y la descripción, sin importar mayúsculas ni tildes. */
  filterFn?: (item: T, query: string) => boolean;
  placeholder?: string;
  emptyMessage?: string;
  /** Recibe lo que se estaba buscando, para no tener que tipearlo de nuevo. */
  onCreate?: (query: string) => void;
  createLabel?: string;
  disabled?: boolean;
  required?: boolean;
  /**
   * Enter con lo escrito (un lector de código de barras termina así). True si
   * lo resolvió: se limpia la búsqueda.
   */
  onEnter?: (query: string) => boolean;
  /** Sigue abierto después de elegir, para cargar varios seguidos. */
  stayOpen?: boolean;
  /** Nombre accesible del campo cuando su rótulo no está asociado. */
  ariaLabel?: string;
  /** Sin la cruz para dejarlo vacío (campos obligatorios con valor por defecto). */
  clearable?: boolean;
  className?: string;
}

export function SearchSelect<T>({
  items,
  value,
  onChange,
  getKey,
  getLabel,
  getDescription,
  filterFn,
  placeholder = 'Buscar...',
  emptyMessage = 'Sin resultados',
  onCreate,
  createLabel = 'Crear nuevo',
  disabled,
  required,
  onEnter,
  stayOpen,
  ariaLabel,
  clearable = true,
  className,
}: SearchSelectProps<T>) {
  const [query, setQuery] = useState('');
  const [open, setOpen] = useState(false);
  const [active, setActive] = useState(0);
  const listboxId = useId();
  const containerRef = useRef<HTMLDivElement>(null);
  const triggerRef = useRef<HTMLDivElement>(null);
  const inputRef = useRef<HTMLInputElement>(null);

  const selected = value ? items.find((i) => getKey(i) === value) ?? null : null;
  const matches =
    filterFn ??
    ((item: T, q: string) =>
      searchText(`${getLabel(item)} ${getDescription?.(item) ?? ''}`).includes(searchText(q.trim())));
  const filtered = (query.trim() ? items.filter((i) => matches(i, query)) : items).slice(0, MAX_SHOWN);
  const optionId = (index: number) => `${listboxId}-${index}`;

  useEffect(() => {
    function onMouseDown(e: MouseEvent) {
      if (!containerRef.current?.contains(e.target as Node)) close();
    }
    document.addEventListener('mousedown', onMouseDown);
    return () => document.removeEventListener('mousedown', onMouseDown);
  }, []);

  useEffect(() => {
    if (open) inputRef.current?.focus();
  }, [open]);

  function openList() {
    if (disabled) return;
    const current = selected ? filtered.findIndex((i) => getKey(i) === value) : -1;
    setActive(Math.max(0, current));
    setOpen(true);
  }

  function close(refocus = false) {
    setOpen(false);
    setQuery('');
    if (refocus) triggerRef.current?.focus();
  }

  function handleSelect(item: T) {
    onChange(getKey(item), item);
    setQuery('');
    if (!stayOpen) close(true);
  }

  function handleInputKeyDown(e: React.KeyboardEvent<HTMLInputElement>) {
    if (e.key === 'ArrowDown' || e.key === 'ArrowUp') {
      e.preventDefault();
      const step = e.key === 'ArrowDown' ? 1 : -1;
      setActive((i) => (filtered.length ? (i + step + filtered.length) % filtered.length : 0));
    } else if (e.key === 'Enter') {
      // Sin esto, Enter enviaría el formulario que contiene al selector.
      e.preventDefault();
      if (onEnter?.(query)) {
        setQuery('');
        return;
      }
      const item = filtered[active];
      if (item) handleSelect(item);
    } else if (e.key === 'Escape') {
      // Que no cierre también el diálogo que contiene al selector.
      e.stopPropagation();
      close(true);
    } else if (e.key === 'Tab') {
      close();
    }
  }

  function handleTriggerKeyDown(e: React.KeyboardEvent<HTMLDivElement>) {
    if (open) return;
    if (e.key === 'Enter' || e.key === ' ' || e.key === 'ArrowDown') {
      e.preventDefault();
      openList();
    }
  }

  function handleClear(e: React.MouseEvent) {
    e.stopPropagation();
    onChange('', null);
    setQuery('');
  }

  return (
    <div ref={containerRef} className={cn('relative', className)}>
      <div
        ref={triggerRef}
        role="combobox"
        tabIndex={disabled || open ? -1 : 0}
        aria-expanded={open}
        aria-controls={listboxId}
        aria-haspopup="listbox"
        aria-label={ariaLabel}
        aria-disabled={disabled || undefined}
        onClick={() => !open && openList()}
        onKeyDown={handleTriggerKeyDown}
        className={cn(
          FIELD_CLS,
          'outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30',
          open && 'border-ring ring-3 ring-ring/30',
          disabled ? 'cursor-not-allowed opacity-50' : 'cursor-pointer',
        )}
      >
        {open ? (
          <>
            <Search size={14} className="shrink-0 text-muted-foreground" aria-hidden />
            <input
              ref={inputRef}
              className="min-w-0 flex-1 bg-transparent text-foreground outline-none placeholder:text-muted-foreground"
              placeholder={placeholder}
              aria-label={ariaLabel}
              aria-controls={listboxId}
              aria-activedescendant={filtered[active] ? optionId(active) : undefined}
              value={query}
              onChange={(e) => {
                setQuery(e.target.value);
                setActive(0);
              }}
              onKeyDown={handleInputKeyDown}
              onClick={(e) => e.stopPropagation()}
            />
          </>
        ) : selected ? (
          <>
            <TruncatedText text={getLabel(selected)} className="flex-1 text-foreground" />
            {!disabled && clearable ? (
              <button
                type="button"
                aria-label="Quitar la selección"
                onClick={handleClear}
                className="shrink-0 rounded-full text-muted-foreground hover:text-foreground"
              >
                <X size={14} />
              </button>
            ) : (
              <ChevronDown size={14} className="shrink-0 text-muted-foreground" aria-hidden />
            )}
          </>
        ) : (
          <>
            <span className="flex-1 truncate text-muted-foreground">{placeholder}</span>
            <ChevronDown size={14} className="shrink-0 text-muted-foreground" aria-hidden />
          </>
        )}
        {required && (
          <input
            tabIndex={-1}
            required
            value={value}
            onChange={() => {}}
            className="absolute h-0 w-0 opacity-0"
            aria-hidden
          />
        )}
      </div>

      {open && (
        <div className={cn(PANEL_CLS, 'absolute mt-1 w-full')}>
          <ul id={listboxId} role="listbox" className="max-h-56 overflow-y-auto">
            {filtered.length === 0 ? (
              <li className="px-3 py-2 text-sm text-muted-foreground">{emptyMessage}</li>
            ) : (
              filtered.map((item, index) => {
                const key = getKey(item);
                const description = getDescription?.(item);
                return (
                  <li
                    key={key}
                    id={optionId(index)}
                    role="option"
                    aria-selected={key === value}
                    onMouseDown={(e) => {
                      e.preventDefault();
                      handleSelect(item);
                    }}
                    onMouseEnter={() => setActive(index)}
                    className={cn(
                      'cursor-pointer rounded-2xl px-3 py-2',
                      index === active && 'bg-foreground/10',
                      key === value && 'font-medium',
                    )}
                  >
                    <TruncatedText text={getLabel(item)} className="text-sm font-medium text-foreground" />
                    {description && <p className="truncate text-xs text-muted-foreground">{description}</p>}
                  </li>
                );
              })
            )}
          </ul>

          {onCreate && (
            <div className="mt-1 border-t border-foreground/5 pt-1">
              <button
                type="button"
                onMouseDown={(e) => {
                  e.preventDefault();
                  const typed = query;
                  close();
                  onCreate(typed);
                }}
                className="flex w-full items-center gap-1.5 rounded-2xl px-3 py-2 text-sm font-medium text-muted-foreground hover:bg-foreground/10 hover:text-foreground"
              >
                <Plus size={14} aria-hidden />
                {createLabel}
              </button>
            </div>
          )}
        </div>
      )}
    </div>
  );
}
