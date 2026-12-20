import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  ArrayMaxSize,
  IsArray,
  IsNumber,
  IsOptional,
  IsUUID,
  Min,
  ValidateNested,
} from 'class-validator';
import {
  CashCountLineDto,
  CashFundDto,
} from '../../../common/dto/cash-count.dto';

export class OpenPosSessionDto {
  @ApiProperty()
  @IsUUID()
  terminalId!: string;

  @ApiProperty({ description: 'Monto de efectivo con el que se abre la caja' })
  @IsNumber()
  @Min(0)
  openingCash!: number;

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

  @ApiPropertyOptional({ type: CashFundDto })
  @IsOptional()
  @ValidateNested()
  @Type(() => CashFundDto)
  fund?: CashFundDto;
}
