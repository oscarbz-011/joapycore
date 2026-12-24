'use client';

import { usePermission } from '@/lib/permissions';

import { RequirePermission } from '@/components/require-permission';

import { apiErrorMessage } from '@/lib/api/api-error';

import { useEffect, useState } from 'react';
import { useParams, useRouter } from 'next/navigation';
import { useMutation, useQuery, useQueryClient } from '@tanstack/react-query';
import {
  ArrowLeft, FileSpreadsheet, Link2, Pencil, Search,
  Trash2, TriangleAlert, Unlink, Upload, X,
} from 'lucide-react';
import { NumericInput } from '../../../../../../components/numeric-input';
import {
  procurementApi,
  type CatalogImportResult,
  type CatalogValidity,
  type SupplierCatalogItem,
} from '../../../../../../lib/api/procurement';
import { CatalogImportDialog } from '@/components/procurement/catalog-import-dialog';
import { CatalogMapDialog } from '@/components/procurement/catalog-map-dialog';
import { TierRows } from '@/components/procurement/tier-rows';
import { ValidityFields } from '@/components/procurement/validity-fields';
import { SupplierSummary } from '@/components/procurement/supplier-summary';
import { Badge } from '@/components/ui/badge';
import { Button } from '@/components/ui/button';
import { Card } from '@/components/ui/card';
import {
  Dialog, DialogContent, DialogHeader, DialogTitle,
} from '@/components/ui/dialog';
import { Input } from '@/components/ui/input';
import { Label } from '@/components/ui/label';
import { Select, SelectContent, SelectItem, SelectTrigger } from '@/components/ui/select';
import { priceValidity, validityLabel, validityRangeError } from '@/lib/catalog-validity';
import {
  AVAILABILITY_LABEL,
  tierRowsError,
  tierRowsFrom,
  tierRowsTo,
  type SupplierAvailability,
  type TierRow,
} from '@/lib/commercial-terms';
import { formatDatePY } from '@/lib/date';
import { localISODate } from '@/lib/date';
import { cn } from '@/lib/utils';
import { TablePagination } from '@/components/table-pagination';
import { usePagination } from '@/lib/use-pagination';
import { NumericField } from '@/components/numeric-input';
import { numberFromText, textFromNumber } from '@/lib/numeric-format';

// ── Helpers ────────────────────────────────────────────────────────────────────

const NUM_CLS = 'h-9 w-full min-w-0 rounded-3xl border border-transparent bg-input/50 px-3 text-sm outline-none transition-[color,box-shadow,background-color] focus-visible:border-ring focus-visible:ring-3 focus-visible:ring-ring/30';

function fmtGs(n: number) {
  return 'Gs. ' + new Intl.NumberFormat('es-PY').format(Math.round(n));
}

type MapFilter = 'all' | 'unmapped' | 'expired';

const FILTER_LABEL: Record<MapFilter, string> = {
  all: 'Todos los ítems',
  unmapped: 'Solo sin mapear',
  expired: 'Precio vencido',
};

const VALIDITY_CLASS = {
  open: 'text-muted-foreground',
  valid: 'text-foreground',
  upcoming: 'text-muted-foreground',
  expiring: 'font-medium text-warn',
  expired: 'font-medium text-destructive',
} as const;

// ── Editar un ítem del catálogo ────────────────────────────────────────────────

