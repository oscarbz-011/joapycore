import { ApiProperty } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { ArrayMinSize, ArrayUnique, IsArray, IsEnum } from 'class-validator';

export class UpdatePosSettingsDto {
  @ApiProperty({ enum: PaymentMethod, isArray: true })
  @IsArray()
  @ArrayMinSize(1, { message: 'Elegí al menos un medio de pago para el POS' })
  @ArrayUnique()
  @IsEnum(PaymentMethod, { each: true })
  paymentMethods!: PaymentMethod[];
}
