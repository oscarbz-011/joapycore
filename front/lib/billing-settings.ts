interface Access {
  tenantRead: boolean;
  tenantUpdate: boolean;
  billingModule: boolean;
  sifenRead: boolean;
}

/**
 * Qué se ve en Configuración → Facturación. Los datos fiscales se usan también
 * sin SIFEN (impresión propia y talonario): alcanza con tener Facturación.
 */
export function billingTabAccess({ tenantRead, tenantUpdate, billingModule, sifenRead }: Access) {
  const fiscal = billingModule && (tenantRead || tenantUpdate);
  return { fiscal, sifen: sifenRead, tab: fiscal || sifenRead };
}
