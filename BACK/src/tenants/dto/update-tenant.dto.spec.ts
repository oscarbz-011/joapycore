import { plainToInstance } from 'class-transformer';
import { validateSync } from 'class-validator';
import { UpdateTenantDto } from './update-tenant.dto';

const build = (body: object) => plainToInstance(UpdateTenantDto, body);
const messages = (body: object) =>
  validateSync(build(body)).flatMap(function collect(error): string[] {
    return [
      ...Object.values(error.constraints ?? {}),
      ...(error.children ?? []).flatMap(collect),
    ];
  });

describe('UpdateTenantDto', () => {
  it('keeps the leading zeros of an activity code', () => {
    const dto = build({
      actividadesEconomicas: [{ codigo: '01110', descripcion: ' Cultivo ' }],
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.actividadesEconomicas).toEqual([
      { codigo: '01110', descripcion: 'Cultivo' },
    ]);
  });

  it('reads an activity code saved as a number before', () => {
    const dto = build({
      actividadesEconomicas: [{ codigo: 47111, descripcion: 'Venta' }],
    });
    expect(validateSync(dto)).toEqual([]);
    expect(dto.actividadesEconomicas?.[0].codigo).toBe('47111');
  });

  it('rejects an activity without description or with a bad code', () => {
    expect(
      messages({
        actividadesEconomicas: [{ codigo: '47111', descripcion: ' ' }],
      }),
    ).toEqual(['Falta la descripción de la actividad económica']);
    expect(
      messages({
        actividadesEconomicas: [{ codigo: '47-11', descripcion: 'Venta' }],
      }),
    ).toEqual(['El código de la actividad económica tiene de 1 a 8 dígitos']);
  });

  it('lets optional fields be cleared with null', () => {
    expect(
      messages({ nombreFantasia: null, phone: null, departamentoCodigo: null }),
    ).toEqual([]);
  });

  it('does not let a required field be cleared with null', () => {
    expect(messages({ name: null })).not.toEqual([]);
    expect(messages({ country: null })).not.toEqual([]);
    expect(messages({ razonSocial: ' ' })).toEqual(['Falta la razón social']);
    expect(messages({ razonSocial: null })).toEqual(['Falta la razón social']);
  });
});
