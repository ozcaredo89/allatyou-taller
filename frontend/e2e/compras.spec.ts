import { expect, test } from '@playwright/test';

test('Compras confirma un comprobante y reintenta con la misma clave', async ({ page }) => {
  let key: string | null = null;
  let attempts = 0;
  await page.addInitScript(() => {
    const jwt = 'header.' + btoa(JSON.stringify({ rol: 'compras' })) + '.signature';
    localStorage.setItem('taller_auth', JSON.stringify({
      token: jwt, empresaId: 'shop-a', empresaNombre: 'Sunshine',
      empresaSlug: 'sunshine-demo', email: 'buyer@example.com',
    }));
  });
  await page.route('**/api/**', async route => {
    const { pathname: path } = new URL(route.request().url());
    if (path === '/api/auth/regional') return route.fulfill({ json: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' } });
    if (path === '/api/gastos/categorias') return route.fulfill({ json: [{ id: 'cat', nombre: 'Repuestos' }] });
    if (path === '/api/upload') return route.fulfill({ json: { url: 'https://example.invalid/receipt.png' } });
    if (path === '/api/ai/ocr/factura') return route.fulfill({ json: { campos: { proveedor: 'Fixture Supply', fecha: '2026-11-29', total: 25.5, categoria: 'Repuestos' } } });
    if (path === '/api/gastos' && route.request().method() === 'POST') {
      const data = route.request().postDataJSON();
      expect(data.proveedor).toBe('Fixture Supply');
      expect(data.monto).toBe(26.5);
      expect(data.comprobante_url).toBe('https://example.invalid/receipt.png');
      expect(data.idempotency_key).toMatch(/^[0-9a-f-]{36}$/);
      attempts++;
      if (attempts === 1) {
        key = data.idempotency_key;
        return route.fulfill({ status: 503, json: {} });
      }
      expect(data.idempotency_key).toBe(key);
      return route.fulfill({ status: 200, json: { ...data, id: 'expense-a' } });
    }
    if (path === '/api/gastos') return route.fulfill({ json: { gastos: [] } });
    return route.fulfill({ json: {} });
  });
  await page.goto('/sunshine-demo/reportes');
  await expect(page).toHaveURL(/\/sunshine-demo\/compras$/);
  await expect(page.getByRole('heading', { name: 'Purchasing' })).toBeVisible();
  await page.getByLabel(/description/i).fill('Oil filter');
  await page.locator('input[type=file]').setInputFiles({
    name: 'receipt.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  });
  await page.getByRole('button', { name: 'Read invoice with AI' }).click();
  await expect(page.getByLabel(/amount/i)).toHaveValue('25.5');
  await page.getByLabel(/amount/i).fill('26.50');
  await page.getByRole('button', { name: 'Record expense' }).click();
  await expect(page.getByRole('alert')).toBeVisible();
  await page.getByRole('button', { name: 'Record expense' }).click();
  await expect(page.getByText('Expense recorded.')).toBeVisible();
  await expect(page.getByText(/Oil filter.*26.5/)).toHaveCount(1);
});
