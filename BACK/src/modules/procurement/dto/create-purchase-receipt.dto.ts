import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { Type } from 'class-transformer';
import {
  IsArray,
  IsDateString,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  ValidateNested,
} from 'class-validator';

export class ReceiptItemDto {
  @ApiProperty()
  @IsUUID()
  purchaseOrderItemId: string;

  @ApiProperty({ minimum: 1 })
  @IsNumber(
    { maxDecimalPlaces: 3 },
    { message: 'La cantidad recibida tiene que ser un número' },
  )
  @IsPositive({
    message:
      'La cantidad recibida tiene que ser mayor que cero: dejá afuera los ítems que no llegaron',
  })
  quantity: number;

  @ApiPropertyOptional({ description: 'Solo si el producto usa lotes' })
  @IsOptional()
  @IsString()
  batchNumber?: string;

  @ApiPropertyOptional({ description: 'Vencimiento del lote, solo si aplica' })
  @IsOptional()
  @IsDateString()
  expiresAt?: string;

  @ApiPropertyOptional({
    type: [String],
    description:
      'N/S para productos serializados — debe coincidir con quantity',
  })
  @IsOptional()
  @IsArray()
  @IsString({ each: true })
  serialNumbers?: string[];
}

export class CreatePurchaseReceiptDto {
  @ApiProperty({ description: 'Depósito donde ingresa la mercadería' })
  @IsUUID(undefined, { message: 'Elegí el depósito de ingreso' })
  warehouseId: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  notes?: string;

  @ApiProperty({ type: [ReceiptItemDto] })
  @IsArray()
  @ValidateNested({ each: true })
  @Type(() => ReceiptItemDto)
  items: ReceiptItemDto[];
}
