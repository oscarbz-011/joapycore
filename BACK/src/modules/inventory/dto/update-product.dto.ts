import { UNIT_CODES } from '../../../common/units/units-of-measure';
import { Transform } from 'class-transformer';
import { barcodeValue } from './barcode';
import { ApiPropertyOptional } from '@nestjs/swagger';
import {
  ArrayUnique,
  IsArray,
  IsBoolean,
  IsEnum,
  IsIn,
  IsNumber,
  IsOptional,
  IsPositive,
  IsString,
  IsUUID,
  Matches,
  MaxLength,
  Min,
} from 'class-validator';
import {
  MarkupType,
  OrderChannel,
  ProductKind,
  ProductStatus,
} from '@prisma/client';

export class UpdateProductDto {
  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  categoryId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsUUID()
  brandId?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  model?: string;

  @ApiPropertyOptional({
    description: 'Código de barras; vacío o null lo borra',
    nullable: true,
  })
  @IsOptional()
  @Transform(barcodeValue)
  @IsString()
  @MaxLength(64)
  @Matches(/^\S+$/, { message: 'El código de barras no lleva espacios' })
  barcode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  name?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  description?: string;

  @ApiPropertyOptional({
    description: 'Código de la tabla de unidades de medida de SIFEN',
  })
  @IsOptional()
  @IsIn(UNIT_CODES, {
    message: 'La unidad de medida no está en la tabla de SIFEN',
  })
  unitCode?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  costPrice?: number;

  @ApiPropertyOptional()
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @IsPositive()
  salePrice?: number;

  // El paso a ACTIVE valida que la ficha esté completa (ver
  // ProductsService.assertActivatable) — no es un simple set del campo.
  @ApiPropertyOptional({ enum: ProductStatus })
  @IsOptional()
  @IsEnum(ProductStatus)
  status?: ProductStatus;

  // Cambiar el tipo NO recalcula isPurchasable ni salesChannels: si el usuario
  // ya los ajustó a mano, pisarlos sería perder su decisión.
  @ApiPropertyOptional({ enum: ProductKind })
  @IsOptional()
  @IsEnum(ProductKind)
  kind?: ProductKind;

  @ApiPropertyOptional()
  @IsOptional()
  @IsBoolean()
  isPurchasable?: boolean;

  @ApiPropertyOptional()
  @IsOptional()
  @IsArray()
  @ArrayUnique()
  @IsEnum(OrderChannel, { each: true })
  salesChannels?: OrderChannel[];

  @ApiPropertyOptional({
    description:
      'Gestiona el stock separado por lotes (fecha de ingreso, costo, vencimiento)',
  })
  @IsOptional()
  @IsBoolean()
  usesLots?: boolean;

  @ApiPropertyOptional({
    minimum: 0,
    description:
      'Stock mínimo: al llegar a esta cantidad el producto se marca para reposición',
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  stockMin?: number;

  @ApiPropertyOptional({ description: 'Peso en kilogramos' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 3 })
  @Min(0)
  weightKg?: number | null;

  @ApiPropertyOptional({ description: 'Alto en centímetros' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  heightCm?: number | null;

  @ApiPropertyOptional({ description: 'Ancho en centímetros' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  widthCm?: number | null;

  @ApiPropertyOptional({ description: 'Profundidad en centímetros' })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 1 })
  @Min(0)
  depthCm?: number | null;

  @ApiPropertyOptional({
    description: 'Margen adicional sobre el margen global',
    minimum: 0,
  })
  @IsOptional()
  @IsNumber({ maxDecimalPlaces: 2 })
  @Min(0)
  additionalMarkup?: number | null;

  @ApiPropertyOptional({ enum: MarkupType })
  @IsOptional()
  @IsEnum(MarkupType)
  additionalMarkupType?: MarkupType | null;
}
