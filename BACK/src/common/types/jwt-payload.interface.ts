export interface JwtPayload {
  sub: string;
  tenantId: string;
  tenantName: string;
  email: string;
  roles: string[];
  permissions: string[];
  /** Las que ve con un alcance "mi sucursal"; la estrategia JWT las completa. */
  branchIds?: string[];
  activeModules: string[];
}
