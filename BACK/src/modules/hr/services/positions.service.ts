import { Inject, Injectable, NotFoundException } from '@nestjs/common';
import {
  USER_ACCOUNTS,
  type UserAccounts,
} from '../../../common/contracts/user-accounts.contract';
import { CreatePositionDto, UpdatePositionDto } from '../dto/position.dto';
import { PositionsRepository } from '../repositories/positions.repository';

@Injectable()
export class PositionsService {
  constructor(
    private readonly positionsRepository: PositionsRepository,
    @Inject(USER_ACCOUNTS) private readonly accounts: UserAccounts,
  ) {}

  list(tenantId: string) {
    return this.positionsRepository.findAll(tenantId);
  }

  // El cargo le da su rol a quien se cargue con él: elegirlo es otorgarlo.
  async create(tenantId: string, actorId: string, dto: CreatePositionDto) {
    if (dto.roleId) {
      await this.accounts.assertCanGrantRole(tenantId, actorId, dto.roleId);
    }
    return this.positionsRepository.create(tenantId, dto);
  }

  async update(
    tenantId: string,
    actorId: string,
    id: string,
    dto: UpdatePositionDto,
  ) {
    const position = await this.positionsRepository.findById(tenantId, id);
    if (!position) throw new NotFoundException('Cargo no encontrado');
    if (dto.roleId && dto.roleId !== position.roleId) {
      await this.accounts.assertCanGrantRole(tenantId, actorId, dto.roleId);
    }
    return this.positionsRepository.update(tenantId, id, dto);
  }
}
