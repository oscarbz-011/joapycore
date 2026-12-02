import { ApiProperty } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsEmail,
  IsIn,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
} from 'class-validator';
import {
  PERMISSIONS,
  Permission,
} from '../../common/constants/permissions.constant';

export class ApproveAccessRequestDto {
  @ApiProperty({
    description: 'El correo de la cuenta: ahí llega la contraseña temporal',
  })
  @IsEmail()
  @MaxLength(320)
  email: string;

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
