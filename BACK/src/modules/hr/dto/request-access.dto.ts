import { ApiProperty, ApiPropertyOptional } from '@nestjs/swagger';
import { IsEmail, IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestAccessDto {
  @ApiProperty({ example: 'empleado@empresa.com' })
  @IsEmail()
  @MaxLength(320)
  email: string;

  @ApiPropertyOptional({ description: 'Nota para quien va a dar el acceso' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