function EditItemDialog({
  item,
  onClose,
}: {
  item: SupplierCatalogItem;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [description, setDescription] = useState(item.description);
  const [price, setPrice] = useState(item.price ?? 0);
  const [unit, setUnit] = useState(item.supplierUnit ?? '');
  const [factor, setFactor] = useState(item.conversionFactor ?? 0);
  const [barcode, setBarcode] = useState(item.barcode ?? '');
  const initialFrom = item.validFrom?.slice(0, 10) ?? '';
  const initialTo = item.validTo?.slice(0, 10) ?? '';
  const [validFrom, setValidFrom] = useState(initialFrom);
  const [validTo, setValidTo] = useState(initialTo);
  const [minQuantity, setMinQuantity] = useState(
    item.minOrderQuantity === null ? '' : String(item.minOrderQuantity),
  );
  const [availability, setAvailability] = useState<SupplierAvailability | ''>(
    item.availability ?? '',
  );
  const [tiers, setTiers] = useState<TierRow[]>(() =>
    tierRowsFrom(item.priceTiers, 'minQuantity', 'price'),
  );
  const [tiersTouched, setTiersTouched] = useState(false);
  const [error, setError] = useState('');
  const rangeError = validityRangeError(validFrom, validTo);
  const tiersError = tierRowsError(tiers);

  const mutation = useMutation({
    mutationFn: () => {
      // Solo se mandan los campos realmente editados: la API no tiene forma de
      // limpiar un campo, así que enviar todo convertiría un precio nulo en 0.
      const dto: Parameters<typeof procurementApi.updateCatalogItem>[1] = {};
      if (description.trim() !== item.description) dto.description = description.trim();
      if (price !== (item.price ?? 0)) dto.price = price;
      if (unit.trim() !== (item.supplierUnit ?? '')) dto.supplierUnit = unit.trim();
      if (factor !== (item.conversionFactor ?? 0)) dto.conversionFactor = factor;
      if (barcode.trim() !== (item.barcode ?? '')) dto.barcode = barcode.trim() || null;
      // La vigencia sí se puede borrar: una fecha quitada viaja como null.
      if (validFrom !== initialFrom) dto.validFrom = validFrom || null;
      if (validTo !== initialTo) dto.validTo = validTo || null;
      const minValue = minQuantity.trim() ? Math.trunc(Number(minQuantity)) : null;
      if (minValue !== item.minOrderQuantity) dto.minOrderQuantity = minValue;
      // Informar la disponibilidad sella la fecha, aunque el valor se repita:
      // por eso se manda solo cuando el usuario la tocó.
      if ((availability || null) !== item.availability) {
        dto.availability = availability || null;
      }
      if (tiersTouched) dto.priceTiers = tierRowsTo(tiers, 'minQuantity', 'price');
      return procurementApi.updateCatalogItem(item.id, dto);
    },
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['supplier-catalog'] });
      onClose();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo guardar el ítem')),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} className="flex max-h-[90vh] flex-col gap-0 sm:max-w-md p-0 overflow-y-auto">
        <DialogHeader className="flex-row items-center justify-between border-b border-border px-5 py-4">
          <DialogTitle>Editar ítem</DialogTitle>
          <Button variant="ghost" size="icon-sm" onClick={onClose}>
            <X size={16} />
          </Button>
        </DialogHeader>

        <form
          onSubmit={(e) => {
            e.preventDefault();
            const minProblem =
              minQuantity.trim() && !(Number(minQuantity) >= 1)
                ? 'La cantidad mínima tiene que ser 1 o más'
                : null;
            const problem = rangeError ?? minProblem ?? tiersError;
            setError(problem ?? '');
            if (!problem) mutation.mutate();
          }}
          className="px-5 py-4 space-y-3"
        >
          <div className="space-y-1.5">
            <Label>Código del proveedor</Label>
            <Input value={item.supplierSku} disabled className="font-mono" />
          </div>

          <div className="space-y-1.5">
            <Label>Descripción</Label>
            <Input value={description} onChange={(e) => setDescription(e.target.value)} />
          </div>

          <div className="space-y-1.5">
            <Label htmlFor="catalog-item-barcode">Código de barras o del fabricante</Label>
            <Input
              id="catalog-item-barcode"
              className="font-mono"
              value={barcode}
              onChange={(e) => setBarcode(e.target.value)}
              placeholder="Opcional"
            />
            <p className="text-xs text-muted-foreground/60">
              Es el mismo en la lista de cualquier proveedor: sirve para reconocer el mismo
              producto en otro catálogo.
            </p>
          </div>

          <div className="space-y-1.5">
            <Label>Precio</Label>
            <NumericInput className={NUM_CLS} value={price} onChange={setPrice} placeholder="0" />
          </div>

          <div className="grid grid-cols-2 gap-3">
            <div className="space-y-1.5">
              <Label>Unidad del proveedor</Label>
              <Input value={unit} onChange={(e) => setUnit(e.target.value)} placeholder="CAJA" />
            </div>
            <div className="space-y-1.5">
              <Label>Factor de conversión</Label>
              <NumericInput className={NUM_CLS} value={factor} decimals={4} onChange={setFactor} placeholder="1" />
            </div>
          </div>
          <p className="text-xs text-muted-foreground/60">
            El factor dice cuántas unidades internas entran en una unidad del proveedor
            (una caja de 12 = factor 12).
          </p>

          <ValidityFields
            idPrefix="catalog-item"
            from={validFrom}
            to={validTo}
            onFromChange={setValidFrom}
            onToChange={setValidTo}
          />
          <p className="text-xs text-muted-foreground/60">
            Hasta cuándo rige este precio. Sin fechas, no vence.
          </p>

          <div className="grid grid-cols-2 gap-3 border-t border-border pt-3">
            <div className="space-y-1.5">
              <Label htmlFor="catalog-item-min">Cantidad mínima</Label>
              <NumericField
                id="catalog-item-min"
                value={numberFromText(minQuantity)}
                onChange={(n) => setMinQuantity(textFromNumber(n))}
                placeholder="Sin mínimo"
              />
            </div>
            <div className="space-y-1.5">
              <Label>Disponibilidad</Label>
              <Select
                value={availability || 'none'}
                onValueChange={(v) =>
                  setAvailability(v && v !== 'none' ? (v as SupplierAvailability) : '')
                }
              >
                <SelectTrigger className="w-full" aria-label="Disponibilidad">
                  <span className="min-w-0 flex-1 truncate text-left text-sm">
                    {availability ? AVAILABILITY_LABEL[availability] : 'Sin dato'}
                  </span>
                </SelectTrigger>
                <SelectContent>
                  <SelectItem value="none">Sin dato</SelectItem>
                  {(Object.keys(AVAILABILITY_LABEL) as SupplierAvailability[]).map((value) => (
                    <SelectItem key={value} value={value}>
                      {AVAILABILITY_LABEL[value]}
                    </SelectItem>
                  ))}
                </SelectContent>
              </Select>
            </div>
          </div>
          {item.availabilityUpdatedAt && (
            <p className="text-xs text-muted-foreground/60">
              Disponibilidad informada el {formatDatePY(item.availabilityUpdatedAt, 'local')}.
            </p>
          )}

          <div className="space-y-1.5">
            <p className="text-sm font-medium text-foreground">Precio por cantidad</p>
            <TierRows
              rows={tiers}
              onChange={(rows) => { setTiers(rows); setTiersTouched(true); }}
              fromLabel="Desde (cantidad)"
              valueLabel="Precio (Gs.)"
              addLabel="Agregar precio por cantidad"
              emptyText="Sin precios por cantidad: rige el precio de lista para cualquier cantidad."
            />
          </div>

          {error && (
            <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
              {error}
            </div>
          )}

          <div className="flex gap-2 pt-1">
            <Button type="button" variant="outline" className="flex-1" onClick={onClose}>
              Cancelar
            </Button>
            <Button type="submit" className="flex-1" disabled={mutation.isPending}>
              {mutation.isPending ? 'Guardando...' : 'Guardar'}
            </Button>
          </div>
        </form>
      </DialogContent>
    </Dialog>
  );
}

