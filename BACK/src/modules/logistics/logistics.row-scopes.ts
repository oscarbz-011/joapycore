import { defineRowScope } from '../../common/access/row-scope';

// Lo propio son las rutas y entregas del legajo del repartidor.
export const LOGISTICS_SCOPE = defineRowScope({
  name: 'Logística',
  all: 'logistics:read',
  own: 'logistics:read:own',
});

export const LOGISTICS_READ = [
  LOGISTICS_SCOPE.all,
  'logistics:read:own',
] as const;
