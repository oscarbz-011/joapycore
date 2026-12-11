import { defineModule } from '../../common/modules/module-manifest';
import { LOGISTICS_SCOPE } from './logistics.row-scopes';

export const logisticsManifest = defineModule({
  key: 'logistics',
  kind: 'addon',
  displayName: 'Logística',
  description: 'Entrada, salida, almacenamiento y transporte de mercancías',
  icon: 'Route',
  isStable: false,
  category: 'Logística',
  depends: ['inventory'],
  owns: [
    'DeliveryNote',
    'DeliveryRoute',
    'DeliveryRouteEvent',
    'DeliveryTrackingEvent',
  ],
  rowScopes: [LOGISTICS_SCOPE],
});
