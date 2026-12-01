const allowed = new Set([
  'GET /api/auth/regional',
  'GET /api/cuentas/opciones',
  'GET /api/gastos',
  'POST /api/gastos',
  'GET /api/gastos/categorias',
  'GET /api/gastos/ordenes-compra',
  'POST /api/upload',
  'POST /api/ai/ocr/factura',
]);

export function comprasCanAccess(method: string, url: string): boolean {
  const path = url.split('?')[0].replace(/\/+$/, '');
  return allowed.has(method + ' ' + path);
}
