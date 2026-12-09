import { defineRowScope } from '../../common/access/row-scope';

// El stock y sus movimientos son de la sucursal de su depósito; lo que no
// tiene depósito asignado solo lo ve quien ve todas.
export const STOCK_SCOPE = defineRowScope({
  name: 'Stock',
  all: 'inventory:stock:read',
  branch: 'inventory:stock:read:branch',
});

export const STOCK_READ = [
  STOCK_SCOPE.all,
  'inventory:stock:read:branch',
] as const;

export const MOVEMENTS_SCOPE = defineRowScope({
  name: 'Movimientos de stock',
  all: 'inventory:movements:read',
  branch: 'inventory:movements:read:branch',
});

export const MOVEMENTS_READ = [
  MOVEMENTS_SCOPE.all,
  'inventory:movements:read:branch',
] as const;
