import {
  HttpException,
  Injectable,
  Logger,
  UnprocessableEntityException,
} from '@nestjs/common';
import { TEMP_PASSWORD_TTL_MS } from '../../common/utils/temp-password.util';
import { PlatformDeliveryError } from '../../platform-email/platform-delivery';
import { PlatformEmailService } from '../../platform-email/platform-email.service';

// Quien crea la cuenta espera la respuesta: un servidor de correo lento no
// puede dejar la pantalla colgada.
const MAX_WAIT_MS = 15_000;

/** Qué pasó con el correo que lleva la clave temporal. */
export type TempPasswordDelivery = 'SENT' | 'UNKNOWN' | 'FAILED';

export interface SentTempPassword {
  emailDelivery: TempPasswordDelivery;
}

interface Recipient {
  email: string;
  username: string | null;
  firstName: string;
}

const escapeHtml = (text: string) =>
  text
    .replace(/&/g, '&amp;')
    .replace(/</g, '&lt;')
    .replace(/>/g, '&gt;')
    .replace(/"/g, '&quot;');

/** Los correos de las cuentas de usuario, por el remitente de la plataforma. */
@Injectable()
export class AccountMailer {
  private readonly logger = new Logger(AccountMailer.name);

  constructor(private readonly platformEmail: PlatformEmailService) {}

  /**
   * La clave solo viaja por correo: sin un remitente, la cuenta quedaría sin
   * forma de entrar. Se llama antes de guardar nada.
   */
  assertReady(): void {
    if (this.platformEmail.isConfigured()) return;
    throw new UnprocessableEntityException(
      'El sistema no tiene un correo configurado para enviar la contraseña',
    );
  }

  /** Nunca lanza: la cuenta ya está guardada y el correo se puede reenviar. */
  async sendTempPassword(
    tenantId: string,
    recipient: Recipient,
    tempPassword: string,
    reason: 'created' | 'reset',
  ): Promise<TempPasswordDelivery> {
    let timer: NodeJS.Timeout | undefined;
    const timeout = new Promise<TempPasswordDelivery>((resolve) => {
      timer = setTimeout(() => resolve('UNKNOWN'), MAX_WAIT_MS);
    });
    try {
      return await Promise.race([
        this.deliver(tenantId, recipient, tempPassword, reason),
        timeout,
      ]);
    } finally {
      clearTimeout(timer);
    }
  }

  private async deliver(
    tenantId: string,
    { email, username, firstName }: Recipient,
    tempPassword: string,
    reason: 'created' | 'reset',
  ): Promise<TempPasswordDelivery> {
    const subject =
      reason === 'created'
        ? 'Tu cuenta para ingresar al sistema'
        : 'Tu nueva contraseña temporal';
    const intro =
      reason === 'created'
        ? 'Se creó tu cuenta para ingresar al sistema.'
        : 'Se generó una nueva contraseña temporal para tu cuenta. La anterior ya no sirve.';
    const login = username ? `${username} (o ${email})` : email;
    const hours = TEMP_PASSWORD_TTL_MS / 3_600_000;
    const closing = [
      `La contraseña vence en ${hours} horas y vas a tener que cambiarla al ingresar.`,
      'Si no esperabas este correo, avisá a quien administra el sistema en tu empresa.',
    ];
    try {
      // A cuenta de la empresa: cuenta para su tope diario y la respuesta le
      // llega a ella.
      await this.platformEmail.sendForTenant({
        tenantId,
        purpose: 'user.temp_password',
        to: email,
        subject,
        text: [
          `Hola ${firstName}:`,
          intro,
          `Usuario: ${login}\nContraseña temporal: ${tempPassword}`,
          ...closing,
        ].join('\n\n'),
        html: [
          `<p>Hola ${escapeHtml(firstName)}:</p>`,
          `<p>${intro}</p>`,
          `<p>Usuario: <strong>${escapeHtml(login)}</strong><br>`,
          `Contraseña temporal: <strong>${escapeHtml(tempPassword)}</strong></p>`,
          ...closing.map((line) => `<p>${line}</p>`),
        ].join('\n'),
      });
      return 'SENT';
    } catch (error) {
      const rejected =
        error instanceof PlatformDeliveryError
          ? !error.ambiguous
          : error instanceof HttpException;
      this.logger.warn(
        `La contraseña temporal no se pudo enviar por correo (${
          error instanceof PlatformDeliveryError ? error.code : 'sin código'
        })`,
      );
      return rejected ? 'FAILED' : 'UNKNOWN';
    }
  }
}
