import { readFileSync } from 'node:fs';
import { expect, test } from '@playwright/test';

test('el bundle aislado cotiza, escala y recupera el hilo en una landing estática', async ({ page }) => {
  const landing = readFileSync('e2e/fixtures/widget-landing.html', 'utf8');
  const bundle = readFileSync('dist/embed/chatbot.js', 'utf8');
  const token = 'a'.repeat(43);
  const question = '¿Cuánto cuesta el cambio de aceite?';
  const quote = 'El cambio de aceite cuesta $ 150.000 COP.';
  const reply = 'Hola, soy tu asesor. Podemos recibir el vehículo hoy.';
  let escalated = false;
  let replied = false;
  let scriptLoads = 0;

  await page.route('**/widget-fixture.html', route => route.fulfill({ contentType: 'text/html', body: landing }));
  await page.route('https://taller.allatyou.com/embed/chatbot.js', route =>
    route.fulfill({ contentType: 'text/javascript', body: bundle }));
  await page.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', route => {
    scriptLoads++;
    return route.fulfill({ contentType: 'text/javascript', body: `
      let options;
      window.turnstile = {
        ready() { throw new Error('Turnstile forbids ready() on an async script'); },
        render(element, config) {
          if (!document.body.contains(element)) throw new Error('Turnstile must be in the document');
          options = config;
          config.callback('token-prueba');
          return 'widget-id';
        },
        reset() { options.callback('token-prueba'); },
        remove() {},
      };
    ` });
  });
  await page.route('https://api.example.com/api/**', async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      ...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type, cf-turnstile-token',
    } });
    if (path.includes('/auth/regional/')) return route.fulfill({ headers, json: {
      timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP',
    } });
    if (path.endsWith('/chat')) {
      expect(request.headers()['cf-turnstile-token']).toBe('token-prueba');
      expect(request.postDataJSON()).toMatchObject({ empresa_slug: 'eurofrenos', persistir: true });
      return route.fulfill({ headers, json: { text: quote, sesion_token: token, estado: 'bot', telefono_taller: '573000000000' } });
    }
    if (path.endsWith('/escalar')) {
      expect(request.headers()['cf-turnstile-token']).toBe('token-prueba');
      escalated = true;
      return route.fulfill({ headers, json: { estado: 'escalado' } });
    }
    const entries = [question, quote, ...(replied ? [reply] : [])];
    return route.fulfill({ headers, json: {
      estado: replied ? 'humano' : escalated ? 'escalado' : 'bot',
      mensajes: entries.map((contenido, index) => ({
        id: String(index), contenido, autor: ['cliente', 'bot', 'asesor'][index], created_at: '2026-12-02T19:00:00Z',
      })),
    } });
  });

  await page.goto('/widget-fixture.html');
  const launcher = page.getByRole('button', { name: 'Cotizar en línea' });
  const dialog = page.getByRole('dialog', { name: /Eurofrenos Cali/ });
  await expect(page.locator('allatyou-chat')).toBeAttached();
  await expect(launcher).toHaveCSS('background-color', 'rgb(0, 128, 0)');
  await expect(launcher).toHaveCSS('padding', '30px');
  await launcher.click();
  await expect(dialog).toBeVisible();
  await expect(dialog.locator('.ai-chatbot-header')).toHaveCSS('background-color', 'rgb(218, 41, 28)');
  const suggestions = dialog.locator('.ai-sugerencia-btn');
  await expect(suggestions.first()).toBeVisible();
  expect(await suggestions.evaluateAll(buttons =>
    buttons.every(button => button.getBoundingClientRect().right <= button.parentElement!.getBoundingClientRect().right + 1)
  )).toBe(true);
  await expect(page.locator('html')).toHaveAttribute('lang', 'es-CO');
  await dialog.getByRole('textbox', { name: /escribe tu mensaje/i }).fill(question);
  await dialog.getByRole('button', { name: /enviar mensaje/i }).click();
  await expect(dialog.getByText(quote)).toBeVisible();
  await expect(dialog.locator('.ai-btn-wa')).toHaveAttribute('href', /[?&]phone=573001234567&/);
  await dialog.getByRole('button', { name: /agendar cita/i }).click();
  await expect(page.getByText(/Ley 1581 de 2012/i)).toBeVisible();
  await page.locator('.ai-modal-close').click();
  await dialog.getByRole('button', { name: 'Hablar con un asesor' }).click();
  await expect(dialog.getByRole('status')).toContainText('bandeja de atención');
  expect(scriptLoads).toBe(1);
  expect(await page.evaluate(() => localStorage.getItem('taller_chat:eurofrenos'))).toBe(token);
  await page.reload();
  await launcher.click();
  await expect(dialog.getByText(quote)).toBeVisible();
  await expect(dialog.getByRole('status')).toContainText('bandeja de atención');
  replied = true;
  await expect(dialog.getByText(reply)).toBeVisible({ timeout: 10_000 });
  await page.evaluate(() => (window as Window & { AllAtYouChat?: { close(): void } }).AllAtYouChat?.close());
  await expect(dialog).toBeHidden();
});
