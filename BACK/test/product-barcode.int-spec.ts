/**
 * Integración contra PostgreSQL real: el código de barras es único dentro de
 * cada empresa, otra empresa puede usar el mismo y la búsqueda lo encuentra.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import { PrismaService } from '../src/prisma/prisma.service';
import { ProductsRepository } from '../src/modules/inventory/repositories/products.repository';

describe('Product barcode (PostgreSQL)', () => {
  let prisma: PrismaService;
  let products: ProductsRepository;
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const code = '7840058000163';
  let soda: string;

  beforeAll(async () => {
    prisma = new PrismaService(new ConfigService(process.env));
    await prisma.$connect();
    products = new ProductsRepository(prisma);
    await prisma.tenant.createMany({
      data: [
        { id: tenantId, name: `TEST código de barras ${tenantId}` },
        { id: otherTenantId, name: `TEST código de barras ${otherTenantId}` },
      ],
    });
    soda = (
      await products.create(tenantId, { name: 'Gaseosa 500 ml', barcode: code })
    ).id;
  });

  afterAll(async () => {
    await prisma.product.deleteMany({
      where: { tenantId: { in: [tenantId, otherTenantId] } },
    });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantId, otherTenantId] } },
    });
    await prisma.onModuleDestroy();
  });

  it('refuses the same code twice in a company', async () => {
    await expect(
      products.create(tenantId, { name: 'Gaseosa 2 L', barcode: code }),
    ).rejects.toMatchObject({ code: 'P2002' });
  });

  it('lets another company use the same code without seeing the first one', async () => {
    await expect(
      products.create(otherTenantId, { name: 'Agua 500 ml', barcode: code }),
    ).resolves.toMatchObject({ barcode: code });
    await expect(products.findByBarcode(otherTenantId, code)).resolves.toEqual(
      expect.objectContaining({ name: 'Agua 500 ml' }),
    );
  });

  it('allows many products without a code', async () => {
    await products.create(tenantId, { name: 'Pan' });
    await expect(
      products.create(tenantId, { name: 'Leche' }),
    ).resolves.toMatchObject({ barcode: null });
  });

  it('finds the product by its exact code in the search', async () => {
    const found = await products.findAll(tenantId, { search: code });
    expect(found.map((p) => p.id)).toEqual([soda]);
  });

  it('frees the code when the product is deleted', async () => {
    await products.softDelete(tenantId, soda);
    await expect(products.findByBarcode(tenantId, code)).resolves.toBeNull();
    await expect(
      products.create(tenantId, {
        name: 'Gaseosa 500 ml nueva',
        barcode: code,
      }),
    ).resolves.toMatchObject({ barcode: code });
  });
});
