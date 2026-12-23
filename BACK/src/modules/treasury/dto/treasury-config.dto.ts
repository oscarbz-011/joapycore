import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { PaymentMethod } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsDateString,
  IsEnum,
  IsIn,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Length,
} from 'class-validator';

export class UpdateTreasurySettingsDto {
  @ApiProperty({
    example: ['USD'],
    description: 'Monedas habilitadas además de la moneda base',
  })
  @IsArray()
  @ArrayMaxSize(10)
  @IsString({ each: true })
  @Length(3, 3, { each: true })
  enabledCurrencies: string[];
}

export class UpsertExchangeRateDto {
  @ApiProperty({ example: 'USD' })
  @IsString()
  @Length(3, 3)
  currency: string;

  @ApiProperty({ example: '2026-12-11' })
  @IsDateString()
  date: string;

  @ApiProperty({
    example: 7300,
    description: 'Unidades de la moneda base por unidad de la moneda',
  })
  @IsPositive()
  rate: number;
}

export class ExchangeRatesQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @Length(3, 3)
  currency?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  from?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsDateString()
  to?: string;
}

export class SetDefaultAccountDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @ApiPropertyOptional({ description: 'Sin sucursal vale para todas' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty()
  @IsUUID()
  accountId: string;
}

export class PayableAccountsQueryDto {
  @ApiProperty({ enum: PaymentMethod })
  @IsEnum(PaymentMethod)
  paymentMethod: PaymentMethod;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiPropertyOptional({
    enum: ['IN', 'OUT'],
    description: 'Con IN y efectivo, informa la caja abierta de quien cobra',
  })
  @IsOptional()
  @IsIn(['IN', 'OUT'])
  direction?: 'IN' | 'OUT';
}
