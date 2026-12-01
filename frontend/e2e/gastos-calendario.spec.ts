import { expect, test } from '@playwright/test';

const castellano = {
  nuevo: 'Nuevo Gasto', recurrente: 'Gasto Recurrente', nombre: /Nombre del gasto/i,
  monto: 'Monto Estimado', frecuencia: 'Frecuencia', inicio: 'Fecha de Inicio',
  guardar: 'Crear Plantilla', confirmar: 'Confirmar y Registrar', registrar: 'Registrar',
  vencimiento: 'Vencimiento programado', fecha: 'Fecha', esperando: 'Calculando las fechas…',
  vacio: 'Selecciona una fecha para ver el período.', error: /Selecciona una fecha que coincida/,
  vista: /cubre del/i,
};
const ingles = {
  nuevo: 'New Expense', recurrente: 'Recurring', nombre: /Expense Name/i,
  monto: 'Estimated Amount', frecuencia: 'Frequency', inicio: 'Start Date',
  guardar: 'Create Template', confirmar: 'Confirm & Record', registrar: 'Record',
  vencimiento: 'Scheduled due date', fecha: 'Date', esperando: 'Calculating dates…',
  vacio: 'Select a date to see the coverage period.', error: /Select a date that matches/,
  vista: /covers/i,
};

for (const idioma of ['es', 'en'] as const) {
  test('crea el calendario y separa el vencimiento de la fecha de pago (' + idioma + ')', async ({ page }) => {
    const ui = idioma === 'es' ? castellano : ingles;
    let plantilla: Record<string, unknown> | undefined;
    let confirmarPreview: (() => void) | undefined;
    await page.addInitScript(lang => {
      localStorage.setItem('taller_language_choice', lang);
      localStorage.setItem('taller_auth', JSON.stringify({
        token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
        empresaId: 'taller-a', empresaSlug: 'taller-demo', empresaNombre: 'Taller Demo',
      }));
    }, idioma);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const post = route.request().method() === 'POST';
      if (path.endsWith('/regional')) return route.fulfill({ json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
      if (path.endsWith('/categorias')) return route.fulfill({ json: [] });
      if (path.endsWith('/calendario/preview')) {
        const { fecha, exacta, calendario_pago } = route.request().postDataJSON();
        if (exacta && fecha !== '2026-12-30') {
          return route.fulfill({ status: 400, json: { error: 'VENCIMIENTO_GASTO_INVALIDO' } });
        }
        if (!exacta && fecha === '2026-12-01' && calendario_pago.dias[1] === 30) {
          await new Promise<void>(resolve => { confirmarPreview = resolve; });
        }
        return route.fulfill({ json: { fecha: '2026-12-30', desde: '2026-12-16', hasta: '2026-12-30' } });
      }
      if (path.endsWith('/recurrentes') && post) {
        const data = route.request().postDataJSON();
        expect(data.frecuencia).toBe('quincenal');
        expect(data.calendario_pago.dias).toEqual([15, 30]);
        plantilla = { ...data, id: 'plantilla-a', proxima_fecha: '2026-12-30', activa: true };
        return route.fulfill({ json: plantilla });
      }
      if (path.endsWith('/recurrentes') || path.endsWith('/pendientes')) {
        return route.fulfill({ json: plantilla ? [plantilla] : [] });
      }
      if (path.endsWith('/gastos') && post) {
        const data = route.request().postDataJSON();
        expect(data).toMatchObject({
          fecha: '2027-01-02', vencimiento_programado: '2026-12-30',
          plantilla_id: 'plantilla-a', monto: 1000000,
        });
        plantilla = undefined;
        return route.fulfill({ json: { id: 'pago', ...data } });
      }
      if (path.endsWith('/gastos')) return route.fulfill({ json: { gastos: [], total: 0, totalMonto: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/taller-demo/gastos');
    await page.getByRole('button', { name: ui.nuevo, exact: true }).click();
    await page.getByRole('button', { name: ui.recurrente, exact: true }).click();
    await page.getByPlaceholder(/Arriendo bodega|Warehouse rent/).fill('Sandra');
    await page.getByLabel(ui.monto).fill('1000000');
    await page.getByLabel(ui.frecuencia).selectOption('quincenal');
    await page.getByLabel(/Segundo día de pago|Second payment day/).selectOption('30');
    await page.getByLabel(ui.inicio).fill('2026-12-01');
    await expect(page.getByText(ui.esperando)).toBeVisible();
    await expect.poll(() => Boolean(confirmarPreview)).toBe(true);
    confirmarPreview?.();
    await expect(page.getByText(ui.vista)).toBeVisible();
    await page.getByRole('button', { name: ui.guardar }).click();
    await page.getByRole('button', { name: ui.confirmar }).click();
    await page.getByLabel(ui.vencimiento).fill('');
    await expect(page.getByText(ui.vacio)).toBeVisible();
    await page.getByLabel(ui.vencimiento).fill('2026-12-29');
    await expect(page.getByText(ui.error)).toBeVisible();
    await page.getByLabel(ui.vencimiento).fill('2026-12-30');
    await page.getByLabel(ui.fecha, { exact: true }).fill('2027-01-02');
    await page.getByRole('button', { name: ui.registrar, exact: true }).click();
    await expect(page.getByLabel(ui.vencimiento)).toHaveCount(0);
  });
}
