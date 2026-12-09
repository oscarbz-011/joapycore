import { defineRowScope } from '../../common/access/row-scope';

// Lo propio son las rutas asignadas al cobrador y sus visitas.
export const COLLECTIONS_SCOPE = defineRowScope({
  name: 'Cobranzas',
  all: 'collections:read',
  own: 'collections:read:own',
});

export const COLLECTIONS_READ = [
  COLLECTIONS_SCOPE.all,
  'collections:read:own',
] as const;
