import type { Prisma } from '@prisma/client';
import type { RowScopeRule } from '../access/row-scope';
import type { ModuleCategory } from './module-categories';

// core: siempre activo, sin fila en TenantModule ni @RequiredModule.
// addon: lo activa el tenant; sus controllers llevan @RequiredModule(key).
// feature: parte opcional de un addon; usa la clave del padre en el guard.
export type ModuleKind = 'core' | 'addon' | 'feature';

export interface ModuleManifest {
  /** TenantModule.moduleName y la clave de @RequiredModule. */
  key: string;
  kind: ModuleKind;
  displayName: string;
  description: string;
  icon: string;
  isStable: boolean;
  /** Grupo del catálogo; solo lo llevan los addons. */
  category?: ModuleCategory;
  parent?: string;
  /** Addon sin interruptor propio: sigue a este otro, que está en depends. */
  bundledWith?: string;
  /** Los addons se exigen activos; solo se importa código de esta lista. */
  depends: string[];
  /** Solo este módulo escribe estas tablas. */
  owns: Prisma.ModelName[];
  /** Qué registros ve cada usuario: lo suyo, sus sucursales o todo. */
  rowScopes?: RowScopeRule[];
}

export function defineModule(manifest: ModuleManifest): ModuleManifest {
  return manifest;
}
