import { expect, test } from '@playwright/test';

for (const language of ['es', 'en'] as const) {
  const spanish = language === 'es';
  const regional = spanish ? { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' }
    : { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' };
  const slug = 'demo-asesor';
  const question = 'Consulta de prueba';
  const answer = 'Puedo ayudarte con tu vehículo.';
  const followup = 'Gracias por tu ayuda.';
  const session = '513d51b4-e58d-4efa-94db-0fd75651cf11';
  const token = 'a'.repeat(43);
  const email = 'asesor@example.test';
  const joined = spanish ? 'Un asesor se unió a la conversación.' : 'An advisor joined the conversation.';
  const time = new Date().toISOString();

  test(`el asesor toma el chat y el widget recibe la respuesta sin recargar (${language})`, async ({ page, context }, testInfo) => {
    test.setTimeout(50_000);
    let estado = 'bot';
    let polls = 0;
    let botRequests = 0;
    const messages = [{ id: 'm1', autor: 'cliente', contenido: question, created_at: time }];
    await context.addInitScript(({ language, slug, regional, email }) => {
      localStorage.setItem('taller_language_choice', language);
      localStorage.setItem('taller_auth', JSON.stringify({
        token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
        empresaId: 'shop-a', empresaNombre: 'Taller Demo', empresaSlug: slug, regional, email,
      }));
    }, { language, slug, regional, email });
    await context.route('**/api/**', async route => {
      const url = new URL(route.request().url());
      const path = url.pathname;
      if (path.startsWith('/api/auth/regional')) return route.fulfill({ json: regional });
      if (path === '/api/ai/public/chat') {
        botRequests++;
        return route.fulfill({ json: { sesion_token: token, estado, text: 'Hola' } });
      }
      if (path.endsWith('/mensajes')) {
        if (route.request().method() === 'POST') {
          expect(route.request().postDataJSON().contenido).toBe(followup);
          return route.fulfill({ status: 202, body: '' });
        }
        polls++;
        return route.fulfill({ json: { estado, mensajes: messages } });
      }
      if (path.endsWith('/bandeja')) {
        const expired = { id: 'expired', estado: 'bot', resumen: 'Bot antiguo', vencida: true };
        const lost = { id: 'lost', estado: 'escalado', resumen: 'Consulta perdida', vencida: true, escalado_en: time };
        const current = { id: session, estado, resumen: question, placa: 'ABC123', asesor_email: estado === 'humano' ? email : null };
        return route.fulfill({ json: url.searchParams.get('vencidas') === 'true' ? [expired, lost] : [current, lost] });
      }
      if (path.endsWith('/tomar')) {
        estado = 'humano';
        messages.push({ id: 'm2', autor: 'asesor', contenido: joined, created_at: time });
        return route.fulfill({ json: { estado, tomado_por: 'advisor', asesor_email: email } });
      }
      if (path.endsWith('/responder')) {
        expect(route.request().postDataJSON().contenido).toBe(answer);
        const reply = { id: 'm3', autor: 'asesor', contenido: answer, created_at: time };
        messages.push(reply);
        return route.fulfill({ status: 201, json: reply });
      }
      if (path.endsWith(session)) return route.fulfill({ json: {
        estado, mensajes: messages, contacto: {}, vehiculo: {},
        asesor_email: estado === 'humano' ? email : null,
      } });
      return route.fulfill({ json: {} });
    });

    await page.goto('/' + slug + '/bandeja');
    await expect(page.getByText('Bot antiguo')).toHaveCount(0);
    await expect(page.getByText(spanish ? 'Vencida sin respuesta' : 'Expired without a reply', { exact: true })).toBeVisible();
    await page.getByRole('button', { name: spanish ? 'Vencidas' : 'Expired', exact: true }).click();
    await expect(page.getByText('Bot antiguo')).toBeVisible();
    await expect(page.getByText(question)).toHaveCount(0);
    await page.getByRole('button', { name: spanish ? 'Todas' : 'All', exact: true }).click();
    await page.getByRole('button', { name: new RegExp(question) }).click();
    const take = page.getByRole('button', { name: spanish ? 'Tomar conversación' : 'Take over chat' });
    const reply = page.getByLabel(spanish ? 'Respuesta' : 'Reply', { exact: true });
    await expect(take).toBeEnabled();
    await expect(reply).toBeDisabled();
    if (spanish && testInfo.project.name === 'desktop') {
      await page.screenshot({ path: testInfo.outputPath('bandeja-tomar-conversacion.png'), fullPage: true, animations: 'disabled' });
    }

    const customer = await context.newPage();
    await customer.goto('/chat/' + slug);
    await customer.getByRole('button', { name: spanish ? 'Abrir asistente virtual' : 'Open virtual assistant' }).click();
    const message = customer.getByRole('textbox', { name: spanish ? 'Escribe tu mensaje' : 'Type your message' });
    const send = customer.getByRole('button', { name: spanish ? 'Enviar mensaje' : 'Send message' });
    await message.fill(question);
    await send.click();
    await expect.poll(() => polls).toBeGreaterThan(0);
    await take.click();
    await expect(reply).toBeEnabled();
    await expect(page.getByText((spanish ? 'Atendido por ' : 'Handled by ') + email)).toBeVisible();
    if (testInfo.project.name === 'desktop') await expect(page.getByText(spanish ? 'En atención' : 'In progress')).toBeVisible();
    await reply.fill(answer);
    await page.getByRole('button', { name: spanish ? 'Enviar respuesta' : 'Send reply' }).click();
    await expect(customer.getByText(answer, { exact: true })).toBeVisible({ timeout: 19_500 });
    await expect(customer.getByText(joined, { exact: true })).toBeVisible();
    await message.fill(followup);
    const humanPost = customer.waitForRequest(req => req.method() === 'POST' && req.url().includes('/sesion/' + token + '/mensajes'));
    await send.click();
    await humanPost;
    expect(botRequests).toBe(1);
  });

  test(`configuración pliega y recuerda la lista de dispositivos (${language})`, async ({ page }, testInfo) => {
    const now = Date.now();
    const devices = Array.from({ length: 13 }, (_, i) => ({
      id: String(i), device_name: 'Equipo ' + i, usuario_email: 'equipo' + i + '@example.test',
      is_active: i !== 11, last_used_at: new Date(now - i * 60_000).toISOString(),
      expires_at: new Date(now + (i === 12 ? -1 : 1) * 86_400_000).toISOString(),
    }));
    await page.addInitScript(({ language, slug, regional, email }) => {
      localStorage.setItem('taller_language_choice', language);
      localStorage.setItem('taller_auth', JSON.stringify({
        token: 'header.' + btoa(JSON.stringify({ rol: 'admin', device_id: '0' })) + '.signature',
        empresaId: 'shop-a', empresaNombre: 'Taller Demo', empresaSlug: slug, regional, email,
      }));
    }, { language, slug, regional, email });
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path === '/api/auth/regional') return route.fulfill({ json: regional });
      if (path === '/api/auth/dispositivos') return route.fulfill({ json: devices });
      if (path === '/api/ai/admin/config') return route.fulfill({ json: { activo: true, modo_precios: 'rangos', presupuesto_diario_usd: 0.5 } });
      if (path === '/api/ai/admin/usage') return route.fulfill({ status: 503, json: {} });
      return route.fulfill({ json: [] });
    });
    await page.goto('/' + slug + '/configuracion');
    const section = page.getByRole('region', { name: spanish ? 'Dispositivos vinculados' : 'Linked devices' });
    const all = section.getByRole('button', { name: spanish ? 'Ver todos (13)' : 'View all (13)' });
    await expect(section.getByText(/^Equipo \d+$/)).toHaveCount(3);
    await expect(section.getByText(spanish ? 'Este dispositivo' : 'This device', { exact: true })).toBeVisible();
    await expect(section.getByText(spanish ? /^11 dispositivos activos/ : /^11 active devices/)).toBeVisible();
    if (spanish && testInfo.project.name === 'desktop') {
      await section.screenshot({ path: testInfo.outputPath('dispositivos-plegados.png'), animations: 'disabled' });
    }
    await all.click();
    await expect(section.getByText(/^Equipo \d+$/)).toHaveCount(11);
    const inactive = section.getByRole('button', { name: spanish ? 'Inactivos (2)' : 'Inactive (2)' });
    await inactive.click();
    await expect(section.getByText(/^Equipo \d+$/)).toHaveCount(13);
    if (spanish && testInfo.project.name === 'desktop') {
      await section.screenshot({ path: testInfo.outputPath('dispositivos-desplegados.png'), animations: 'disabled', style: 'nav.sticky { position: static !important; }' });
    }
    const search = section.getByRole('searchbox', { name: spanish ? 'Buscar por nombre o correo' : 'Search by name or email' });
    await search.fill('equipo12@');
    await expect(section.getByText(/^Equipo \d+$/)).toHaveText('Equipo 12');
    await page.reload();
    await expect(section.getByText(/^Equipo \d+$/)).toHaveCount(11);
    await section.getByRole('button', { name: spanish ? 'Ver menos' : 'Show fewer' }).click();
    await expect(section.getByText(/^Equipo \d+$/)).toHaveCount(3);
  });
}
