import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import {
  IsDateString,
  IsEnum,
  IsInt,
  IsOptional,
  IsString,
  Min,
} from 'class-validator';
import { ContractType, PaymentMethod } from '@prisma/client';

export class TerminateEmployeeDto {
  @ApiPropertyOptional({
    description: 'Fecha de baja; sin fecha, hoy',
    example: '2026-12-31',
  })
  @IsOptional()
  @IsDateString()
  terminationDate?: string;
}

/** Nueva alta dentro del mismo legajo: los datos personales no cambian. */
export class RehireEmployeeDto {
  @ApiProperty({ example: '2027-02-01' })
  @IsDateString()
  hireDate: string;

  @ApiPropertyOptional({ enum: ContractType })
  @IsOptional()
  @IsEnum(ContractType)
  contractType?: ContractType;

  @ApiPropertyOptional() @IsOptional() @IsString() areaId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() positionId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() managerId?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() branchId?: string;

  @ApiProperty() @IsInt() @Min(0) baseSalary: number;

  @ApiPropertyOptional({ enum: PaymentMethod })
  @IsOptional()
  @IsEnum(PaymentMethod)
  paymentMethod?: PaymentMethod;

  @ApiPropertyOptional() @IsOptional() @IsString() bankName?: string;
  @ApiPropertyOptional() @IsOptional() @IsString() bankAccount?: string;
}
