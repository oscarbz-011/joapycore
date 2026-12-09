import { defineRowScope } from '../../common/access/row-scope';

// El dueño es el vendedor; sin vendedor, quien cargó el pedido.
export const SALE_ORDERS_SCOPE = defineRowScope({
  name: 'Ventas',
  all: 'sales:read',
  branch: 'sales:read:branch',
  own: 'sales:read:own',
});

export const SALES_READ = [
  SALE_ORDERS_SCOPE.all,
  'sales:read:branch',
  'sales:read:own',
] as const;
