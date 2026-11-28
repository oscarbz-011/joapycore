import * as bcrypt from 'bcryptjs';
import {
  buildTempPasswordExpiry,
  generateTempPassword,
} from '../../common/utils/temp-password.util';

const SALT_ROUNDS = 10;

/**
 * Una clave temporal y los campos con que se guarda. La clave en sí no se
 * guarda: se muestra una vez y se envía al correo de la cuenta.
 */
export async function newTempPassword() {
  const plain = generateTempPassword();
  return {
    plain,
    fields: {
      passwordHash: await bcrypt.hash(plain, SALT_ROUNDS),
      mustChangePassword: true,
      tempPasswordExpiresAt: buildTempPasswordExpiry(),
    },
  };
}
