import {
  Injectable,
  NotFoundException,
  UnprocessableEntityException,
} from '@nestjs/common';
import type { AuditLogEvent } from '../../../audit/audit-log.event';
import { EventBus } from '../../../common/events/event-bus';
import { money } from '../../../common/money/money';
import { CURRENCIES, CURRENCY_CODES, isCurrency } from '../currencies';
import { dateOnly } from '../dates';
import type {
  ExchangeRatesQueryDto,
  PayableAccountsQueryDto,
  SetDefaultAccountDto,
  UpdateTreasurySettingsDto,
  UpsertExchangeRateDto,
} from '../dto/treasury-config.dto';
import { CashSessionsRepository } from '../repositories/cash-sessions.repository';
import { ExchangeRatesRepository } from '../repositories/exchange-rates.repository';
import { FinancialAccountsRepository } from '../repositories/financial-accounts.repository';
import { TreasurySettingsRepository } from '../repositories/treasury-settings.repository';
import { TreasurySourcesRepository } from '../repositories/treasury-sources.repository';

@Injectable()
export class TreasuryConfigService {
  constructor(
    private readonly settings: TreasurySettingsRepository,
    private readonly rates: ExchangeRatesRepository,
    private readonly accounts: FinancialAccountsRepository,
    private readonly sources: TreasurySourcesRepository,
    private readonly eventEmitter: EventBus,
    private readonly cashSessions: CashSessionsRepository,
  ) {}

  async getSettings(tenantId: string) {
    const [baseCurrency, settings] = await Promise.all([
      this.sources.baseCurrency(tenantId),
      this.settings.find(tenantId),
    ]);
    return {
      baseCurrency,
      enabledCurrencies: settings?.enabledCurrencies ?? [],
      currencies: CURRENCY_CODES.map((code) => ({ code, ...CURRENCIES[code] })),
    };
  }

  async updateSettings(
    tenantId: string,
    userId: string,
    dto: UpdateTreasurySettingsDto,
  ) {
    const current = await this.getSettings(tenantId);
    const unknown = dto.enabledCurrencies.filter((c) => !isCurrency(c));
    if (unknown.length > 0) {
      throw new UnprocessableEntityException(
        `Moneda no admitida: ${unknown.join(', ')}`,
      );
    }
    const next = [...new Set(dto.enabledCurrencies)].filter(
      (c) => c !== current.baseCurrency,
    );
    const removed = current.enabledCurrencies.filter((c) => !next.includes(c));
    if (
      removed.length > 0 &&
      (await this.accounts.countActiveIn(tenantId, removed)) > 0
    ) {
      throw new UnprocessableEntityException(
        `Hay cuentas activas en ${removed.join(', ')}: desactivalas antes de quitar la moneda`,
      );
    }
    await this.settings.saveCurrencies(tenantId, next);
    this.audit(tenantId, userId, 'treasury.settings.updated', tenantId, {
      enabledCurrencies: next,
    });
    return this.getSettings(tenantId);
  }

  listRates(tenantId: string, query: ExchangeRatesQueryDto) {
    return this.rates.findAll(tenantId, {
      currency: query.currency,
      from: query.from ? dateOnly(query.from) : undefined,
      to: query.to ? dateOnly(query.to) : undefined,
    });
  }

  /** La del día pedido o la última anterior; null si nunca se cargó. */
  async effectiveRate(tenantId: string, currency: string, date: string) {
    const base = await this.sources.baseCurrency(tenantId);
    if (currency === base) return { currency, date, rate: '1' };
    const rate = await this.rates.findEffective(
      tenantId,
      currency,
      dateOnly(date),
    );
    return rate
      ? { currency, date: rate.date, rate: rate.rate.toString() }
      : null;
  }

