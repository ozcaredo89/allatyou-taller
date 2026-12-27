import { expect, test } from '@playwright/test';

for (const language of ['es', 'en']) {
  test('registro y verificación en ' + language, async ({ page, isMobile }, testInfo) => {
    const width = isMobile ? 375 : 1280;
    await page.setViewportSize({ width, height: isMobile ? 812 : 768 });
    await page.addInitScript(lang => localStorage.setItem('taller_language_choice', lang), language);
    await page.route('https://challenges.cloudflare.com/**', route => route.fulfill({
      contentType: 'application/javascript',
      body: `window.turnstile = {
        render(el, opts) { window.solve = () => opts.callback('demo'); return 'widget'; },
        remove() {}, ready(cb) { cb(); }
      };
      window[new URL(document.currentScript.src).searchParams.get('onload')]?.();`,
    }));
    let attempts = 0;
    await page.route('**/api/auth/registro', route => {
      expect(route.request().postDataJSON()).toEqual({
        nombre: 'Motor Norte', email: 'demo@example.com', turnstileToken: 'demo',
      });
      return ++attempts === 1 ? route.fulfill({ status: 400, json: {} })
        : route.fulfill({ json: { success: true, empresa_id: 'demo' } });
    });
    await page.goto('/registro?utm_source=instagram&utm_campaign=reels');
    const form = page.locator('form');
    const submit = form.locator('button[type=submit]');
    await expect(submit).toHaveText(language === 'es' ? 'Probar gratis' : 'Try for free');
    await expect(submit).toBeDisabled();
    await expect(page.locator('picture img')).toHaveJSProperty('complete', true);
    expect(await page.locator('picture img').evaluate(img => (img as HTMLImageElement).naturalWidth)).toBeGreaterThan(0);
    expect(await page.evaluate(() => document.documentElement.scrollWidth)).toBe(width);
    if (!isMobile) await expect(form).toBeInViewport({ ratio: 1 });
    expect(await page.evaluate(() => window.scrollY)).toBe(0);
    await page.screenshot({ path: testInfo.outputPath('hero.png'), scale: 'css' });
    await page.waitForFunction(() => 'solve' in window);
    await page.evaluate(() => (window as Window & { solve(): void }).solve());
    await form.locator('input[type=text]').fill('Motor Norte');
    await form.locator('input[type=email]').fill('demo@example.com');
    await submit.click();
    await expect(page.getByRole('alert')).toBeVisible();
    await submit.click();
    await expect(page.getByPlaceholder('0000')).toBeVisible();
    await expect(submit).toBeDisabled();
  });
}
