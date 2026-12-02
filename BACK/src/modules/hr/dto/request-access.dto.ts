import { ApiPropertyOptional } from '@nestjs/swagger';
import { IsOptional, IsString, MaxLength } from 'class-validator';

export class RequestAccessDto {
  @ApiPropertyOptional({ description: 'Nota para quien va a dar el acceso' })
  @IsOptional()
  @IsString()
  @MaxLength(500)
  note?: string;
}
