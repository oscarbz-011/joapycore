import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { ApproveAccessRequestDto } from './access-request.dto';

const messages = (body: object) =>
  validateSync(plainToInstance(ApproveAccessRequestDto, body)).flatMap(
    (error) => Object.values(error.constraints ?? {}),
  );

describe('ApproveAccessRequestDto', () => {
  it('lets a review through without an email: the account already exists', () => {
    expect(messages({ roleIds: [], permissions: ['sales:read'] })).toEqual([]);
  });

  it('rejects a malformed email in Spanish', () => {
    expect(
      messages({ email: 'ana', roleIds: [], permissions: ['sales:read'] }),
    ).toEqual(['El correo de la cuenta no es válido']);
  });
});
