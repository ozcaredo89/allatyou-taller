import { expect, test } from '@playwright/test';

test('la landing recupera la respuesta del asesor después de recargar', async ({ page }) => {
  const token = 'a'.repeat(43);
  const sessionId = '513d51b4-e58d-4efa-94db-0fd75651cf11';
  const question = 'Necesito ayuda con mi vehículo';
  const answer = 'Puedo ayudarte. Cuéntame cuándo empezó.';
  let estado = 'bot';
  let answered = false;
  await page.addInitScript(() => {
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'demo-token', empresaId: 'taller-demo', empresaNombre: 'Taller Demo',
      empresaSlug: 'taller-demo', email: 'asesor@example.com',
    }));
  });
  await page.route('**/api/**', async route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/auth/regional')) {
      return route.fulfill({ json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
    }
    const messages = [
      { id: 'm1', autor: 'cliente', contenido: question, created_at: '2026-11-29T20:00:00Z' },
      { id: 'm2', autor: 'bot', contenido: '¿En qué te ayudo?', created_at: '2026-11-29T20:00:01Z' },
      ...(answered ? [{ id: 'm3', autor: 'asesor', contenido: answer, created_at: '2026-11-29T20:02:00Z' }] : []),
    ];
    if (path === '/api/ai/public/chat') {
      expect(route.request().postDataJSON().persistir).toBe(true);
      return route.fulfill({ json: { text: messages[1].contenido, sesion_token: token, estado } });
    }
    if (path.endsWith('/escalar')) {
      estado = 'escalado';
      return route.fulfill({ json: { estado } });
    }
    if (path.endsWith('/mensajes')) return route.fulfill({ json: { estado, mensajes: messages } });
    if (path.endsWith('/bandeja')) {
      return route.fulfill({ json: [{ id: sessionId, estado, resumen: question,
        escalado_en: '2026-11-29T20:00:00Z', primera_respuesta_humana_en: answered ? '2026-11-29T20:02:00Z' : null }] });
    }
    if (path.endsWith('/responder')) {
      expect(route.request().postDataJSON().contenido).toBe(answer);
      answered = true;
      estado = 'humano';
      return route.fulfill({ status: 201, json: { id: 'm3', autor: 'asesor', contenido: answer } });
    }
    if (path.endsWith(sessionId)) return route.fulfill({ json: { mensajes: messages, contacto: {}, vehiculo: {} } });
    return route.fulfill({ json: {} });
  });

  await page.goto('/chat/taller-demo');
  await page.getByRole('button', { name: /abrir asistente virtual/i }).click();
  await page.getByRole('textbox', { name: /escribe tu mensaje/i }).fill(question);
  await page.getByRole('button', { name: /enviar mensaje/i }).click();
  await page.getByRole('button', { name: 'Hablar con un asesor' }).click();
  await expect(page.getByRole('status')).toContainText('bandeja de atención');
  await page.goto('/taller-demo/bandeja');
  await page.getByRole('button', { name: question }).click();
  await page.getByLabel('Respuesta', { exact: true }).fill(answer);
  await page.getByRole('button', { name: 'Enviar respuesta' }).click();
  await expect(page.getByText('Primera respuesta en 2 min')).toBeVisible();
  await page.goto('/chat/taller-demo');
  await page.getByRole('button', { name: /abrir asistente virtual/i }).click();
  await expect(page.getByText(answer, { exact: true })).toBeVisible();
});
