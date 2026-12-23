import { describe, expect, it } from 'vitest';
import { billingTabAccess } from './billing-settings';

const base = { tenantRead: true, tenantUpdate: false, billingModule: true, sifenRead: false };

describe('billingTabAccess', () => {
  it('shows the tab with only billing, for fiscal data without SIFEN', () => {
    expect(billingTabAccess(base)).toEqual({ fiscal: true, sifen: false, tab: true });
  });

  it('hides fiscal data without the billing module', () => {
    expect(billingTabAccess({ ...base, billingModule: false })).toEqual({ fiscal: false, sifen: false, tab: false });
    expect(billingTabAccess({ ...base, billingModule: false, sifenRead: true })).toEqual({
      fiscal: false,
      sifen: true,
      tab: true,
    });
  });

  it('needs to be able to see the company', () => {
    expect(billingTabAccess({ ...base, tenantRead: false })).toMatchObject({ fiscal: false, tab: false });
    expect(billingTabAccess({ ...base, tenantRead: false, tenantUpdate: true })).toMatchObject({ fiscal: true });
  });
});
