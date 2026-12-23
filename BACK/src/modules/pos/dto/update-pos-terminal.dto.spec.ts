import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdatePosTerminalDto } from './update-pos-terminal.dto';

const errors = (body: object) =>
  validateSync(plainToInstance(UpdatePosTerminalDto, body)).flatMap((e) =>
    Object.keys(e.constraints ?? {}),
  );

describe('UpdatePosTerminalDto', () => {
  it('accepts a fixed view or null for automatic', () => {
    expect(errors({ viewMode: 'TOUCH' })).toEqual([]);
    expect(errors({ viewMode: 'DESKTOP' })).toEqual([]);
    expect(errors({ viewMode: null })).toEqual([]);
  });

  it('rejects an unknown view', () => {
    expect(errors({ viewMode: 'TABLET' })).toEqual(['isEnum']);
  });
});
