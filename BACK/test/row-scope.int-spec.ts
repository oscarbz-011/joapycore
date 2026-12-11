/**
 * Integración contra PostgreSQL real de los alcances "mi sucursal" y "lo mío":
 * que los filtros, incluso los que pasan por una relación, lleguen a la base.
 *
 * Correr con: pnpm test:int
 */
import 'dotenv/config';
import { ConfigService } from '@nestjs/config';
import { randomUUID } from 'node:crypto';
import type { RowScope } from '../src/common/access/row-scope';
import { PrismaService } from '../src/prisma/prisma.service';
import { EmployeesRepository } from '../src/modules/hr/repositories/employees.repository';
import { LeavesRepository } from '../src/modules/hr/repositories/leaves.repository';
import { ProductsRepository } from '../src/modules/inventory/repositories/products.repository';
import { StockRepository } from '../src/modules/inventory/repositories/stock.repository';
import { StockSourcesRepository } from '../src/modules/inventory/repositories/stock-sources.repository';
import { PurchaseOrdersRepository } from '../src/modules/procurement/repositories/purchase-orders.repository';
import { SaleOrdersRepository } from '../src/modules/sales/repositories/sale-orders.repository';
import { UsersRepository } from '../src/users/repositories/users.repository';

const ALL: RowScope = { kind: 'all' };

