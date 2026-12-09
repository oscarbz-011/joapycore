import type { Prisma } from '@prisma/client';

/**
 * Tablas de la plataforma (fuera de src/modules): tenants, usuarios y
 * permisos, auditoría, archivos, outbox y las aplicaciones permanentes.
 *
 * Las configs de sub-features de Ventas y Financiamiento (CreditConfig,
 * SalesConfig, PricingConfig, CreditPlan, InterestComponent) están acá porque
 * hoy las administra src/tenants; su dueño natural es el módulo de negocio.
 */
export const PLATFORM_TABLES: readonly Prisma.ModelName[] = [
  'Tenant',
  'TenantModule',
  'TenantModuleData',
  'TenantIntegration',
  'User',
  'UserPermission',
  'UserRole',
  'UserBranch',
  'AccessRequest',
  'Role',
  'Permission',
  'RolePermission',
  'RefreshToken',
  'AuditLog',
  'FileRecord',
  'OutboxEvent',
  'OutboxDelivery',
  'PlatformEmailMessage',
  'AppEmailMessage',
  'AppEmailInboxMessage',
  'ChatConversation',
  'ChatParticipant',
  'ChatMessage',
  'UserNote',
  'CalendarEvent',
  'CommunicationSettings',
  'CommunicationIdentity',
  'CommunicationTemplateVersion',
  'CommunicationMessage',
  'CommunicationDeliveryAttempt',
  'CommunicationNote',
  'CommunicationNotification',
  'CreditConfig',
  'SalesConfig',
  'PricingConfig',
  'CreditPlan',
  'InterestComponent',
];
