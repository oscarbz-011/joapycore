import { Logger } from '@nestjs/common';
import { PlatformDeliveryError } from '../../platform-email/platform-delivery';
import { PlatformEmailLimitError } from '../../platform-email/platform-email.service';
import { AccountMailer } from './account-mailer';

describe('AccountMailer', () => {
  const recipient = {
    email: 'ana@company.com',
    username: 'ana.lopez',
    firstName: 'Ana',
  };
  let platform: { isConfigured: jest.Mock; sendForTenant: jest.Mock };
  let warn: jest.SpyInstance;
  let mailer: AccountMailer;

  const send = (to = recipient, reason: 'created' | 'reset' = 'created') =>
    mailer.sendTempPassword('tenant-1', to, 'Tmp-Secret1', reason);

  beforeEach(() => {
    platform = {
      isConfigured: jest.fn().mockReturnValue(true),
      sendForTenant: jest.fn().mockResolvedValue({ messageId: 'm-1' }),
    };
    warn = jest.spyOn(Logger.prototype, 'warn').mockImplementation();
    mailer = new AccountMailer(platform as never);
  });

  afterEach(() => {
    warn.mockRestore();
    jest.useRealTimers();
  });

  const sent = () =>
    (
      platform.sendForTenant.mock.calls as [
        {
          tenantId: string;
          to: string;
          subject: string;
          text: string;
          html: string;
        },
      ][]
    )[0][0];

  it('sends the password to the registered email on behalf of the company', async () => {
    expect(await send()).toBe('SENT');

    expect(sent()).toMatchObject({ tenantId: 'tenant-1', to: recipient.email });
    expect(sent().text).toContain('Contraseña temporal: Tmp-Secret1');
    expect(sent().text).toContain('ana.lopez');
    expect(sent().text).toContain('24 horas');
    expect(sent().html).toContain('Tmp-Secret1');
  });

  it('keeps the password out of the subject, which is stored', async () => {
    await send();
    await send(recipient, 'reset');

    for (const [email] of platform.sendForTenant.mock.calls as [
      { subject: string },
    ][]) {
      expect(email.subject).not.toContain('Tmp-Secret1');
    }
  });

  it('escapes names so they cannot inject markup', async () => {
    await send({ ...recipient, firstName: '<img src=x>"&' });

    expect(sent().html).toContain('&lt;img src=x&gt;&quot;&amp;');
    expect(sent().html).not.toContain('<img');
  });

  it('is ready only when there is a sender configured', () => {
    expect(() => mailer.assertReady()).not.toThrow();

    platform.isConfigured.mockReturnValue(false);
    expect(() => mailer.assertReady()).toThrow(
      'no tiene un correo configurado',
    );
  });

  it.each([
    [new PlatformDeliveryError('REJECTED', false, false, 'x'), 'FAILED'],
    [new PlatformDeliveryError('UNREACHABLE', true, true, 'x'), 'UNKNOWN'],
    [new PlatformEmailLimitError(200), 'FAILED'],
    [new Error('ana@company.com Tmp-Secret1'), 'UNKNOWN'],
  ])(
    'never throws nor logs the recipient or the password: %s',
    async (error, expected) => {
      platform.sendForTenant.mockRejectedValue(error);

      expect(await send()).toBe(expected);
      const logged = JSON.stringify(warn.mock.calls);
      expect(logged).not.toContain('Tmp-Secret1');
      expect(logged).not.toContain('ana@company.com');
    },
  );

  it('does not wait forever for a slow mail server', async () => {
    jest.useFakeTimers();
    platform.sendForTenant.mockReturnValue(new Promise(() => undefined));

    const result = send();
    await jest.advanceTimersByTimeAsync(15_000);

    expect(await result).toBe('UNKNOWN');
  });
});
