import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  PettyCashAdvanceStatus,
  PettyCashExpenseStatus,
  PettyCashReceiptType,
  PettyCashSettlementStatus,
} from '@prisma/client';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  ArrayMinSize,
  IsArray,
  IsBoolean,
  IsDateString,
  IsEnum,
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
  ValidateNested,
} from 'class-validator';
import { CashCountLineDto } from '../../../common/dto/cash-count.dto';

export class PettyCashSettingsDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  enabled?: boolean;

  @ApiPropertyOptional({ description: 'Cajas chicas por sucursal' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(50)
  maxPerBranch?: number;

  @ApiPropertyOptional({ description: 'Pedir la foto del comprobante' })
  @IsOptional()
  @IsBoolean()
  photoRequired?: boolean;

  @ApiPropertyOptional({ description: 'Horas para rendir un vale' })
  @IsOptional()
  @IsInt()
  @Min(1)
  @Max(24 * 60)
  advanceHours?: number;
}

export class CreatePettyCashFundDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(80)
  name: string;

  @ApiPropertyOptional({ description: 'Sin sucursal, es de la empresa' })
  @IsOptional()
  @IsUUID()
  branchId?: string;

  @ApiProperty({ description: 'Usuario responsable' })
  @IsUUID()
  custodianId: string;

  @ApiProperty({ description: 'Fondo fijo' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  fixedAmount: number;

  @ApiPropertyOptional({ description: 'Un gasto mayor pide aprobación' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  expenseCap?: number;

  @ApiProperty({ description: 'Cuenta de Tesorería de donde sale el fondo' })
  @IsUUID()
  fromAccountId: string;
}

export class UpdatePettyCashFundDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  custodianId?: string;

  @ApiPropertyOptional({ nullable: true })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  expenseCap?: number | null;
}

export class ExpenseCategoryDto {
  @ApiProperty()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name: string;
}

export class UpdateExpenseCategoryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MinLength(2)
  @MaxLength(60)
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isActive?: boolean;
}

export class CreatePettyCashExpenseDto {
  @ApiPropertyOptional({ description: 'Si se pagó con un vale abierto' })
  @IsOptional()
  @IsUUID()
  advanceId?: string;

  @ApiProperty()
  @IsUUID()
  categoryId: string;

  @ApiProperty({ example: '2026-12-26' })
  @IsDateString({ strict: true })
  date: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  amount: number;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  description: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(150)
  supplierName?: string;

  @ApiPropertyOptional({ example: '80012345-6' })
  @IsOptional()
  @IsString()
  @MaxLength(15)
  supplierRuc?: string;

  @ApiProperty({ enum: PettyCashReceiptType })
  @IsEnum(PettyCashReceiptType)
  receiptType: PettyCashReceiptType;

  @ApiPropertyOptional({ example: '001-001-0001234' })
  @IsOptional()
  @IsString()
  @MaxLength(20)
  receiptNumber?: string;

  @ApiPropertyOptional({ example: '12345678' })
  @IsOptional()
  @IsString()
  @MaxLength(8)
  timbrado?: string;

  @ApiPropertyOptional({ description: 'Gravado al 10 %, con IVA incluido' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  taxed10?: number;

  @ApiPropertyOptional({ description: 'Gravado al 5 %, con IVA incluido' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  taxed5?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  exempt?: number;

  @ApiPropertyOptional({ description: 'Foto del comprobante, ya subida' })
  @IsOptional()
  @IsUUID()
  receiptFileId?: string;
}

export class PettyCashReasonDto {
  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  note: string;
}

export class PettyCashExpensesQueryDto {
  @ApiPropertyOptional({ enum: PettyCashExpenseStatus })
  @IsOptional()
  @IsEnum(PettyCashExpenseStatus)
  status?: PettyCashExpenseStatus;
}

export class CreatePettyCashAdvanceDto {
  @ApiProperty({ description: 'Usuario que recibe la plata' })
  @IsUUID()
  recipientId: string;

  @ApiProperty()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @IsPositive()
  amount: number;

  @ApiProperty()
  @IsString()
  @MinLength(3)
  @MaxLength(300)
  purpose: string;
}

export class SettlePettyCashAdvanceDto {
  @ApiProperty({ description: 'Vuelto que devuelve' })
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  returnedAmount: number;

  @ApiPropertyOptional({ description: 'Obligatorio si falta plata' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class PettyCashAdvancesQueryDto {
  @ApiPropertyOptional({ enum: PettyCashAdvanceStatus })
  @IsOptional()
  @IsEnum(PettyCashAdvanceStatus)
  status?: PettyCashAdvanceStatus;
}

export class SettlementDecisionDto {
  @ApiProperty()
  @IsUUID()
  expenseId: string;

  @ApiProperty()
  @IsBoolean()
  accept: boolean;

  @ApiPropertyOptional({ description: 'Obligatorio al rechazar' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class ReviewPettyCashSettlementDto {
  @ApiProperty({ type: [SettlementDecisionDto] })
  @IsArray()
  @ArrayMinSize(1)
  @ArrayMaxSize(500)
  @ValidateNested({ each: true })
  @Type(() => SettlementDecisionDto)
  decisions: SettlementDecisionDto[];

  @ApiPropertyOptional({ description: 'De dónde sale la reposición' })
  @IsOptional()
  @IsUUID()
  fromAccountId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}

export class PettyCashSettlementsQueryDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  fundId?: string;

  @ApiPropertyOptional({ enum: PettyCashSettlementStatus })
  @IsOptional()
  @IsEnum(PettyCashSettlementStatus)
  status?: PettyCashSettlementStatus;
}

export class PettyCashCountDto {
  @ApiProperty({ type: [CashCountLineDto] })
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => CashCountLineDto)
  count: CashCountLineDto[];

  @ApiPropertyOptional({ description: 'Obligatorio si lo contado no coincide' })
  @IsOptional()
  @IsString()
  @MaxLength(300)
  note?: string;
}