// ── Borrar un ítem ─────────────────────────────────────────────────────────────

function DeleteItemDialog({
  item,
  onClose,
}: {
  item: SupplierCatalogItem;
  onClose: () => void;
}) {
  const queryClient = useQueryClient();
  const [error, setError] = useState('');

  const mutation = useMutation({
    mutationFn: () => procurementApi.removeCatalogItem(item.id),
    onSuccess: () => {
      void queryClient.invalidateQueries({ queryKey: ['supplier-catalog'] });
      onClose();
    },
    onError: (err) => setError(apiErrorMessage(err, 'No se pudo eliminar el ítem')),
  });

  return (
    <Dialog open onOpenChange={(open) => { if (!open) onClose(); }}>
      <DialogContent showCloseButton={false} className="sm:max-w-sm">
        <DialogHeader>
          <DialogTitle>Eliminar del catálogo</DialogTitle>
        </DialogHeader>
        <p className="text-sm text-muted-foreground">
          Se va a quitar <span className="font-medium text-foreground">{item.supplierSku}</span> — {item.description}.
          No afecta al producto interno, solo a la lista de precios de este proveedor.
        </p>
        {error && (
          <div className="rounded-lg border border-destructive/30 bg-destructive/10 px-3 py-2 text-xs text-destructive">
            {error}
          </div>
        )}
        <div className="flex gap-2">
          <Button variant="outline" className="flex-1" onClick={onClose}>Cancelar</Button>
          <Button
            variant="destructive"
            className="flex-1"
            disabled={mutation.isPending}
            onClick={() => { setError(''); mutation.mutate(); }}
          >
            {mutation.isPending ? 'Eliminando...' : 'Sí, eliminar'}
          </Button>
        </div>
      </DialogContent>
    </Dialog>
  );
}