  async upsertRate(
    tenantId: string,
    userId: string,
    dto: UpsertExchangeRateDto,
  ) {
    const { baseCurrency, enabledCurrencies } =
      await this.getSettings(tenantId);
    if (
      dto.currency === baseCurrency ||
      !enabledCurrencies.includes(dto.currency)
    ) {
      throw new UnprocessableEntityException(
        `La moneda ${dto.currency} no está habilitada en Tesorería`,
      );
    }
    const saved = await this.rates.upsert(
      tenantId,
      dto.currency,
      dateOnly(dto.date),
      money(dto.rate).toDecimalPlaces(8),
    );
    this.audit(tenantId, userId, 'treasury.rate.saved', saved.id, dto);
    return saved;
  }

  listDefaults(tenantId: string) {
    return this.accounts.findDefaults(tenantId);
  }

  async setDefault(
    tenantId: string,
    userId: string,
    dto: SetDefaultAccountDto,
  ) {
    const base = await this.sources.baseCurrency(tenantId);
    const account = await this.accounts.findById(tenantId, dto.accountId);
    if (!account?.isActive) {
      throw new UnprocessableEntityException(
        'La cuenta no existe o está inactiva',
      );
    }
    if (account.type === 'PETTY_CASH') {
      throw new UnprocessableEntityException(
        'La caja chica no recibe cobros ni paga compras: elegí otra cuenta',
      );
    }
    if (account.currency !== base) {
      throw new UnprocessableEntityException(
        `Los cobros y pagos son en ${base}: la cuenta por defecto tiene que ser en esa moneda`,
      );
    }
    if (
      dto.branchId &&
      !(await this.sources.findBranch(tenantId, dto.branchId))
    ) {
      throw new NotFoundException('Sucursal no encontrada');
    }
    if (account.branchId && account.branchId !== dto.branchId) {
      throw new UnprocessableEntityException(
        'La cuenta es de una sucursal: solo puede ser la cuenta por defecto de esa sucursal',
      );
    }
    const saved = await this.accounts.setDefault(
      tenantId,
      dto.paymentMethod,
      dto.branchId ?? null,
      dto.accountId,
    );
    this.audit(tenantId, userId, 'treasury.default.saved', saved.id, dto);
    return saved;
  }

  async removeDefault(tenantId: string, userId: string, id: string) {
    const { count } = await this.accounts.removeDefault(tenantId, id);
    if (count === 0)
      throw new NotFoundException('Cuenta por defecto no encontrada');
    this.audit(tenantId, userId, 'treasury.default.removed', id, null);
  }

  /** Para los formularios de cobro y pago: las cuentas posibles y la que se propone. */
  async payableAccounts(
    tenantId: string,
    userId: string,
    query: PayableAccountsQueryDto,
  ) {
    const base = await this.sources.baseCurrency(tenantId);
    const [accounts, fallback] = await Promise.all([
      this.accounts.findPayable(tenantId, base),
      this.accounts.findDefaultFor(
        tenantId,
        query.paymentMethod,
        query.branchId ?? null,
      ),
    ]);
    const defaultAccountId =
      fallback && accounts.some((a) => a.id === fallback.accountId)
        ? fallback.accountId
        : null;
    const till = await this.tillFor(tenantId, userId, query);
    if (till.session) {
      return {
        accounts: accounts.filter((a) => a.id === till.session?.accountId),
        defaultAccountId: till.session.accountId,
        till,
      };
    }
    return { accounts, defaultAccountId, till };
  }

  /** Con la caja obligatoria, el efectivo que se cobra va a la caja abierta del usuario. */
  private async tillFor(
    tenantId: string,
    userId: string,
    query: PayableAccountsQueryDto,
  ) {
    const collectsCash =
      query.paymentMethod === 'CASH' && query.direction === 'IN';
    if (!collectsCash) return { required: false, session: null };
    const settings = await this.settings.find(tenantId);
    if (settings && !settings.requireCashSession) {
      return { required: false, session: null };
    }
    const open = await this.cashSessions.openOf(tenantId, userId);
    return {
      required: true,
      session: open
        ? {
            id: open.id,
            accountId: open.accountId,
            accountName: open.account.name,
          }
        : null,
    };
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
