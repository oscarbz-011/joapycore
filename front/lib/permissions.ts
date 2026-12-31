"use client";

import { useAuth } from "./auth-context";

export interface PermissionMeta {
  key: string;
  label: string;
}

export interface PermissionGroup {
  module: string;
  label: string;
  permissions: PermissionMeta[];
}

export const PERMISSION_GROUPS: PermissionGroup[] = [
  {
    module: "config",
    label: "Configuración",
    permissions: [
      { key: "tenants:read", label: "Ver empresa" },
      { key: "tenants:update", label: "Editar empresa" },
      { key: "tenants:modules:manage", label: "Gestionar módulos" },
      { key: "users:read", label: "Ver usuarios" },
      { key: "users:create", label: "Crear usuarios" },
      { key: "users:update", label: "Editar usuarios" },
      { key: "users:deactivate", label: "Desactivar usuarios" },
      { key: "roles:manage", label: "Gestionar roles y permisos" },
      { key: "integrations:read", label: "Ver integraciones" },
      { key: "integrations:manage", label: "Configurar integraciones" },
    ],
  },
  {
    module: "communications",
    label: "Centro de comunicaciones",
    permissions: [
      { key: "communications:access", label: "Acceder al centro" },
      { key: "communications:settings:manage", label: "Configurar comunicaciones" },
      { key: "communications:email:send", label: "Enviar correos de documentos" },
      { key: "communications:delivery:read", label: "Ver entregas de correo" },
      { key: "communications:notes:create", label: "Agregar notas internas" },
    ],
  },
  {
    module: "applications",
    label: "Aplicaciones",
    permissions: [
      { key: "applications:email:read", label: "Ver correo" },
      { key: "applications:email:send", label: "Enviar correos" },
    ],
  },
  {
    module: "inventory",
    label: "Inventario",
    permissions: [
      { key: "inventory:products:read", label: "Ver productos" },
      { key: "inventory:products:create", label: "Crear productos" },
      { key: "inventory:products:update", label: "Editar productos" },
      { key: "inventory:products:delete", label: "Eliminar productos" },
      { key: "inventory:categories:read", label: "Ver categorías" },
      { key: "inventory:categories:manage", label: "Gestionar categorías" },
      { key: "inventory:brands:read", label: "Ver marcas" },
      { key: "inventory:brands:manage", label: "Gestionar marcas" },
      { key: "inventory:stock:read", label: "Ver el stock de todos los depósitos" },
      {
        key: "inventory:stock:read:branch",
        label: "Ver el stock de los depósitos de sus sucursales",
      },
      { key: "inventory:movements:read", label: "Ver todos los movimientos de stock" },
      {
        key: "inventory:movements:read:branch",
        label: "Ver los movimientos de stock de sus sucursales",
      },
      {
        key: "inventory:movements:create",
        label: "Registrar movimientos de stock",
      },
    ],
  },
  {
    module: "contacts",
    label: "Clientes y Proveedores",
    permissions: [
      { key: "customers:read", label: "Ver clientes" },
      { key: "customers:create", label: "Crear clientes" },
      { key: "customers:update", label: "Editar clientes" },
      { key: "suppliers:read", label: "Ver proveedores" },
      { key: "suppliers:create", label: "Crear proveedores" },
      { key: "suppliers:update", label: "Editar proveedores" },
    ],
  },
  {
    module: "procurement",
    label: "Compras",
    permissions: [
      { key: "procurement:read", label: "Ver todas las órdenes de compra" },
      {
        key: "procurement:read:branch",
        label: "Ver las órdenes de compra de sus sucursales",
      },
      { key: "procurement:create", label: "Crear órdenes de compra" },
      { key: "procurement:update", label: "Editar compras" },
      { key: "procurement:receive", label: "Recibir mercadería" },
      { key: "procurement:payables:read", label: "Ver cuentas por pagar" },
      {
        key: "procurement:payables:register",
        label: "Registrar pagos a proveedores",
      },
      {
        key: "procurement:payables:approve",
        label: "Aprobar facturas de proveedor con diferencias",
      },
    ],
  },
  {
    module: "production",
    label: "Producción",
    permissions: [
      { key: "production:recipes:read", label: "Ver recetas de productos" },
      {
        key: "production:recipes:manage",
        label: "Editar recetas de productos",
      },
      { key: "production:orders:read", label: "Ver órdenes de producción" },
      {
        key: "production:orders:manage",
        label: "Crear y completar órdenes de producción",
      },
    ],
  },
  {
    module: "sales",
    label: "Ventas",
    permissions: [
      { key: "sales:read", label: "Ver todas las ventas" },
      { key: "sales:read:branch", label: "Ver las ventas de sus sucursales" },
      { key: "sales:read:own", label: "Ver solo sus ventas" },
      { key: "sales:create", label: "Crear órdenes de venta" },
      { key: "sales:update", label: "Confirmar ventas" },
      { key: "sales:cancel", label: "Cancelar ventas" },
      { key: "sales:manage", label: "Gestionar metas y asignar vendedores" },
      { key: "sales:credit:evaluate", label: "Evaluar y aprobar créditos" },
      { key: "sales:combos:read", label: "Ver combos" },
      { key: "sales:combos:manage", label: "Gestionar combos" },
      { key: "sales:quotes:read", label: "Ver presupuestos" },
      { key: "sales:quotes:manage", label: "Crear y convertir presupuestos" },
    ],
  },
  {
    module: "billing",
    label: "Facturación",
    permissions: [
      { key: "billing:read", label: "Ver facturas" },
      { key: "billing:issue", label: "Emitir facturas" },
      { key: "billing:cancel", label: "Cancelar facturas" },
      { key: "billing:series:manage", label: "Administrar series y timbrados" },
    ],
  },
  {
    module: "hr",
    label: "RRHH",
    permissions: [
      { key: "hr:read", label: "Ver todos los empleados y RRHH" },
      { key: "hr:read:branch", label: "Ver los empleados de sus sucursales" },
      { key: "hr:employees:create", label: "Crear empleados" },
      { key: "hr:employees:update", label: "Editar empleados" },
      { key: "hr:employees:terminate", label: "Dar de baja empleados" },
      { key: "hr:leaves:manage", label: "Gestionar licencias" },
      { key: "hr:payroll:run", label: "Liquidar nómina" },
      { key: "hr:payroll:pay", label: "Marcar nómina como pagada" },
      { key: "hr:config:manage", label: "Configurar parámetros de nómina" },
    ],
  },
  {
    module: "payments",
    label: "Pagos",
    permissions: [
      { key: "payments:read", label: "Ver pagos" },
      { key: "payments:register", label: "Registrar pagos" },
    ],
  },
  {
    module: "treasury",
    label: "Tesorería",
    permissions: [
      { key: "treasury:read", label: "Ver cuentas y movimientos" },
      { key: "treasury:manage", label: "Gestionar cuentas, monedas y cotizaciones" },
      { key: "treasury:move", label: "Transferir entre cuentas y ajustar saldos" },
      { key: "treasury:cash:operate", label: "Abrir y cerrar su caja, cobrar en efectivo y registrar egresos" },
      { key: "treasury:cash:approve", label: "Aprobar egresos y cerrar cualquier caja" },
      { key: "treasury:cash:assign", label: "Asignar la caja en la que opera cada cajero" },
      { key: "treasury:petty-cash:operate", label: "Operar la caja chica a su cargo: gastos, vales, rendición y arqueo" },
      { key: "treasury:petty-cash:approve", label: "Aprobar gastos de caja chica y revisar rendiciones" },
    ],
  },
  {
    module: "branches",
    label: "Sucursales",
    permissions: [
      { key: "branches:read", label: "Ver sucursales" },
      { key: "branches:manage", label: "Gestionar sucursales" },
    ],
  },
  {
    module: "warehouses",
    label: "Depósitos",
    permissions: [
      { key: "warehouses:read", label: "Ver depósitos" },
      { key: "warehouses:manage", label: "Gestionar depósitos" },
    ],
  },
  {
    module: "audit",
    label: "Auditoría",
    permissions: [{ key: "audit:read", label: "Ver registro de auditoría" }],
  },
  {
    module: "processes",
    label: "Procesos con errores",
    permissions: [
      { key: "processes:read", label: "Ver los procesos automáticos que fallaron" },
      { key: "processes:retry", label: "Reintentar procesos automáticos" },
    ],
  },
  {
    module: "alerts",
    label: "Alertas",
    permissions: [
      { key: "alerts:read", label: "Ver alertas" },
      { key: "alerts:manage", label: "Gestionar alertas" },
    ],
  },
  {
    module: "files",
    label: "Archivos",
    permissions: [
      { key: "files:upload", label: "Subir archivos" },
      { key: "files:read", label: "Ver archivos" },
      { key: "files:delete", label: "Eliminar archivos" },
    ],
  },
  {
    module: "documents",
    label: "Documentos",
    permissions: [
      { key: "documents:read", label: "Ver documentos" },
      { key: "documents:manage", label: "Gestionar documentos" },
      {
        key: "documents:categories:read",
        label: "Ver categorías de documentos",
      },
      {
        key: "documents:categories:manage",
        label: "Gestionar categorías de documentos",
      },
      { key: "documents:templates:read", label: "Ver plantillas" },
      { key: "documents:templates:manage", label: "Gestionar plantillas" },
    ],
  },
  {
    module: "finance",
    label: "Finanzas",
    permissions: [
      { key: "finance:read", label: "Ver préstamos y cuotas" },
      { key: "finance:installments:pay", label: "Cobrar una cuota específica" },
      {
        key: "finance:payments:apply",
        label: "Imputar pago flexible entre cuotas",
      },
      { key: "finance:advance:manage", label: "Gestionar pagos adelantados" },
    ],
  },
  {
    module: "logistics",
    label: "Logística",
    permissions: [
      { key: "logistics:read", label: "Ver todos los remitos y entregas" },
      { key: "logistics:read:own", label: "Ver solo sus rutas y entregas" },
      { key: "logistics:manage", label: "Gestionar remitos y entregas" },
      { key: "logistics:assign", label: "Asignar entregas a repartidores" },
      {
        key: "logistics:authorize",
        label: "Autorizar que un vendedor lleve un pedido (supervisor)",
      },
      {
        key: "logistics:track",
        label: "Repartir: ver y actualizar mis entregas asignadas",
      },
    ],
  },
  {
    module: "collections",
    label: "Cobranzas",
    permissions: [
      { key: "collections:read", label: "Ver todas las cobranzas" },
      { key: "collections:read:own", label: "Ver solo sus rutas de cobro" },
      { key: "collections:manage", label: "Gestionar cobranzas" },
      { key: "collections:collect", label: "Registrar visitas de cobro" },
    ],
  },
  {
    module: "reports",
    label: "Reportes",
    permissions: [{ key: "reports:read", label: "Ver reportes" }],
  },
  {
    module: "sifen",
    label: "Facturación Electrónica (SIFEN)",
    permissions: [
      { key: "sifen:read", label: "Ver configuración SIFEN" },
      { key: "sifen:manage", label: "Gestionar configuración SIFEN" },
    ],
  },
  {
    module: "pos",
    label: "Punto de Venta",
    permissions: [
      { key: "pos:terminals:manage", label: "Gestionar terminales" },
      { key: "pos:session:open", label: "Abrir caja" },
      { key: "pos:session:close", label: "Cerrar caja" },
      { key: "pos:session:manage", label: "Ver todas las sesiones de caja" },
      { key: "pos:session:read:own", label: "Ver sus sesiones de caja y lo que vendió" },
      { key: "pos:sell", label: "Vender en el POS" },
    ],
  },
];

export const ALL_PERMISSIONS = PERMISSION_GROUPS.flatMap((g) => g.permissions);

export function getPermissionLabel(key: string): string {
  return ALL_PERMISSIONS.find((p) => p.key === key)?.label ?? key;
}

// Gating de secciones dentro de una vista (a diferencia del sidebar, que
// solo oculta/muestra ítems de menú completos) — usados directamente para
// lógica condicional, o vía <RequirePermission> para envolver JSX.
export function usePermission(key: string): boolean {
  const { jwtPayload } = useAuth();
  return jwtPayload?.permissions.includes(key) ?? false;
}

/** Los permisos de quien está conectado. */
export function useHeldPermissions(): string[] {
  const { jwtPayload } = useAuth();
  return jwtPayload?.permissions ?? [];
}

export function useAnyPermission(keys: string[]): boolean {
  const { jwtPayload } = useAuth();
  if (!jwtPayload) return false;
  return keys.some((k) => jwtPayload.permissions.includes(k));
}
