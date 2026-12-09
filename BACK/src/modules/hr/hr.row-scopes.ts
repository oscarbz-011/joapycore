import { defineRowScope } from '../../common/access/row-scope';

// La sucursal de un legajo es la que tiene asignada; sus licencias, también.
export const HR_SCOPE = defineRowScope({
  name: 'RRHH',
  all: 'hr:read',
  branch: 'hr:read:branch',
});

export const HR_READ = [HR_SCOPE.all, 'hr:read:branch'] as const;
