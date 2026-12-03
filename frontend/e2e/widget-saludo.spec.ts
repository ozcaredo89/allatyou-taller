import { expect, test } from '@playwright/test';

for (const language of ['es', 'en'] as const) {
  test(`el saludo del widget muestra el taller en negrita, sin asteriscos (${language})`, async ({ page }) => {
    await page.addInitScript(language => localStorage.setItem('taller_language_choice', language), language);
    await page.route('**/api/**', route => route.fulfill({ json: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' } }));
    await page.goto('/chat/demo-garage');
    await page.getByRole('button', { name: language === 'es' ? 'Abrir asistente virtual' : 'Open virtual assistant' }).click();
    const dialog = page.getByRole('dialog');
    await expect(dialog.locator('strong', { hasText: 'Demo Garage' })).toBeVisible();
    await expect(dialog.getByText('**')).toHaveCount(0);
    await expect(dialog.getByText(/Sandero/)).toHaveCount(0);
  });
}
