import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { Transform } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNotEmpty,
  IsOptional,
  IsString,
  MaxLength,
} from 'class-validator';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim().replace(/\s+/g, ' ') : value;

export class CreatePosPaymentMethodDto {
  @ApiProperty({ example: 'Bancard QR' })
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Escribí el nombre del medio de pago' })
  @MaxLength(60)
  name!: string;

  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod, { message: 'Elegí el tipo del medio de pago' })
  type!: PaymentMethod;
}

export class UpdatePosPaymentMethodDto {
  @ApiPropertyOptional()
  @IsOptional()
  @Transform(trim)
  @IsString()
  @IsNotEmpty({ message: 'Escribí el nombre del medio de pago' })
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod, { message: 'Elegí el tipo del medio de pago' })
  type?: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}