describe('Row scopes (PostgreSQL)', () => {
  let prisma: PrismaService;
  const tenantId = randomUUID();
  const otherTenantId = randomUUID();
  const branchA = randomUUID();
  const branchB = randomUUID();
  const sellerA = randomUUID();
  const sellerB = randomUUID();
  const customerId = randomUUID();
  const supplierId = randomUUID();
  const warehouseA = randomUUID();
  const warehouseB = randomUUID();
  const productId = randomUUID();
  const employeeA = randomUUID();
  const employeeB = randomUUID();

  const branchOnly = (...branchIds: string[]): RowScope => ({
    kind: 'branch',
    branchIds,
  });
  const ownOf = (userId: string): RowScope => ({ kind: 'own', userId });

  beforeAll(async () => {
    prisma = new PrismaService(new ConfigService(process.env));
    await prisma.$connect();

    await prisma.tenant.createMany({
      data: [
        { id: tenantId, name: `TEST row scope ${tenantId}` },
        { id: otherTenantId, name: `TEST row scope other ${otherTenantId}` },
      ],
    });
    await prisma.branch.createMany({
      data: [
        { id: branchA, tenantId, name: 'Sucursal A' },
        { id: branchB, tenantId, name: 'Sucursal B' },
      ],
    });
    const user = (id: string, branchId: string) => ({
      id,
      tenantId,
      branchId,
      email: `${id}@example.test`,
      passwordHash: 'unused-test-only',
      firstName: 'Usuario',
      lastName: 'Prueba',
    });
    await prisma.user.createMany({
      data: [user(sellerA, branchA), user(sellerB, branchB)],
    });
    await prisma.customer.create({
      data: { id: customerId, tenantId, firstName: 'Cliente', lastName: 'X' },
    });
    await prisma.supplier.create({
      data: { id: supplierId, tenantId, name: 'Proveedor X' },
    });
    await prisma.warehouse.createMany({
      data: [
        { id: warehouseA, tenantId, branchId: branchA, name: 'Depósito A' },
        { id: warehouseB, tenantId, branchId: branchB, name: 'Depósito B' },
      ],
    });
    await prisma.product.create({
      data: { id: productId, tenantId, name: 'Producto X', status: 'ACTIVE' },
    });
    await prisma.stockMovement.createMany({
      data: [
        {
          tenantId,
          productId,
          warehouseId: warehouseA,
          type: 'IN',
          quantity: 3,
        },
        {
          tenantId,
          productId,
          warehouseId: warehouseB,
          type: 'IN',
          quantity: 5,
        },
        { tenantId, productId, type: 'IN', quantity: 7 },
      ],
    });
    const employee = (id: string, number: number, branchId: string) => ({
      id,
      tenantId,
      branchId,
      employeeNumber: number,
      firstName: 'Empleado',
      lastName: `N${number}`,
      documentNumber: randomUUID(),
      birthDate: new Date('1990-01-01T00:00:00Z'),
      hireDate: new Date('2020-01-01T00:00:00Z'),
      baseSalary: 1,
    });
    await prisma.employee.createMany({
      data: [employee(employeeA, 1, branchA), employee(employeeB, 2, branchB)],
    });
    await prisma.leave.createMany({
      data: [employeeA, employeeB].map((employeeId) => ({
        tenantId,
        employeeId,
        type: 'VACATION' as const,
        startDate: new Date('2099-01-01T00:00:00Z'),
        endDate: new Date('2099-01-02T00:00:00Z'),
        days: 2,
      })),
    });
    await prisma.purchaseOrder.createMany({
      data: [branchA, branchB, null].map((branchId) => ({
        tenantId,
        supplierId,
        branchId,
        orderDate: new Date(),
      })),
    });
    const order = (
      branchId: string,
      sellerId: string | null,
      createdById: string,
    ) =>
      prisma.saleOrder.create({
        data: {
          tenantId,
          customerId,
          branchId,
          sellerId,
          createdById,
          status: 'PENDING',
          saleType: 'CASH',
          orderDate: new Date(),
        },
      });
    await order(branchA, sellerA, sellerB);
    await order(branchB, sellerB, sellerB);
    await order(branchB, null, sellerA);
  });

  afterAll(async () => {
    if (!prisma) return;
    const scoped = { tenantId: { in: [tenantId, otherTenantId] } };
    await prisma.saleOrder.deleteMany({ where: scoped });
    await prisma.purchaseOrder.deleteMany({ where: scoped });
    await prisma.leave.deleteMany({ where: scoped });
    await prisma.employee.deleteMany({ where: scoped });
    await prisma.stockMovement.deleteMany({ where: scoped });
    await prisma.product.deleteMany({ where: scoped });
    await prisma.warehouse.deleteMany({ where: scoped });
    await prisma.supplier.deleteMany({ where: scoped });
    await prisma.customer.deleteMany({ where: scoped });
    await prisma.userBranch.deleteMany({ where: scoped });
    await prisma.user.deleteMany({ where: scoped });
    await prisma.branch.deleteMany({ where: scoped });
    await prisma.tenant.deleteMany({
      where: { id: { in: [tenantId, otherTenantId] } },
    });
    await prisma.onModuleDestroy();
  });

  describe('visible branches', () => {
    it('adds the assigned branches to the user’s own, once each', async () => {
      const users = new UsersRepository(prisma);

      await users.setVisibleBranches(tenantId, sellerA, [branchB, branchA]);
      const visible = await users.findVisibleBranchIds(sellerA);

      expect([...visible].sort()).toEqual([branchA, branchB].sort());
      expect(visible[0]).toBe(branchA);
    });

    it('replaces the assignment instead of adding to it', async () => {
      const users = new UsersRepository(prisma);

      await users.setVisibleBranches(tenantId, sellerA, [branchB]);
      await users.setVisibleBranches(tenantId, sellerA, []);

      await expect(users.findVisibleBranchIds(sellerA)).resolves.toEqual([
        branchA,
      ]);
    });
  });

  describe('sale orders', () => {
    const sellers = async (scope: RowScope) =>
      (await new SaleOrdersRepository(prisma).findAll(tenantId, scope))
        .map(
          (o) =>
            `${o.branchId === branchA ? 'A' : 'B'}:${o.sellerId ? (o.sellerId === sellerA ? 'sellerA' : 'sellerB') : 'none'}`,
        )
        .sort();

    it('shows every order with all', async () => {
      await expect(sellers(ALL)).resolves.toEqual([
        'A:sellerA',
        'B:none',
        'B:sellerB',
      ]);
    });

    it('shows only the orders of the visible branches', async () => {
      await expect(sellers(branchOnly(branchB))).resolves.toEqual([
        'B:none',
        'B:sellerB',
      ]);
      await expect(sellers(branchOnly())).resolves.toEqual([]);
    });

    it('shows the orders sold, or loaded without a seller, by the user', async () => {
      await expect(sellers(ownOf(sellerA))).resolves.toEqual([
        'A:sellerA',
        'B:none',
      ]);
      await expect(sellers(ownOf(sellerB))).resolves.toEqual(['B:sellerB']);
    });
  });

  it('filters purchase orders by their branch, leaving out the ones without', async () => {
    const repo = new PurchaseOrdersRepository(prisma);

    await expect(repo.findAll(tenantId, ALL)).resolves.toHaveLength(3);
    const inA = await repo.findAll(tenantId, branchOnly(branchA));
    expect(inA.map((o) => o.branchId)).toEqual([branchA]);
  });

  describe('inventory', () => {
    it('counts only the stock of the visible branches’ warehouses', async () => {
      const warehouses = await new StockSourcesRepository(
        prisma,
      ).findWarehouses(tenantId, [branchA]);
      const { items } = await new StockRepository(prisma).findAll(
        tenantId,
        { productId },
        warehouses,
        true,
      );

      expect(warehouses.map((w) => w.id)).toEqual([warehouseA]);
      const row = items.find((i) => i.product.id === productId);
      expect(row?.stockByWarehouse.map((w) => w.warehouseId)).toEqual([
        warehouseA,
      ]);
      expect(Number(row?.totalStock)).toBe(3);
      expect(Number(row?.unassignedStock)).toBe(0);
    });

    it('still counts all the stock with all', async () => {
      const warehouses = await new StockSourcesRepository(
        prisma,
      ).findWarehouses(tenantId);
      const { items } = await new StockRepository(prisma).findAll(
        tenantId,
        { productId },
        warehouses,
      );

      const row = items.find((i) => i.product.id === productId);
      expect(Number(row?.totalStock)).toBe(15);
      expect(Number(row?.unassignedStock)).toBe(7);
    });

    it('filters movements by their warehouse’s branch', async () => {
      const repo = new ProductsRepository(prisma);

      await expect(
        repo.findMovements(tenantId, { productId }, ALL),
      ).resolves.toHaveLength(3);
      const inB = await repo.findMovements(
        tenantId,
        { productId },
        branchOnly(branchB),
      );
      expect(inB.map((m) => m.warehouseId)).toEqual([warehouseB]);
    });
  });

  describe('HR', () => {
    it('filters employees by their branch', async () => {
      const found = await new EmployeesRepository(prisma).findAll(
        tenantId,
        branchOnly(branchA),
      );

      expect(found.map((e) => e.id)).toEqual([employeeA]);
    });

    it('filters leaves by their employee’s branch', async () => {
      const repo = new LeavesRepository(prisma);

      await expect(repo.findAll(tenantId, ALL)).resolves.toHaveLength(2);
      const inB = await repo.findAll(tenantId, branchOnly(branchB));
      expect(inB.map((l) => l.employeeId)).toEqual([employeeB]);
    });
  });

  it('never shows another company’s records, whatever the scope', async () => {
    const repo = new SaleOrdersRepository(prisma);

    await expect(repo.findAll(otherTenantId, ALL)).resolves.toEqual([]);
    await expect(
      repo.findAll(otherTenantId, branchOnly(branchA, branchB)),
    ).resolves.toEqual([]);
  });
});
