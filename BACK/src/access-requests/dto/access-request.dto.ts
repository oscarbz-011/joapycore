import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsOptional,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  ValidateIf,
} from 'class-validator';
import {
  PERMISSIONS,
  Permission,
} from '../../common/constants/permissions.constant';

/**
 * NEW crea una cuenta; REACTIVATE vuelve a abrir la que el empleado tuvo antes
 * de su baja; LINK le asigna una cuenta activa de la empresa que no tiene legajo.
 */
export const ACCOUNT_CHOICES = ['NEW', 'REACTIVATE', 'LINK'] as const;
export type AccountChoice = (typeof ACCOUNT_CHOICES)[number];

export class ApproveAccessRequestDto {
  @ApiPropertyOptional({ enum: ACCOUNT_CHOICES, default: 'NEW' })
  @IsOptional()
  @IsIn(ACCOUNT_CHOICES)
  account?: AccountChoice;

  @ApiPropertyOptional({
    description:
      'El correo de la cuenta: ahí llega la contraseña temporal. Obligatorio al crear; al reactivar, solo si cambia; no va en una revisión.',
  })
  // Si hace falta depende de la solicitud (una revisión no lo lleva): lo decide el servicio.
  @ValidateIf((dto: ApproveAccessRequestDto) => dto.email !== undefined)
  @IsEmail({}, { message: 'El correo de la cuenta no es válido' })
  @MaxLength(320, { message: 'El correo de la cuenta es demasiado largo' })
  email?: string;

  @ApiPropertyOptional({ description: 'La cuenta a vincular (LINK)' })
  @ValidateIf((dto: ApproveAccessRequestDto) => dto.account === 'LINK')
  @IsUUID()
  userId?: string;

  @ApiProperty({ type: [String] })
  @IsArray()
  @ArrayUnique()
  @IsUUID('all', { each: true })
  roleIds: string[];

  @ApiProperty({ enum: PERMISSIONS, isArray: true })
  @IsArray()
  @ArrayUnique()
  @IsIn(PERMISSIONS, { each: true })
  permissions: Permission[];
}

export class RejectAccessRequestDto {
  @ApiProperty()
  @IsString()
  @Matches(/\S/, { message: 'Escribí el motivo del rechazo' })
  @MaxLength(500)
  reason: string;
}
