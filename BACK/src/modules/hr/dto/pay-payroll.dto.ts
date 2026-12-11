import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import { IsEnum, IsOptional, IsUUID } from 'class-validator';

export class PayPayrollDto {
  @ApiProperty({
    enum: PaymentMethod,
    description: 'Cómo se pagan los sueldos',
  })
  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @ApiPropertyOptional({
    description: 'Cuenta de Tesorería; sin ella se usa la cuenta por defecto',
  })
  @IsOptional()
  @IsUUID()
  financialAccountId?: string;
}
