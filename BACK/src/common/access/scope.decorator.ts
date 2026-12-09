import {
  createParamDecorator,
  ExecutionContext,
  ForbiddenException,
  SetMetadata,
} from '@nestjs/common';
import { Request } from 'express';
import { JwtPayload } from '../types/jwt-payload.interface';
import { resolveRowScope, RowScope, RowScopeRule } from './row-scope';

export interface ScopeParam {
  rule: RowScopeRule;
  /** Qué ve quien no tiene ninguno de los permisos de lectura. */
  whenNone: 'forbid' | 'own' | 'all';
}

export function scopeFor(
  user: JwtPayload,
  { rule, whenNone }: ScopeParam,
): RowScope {
  const scope = resolveRowScope(user, rule);
  if (scope) return scope;
  if (whenNone === 'all') return { kind: 'all' };
  if (whenNone === 'own') return { kind: 'own', userId: user.sub };
  throw new ForbiddenException('Insufficient permissions');
}

const scopeParam = createParamDecorator(
  (param: ScopeParam, ctx: ExecutionContext): RowScope =>
    scopeFor(
      ctx.switchToHttp().getRequest<Request & { user: JwtPayload }>().user,
      param,
    ),
);

/** El alcance de lectura del usuario; sin ninguno, 403. */
export const ReadScope = (rule: RowScopeRule) =>
  scopeParam({ rule, whenNone: 'forbid' });

/**
 * El alcance para actuar sobre un registro: lo que no ve no lo toca. Quien
 * opera sin permiso de lectura (un cajero, un repartidor) cae en `whenNone`.
 */
export const ActScope = (rule: RowScopeRule, whenNone: 'own' | 'all') =>
  scopeParam({ rule, whenNone });

export const NO_ROW_SCOPE_KEY = 'noRowScope';

/** La ruta no devuelve registros de nadie: configuración, catálogos. */
export const NoRowScope = (reason: string) =>
  SetMetadata(NO_ROW_SCOPE_KEY, reason);
