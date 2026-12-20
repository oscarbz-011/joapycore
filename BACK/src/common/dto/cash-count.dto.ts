import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsIn,
  IsInt,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Max,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';
import type { DenominationKind } from '../money/cash-denominations';

/** Arqueo de caja, compartido por Tesorería y el POS. */
export class CashCountLineDto {
  @ApiProperty({ enum: ['BILL', 'COIN'] })
  @IsIn(['BILL', 'COIN'])
  kind: DenominationKind;

  @ApiProperty({ description: 'Valor del billete o la moneda' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  value: number;

  @ApiProperty()
  @IsInt()
  @Min(0)
  @Max(1_000_000)
  quantity: number;
}

export class CashFundDto {
  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  amount: number;

  @ApiPropertyOptional({ description: 'Cuenta de Tesorería de donde sale' })
  @IsOptional()
  @IsUUID()
  fromAccountId?: string;

  @ApiPropertyOptional({ description: 'De dónde sale si no es una cuenta' })
  @IsOptional()
  @IsString()
  @MinLength(3)
  @MaxLength(200)
  origin?: string;
}
