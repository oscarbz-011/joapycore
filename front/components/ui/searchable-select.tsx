"use client"

import * as React from "react"
import { Combobox } from "@base-ui/react/combobox"
import { CheckIcon, ChevronDownIcon, SearchIcon } from "lucide-react"

import { cn } from "@/lib/utils"

export interface SearchableOption {
  value: string
  label: string
}

export interface SearchableGroup {
  label: string
  options: SearchableOption[]
}

interface SearchableSelectProps {
  groups: SearchableGroup[]
  value: string
  onValueChange: (value: string) => void
  placeholder: string
  searchPlaceholder: string
  emptyText: string
  "aria-label": string
  className?: string
  disabled?: boolean
}

const normalize = (text: string) =>
  text
    .normalize("NFD")
    .replace(/[̀-ͯ]/g, "")
    .toLowerCase()

export const matchesOption = (option: SearchableOption, query: string) =>
  normalize(option.label).includes(normalize(query.trim()))

function SearchableSelect({
  groups,
  value,
  onValueChange,
  placeholder,
  searchPlaceholder,
  emptyText,
  "aria-label": ariaLabel,
  className,
  disabled,
}: Readonly<SearchableSelectProps>) {
  const items = React.useMemo(
    () => groups.filter((g) => g.options.length > 0).map((g) => ({ value: g.label, items: g.options })),
    [groups]
  )
  const selected = React.useMemo(
    () => groups.flatMap((g) => g.options).find((o) => o.value === value) ?? null,
    [groups, value]
  )

  return (
    <Combobox.Root
      items={items}
      value={selected}
      onValueChange={(option: SearchableOption | null) => onValueChange(option?.value ?? "")}
      isItemEqualToValue={(a: SearchableOption, b: SearchableOption) => a.value === b.value}
      filter={matchesOption}
      autoHighlight
      disabled={disabled}
    >
      <Combobox.Trigger
        data-slot="searchable-select-trigger"
        aria-label={ariaLabel}
        className={cn(
          "flex h-9 w-full items-center justify-between gap-1.5 rounded-3xl border border-transparent bg-input/50 px-3 py-2 text-sm whitespace-nowrap transition-[color,box-shadow,background-color] outline-none focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30 disabled:cursor-not-allowed disabled:opacity-50",
          className
        )}
      >
        <span className={cn("flex-1 truncate text-left", !selected && "text-muted-foreground")}>
          {selected ? selected.label : placeholder}
        </span>
        <ChevronDownIcon className="pointer-events-none size-4 shrink-0 text-muted-foreground" />
      </Combobox.Trigger>
      <Combobox.Portal>
        <Combobox.Positioner align="start" sideOffset={4} className="isolate z-50">
          <Combobox.Popup
            data-slot="searchable-select-content"
            aria-label={ariaLabel}
            className="relative isolate z-50 flex max-h-[min(24rem,var(--available-height))] w-(--anchor-width) min-w-64 origin-(--transform-origin) flex-col overflow-hidden rounded-3xl bg-popover/70 text-popover-foreground shadow-lg ring-1 ring-foreground/5 before:pointer-events-none before:absolute before:inset-0 before:-z-1 before:rounded-[inherit] before:backdrop-blur-2xl before:backdrop-saturate-150 dark:ring-foreground/10"
          >
            <div className="flex items-center gap-2 border-b border-border px-3">
              <SearchIcon className="size-4 shrink-0 text-muted-foreground" aria-hidden="true" />
              <Combobox.Input
                placeholder={searchPlaceholder}
                className="h-10 w-full bg-transparent text-sm outline-none placeholder:text-muted-foreground"
              />
            </div>
            <Combobox.Empty>
              <p className="px-3 py-4 text-sm text-muted-foreground">{emptyText}</p>
            </Combobox.Empty>
            <Combobox.List className="flex-1 overflow-y-auto overscroll-contain p-1.5 scroll-py-1.5 empty:p-0">
              {(group: { value: string; items: SearchableOption[] }) => (
                <Combobox.Group key={group.value} items={group.items} className="pb-1.5 last:pb-0">
                  <Combobox.GroupLabel className="px-3 py-2.5 text-xs text-muted-foreground">
                    {group.value}
                  </Combobox.GroupLabel>
                  <Combobox.Collection>
                    {(option: SearchableOption) => (
                      <Combobox.Item
                        key={option.value}
                        value={option}
                        className="relative flex w-full cursor-default items-center rounded-2xl py-2 pr-8 pl-3 text-sm font-medium outline-hidden select-none data-highlighted:bg-foreground/10"
                      >
                        {option.label}
                        <Combobox.ItemIndicator className="pointer-events-none absolute right-2 flex size-4 items-center justify-center">
                          <CheckIcon className="size-4" />
                        </Combobox.ItemIndicator>
                      </Combobox.Item>
                    )}
                  </Combobox.Collection>
                </Combobox.Group>
              )}
            </Combobox.List>
          </Combobox.Popup>
        </Combobox.Positioner>
      </Combobox.Portal>
    </Combobox.Root>
  )
}

export { SearchableSelect }
