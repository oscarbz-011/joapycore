import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  CashDepositStatus,
  CashOutflowKind,
  CashOutflowMode,
  CashSessionStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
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
  ValidateNested,
} from 'class-validator';
import {
  CashCountLineDto,
  CashFundDto,
} from '../../../common/dto/cash-count.dto';

/** Arqueo: por billetes y monedas, o solo el total en monedas sin desglose. */
export class CashCountDto {
  @ApiPropertyOptional({ type: [CashCountLineDto] })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => CashCountLineDto)
  count?: CashCountLineDto[];

  @ApiPropertyOptional({ description: 'Solo en monedas sin desglose' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  declared?: number;

  @ApiPropertyOptional({ description: 'Obligatorio si lo contado no coincide' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class OpenCashSessionDto extends CashCountDto {
  @ApiProperty()
  @IsUUID()
  accountId: string;

  @ApiPropertyOptional({ type: CashFundDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CashFundDto)
  fund?: CashFundDto;
}

export class CloseCashSessionDto extends CashCountDto {
  @ApiPropertyOptional({
    description: 'Lo que queda para la próxima apertura; sin dato, queda todo',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  keep?: number;

  @ApiPropertyOptional({ description: 'Adónde va lo que no queda en la caja' })
  @IsOptional()
  @IsUUID()
  depositAccountId?: string;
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

export class ConfirmCashDepositDto {
  @ApiPropertyOptional({
    description: 'Lo que llegó; sin dato, lo que se envió',
  })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  receivedAmount?: number;

  @ApiPropertyOptional({ description: 'Obligatorio si llegó otro monto' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}

export class RejectCashDepositDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(500)
  note: string;
}

export class CashDepositsQueryDto {
  @ApiPropertyOptional({ enum: CashDepositStatus })
  @IsOptional()
  @IsEnum(CashDepositStatus)
  status?: CashDepositStatus;
}

export class AssignCashierDto {
  @ApiProperty({ description: 'Caja en la que va a operar el cajero' })
  @IsUUID()
  accountId!: string;
}
