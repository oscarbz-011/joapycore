import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsString,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import { CashCountLineDto } from '../../../common/dto/cash-count.dto';

export class ClosePosSessionDto {
  @ApiProperty({ description: 'Monto de efectivo contado al cerrar' })
  @IsNumber()
  @Min(0)
  closingCash!: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiPropertyOptional({
    type: [CashCountLineDto],
    description: 'Arqueo por billetes y monedas; si viene, define el monto',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(30)
  @ValidateNested({ each: true })
  @Type(() => CashCountLineDto)
  count?: CashCountLineDto[];

  @ApiPropertyOptional({ description: 'Lo que queda en la caja' })
  @IsOptional()
  @Type(() => Number)
  @IsNumber({ maxDecimalPlaces: 8 })
  @Min(0)
  keep?: number;

  @ApiPropertyOptional({ description: 'Adónde va el resto del efectivo' })
  @IsOptional()
  @IsUUID()
  depositAccountId?: string;
}
