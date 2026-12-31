import { defineModule } from '../../common/modules/module-manifest';

export const treasuryManifest = defineModule({
  key: 'treasury',
  kind: 'addon',
  displayName: 'Tesorería',
  description: 'Cajas, bancos y movimientos de dinero en varias monedas',
  icon: 'Landmark',
  isStable: true,
  category: 'Finanzas y Contabilidad',
  depends: [],
  owns: [
    'FinancialAccount',
    'FinancialAccountDefault',
    'TreasuryMovement',
    'ExchangeRate',
    'TreasurySettings',
    'CashSession',
    'CashOutflow',
    'CashDeposit',
    'CashierAssignment',
    'PettyCashFund',
    'ExpenseCategory',
    'PettyCashExpense',
    'PettyCashAdvance',
    'PettyCashSettlement',
    'PettyCashCount',
  ],
});
