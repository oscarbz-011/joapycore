import { Injectable, NotFoundException } from '@nestjs/common';
import { CreatePositionDto, UpdatePositionDto } from '../dto/position.dto';
import { PositionsRepository } from '../repositories/positions.repository';

@Injectable()
export class PositionsService {
  constructor(private readonly positionsRepository: PositionsRepository) {}

  list(tenantId: string) {
    return this.positionsRepository.findAll(tenantId);
  }

  create(tenantId: string, dto: CreatePositionDto) {
    return this.positionsRepository.create(tenantId, dto);
  }

  async update(tenantId: string, id: string, dto: UpdatePositionDto) {
    const position = await this.positionsRepository.findById(tenantId, id);
    if (!position) throw new NotFoundException('Cargo no encontrado');
    return this.positionsRepository.update(tenantId, id, dto);
  }
}
