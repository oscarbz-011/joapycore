import {
  ConflictException,
  ForbiddenException,
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import { EventBus } from '../../../common/events/event-bus';
import { PrismaService } from '../../../prisma/prisma.service';
import type { PrismaClientOrTx } from '../../../prisma/types';
import { CashSessionsRepository } from '../repositories/cash-sessions.repository';
import { CashierAssignmentsRepository } from '../repositories/cashier-assignments.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';

const fullName = (p: { firstName: string; lastName: string }) =>
  `${p.firstName} ${p.lastName}`.trim();

@Injectable()
export class CashierAssignmentsService {
  constructor(
    private readonly prisma: PrismaService,
    private readonly assignments: CashierAssignmentsRepository,
    private readonly sessions: CashSessionsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly eventEmitter: EventBus,
  ) {}

  /** Los cajeros de la empresa, con su caja y si la tienen abierta. */
  async list(tenantId: string) {
    const [cashiers, assignments, open] = await Promise.all([
      this.sources.cashiers(tenantId),
      this.assignments.findAll(tenantId),
      this.sessions.findOpen(tenantId),
    ]);
    const assigners = new Map(
      (
        await this.sources.people(
          tenantId,
          assignments.flatMap((a) => (a.assignedById ? [a.assignedById] : [])),
        )
      ).map((p) => [p.id, p]),
    );
    return cashiers.map((user) => {
      const assignment = assignments.find((a) => a.userId === user.id);
      const session = open.find((s) => s.openedById === user.id);
      return {
        ...user,
        assignment: assignment
          ? {
              account: assignment.account,
              assignedAt: assignment.assignedAt,
              assignedBy: assignment.assignedById
                ? (assigners.get(assignment.assignedById) ?? null)
                : null,
            }
          : null,
        openSession: session
          ? {
              id: session.id,
              account: { id: session.account.id, name: session.account.name },
            }
          : null,
      };
    });
  }

  /** Los cajeros asignados a cada caja. */
  async byAccount(tenantId: string) {
    const all = await this.assignments.findAll(tenantId);
    const people = new Map(
      (
        await this.sources.people(
          tenantId,
          all.map((a) => a.userId),
        )
      ).map((p) => [p.id, p]),
    );
    const grouped = new Map<
      string,
      Array<{ id: string; firstName: string; lastName: string }>
    >();
    for (const a of all) {
      const person = people.get(a.userId);
      if (!person) continue;
      grouped.set(a.accountId, [...(grouped.get(a.accountId) ?? []), person]);
    }
    return grouped;
  }

  /** La caja del usuario; el Owner puede abrir cualquiera. */
  async mine(tenantId: string, userId: string) {
    const [owner, assignment] = await Promise.all([
      this.sources.isOwner(tenantId, userId),
      this.assignments.findForUser(tenantId, userId),
    ]);
    return { owner, account: assignment?.account ?? null };
  }

  async assign(
    tenantId: string,
    actorId: string,
    userId: string,
    accountId: string,
  ) {
    const user = await this.cashier(tenantId, userId);
    const account = (await this.sessions.cashAccounts(tenantId)).find(
      (a) => a.id === accountId,
    );
    if (!account) {
      throw new UnprocessableEntityException(
        'La caja no existe o está inactiva',
      );
    }
    const assignment = await this.prisma.$transaction(async (tx) => {
      await this.assertClosed(tx, tenantId, user, accountId);
      return this.assignments.upsert(tx, tenantId, {
        userId,
        accountId,
        assignedById: actorId,
      });
    });
    this.audit(tenantId, actorId, 'cashier.assign', userId, {
      accountId,
      accountName: account.name,
    });
    return assignment;
  }

  async unassign(tenantId: string, actorId: string, userId: string) {
    const user = await this.cashier(tenantId, userId);
    await this.prisma.$transaction(async (tx) => {
      await this.assertClosed(tx, tenantId, user, null);
      await this.assignments.remove(tx, tenantId, userId);
    });
    this.audit(tenantId, actorId, 'cashier.unassign', userId, null);
    return { ok: true };
  }

  /** Cada cajero abre solo la caja que tiene asignada; el Owner, cualquiera. */
  async assertCanOpen(
    db: PrismaClientOrTx,
    tenantId: string,
    userId: string,
    accountId: string,
  ) {
    if (await this.sources.isOwner(tenantId, userId, db)) return;
    const assignment = await this.assignments.findForUser(tenantId, userId, db);
    if (!assignment) {
      throw new ForbiddenException(
        'No tenés una caja asignada: pedile a tu supervisor que te asigne una',
      );
    }
    if (assignment.accountId !== accountId) {
      throw new ForbiddenException(
        `Tu caja es ${assignment.account.name}: solo podés abrir esa`,
      );
    }
  }

  private async cashier(tenantId: string, userId: string) {
    const user = await this.sources.findUser(tenantId, userId);
    if (!user) throw new NotFoundException('Usuario no encontrado');
    const canOperate = (await this.sources.cashiers(tenantId)).some(
      (c) => c.id === userId,
    );
    if (!canOperate) {
      throw new UnprocessableEntityException(
        `${fullName(user)} no tiene permiso para operar una caja`,
      );
    }
    return user;
  }

  /** Con la sesión abierta no se cambia de caja: primero se cierra. */
  private async assertClosed(
    db: PrismaClientOrTx,
    tenantId: string,
    user: { id: string; firstName: string; lastName: string },
    nextAccountId: string | null,
  ) {
    const open = await this.sessions.findOpenByUser(db, tenantId, user.id);
    if (open && open.accountId !== nextAccountId) {
      throw new ConflictException(
        `${fullName(user)} tiene abierta la caja ${open.account.name}: tiene que cerrarla antes de cambiar de caja`,
      );
    }
  }

  private audit(
    tenantId: string,
    userId: string,
    action: string,
    resourceId: string,
    after: unknown,
  ) {
    this.eventEmitter.emit('audit.log', {
      tenantId,
      userId,
      module: 'treasury',
      action,
      resourceId,
      after,
    } satisfies AuditLogEvent);
  }
}
