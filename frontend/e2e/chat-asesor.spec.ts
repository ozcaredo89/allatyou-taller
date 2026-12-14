import { expect, test } from '@playwright/test';

test('el asesor registra el ingreso y el cliente recupera la confirmación', async ({ page }, testInfo) => {
  test.setTimeout(60_000);
  const token = 'a'.repeat(43);
  const sessionId = '513d51b4-e58d-4efa-94db-0fd75651cf11';
  const question = 'Necesito ayuda con mi vehículo';
  const answer = 'Puedo ayudarte. Cuéntame cuándo empezó.';
  const confirmation = 'Registramos el ingreso de tu vehículo ABC123. Te avisaremos cuando avance.';
  const orderId = '8270cf22-ca0e-4e02-8afb-9839dad0a0a4';
  let estado = 'bot';
  let answered = false;
  let whatsapp: string | undefined;
  let linked = false;
  let checkedIn = false;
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
      ...(checkedIn ? [{ id: 'm4', autor: 'asesor', contenido: confirmation, created_at: '2026-11-29T20:03:00Z' }] : []),
    ];
    if (path === '/api/ai/public/chat') {
      expect(route.request().postDataJSON().persistir).toBe(true);
      return route.fulfill({ json: { text: messages[1].contenido, sesion_token: token, estado } });
    }
    if (path.endsWith('/escalar')) {
      const body = route.request().postDataJSON();
      if (body.whatsapp) {
        expect(estado).toBe('escalado');
        expect(body.whatsapp).toBe('+573000001234');
        whatsapp = body.whatsapp;
      } else { estado = 'escalado'; }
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
      return route.fulfill({ status: 201, json: { id: 'm3', autor: 'asesor', contenido: answer, created_at: '2026-11-29T20:02:00Z' } });
    }
    if (path.endsWith('/ingreso')) {
      expect(route.request().postDataJSON()).toMatchObject({
        motivo_visita: 'Cambio de aceite', kilometraje: 79000, nivel_gasolina: '1/4',
        idempotency_key: expect.stringMatching(/^[a-f0-9-]{36}$/),
      });
      checkedIn = true;
      return route.fulfill({ status: 201, json: { ingreso_id: orderId, estado: 'recepcion' } });
    }
    if (path.endsWith(sessionId)) return route.fulfill({ json: {
      mensajes: messages, contacto: { whatsapp_asesor: whatsapp }, vehiculo: {},
      cliente_id: linked ? 'client' : null, vehiculo_id: linked ? 'vehicle' : null,
      placa_vinculada: linked ? 'ABC123' : null, ingreso_id: checkedIn ? orderId : null,
    } });
    return route.fulfill({ json: {} });
  });

  await page.goto('/chat/taller-demo');
  await page.getByRole('button', { name: /abrir asistente virtual/i }).click();
  await page.getByRole('textbox', { name: /escribe tu mensaje/i }).fill(question);
  await page.getByRole('button', { name: /enviar mensaje/i }).click();
  await page.getByRole('button', { name: 'Hablar con un asesor' }).click();
  await expect(page.getByRole('status')).toContainText('bandeja de atención');
  await expect(page.getByText('Un asesor te responderá en breve')).toBeVisible();
  const numero = page.getByRole('textbox', { name: /a qué número de WhatsApp/i });
  await expect(page.getByRole('button', { name: 'Seguir por el chat' })).toBeVisible();
  await numero.fill('123');
  await page.getByRole('button', { name: 'Compartir WhatsApp' }).click();
  await expect(page.getByRole('alert')).toContainText('Ingresa un número válido');
  await numero.fill('300 000 1234');
  await page.getByRole('button', { name: 'Compartir WhatsApp' }).click();
  await expect(page.getByText('Compartiste tu WhatsApp con el asesor para esta consulta.')).toBeVisible();
  if (testInfo.project.name === 'mobile') {
    await page.screenshot({ path: testInfo.outputPath('widget-esperando.png'), animations: 'disabled' });
  }
  await page.goto('/taller-demo/bandeja');
  await page.getByRole('button', { name: question }).click();
  const whatsappLink = page.getByRole('link', { name: 'Contactar por WhatsApp' });
  await expect(whatsappLink).toHaveAttribute('href', /phone=573000001234&text=/);
  expect(new URL((await whatsappLink.getAttribute('href'))!).searchParams.get('text')).toContain('la consulta que dejaste');
  const checkIn = page.getByRole('button', { name: 'Registrar ingreso', exact: true });
  await expect(checkIn).toBeDisabled();
  await expect(page.getByText('Vincula el cliente y el vehículo para registrar el ingreso')).toBeVisible();
  await page.getByLabel('Respuesta', { exact: true }).fill(answer);
  await page.getByRole('button', { name: 'Enviar respuesta' }).click();
  await expect(page.getByText('Respondido en 2:00', { exact: true }).filter({ visible: true })).toBeVisible();
  linked = true;
  await expect(checkIn).toBeEnabled({ timeout: 12000 });
  await checkIn.click();
  const modal = page.getByRole('dialog', { name: 'Registrar ingreso · ABC123' });
  await expect(modal.getByRole('textbox')).toHaveValue(question);
  await modal.getByRole('textbox').fill('Cambio de aceite');
  await modal.getByRole('spinbutton').fill('79000');
  await modal.getByRole('combobox').selectOption('1/4');
  if (testInfo.project.name === 'desktop') {
    const path = testInfo.outputPath('modal-es.png');
    await modal.screenshot({ path });
    await testInfo.attach('modal-es', { path, contentType: 'image/png' });
  }
  await modal.getByRole('button', { name: 'Registrar ingreso' }).click();
  await expect(page.getByRole('link', { name: 'Ver orden' })).toHaveAttribute('href', `/taller-demo/historial/${orderId}`);
  await expect(page.getByText('Ingreso registrado', { exact: true })).toBeVisible();
  await page.goto('/chat/taller-demo');
  await page.getByRole('button', { name: /abrir asistente virtual/i }).click();
  await expect(page.getByText(answer, { exact: true })).toBeVisible();
  await page.reload();
  await page.getByRole('button', { name: /abrir asistente virtual/i }).click();
  await expect(page.getByText(confirmation, { exact: true })).toBeVisible();
});

