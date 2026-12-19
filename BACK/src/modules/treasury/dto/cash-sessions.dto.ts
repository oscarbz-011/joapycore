import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CashOutflowKind,
  CashOutflowMode,
  CashSessionStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  IsBoolean,
  IsEnum,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  MaxLength,
  Min,
  MinLength,
} from 'class-validator';

export class OpenCashSessionDto {
  @ApiProperty()
  @IsUUID()
  accountId: string;

  @ApiProperty({ description: 'Efectivo contado al abrir' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  declared: number;

  @ApiPropertyOptional({
    description: 'Obligatorio si lo contado no coincide con el saldo',
  })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CloseCashSessionDto {
  @ApiProperty({ description: 'Efectivo contado al cerrar' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  declared: number;

  @ApiPropertyOptional({ description: 'Obligatorio si hay diferencia' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CashOutflowDto {
  @ApiProperty({ enum: CashOutflowKind })
  @IsEnum(CashOutflowKind)
  kind: CashOutflowKind;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  amount: number;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  reason: string;
}

export class DecideCashOutflowDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class CashSessionsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  accountId?: string;

  @ApiPropertyOptional({ enum: CashSessionStatus })
  @IsOptional()
  @IsEnum(CashSessionStatus)
  status?: CashSessionStatus;
}

export class UpdateCashSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  requireCashSession?: boolean;

  @ApiPropertyOptional({ enum: CashOutflowMode })
  @IsOptional()
  @IsEnum(CashOutflowMode)
  cashOutflowMode?: CashOutflowMode;
}
