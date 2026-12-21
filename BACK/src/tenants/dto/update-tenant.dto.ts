import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { EmployeeCount } from '@prisma/client';
import {
  ArrayMaxSize,
  IsArray,
  IsEmail,
  IsEnum,
  IsInt,
  IsNotEmpty,
  IsOptional,
  IsString,
  Matches,
  MaxLength,
  Min,
  MinLength,
  ValidateIf,
  ValidateNested,
} from 'class-validator';
import { Transform, Type } from 'class-transformer';

const trim = ({ value }: { value: unknown }) =>
  typeof value === 'string' ? value.trim() : value;

// Los campos que no admiten vacío en la base: null no se puede guardar.
const unlessOmitted = (_: object, value: unknown) => value !== undefined;

export class ActividadEconomicaDto {
  // SIFEN lo define alfanumérico de 1 a 8: como número se perderían los ceros
  // a la izquierda. Se aceptan números por las empresas guardadas antes.
  @ApiProperty({
    description: 'Código de actividad económica de la DNIT (1 a 8 dígitos)',
    example: '47411',
  })
  @Transform(({ value }: { value: unknown }) =>
    typeof value === 'number' ? String(value) : trim({ value }),
  )
  @IsString({ message: 'Falta el código de la actividad económica' })
  @Matches(/^\d{1,8}$/, {
    message: 'El código de la actividad económica tiene de 1 a 8 dígitos',
  })
  codigo: string;

  @ApiProperty({ description: 'Descripción de la actividad' })
  @Transform(trim)
  @IsString({ message: 'Falta la descripción de la actividad económica' })
  @IsNotEmpty({ message: 'Falta la descripción de la actividad económica' })
  @MaxLength(300, {
    message: 'La descripción de la actividad tiene hasta 300 caracteres',
  })
  descripcion: string;
}

export class UpdateTenantDto {
  @ApiPropertyOptional({ description: 'Nombre comercial / fantasia' })
  @ValidateIf(unlessOmitted)
  @IsString()
  @MinLength(2)
  name?: string;

  @ApiPropertyOptional({ description: 'Razón social legal' })
  @IsOptional()
  @IsString()
  razonSocial?: string | null;

  @ApiPropertyOptional({ description: 'Nombre de fantasía (para SIFEN d006)' })
  @IsOptional()
  @IsString()
  nombreFantasia?: string | null;

  @ApiPropertyOptional({ description: 'RUC de la empresa', nullable: true })
  @IsOptional()
  @Transform(trim)
  @IsString()
  ruc?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  address?: string | null;

  @ApiPropertyOptional({ description: 'Número de casa / depto.' })
  @IsOptional()
  @IsString()
  numeroCasa?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  postalCode?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  city?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  department?: string | null;

  @ApiPropertyOptional({ default: 'Paraguay' })
  @ValidateIf(unlessOmitted)
  @IsString()
  country?: string;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  phone?: string | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsEmail()
  email?: string | null;

  @ApiPropertyOptional({
    description:
      'ID del FileRecord del logo (subido vía POST /files/upload). Enviar null para quitar el logo actual.',
    nullable: true,
  })
  @IsOptional()
  @IsString()
  logoFileId?: string | null;

  @ApiPropertyOptional({
    enum: EmployeeCount,
    description: 'Rango aproximado de empleados',
  })
  @IsOptional()
  @IsEnum(EmployeeCount)
  employeeCount?: EmployeeCount | null;

  @ApiPropertyOptional({ description: 'Moneda base', default: 'PYG' })
  @ValidateIf(unlessOmitted)
  @IsString()
  currency?: string;

  // ── SIFEN — datos fiscales ────────────────────────────────────────────────

  @ApiPropertyOptional({
    description: '1 = Persona Física, 2 = Persona Jurídica',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  tipoContribuyente?: number | null;

  @ApiPropertyOptional({
    description: '8 = IVA General, 1 = Simplificado, etc.',
  })
  @IsOptional()
  @IsInt()
  @Min(1)
  tipoRegimen?: number | null;

  @ApiPropertyOptional({
    type: [ActividadEconomicaDto],
    description: 'Actividades económicas declaradas ante SET',
  })
  @IsOptional()
  @IsArray()
  @ArrayMaxSize(50)
  @ValidateNested({ each: true })
  @Type(() => ActividadEconomicaDto)
  actividadesEconomicas?: ActividadEconomicaDto[];

  // ── SIFEN — dirección estructurada (códigos SET) ──────────────────────────

  @ApiPropertyOptional({
    description: 'Código de departamento según catálogo SET',
  })
  @IsOptional()
  @IsInt()
  departamentoCodigo?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  departamentoDesc?: string | null;

  @ApiPropertyOptional({ description: 'Código de distrito según catálogo SET' })
  @IsOptional()
  @IsInt()
  distritoCodigo?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  distritoDesc?: string | null;

  @ApiPropertyOptional({ description: 'Código de ciudad según catálogo SET' })
  @IsOptional()
  @IsInt()
  ciudadCodigo?: number | null;

  @ApiPropertyOptional()
  @IsOptional()
  @IsString()
  ciudadDesc?: string | null;
}