test('check-in dialog in English and active order link', async ({ page }, testInfo) => {
  const session = '513d51b4-e58d-4efa-94db-0fd75651cf11';
  const summary = 'Oil change and inspection';
  await page.addInitScript(() => {
    localStorage.setItem('taller_language_choice', 'en');
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'demo-token', empresaId: 'taller-demo', empresaNombre: 'Sunshine Workshop',
      empresaSlug: 'sunshine', email: 'advisor@example.com',
    }));
  });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.startsWith('/api/auth/regional')) return route.fulfill({ json: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' } });
    if (path.endsWith('/bandeja')) return route.fulfill({ json: [{ id: session, estado: 'escalado', resumen: summary }] });
    if (path.endsWith(session)) return route.fulfill({ json: {
      mensajes: [], contacto: {}, vehiculo: {}, placa_vinculada: 'DUBAI A 12345', cliente_id: 'client',
      vehiculo_id: 'vehicle', ingreso_id: null,
    } });
    if (path.endsWith('/ingreso')) return route.fulfill({
      status: 409, json: { error: 'ingreso_activo', ingreso_id: 'active-order' },
    });
    return route.fulfill({ json: {} });
  });
  await page.goto('/sunshine/bandeja');
  await page.getByRole('button', { name: summary }).click();
  await page.getByRole('button', { name: 'Check in vehicle', exact: true }).click();
  const modal = page.getByRole('dialog', { name: 'Check in vehicle · DUBAI A 12345' });
  await expect(modal.getByRole('textbox')).toHaveValue(summary);
  await expect(modal.getByRole('combobox')).toHaveValue('1/2');
  if (testInfo.project.name === 'desktop') {
    const path = testInfo.outputPath('modal-en.png');
    await modal.screenshot({ path });
    await testInfo.attach('modal-en', { path, contentType: 'image/png' });
  }
  await modal.getByRole('button', { name: 'Check in vehicle' }).click();
  await expect(page.getByText('This vehicle already has an active order')).toBeVisible();
  await expect(page.getByRole('link', { name: 'View active order' })).toHaveAttribute('href', '/sunshine/historial/active-order');
});
