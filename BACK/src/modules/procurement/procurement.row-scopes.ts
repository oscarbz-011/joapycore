import { defineRowScope } from '../../common/access/row-scope';

// La sucursal de una compra es la de su orden.
export const PURCHASES_SCOPE = defineRowScope({
  name: 'Compras',
  all: 'procurement:read',
  branch: 'procurement:read:branch',
});

export const PURCHASES_READ = [
  PURCHASES_SCOPE.all,
  'procurement:read:branch',
] as const;