// ── Resultado de la importación ────────────────────────────────────────────────

// Se muestra fijo en la pantalla y no como un toast: el usuario necesita tener
// a la vista el número de fila y el motivo para poder corregir el archivo.
function ImportReport({
  fileName,
  result,
  onDismiss,
}: {
  fileName: string;
  result: CatalogImportResult;
  onDismiss: () => void;
}) {
  const rejected = result.errors.length;
  const allFailed = result.imported === 0;

  return (
    <div
      className={cn(
        'mb-4 overflow-hidden rounded-xl border',
        allFailed ? 'border-destructive/30 bg-destructive/5'
          : rejected > 0 ? 'border-warn/30 bg-warn-subtle'
          : 'border-emerald-500/30 bg-emerald-50 dark:bg-emerald-950/30',
      )}
    >
      <div className="flex items-start gap-3 px-4 py-3">
        <FileSpreadsheet
          size={18}
          className={cn(
            'mt-0.5 shrink-0',
            allFailed ? 'text-destructive' : rejected > 0 ? 'text-warn' : 'text-emerald-600 dark:text-emerald-400',
          )}
        />
        <div className="flex-1 min-w-0">
          <p className="text-sm font-medium text-foreground">
            {result.imported} de {result.totalRows} filas importadas
            {rejected > 0 && ` · ${rejected} rechazada${rejected === 1 ? '' : 's'}`}
          </p>
          <p className="text-xs text-muted-foreground/70 truncate">{fileName}</p>
          {rejected === 0 && (
            <p className="mt-1 text-xs text-muted-foreground">
              El archivo entró completo. Revisá los ítems sin mapear para poder usarlos en una orden de compra.
            </p>
          )}
        </div>
        <Button variant="ghost" size="icon-sm" onClick={onDismiss}>
          <X size={15} />
        </Button>
      </div>

      {rejected > 0 && (
        <div className="border-t border-border/60">
          <p className="px-4 pt-3 pb-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground/60">
            Filas rechazadas — corregilas en el archivo y volvé a importar
          </p>
          <div className="max-h-64 overflow-y-auto px-4 pb-3">
            <ul className="space-y-1">
              {result.errors.map((e) => (
                <li key={`${e.row}-${e.message}`} className="flex gap-3 text-sm">
                  <span className="w-16 shrink-0 font-mono tabular-nums text-muted-foreground">
                    Fila {e.row}
                  </span>
                  <span className="min-w-0 text-foreground">{e.message}</span>
                </li>
              ))}
            </ul>
          </div>
        </div>
      )}
    </div>
  );
}

