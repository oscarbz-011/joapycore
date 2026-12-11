import { defineRowScope } from '../../common/access/row-scope';

// Lo propio son las sesiones que abrió el cajero y lo que vendió en ellas.
export const POS_SESSIONS_SCOPE = defineRowScope({
  name: 'Caja',
  all: 'pos:session:manage',
  own: 'pos:session:read:own',
});

export const POS_SESSIONS_READ = [
  POS_SESSIONS_SCOPE.all,
  'pos:session:read:own',
] as const;
