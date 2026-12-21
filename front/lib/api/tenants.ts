import { apiClient } from './client';

// Las empresas guardadas antes de usar texto traen el código como número.
export interface ActividadEconomica {
  codigo: string | number;
  descripcion: string;
}

// Rubro del tenant — lista cerrada (enum Industry del backend). Define las
// categorías sembradas al registrarse, los módulos activados y el tipo de
// producto por defecto. Ver ARCHITECTURE.md v0.52.
export type Industry =
  | 'ELECTRODOMESTICOS'
  | 'FERRETERIA'
  | 'SUPERMERCADO'
  | 'MUEBLERIA'
  | 'SERVICIOS'
  | 'OTRO';

export interface TenantResponse {
  id: string;
  name: string;
  industry: Industry | null;
  plan: string;
  status: string;
  razonSocial: string | null;
  nombreFantasia: string | null;
  ruc: string | null;
  address: string | null;
  numeroCasa: string | null;
  postalCode: string | null;
  city: string | null;
  department: string | null;
  country: string;
  phone: string | null;
  email: string | null;
  logoFileId: string | null;
  employeeCount: 'RANGE_1_5' | 'RANGE_6_20' | 'RANGE_21_50' | 'RANGE_51_200' | 'RANGE_201' | null;
  currency: string;
  // SIFEN — datos fiscales
  tipoContribuyente: number | null;
  tipoRegimen: number | null;
  actividadesEconomicas: ActividadEconomica[] | null;
  departamentoCodigo: number | null;
  departamentoDesc: string | null;
  distritoCodigo: number | null;
  distritoDesc: string | null;
  ciudadCodigo: number | null;
  ciudadDesc: string | null;
  createdAt: string;
  updatedAt: string;
}

/** Lo que cualquier usuario ve de su empresa en el menú. */
export interface TenantBrand {
  id: string;
  name: string;
  razonSocial: string | null;
  ruc: string | null;
  hasLogo: boolean;
}

export interface TenantModuleResponse {
  id: string;
  tenantId: string;
  moduleName: string;
  active: boolean;
  activatedAt: string | null;
}

/** Un módulo que la empresa puede activar, según los manifiestos del backend. */
export interface ModuleCatalogEntry {
  key: string;
  displayName: string;
  description: string;
  /** Nombre de un ícono de lucide-react. */
  icon: string;
  category: string;
  dependencies: string[];
  isStable: boolean;
  /** Sin interruptor propio: se activa y desactiva con este módulo. */
  bundledWith?: string;
}

/** Anunciado como "Próximamente": todavía no existe ni se puede activar. */
export interface RoadmapModule {
  displayName: string;
  description: string;
  icon: string;
  category: string;
}

export interface ModuleCatalog {
  /** En el orden en que se muestran. */
  categories: string[];
  modules: ModuleCatalogEntry[];
  roadmap: RoadmapModule[];
}

export interface UpdateTenantPayload {
  name?: string;
  razonSocial?: string | null;
  nombreFantasia?: string | null;
  ruc?: string | null;
  address?: string | null;
  numeroCasa?: string | null;
  postalCode?: string | null;
  city?: string | null;
  department?: string | null;
  country?: string;
  phone?: string | null;
  email?: string | null;
  logoFileId?: string | null;
  employeeCount?: 'RANGE_1_5' | 'RANGE_6_20' | 'RANGE_21_50' | 'RANGE_51_200' | 'RANGE_201';
  currency?: string;
  // SIFEN — datos fiscales
  tipoContribuyente?: number | null;
  tipoRegimen?: number | null;
  actividadesEconomicas?: { codigo: string; descripcion: string }[];
  departamentoCodigo?: number | null;
  departamentoDesc?: string | null;
  distritoCodigo?: number | null;
  distritoDesc?: string | null;
  ciudadCodigo?: number | null;
  ciudadDesc?: string | null;
}

export interface BranchResponse {
  id: string;
  tenantId: string;
  name: string;
  address: string | null;
  numeroCasa: string | null;
  city: string | null;
  phone: string | null;
  email: string | null;
  isMain: boolean;
  isActive: boolean;
  // SIFEN — establecimiento
  codigoEstablecimiento: string | null;
  departamentoCodigo: number | null;
  departamentoDesc: string | null;
  distritoCodigo: number | null;
  distritoDesc: string | null;
  ciudadCodigo: number | null;
  ciudadDesc: string | null;
  createdAt: string;
  updatedAt: string;
}

export interface UpsertBranchPayload {
  name?: string;
  address?: string;
  numeroCasa?: string;
  phone?: string;
  email?: string;
  isMain?: boolean;
  isActive?: boolean;
  codigoEstablecimiento?: string;
  departamentoCodigo?: number;
  departamentoDesc?: string;
  distritoCodigo?: number;
  distritoDesc?: string;
  ciudadCodigo?: number;
  ciudadDesc?: string;
}

export const tenantsApi = {
  getBrand: (): Promise<TenantBrand> =>
    apiClient.get('/tenants/me/brand').then((r) => r.data),

  getLogo: (): Promise<Blob> =>
    apiClient.get('/tenants/me/logo', { responseType: 'blob' }).then((r) => r.data),

  getMe: (): Promise<TenantResponse> =>
    apiClient.get('/tenants/me').then((r) => r.data),

  updateMe: (dto: UpdateTenantPayload): Promise<TenantResponse> =>
    apiClient.patch('/tenants/me', dto).then((r) => r.data),

  listModules: (): Promise<TenantModuleResponse[]> =>
    apiClient.get('/tenants/me/modules').then((r) => r.data),

  getModuleCatalog: (): Promise<ModuleCatalog> =>
    apiClient.get('/tenants/me/modules/catalog').then((r) => r.data),

  toggleModule: (moduleName: string, active: boolean): Promise<TenantModuleResponse[]> =>
    apiClient.patch(`/tenants/me/modules/${moduleName}`, { active }).then((r) => r.data),

  listBranches: (): Promise<BranchResponse[]> =>
    apiClient.get('/branches').then((r) => r.data),

  updateBranch: (id: string, dto: UpsertBranchPayload): Promise<BranchResponse> =>
    apiClient.patch(`/branches/${id}`, dto).then((r) => r.data),
};
