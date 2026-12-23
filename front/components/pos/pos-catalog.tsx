'use client';

import { useState } from 'react';
import { PackageSearch, ScanBarcode } from 'lucide-react';
import type { ProductWithStock } from '@/lib/api/inventory';
import { ALL_CATEGORIES, catalogCategories, filterCatalog } from '@/lib/pos-catalog';
import { formatGs } from '@/lib/pos-checkout';
import type { PosViewMode } from '@/lib/pos-view-mode';
import { formatQty } from '@/lib/quantity';
import { usePagination } from '@/lib/use-pagination';
import { TablePagination } from '@/components/table-pagination';
import { Button } from '@/components/ui/button';
import { Input } from '@/components/ui/input';
import { cn } from '@/lib/utils';

const PAGE_SIZE: Record<PosViewMode, number> = { TOUCH: 12, DESKTOP: 24 };

export function PosCatalog({
  products,
  isLoading,
  mode,
  onAdd,
  onBarcode,
}: Readonly<{
  products: readonly ProductWithStock[];
  isLoading: boolean;
  mode: PosViewMode;
  onAdd: (product: ProductWithStock) => void;
  /** Agrega el producto de ese código; false si no es un código conocido. */
  onBarcode: (code: string) => boolean;
}>) {
  const touch = mode === 'TOUCH';
  const [category, setCategory] = useState(ALL_CATEGORIES);
  const [search, setSearch] = useState('');
  const sellable = products.filter((p) => p.stock > 0);
  const categories = catalogCategories(sellable);
  const visible = filterCatalog(sellable, category, search);
  const { items, controls } = usePagination(visible, PAGE_SIZE[mode]);

  function handleEnter() {
    const code = search.trim();
    if (!code) return;
    if (onBarcode(code)) {
      setSearch('');
      return;
    }
    if (visible.length === 1) {
      onAdd(visible[0]);
      setSearch('');
    }
  }

  return (
    <div className="space-y-3">
      <div className="relative">
        <ScanBarcode
          size={touch ? 20 : 16}
          className="pointer-events-none absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground"
        />
        <Input
          aria-label="Buscar producto o leer código de barras"
          placeholder="Buscar por nombre o modelo, o leer el código de barras…"
          value={search}
          onChange={(e) => {
            setSearch(e.target.value);
            controls.onPage(1);
          }}
          onKeyDown={(e) => {
            if (e.key === 'Enter') {
              e.preventDefault();
              handleEnter();
            }
          }}
          className={cn('pl-10', touch && 'h-12 text-base')}
        />
      </div>

      {categories.length > 1 && (
        <div role="tablist" aria-label="Categorías" className="flex gap-2 overflow-x-auto pb-1">
          {[{ id: ALL_CATEGORIES, name: 'Todos', count: sellable.length }, ...categories].map((c) => (
            <Button
              key={c.id}
              type="button"
              role="tab"
              aria-selected={category === c.id}
              variant={category === c.id ? 'default' : 'outline'}
              size="sm"
              className={cn('shrink-0', touch && 'h-11 px-4 text-base')}
              onClick={() => {
                setCategory(c.id);
                controls.onPage(1);
              }}
            >
              {c.name}
              <span className="ml-1 opacity-60">{c.count}</span>
            </Button>
          ))}
        </div>
      )}

      {isLoading ? (
        <div className={cn('grid gap-2', touch ? 'grid-cols-2 sm:grid-cols-3' : 'grid-cols-2 sm:grid-cols-4')}>
          {Array.from({ length: 6 }, (_, i) => (
            <div key={i} className={cn('animate-pulse rounded-xl bg-muted/30', touch ? 'h-28' : 'h-20')} />
          ))}
        </div>
      ) : visible.length === 0 ? (
        <div className="flex flex-col items-center justify-center rounded-[14px] border border-dashed border-border py-14 text-center">
          <PackageSearch size={28} className="mb-2 text-muted-foreground/60" />
          <p className="text-sm text-muted-foreground">
            {sellable.length === 0 ? 'No hay productos con stock para vender en el POS' : 'Ningún producto coincide'}
          </p>
        </div>
      ) : (
        <>
          <ul
            aria-label="Productos"
            className={cn(
              'grid gap-2',
              touch ? 'grid-cols-2 sm:grid-cols-3 2xl:grid-cols-4' : 'grid-cols-2 sm:grid-cols-3 xl:grid-cols-4',
            )}
          >
            {items.map((product) => (
              <li key={product.id}>
                <Button
                  type="button"
                  variant="outline"
                  onClick={() => onAdd(product)}
                  className={cn(
                    'h-full w-full flex-col items-start justify-between gap-2 whitespace-normal text-left',
                    touch ? 'min-h-28 p-4' : 'min-h-20 p-3',
                  )}
                >
                  <span className={cn('line-clamp-2 font-medium text-foreground', touch ? 'text-base' : 'text-sm')}>
                    {product.name}
                  </span>
                  <span className="flex w-full items-end justify-between gap-2">
                    <span className={cn('font-semibold text-primary', touch ? 'text-base' : 'text-sm')}>
                      {formatGs(product.salePrice ?? 0)}
                    </span>
                    <span className="whitespace-nowrap text-xs font-normal text-muted-foreground">
                      Stock {formatQty(product.stock)}
                    </span>
                  </span>
                </Button>
              </li>
            ))}
          </ul>
          {controls.pageCount > 1 && <TablePagination {...controls} label="productos" />}
        </>
      )}
    </div>
  );
}
