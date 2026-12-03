import { expect, test } from '@playwright/test';

test('la bandeja incluye consultas automáticas, badge y reloj', async ({ page }, testInfo) => {
  const mobile = testInfo.project.name === 'mobile';
  const escalated = '2026-12-02T13:00:00Z';
  await page.clock.setFixedTime(new Date('2026-12-02T13:01:58Z'));
  await page.addInitScript(() => {
    localStorage.setItem('taller_language_choice', 'es');
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'demo-token', empresaId: 'taller-demo', empresaNombre: 'Taller Demo',
      empresaSlug: 'taller-demo', email: 'asesor@example.com',
    }));
  });

  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/bandeja/resumen')) return route.fulfill({ json: {
      pendientes: 1, sin_escalar_hoy: 1, tiempo_promedio_respuesta_seg: 130, peor_tiempo_respuesta_seg: 240, respondidas_hoy: 2,
    } });
    if (path.endsWith('/bandeja')) return route.fulfill({ json: [
      { id: 'pending', estado: 'escalado', placa: 'ABC123', contacto_nombre: 'Andrea Gómez',
        resumen: 'Cambio de aceite y revisión de frenos', escalado_en: escalated, primera_respuesta_humana_en: null },
      { id: 'bot', estado: 'bot', resumen: '¿Cuánto cuesta una revisión general?' },
      { id: 'answered', estado: 'humano', placa: 'DEF456', contacto_nombre: 'Camilo López',
        resumen: 'Diagnóstico de ruido en el motor', escalado_en: escalated, primera_respuesta_humana_en: '2026-12-02T13:01:40Z' },
    ] });
    if (path.endsWith('/bandeja/pending')) return route.fulfill({ json: {
      contacto: {}, vehiculo: {}, placa_vinculada: 'ABC123', cliente_id: 'client', vehiculo_id: 'vehicle',
      mensajes: [
        { id: '1', autor: 'cliente', contenido: 'Hola, necesito una cotización para cambio de aceite.', created_at: '2026-12-01T20:15:00Z' },
        { id: '2', autor: 'bot', contenido: '¡Claro! ¿Me compartes el modelo y año del vehículo?', created_at: '2026-12-01T20:15:10Z' },
        { id: '3', autor: 'cliente', contenido: 'Es un Mazda 3 del 2019. También quisiera revisar los frenos.', created_at: escalated },
      ],
    } });
    return route.fulfill({ json: {} });
  });

  await page.goto('/taller-demo/bandeja');
  if (mobile) {
    await page.getByRole('button', { name: /abrir menú/i }).click();
    const menu = page.getByRole('dialog', { name: 'Menú de navegación' });
    await expect(menu.getByLabel('1 consulta pendiente')).toBeVisible();
    await menu.getByRole('button', { name: /cerrar menú/i }).click();
  } else {
    await expect(page.getByRole('navigation').getByLabel('1 consulta pendiente', { exact: true })).toBeVisible();
  }
  await expect(page.getByText('Respuesta promedio hoy')).toBeVisible();
  await expect(page.getByText('2:10', { exact: true })).toBeVisible();
  const unassigned = page.getByRole('button', { name: /cuánto cuesta una revisión general/i });
  await expect(unassigned).toBeVisible();
  await page.getByRole('button', { name: 'Sin escalar', exact: true }).click();
  await expect(unassigned).toBeVisible();
  await page.getByRole('button', { name: 'Todas', exact: true }).click();

  const clock = page.getByText(/^En espera/);
  await expect(clock).toHaveClass(/text-emerald-700/);
  await page.clock.setFixedTime(new Date('2026-12-02T13:02:01Z'));
  await expect(clock).toHaveClass(/text-amber-800/);
  await page.clock.setFixedTime(new Date('2026-12-02T13:11:01Z'));
  await expect(clock).toHaveClass(/text-red-700/);

  await page.getByRole('button', { name: /ABC123/ }).click();
  await expect(page.getByText(/es un mazda 3/i)).toBeVisible();
  await page.screenshot({ path: testInfo.outputPath(mobile ? 'bandeja-movil.png' : 'bandeja-escritorio.png'), animations: 'disabled' });
  if (mobile) {
    await expect(unassigned).toBeHidden();
    await expect(page.locator('article')).toHaveCSS('position', 'fixed');
    await page.getByRole('button', { name: 'Volver a consultas' }).click();
    await expect(unassigned).toBeVisible();
  }
});
