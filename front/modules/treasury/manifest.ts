import { TREASURY_PATH } from '@/lib/treasury';
import type { FrontModuleManifest } from '../types';

export const treasuryManifest: FrontModuleManifest = {
  id: 'treasury',
  module: 'treasury',
  settingsHref: `${TREASURY_PATH}/settings`,
  nav: [
    { section: 'tesoreria', label: 'Cuentas', href: TREASURY_PATH },
    { section: 'tesoreria', label: 'Cotizaciones', href: `${TREASURY_PATH}/rates` },
    { section: 'tesoreria', label: 'Configuración', href: `${TREASURY_PATH}/settings` },
  ],
  routes: [
    { prefix: TREASURY_PATH, anyPermission: ['treasury:read'] },
    { prefix: `${TREASURY_PATH}/accounts/new`, anyPermission: ['treasury:manage'] },
    { prefix: `${TREASURY_PATH}/transfer`, anyPermission: ['treasury:move'] },
    { prefix: `${TREASURY_PATH}/adjustment`, anyPermission: ['treasury:move'] },
    { prefix: `${TREASURY_PATH}/settings`, anyPermission: ['treasury:manage'] },
  ],
};
