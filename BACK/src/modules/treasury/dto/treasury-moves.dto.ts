import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { TreasuryDirection } from '@prisma/client';
import {
  IsDateString,
  IsEnum,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  MinLength,
} from 'class-validator';

export class TransferDto {
  @ApiProperty()
  @IsUUID()
  fromAccountId: string;

  @ApiProperty()
  @IsUUID()
  toAccountId: string;

  @ApiProperty({
    description: 'Lo que sale, en la moneda de la cuenta de origen',
  })
  @IsPositive()
  amount: number;

  @ApiPropertyOptional({
    description:
      'Lo que entra, en la moneda de la cuenta de destino. Solo entre monedas distintas; sin él se calcula con las cotizaciones del día',
  })
  @IsOptional()
  @IsPositive()
  toAmount?: number;

  @ApiProperty({ example: '2026-12-11' })
  @IsDateString()
  date: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(120)
  reference?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  description?: string;
}

export class AdjustmentDto {
  @ApiProperty()
  @IsUUID()
  accountId: string;

  @ApiProperty({ enum: TreasuryDirection })
  @IsEnum(TreasuryDirection)
  direction: TreasuryDirection;

  @ApiProperty({ description: 'En la moneda de la cuenta' })
  @IsPositive()
  amount: number;

  @ApiProperty({ example: '2026-12-11' })
  @IsDateString()
  date: string;

  @ApiProperty({ description: 'Motivo del ajuste' })
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}
