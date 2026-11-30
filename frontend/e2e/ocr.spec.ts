import { expect, test } from '@playwright/test';

test('el formulario de cita de Dubái muestra el consentimiento del taller', async ({ page }) => {
  await page.route('**/api/auth/regional/public/**', route => route.fulfill({
    json: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' },
  }));
  await page.goto('/chat/sunshine-demo');
  await page.getByRole('button', { name: /open virtual assistant/i }).click();
  await page.getByRole('button', { name: /book an appointment/i }).click();
  await expect(page.getByText(/may use my data to contact me/i)).toBeVisible();
  await expect(page.getByText(/law 1581/i)).toHaveCount(0);
});

test('Mulkiya permite corregir los campos de la foto antes de confirmar', async ({ page }) => {
  const vin = '1HGCM82633A004352';
  const token = 'b'.repeat(43);
  let confirmations = 0;
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/auth/regional')) return route.fulfill({
      json: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' },
    });
    if (path === '/api/ai/public/chat') return route.fulfill({ json: { text: 'How can I help?', sesion_token: token, estado: 'bot' } });
    if (path.endsWith('/mensajes')) return route.fulfill({ json: { estado: 'bot', mensajes: [
      { autor: 'cliente', contenido: 'Hello', created_at: '2026-11-29T20:00:00Z' },
    ] } });
    if (path.endsWith('/mulkiya')) {
      expect(route.request().postData()).toContain('2026-11-29');
      return route.fulfill({ json: { campos: { vin, marca: 'Honda', placa_numero: '12345' } } });
    }
    if (path.endsWith('/confirmar')) {
      const { campos } = route.request().postDataJSON();
      confirmations++;
      expect(campos.vin).toBe(vin);
      expect(campos.linea).toBe('Accord');
      return route.fulfill({ json: { campos, faltantes: confirmations === 1 ? ['modelo'] : [] } });
    }
    return route.fulfill({ json: {} });
  });
  await page.goto('/chat/sunshine-demo');
  await page.getByRole('button', { name: /open virtual assistant/i }).click();
  await page.getByRole('textbox', { name: /type your message/i }).fill('Hello');
  await page.getByRole('button', { name: /send message/i }).click();
  await page.getByText('Vehicle registration (Mulkiya)', { exact: true }).click();
  await page.getByRole('checkbox').check();
  await page.getByLabel('Registration card photo').setInputFiles({
    name: 'test.png', mimeType: 'image/png', buffer: Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]),
  });
  await page.getByRole('button', { name: 'Scan card', exact: true }).click();
  await expect(page.getByLabel('VIN', { exact: true })).toHaveValue(vin);
  await page.getByLabel('Model', { exact: true }).fill('Accord');
  await page.getByRole('button', { name: 'Confirm vehicle' }).click();
  await expect(page.getByText('Please provide: Year.')).toBeVisible();
  await page.getByLabel('Year', { exact: true }).fill('2003');
  await page.getByRole('button', { name: 'Confirm vehicle' }).click();
  await expect(page.getByText('Vehicle details confirmed.')).toBeVisible();
});