// ── Estado vacío ───────────────────────────────────────────────────────────────

function EmptyCatalog({ onImport }: { onImport: () => void }) {
  return (
    <div className="rounded-xl border border-dashed border-border px-6 py-10 text-center">
      <FileSpreadsheet size={26} className="mx-auto mb-3 text-muted-foreground/50" />
      <p className="text-sm font-medium text-foreground">Este proveedor todavía no tiene lista de precios</p>
      <p className="mx-auto mt-1.5 max-w-lg text-sm text-muted-foreground">
        Subí el <span className="font-medium text-foreground">.xlsx</span> o{' '}
        <span className="font-medium text-foreground">.csv</span> tal como lo manda el proveedor.
        No hace falta crear los productos primero: los ítems entran sin vincular y después los mapeás.
      </p>

      <div className="mx-auto mt-5 max-w-lg rounded-xl border border-border bg-muted/20 px-4 py-3 text-left">
        <p className="mb-2 text-[11px] font-bold uppercase tracking-widest text-muted-foreground/60">
          Columnas que reconoce
        </p>
        <ul className="space-y-1.5 text-sm">
          <li className="flex gap-2">
            <Badge variant="outline" className="shrink-0">Código *</Badge>
            <span className="text-muted-foreground">también <em>cod</em>, <em>sku</em>, <em>referencia</em></span>
          </li>
          <li className="flex gap-2">
            <Badge variant="outline" className="shrink-0">Descripción *</Badge>
            <span className="text-muted-foreground">también <em>detalle</em>, <em>producto</em>, <em>artículo</em></span>
          </li>
          <li className="flex gap-2">
            <Badge variant="outline" className="shrink-0">Precio</Badge>
            <span className="text-muted-foreground">opcional — acepta 1.250.000 o Gs. 350</span>
          </li>
          <li className="flex gap-2">
            <Badge variant="outline" className="shrink-0">Unidad</Badge>
            <span className="text-muted-foreground">opcional — la unidad del proveedor (CAJA, UN)</span>
          </li>
          <li className="flex gap-2">
            <Badge variant="outline" className="shrink-0">Factor</Badge>
            <span className="text-muted-foreground">opcional — unidades internas por unidad del proveedor</span>
          </li>
          <li className="flex gap-2">
            <Badge variant="outline" className="shrink-0">Código de barras</Badge>
            <span className="text-muted-foreground">opcional — reconoce el mismo producto en otra lista</span>
          </li>
        </ul>
        <p className="mt-3 text-xs text-muted-foreground/60">
          Las filas con problemas no frenan la importación: entran las buenas y te devolvemos
          el número de fila y el motivo de cada una que quedó afuera.
        </p>
      </div>

      <RequirePermission permission="procurement:create">
        <Button className="mt-5" onClick={onImport}>
          <Upload size={15} />
          Importar lista de precios
        </Button>
      </RequirePermission>
    </div>
  );
}

// ── Página ─────────────────────────────────────────────────────────────────────

