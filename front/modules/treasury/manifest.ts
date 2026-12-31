import { CASH_PATH, DEPOSITS_PATH, PETTY_CASH_PATH, TREASURY_PATH } from '@/lib/treasury';
import type { FrontModuleManifest } from '../types';

export const treasuryManifest: FrontModuleManifest = {
  id: 'treasury',
  module: 'treasury',
  settingsHref: `${TREASURY_PATH}/settings`,
  nav: [
    { section: 'tesoreria', label: 'Cuentas', href: TREASURY_PATH },
    { section: 'tesoreria', label: 'Cajas', href: CASH_PATH },
    { section: 'tesoreria', label: 'Depósitos', href: DEPOSITS_PATH },
    { section: 'tesoreria', label: 'Caja chica', href: PETTY_CASH_PATH },
    { section: 'tesoreria', label: 'Cotizaciones', href: `${TREASURY_PATH}/rates` },
    { section: 'tesoreria', label: 'Configuración', href: `${TREASURY_PATH}/settings` },
  ],
  routes: [
    { prefix: TREASURY_PATH, anyPermission: ['treasury:read'] },
    { prefix: `${TREASURY_PATH}/accounts/new`, anyPermission: ['treasury:manage'] },
    {
      prefix: CASH_PATH,
      anyPermission: ['treasury:read', 'treasury:cash:operate', 'treasury:cash:approve'],
    },
    {
      prefix: PETTY_CASH_PATH,
      anyPermission: ['treasury:read', 'treasury:petty-cash:operate', 'treasury:petty-cash:approve'],
    },
    { prefix: `${PETTY_CASH_PATH}/new`, anyPermission: ['treasury:manage'] },
    { prefix: `${PETTY_CASH_PATH}/approvals`, anyPermission: ['treasury:petty-cash:approve'] },
    { prefix: DEPOSITS_PATH, anyPermission: ['treasury:read', 'treasury:move'] },
    { prefix: `${TREASURY_PATH}/transfer`, anyPermission: ['treasury:move'] },
    { prefix: `${TREASURY_PATH}/adjustment`, anyPermission: ['treasury:move'] },
    { prefix: `${TREASURY_PATH}/settings`, anyPermission: ['treasury:manage'] },
  ],
};
