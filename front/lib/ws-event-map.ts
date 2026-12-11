// Pantallas de Inventario que muestran cantidades, lotes o unidades.
const INVENTORY_STOCK_KEYS: string[][] = [
  ['products'],
  ['stock-movements'],
  ['inventory-stock'],
  ['inventory-products'],
  ['inventory-products-active'],
  ['inventory-product'],
  ['inventory-movements'],
  ['inventory-product-movements'],
  ['inventory-product-units'],
  ['product-batches'],
];

export const WS_EVENT_MAP: Record<string, string[][]> = {
  // Chat interno: llegan solo a quien participa de la conversación.
  'chat.message':      [['chat']],
  'chat.conversation': [['chat']],
  'chat.read':         [['chat']],
  // Cambió un evento visible para toda la empresa.
  'calendar.changed':  [['calendar']],
  'sale.order.completed':          [['sale-orders']],
  'sale.order.cancelled':          [['sale-orders'], ['order-delivery'], ['invoices']],
  // Entra/reentra a PENDING_CREDIT_APPROVAL — mueve el conteo del badge
  // "Evaluación de crédito" del sidebar.
  'sale.credit.requested':         [['sale-orders'], ['pending-approvals']],
  'sale.credit.approved':          [['sale-orders'], ['pending-approvals']],
  'sale.credit.rejected':          [['sale-orders'], ['pending-approvals']],
  'sale.credit.adjustment_requested': [['sale-orders'], ['pending-approvals']],
  // 'invoice.created' = factura recién generada en estado PENDING (aún no
  // emitida) — mueve el badge "Facturas" del sidebar.
  'invoice.created':          [['invoices']],
  'invoice.issued':           [['invoices'], ['accounts-receivable']],
  'invoice.cancelled':        [['invoices']],
  'payment.registered':       [['accounts-receivable']],
  'payment.ar.completed':     [['accounts-receivable'], ['invoices']],
  'stock.movement.created':   INVENTORY_STOCK_KEYS,
  'installment.paid':         [['loans']],
  // Cambió una solicitud de acceso: la bandeja del administrador y el legajo.
  'access-request.changed':   [['access-requests'], ['hr-employees'], ['hr-employee']],
  'employee.created':         [['hr-employees']],
  'employee.terminated':      [['hr-employees']],
  'hr.leave.requested':       [['hr-leaves'], ['hr-leave-balance']],
  'hr.leave.approved':        [['hr-leaves'], ['hr-leave-balance']],
  'hr.leave.rejected':        [['hr-leaves'], ['hr-leave-balance']],
  'hr.leave.cancelled':       [['hr-leaves'], ['hr-leave-balance']],
  // Recepción de compra confirmada — mueve la orden (receivedQty/estado) y,
  // vía el listener de inventory, el stock/lotes resultantes.
  'purchase.receipt.created': [['purchase-orders'], ['purchase-receipts'], ['products'], ['product-batches'], ['accounts-payable']],
  'payment.ap.completed':     [['accounts-payable']],
  // Entra a CONFIRMED — mueve el badge "Compras" (entregas pendientes/vencidas).
  'purchase.order.confirmed': [['purchase-orders']],
  // Nota de entrega nueva en PENDING — mueve el badge "Entregas" de Logística.
  'delivery.note.created':    [['logistics-deliveries'], ['logistics-routes']],
  'delivery.dispatched':      [['logistics-deliveries'], ['logistics-routes']],
  'delivery.note.delivered':  [['logistics-deliveries'], ['order-delivery'], ['logistics-routes'], ['sale-orders']],
  // Venta entregada (por Logística o desde Ventas): sale del stock.
  'sale.order.stock_out':     [['sale-orders'], ...INVENTORY_STOCK_KEYS],
  // Planificación de rutas: cambia qué entregas van en cada ruta y, con
  // eso, las que cada repartidor tiene asignadas.
  'delivery.route.changed':   [['logistics-routes'], ['logistics-route'], ['logistics-my-routes'], ['logistics-unplanned'], ['logistics-deliveries'], ['logistics-mine']],
  // 'order-delivery': la entrega vista desde la venta (el vendedor ve la
  // autorización del supervisor sin recargar).
  'delivery.assigned':        [['logistics-deliveries'], ['order-delivery']],
  'delivery.seller.requested': [['logistics-deliveries'], ['order-delivery']],
  'delivery.tracking.recorded': [['logistics-deliveries'], ['logistics-mine']],
  // Clientes se lee bajo dos keys distintas hoy (sales/page.tsx y
  // customers/page.tsx usan 'sale-customers'; pos/page.tsx usa 'customers')
  // — se invalidan las dos hasta unificarlas.
  'customer.created':         [['sale-customers'], ['customers']],
  // También logistics-deliveries/logistics-mine: una nota de entrega muestra
  // los datos del cliente (dirección, coordenadas) embebidos vía relación —
  // si se corrigen desde la ficha del cliente (ej. se cargan las
  // coordenadas de entrega), una pantalla de Logística ya abierta tiene que
  // refrescar sola, no quedarse con "Sin ubicación registrada" desactualizado.
  'customer.updated':         [['sale-customers'], ['customers'], ['logistics-deliveries'], ['logistics-mine']],
  'customer.deleted':         [['sale-customers'], ['customers']],
};