export default function SupplierDetailPage() {
  const params = useParams<{ id: string }>();
  const router = useRouter();
  const queryClient = useQueryClient();
  const supplierId = params.id;

  const [importing, setImporting] = useState(false);
  const [search, setSearch] = useState('');
  const [debouncedSearch, setDebouncedSearch] = useState('');
  const [mapFilter, setMapFilter] = useState<MapFilter>('all');
  const [importReport, setImportReport] = useState<{ fileName: string; result: CatalogImportResult } | null>(null);
  const [importError, setImportError] = useState('');
  const [mapTarget, setMapTarget] = useState<SupplierCatalogItem | null>(null);
  const [editTarget, setEditTarget] = useState<SupplierCatalogItem | null>(null);
  const [deleteTarget, setDeleteTarget] = useState<SupplierCatalogItem | null>(null);
  const canImport = usePermission('procurement:create');
  const canEditCatalog = usePermission('procurement:update');
  const canEditSupplier = usePermission('suppliers:update');

  useEffect(() => {
    const t = setTimeout(() => setDebouncedSearch(search.trim()), 300);
    return () => clearTimeout(t);
  }, [search]);

  const { data: supplier, isLoading: loadingSupplier } = useQuery({
    queryKey: ['supplier', supplierId],
    queryFn: () => procurementApi.getSupplier(supplierId),
  });

  const filters = {
    search: debouncedSearch || undefined,
    unmapped: mapFilter === 'unmapped' ? true : undefined,
  };

  // "Vencido" se filtra acá y no en la API: la lista ya viene completa y así
  // el contador de vencidos y la tabla salen de los mismos datos.
  const { data: loaded = [], isLoading: loadingCatalog } = useQuery({
    queryKey: ['supplier-catalog', supplierId, debouncedSearch, mapFilter === 'unmapped'],
    queryFn: () => procurementApi.listCatalog(supplierId, filters),
  });
  const today = localISODate(new Date());
  const expiredCount = loaded.filter(
    (i) => priceValidity(i, today).status === 'expired',
  ).length;
  const items =
    mapFilter === 'expired'
      ? loaded.filter((i) => priceValidity(i, today).status === 'expired')
      : loaded;
  const pagination = usePagination(items);

  const importMutation = useMutation({
    mutationFn: ({ file, validity }: { file: File; validity: CatalogValidity }) =>
      procurementApi.importCatalog(supplierId, file, validity),
    onSuccess: (result, { file }) => {
      setImportReport({ fileName: file.name, result });
      void queryClient.invalidateQueries({ queryKey: ['supplier-catalog'] });
    },
    onError: (err) => setImportError(apiErrorMessage(err, 'No se pudo importar el archivo')),
  });

  const unmapMutation = useMutation({
    mutationFn: (id: string) => procurementApi.mapCatalogItem(id, null),
    onSuccess: () => void queryClient.invalidateQueries({ queryKey: ['supplier-catalog'] }),
  });

  const hasFilters = debouncedSearch !== '' || mapFilter !== 'all';
  const unmappedCount = items.filter((i) => i.productId === null).length;
  // El estado vacío ya trae su propio botón de importar; en el resto de los
  // casos el botón vive en el encabezado.
  const showEmptyState = !loadingCatalog && items.length === 0 && !hasFilters;

  function pickFile() {
    setImportError('');
    setImporting(true);
  }

  if (loadingSupplier) {
    return <div className="py-16 text-center text-sm text-muted-foreground/60">Cargando proveedor...</div>;
  }

  if (!supplier) {
    return (
      <div className="py-16 text-center">
        <p className="text-sm text-muted-foreground/60">No se encontró el proveedor.</p>
        <Button variant="outline" className="mt-3" onClick={() => router.push('/dashboard/procurement/suppliers')}>
          Volver a proveedores
        </Button>
      </div>
    );
  }

  return (
    <div>
      {importing && (
        <CatalogImportDialog
          hasItems={loaded.length > 0}
          onImport={(file, validity) => importMutation.mutate({ file, validity })}
          onClose={() => setImporting(false)}
        />
      )}

      <button
        onClick={() => router.push('/dashboard/procurement/suppliers')}
        className="mb-5 flex items-center gap-1.5 text-sm text-muted-foreground hover:text-foreground transition-colors"
      >
        <ArrowLeft size={14} />
        Volver a proveedores
      </button>

      <div className="mb-6">
        <SupplierSummary
          supplier={supplier}
          actions={
            <>
              <Button variant="outline" onClick={() => router.push(`/dashboard/procurement/suppliers/${supplierId}/edit`)}>
                <Pencil size={15} />
                {canEditSupplier ? 'Editar datos' : 'Ver datos'}
              </Button>
              {canImport && !showEmptyState && (
                <Button onClick={pickFile} disabled={importMutation.isPending}>
                  <Upload size={15} />
                  {importMutation.isPending ? 'Importando...' : 'Importar lista'}
                </Button>
              )}
            </>
          }
        />
      </div>

      <div className="mb-4 flex items-baseline justify-between gap-3">
        <h2 className="text-sm font-semibold text-foreground">Catálogo del proveedor</h2>
        {!loadingCatalog && items.length > 0 && (
          <p className="text-xs text-muted-foreground/70">
            {items.length} ítem{items.length === 1 ? '' : 's'}
            {mapFilter !== 'unmapped' && unmappedCount > 0 && (
              <> · <span className="text-warn font-medium">{unmappedCount} sin mapear</span></>
            )}
            {mapFilter !== 'expired' && expiredCount > 0 && (
              <>
                {' · '}
                <span className="font-medium text-destructive">
                  {expiredCount} con precio vencido
                </span>
              </>
            )}
          </p>
        )}
      </div>

      {importError && (
        <div className="mb-4 flex items-start gap-2.5 rounded-xl border border-destructive/30 bg-destructive/10 px-4 py-3">
          <TriangleAlert size={16} className="mt-0.5 shrink-0 text-destructive" />
          <p className="flex-1 text-sm text-destructive">{importError}</p>
          <Button variant="ghost" size="icon-sm" onClick={() => setImportError('')}>
            <X size={15} />
          </Button>
        </div>
      )}

      {importReport && (
        <ImportReport
          fileName={importReport.fileName}
          result={importReport.result}
          onDismiss={() => setImportReport(null)}
        />
      )}

      {loadingCatalog ? (
        <div className="py-16 text-center text-sm text-muted-foreground/60">Cargando catálogo...</div>
      ) : showEmptyState ? (
        <EmptyCatalog onImport={pickFile} />
      ) : (
        <>
          <div className="mb-3 flex flex-wrap items-center gap-2">
            <div className="relative min-w-56 flex-1">
              <Search size={14} className="absolute left-3 top-1/2 -translate-y-1/2 text-muted-foreground/50" />
              <Input
                className="pl-8"
                placeholder="Buscar por código o descripción..."
                value={search}
                onChange={(e) => setSearch(e.target.value)}
              />
            </div>
            <Select
              value={mapFilter || null}
              onValueChange={(v) => setMapFilter((v as MapFilter | null) ?? 'all')}
            >
              <SelectTrigger className="w-48 overflow-hidden">
                <span className="min-w-0 flex-1 truncate text-left text-sm">
                  {FILTER_LABEL[mapFilter]}
                </span>
              </SelectTrigger>
              <SelectContent className="w-auto min-w-[12rem]">
                <SelectItem value="all">Todos los ítems</SelectItem>
                <SelectItem value="unmapped">Solo sin mapear</SelectItem>
                <SelectItem value="expired">Precio vencido</SelectItem>
              </SelectContent>
            </Select>
          </div>

          {items.length === 0 ? (
            <div className="py-14 text-center">
              <p className="text-sm text-muted-foreground/60">
                {mapFilter === 'unmapped' && !debouncedSearch
                  ? 'No quedan ítems sin mapear. El catálogo entero está listo para usarse en órdenes de compra.'
                  : mapFilter === 'expired' && !debouncedSearch
                    ? 'Ningún precio está vencido.'
                    : 'Ningún ítem coincide con la búsqueda.'}
              </p>
              <Button
                variant="outline"
                size="sm"
                className="mt-3"
                onClick={() => { setSearch(''); setMapFilter('all'); }}
              >
                Limpiar filtros
              </Button>
            </div>
          ) : (
            <Card className="overflow-hidden p-0">
              {/* Alto acotado + encabezado sticky: el catálogo de un proveedor
                  puede traer cientos de filas y la referencia de columna se
                  pierde al scrollear. */}
              <div className="max-h-[calc(100vh-24rem)] overflow-auto">
                <table className="w-full text-[13.5px]">
                  <thead className="sticky top-0 z-10">
                    <tr className="border-b border-border bg-muted/30 text-[11px] font-bold uppercase tracking-wider text-muted-foreground">
                      <th className="px-3 py-3 text-left whitespace-nowrap">Código</th>
                      <th className="px-3 py-3 text-left">Descripción</th>
                      <th className="px-3 py-3 text-left whitespace-nowrap">Cód. barras</th>
                      <th className="px-3 py-3 text-right whitespace-nowrap">Precio</th>
                      <th className="px-3 py-3 text-left whitespace-nowrap">Vigencia</th>
                      <th className="px-3 py-3 text-left whitespace-nowrap">Unidad</th>
                      <th className="px-3 py-3 text-left">Producto interno</th>
                      <th className="px-3 py-3" />
                    </tr>
                  </thead>
                  <tbody className="divide-y divide-border">
                    {pagination.items.map((item) => {
                      const mapped = item.productId !== null;
                      return (
                        <tr key={item.id} className={cn('hover:bg-muted/20 transition-colors', !mapped && 'bg-warn-subtle/40')}>
                          <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap">
                            {item.supplierSku}
                          </td>
                          <td className="px-3 py-2.5 text-foreground">{item.description}</td>
                          <td className="px-3 py-2.5 font-mono text-xs text-muted-foreground whitespace-nowrap">
                            {item.barcode ?? '—'}
                          </td>
                          <td className="px-3 py-2.5 text-right font-mono tabular-nums whitespace-nowrap">
                            {item.price !== null
                              ? fmtGs(item.price)
                              : <span className="text-muted-foreground/50">Sin precio</span>}
                          </td>
                          <td
                            className={cn(
                              'px-3 py-2.5 text-xs whitespace-nowrap',
                              VALIDITY_CLASS[priceValidity(item, today).status],
                            )}
                          >
                            {validityLabel(item, today)}
                          </td>
                          <td className="px-3 py-2.5 text-xs text-muted-foreground whitespace-nowrap">
                            {item.supplierUnit ?? '—'}
                            {item.conversionFactor ? ` ×${item.conversionFactor}` : ''}
                          </td>
                          <td className="px-3 py-2.5">
                            {mapped ? (
                              <span className="text-foreground">{item.product?.name ?? 'Producto vinculado'}</span>
                            ) : (
                              <Badge variant="outline" className="border-warn/40 bg-warn-subtle text-warn">
                                Sin mapear
                              </Badge>
                            )}
                          </td>
                          <td className="px-3 py-2.5">
                            {canEditCatalog && (
                            <div className="flex items-center justify-end gap-1">
                              {mapped ? (
                                <Button
                                  variant="ghost"
                                  size="xs"
                                  disabled={unmapMutation.isPending}
                                  onClick={() => unmapMutation.mutate(item.id)}
                                  title="Desvincular del producto interno"
                                >
                                  <Unlink size={13} />
                                  Desvincular
                                </Button>
                              ) : (
                                <Button variant="outline" size="xs" onClick={() => setMapTarget(item)}>
                                  <Link2 size={13} />
                                  Vincular
                                </Button>
                              )}
                              <Button variant="ghost" size="icon-xs" title="Editar" onClick={() => setEditTarget(item)}>
                                <Pencil size={13} />
                              </Button>
                              <Button
                                variant="ghost"
                                size="icon-xs"
                                title="Eliminar"
                                className="text-destructive"
                                onClick={() => setDeleteTarget(item)}
                              >
                                <Trash2 size={13} />
                              </Button>
                            </div>
                            )}
                          </td>
                        </tr>
                      );
                    })}
                  </tbody>
                </table>
              </div>
              <TablePagination
                {...pagination.controls}
                label="ítems"
                className="border-t border-border px-4 py-3"
              />
            </Card>
          )}
        </>
      )}

      {mapTarget && <CatalogMapDialog item={mapTarget} onClose={() => setMapTarget(null)} />}
      {editTarget && <EditItemDialog item={editTarget} onClose={() => setEditTarget(null)} />}
      {deleteTarget && <DeleteItemDialog item={deleteTarget} onClose={() => setDeleteTarget(null)} />}
    </div>
  );
}
