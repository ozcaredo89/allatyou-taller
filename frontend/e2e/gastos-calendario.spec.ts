import { expect, test, type Page } from '@playwright/test';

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

async function iniciarSesion(page: Page, idioma: 'es' | 'en') {
  await page.addInitScript(lang => {
    localStorage.setItem('taller_language_choice', lang);
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
      empresaId: 'taller-a', empresaSlug: 'taller-demo', empresaNombre: 'Taller Demo',
    }));
  }, idioma);
}

for (const idioma of ['es', 'en'] as const) {
  test('crea el calendario y separa el vencimiento de la fecha de pago (' + idioma + ')', async ({ page }) => {
    const ui = idioma === 'es' ? castellano : ingles;
    let plantilla: Record<string, unknown> | undefined;
    let confirmarPreview: (() => void) | undefined;
    await iniciarSesion(page, idioma);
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
        if (!data.vencimiento_programado) {
          return route.fulfill({ status: 400, json: { error: 'VENCIMIENTO_REQUERIDO', params: {
            anterior: { fecha: '2026-12-15', desde: '2026-12-01', hasta: '2026-12-15' },
            siguiente: { fecha: '2026-12-30', desde: '2026-12-16', hasta: '2026-12-30' },
          } } });
        }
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
    await page.getByRole('button', { name: ui.registrar, exact: true }).click();
    const opciones = page.getByRole('group', { name: /Elegir vencimiento|Choose a due date/ });
    await expect(opciones.getByRole('button')).toHaveCount(2);
    const reporte = opciones.getByRole('link', { name: /WhatsApp/ });
    const enlace = new URL((await reporte.getAttribute('href'))!);
    expect(enlace.searchParams.get('phone')).toBe('573113738912');
    expect(enlace.searchParams.get('text')).toContain(page.url());
    await opciones.getByRole('button').nth(1).click();
    await expect(page.getByLabel(ui.vencimiento)).toHaveValue('2026-12-30');
    await page.getByLabel(ui.vencimiento).fill('2026-12-29');
    await expect(page.getByText(ui.error)).toBeVisible();
    await page.getByLabel(ui.vencimiento).fill('2026-12-30');
    await page.getByLabel(ui.fecha, { exact: true }).fill('2027-01-02');
    await page.getByRole('button', { name: ui.registrar, exact: true }).click();
    await expect(page.getByLabel(ui.vencimiento)).toHaveCount(0);
  });
}

for (const idioma of ['es', 'en'] as const) {
  test('recupera el día 15 al borrar y pregunta por la quincena anterior (' + idioma + ')', async ({ page }, info) => {
    const opcion = info.project.name === 'mobile' ? 'actual' : idioma === 'es' ? 'anterior' : 'ambos';
    const ui = idioma === 'es' ? castellano : ingles;
    let existiaPago = true;
    let completado = false;
    const anterior = { fecha: '2026-12-15', desde: '2026-12-16', hasta: '2026-12-30' };
    const actual = { fecha: '2026-12-30', desde: '2026-12-31', hasta: '2027-01-15' };
    await iniciarSesion(page, idioma);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const metodo = route.request().method();
      if (path.endsWith('/regional')) return route.fulfill({ json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
      if (path.endsWith('/categorias')) return route.fulfill({ json: [] });
      if (path.endsWith('/calendario/preview')) {
        const { fecha } = route.request().postDataJSON();
        return route.fulfill({ json: fecha === anterior.fecha ? anterior : actual });
      }
      if (path.endsWith('/pendientes') || path.endsWith('/recurrentes')) {
        return route.fulfill({ json: completado ? [] : [{
          id: 'plantilla-a', nombre: 'Sandra', frecuencia: 'quincenal', activa: true,
          fecha_inicio: '2026-12-01', monto_estimado: 1000000, proxima_fecha: existiaPago ? actual.fecha : anterior.fecha,
          calendario_pago: { dias: [15, 30], mesPago: 1, inicioSemana: 1, inicioAnio: 1, anterior: false },
        }] });
      }
      if (path.endsWith('/gastos/pago-15') && metodo === 'DELETE') {
        existiaPago = false;
        return route.fulfill({ status: 204 });
      }
      if (path.endsWith('/gastos') && metodo === 'POST') {
        const data = route.request().postDataJSON();
        expect(data.vencimiento_programado).toBe(actual.fecha);
        if (!data.opcion_periodo_anterior) return route.fulfill({ status: 409, json: {
          error: 'PERIODO_ANTERIOR_PENDIENTE', params: { anterior, actual },
        } });
        expect(data.vencimiento_anterior_confirmado).toBe(anterior.fecha);
        expect(data.opcion_periodo_anterior).toBe(opcion);
        completado = true;
        return route.fulfill({ status: 201, json: data });
      }
      if (path.endsWith('/gastos')) {
        const gastos = existiaPago ? [{ id: 'pago-15', fecha: anterior.fecha, descripcion: 'Pago del 15', monto: 1000000, tipo: 'recurrente' }] : [];
        return route.fulfill({ json: { gastos, total: gastos.length, totalMonto: gastos.length * 1000000 } });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto('/taller-demo/gastos');
    await page.getByRole('row').filter({ hasText: 'Pago del 15' }).getByTitle(/^(Eliminar|Delete)$/).click();
    await page.getByRole('button', { name: /^(Confirmar|Confirm)$/ }).click();
    await expect(page.getByText('Pago del 15')).toHaveCount(0);
    await page.getByRole('button', { name: ui.confirmar }).click();
    await expect(page.getByLabel(ui.vencimiento)).toHaveValue(anterior.fecha);
    await page.getByLabel(ui.vencimiento).fill(actual.fecha);
    await page.getByRole('button', { name: ui.registrar, exact: true }).click();
    const periodos = page.getByRole('group', { name: /anterior sigue pendiente|previous twice-monthly period/ });
    const solo = periodos.getByRole('button', { name: /solo el período anterior|previous period only/ });
    const ambos = periodos.getByRole('button', { name: /ambos períodos|both periods/ });
    await expect(solo).toBeVisible();
    await expect(ambos).toBeVisible();
    const soloActual = periodos.getByRole('button', { name: /Solo la quincena actual|Current period only/ });
    await expect(soloActual).toBeVisible();
    await (opcion === 'actual' ? soloActual : opcion === 'anterior' ? solo : ambos).click();
    await expect(page.getByLabel(ui.vencimiento)).toHaveCount(0);
  });

  test('confirma el corte antes de editar un calendario con pagos (' + idioma + ')', async ({ page }) => {
    const ui = idioma === 'es' ? castellano : ingles;
    const hasta = '2026-12-30';
    const desde = '2026-12-31';
    let cambiosGuardados = 0;
    const plantilla = {
      id: 'plantilla-a', nombre: 'Sandra', frecuencia: 'quincenal', activa: true, fecha_inicio: '2026-12-01',
      proxima_fecha: desde, monto_estimado: 1000000, ultimo_periodo_hasta: hasta,
      calendario_pago: { dias: [15, 30], mesPago: 1, inicioSemana: 1, inicioAnio: 1, anterior: true },
    };
    await iniciarSesion(page, idioma);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.endsWith('/regional')) return route.fulfill({ json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
      if (path.endsWith('/categorias')) return route.fulfill({ json: [] });
      if (path.endsWith('/calendario/preview')) return route.fulfill({ json: { fecha: desde, desde, hasta: desde } });
      if (path.endsWith('/recurrentes/plantilla-a')) {
        const data = route.request().postDataJSON();
        expect(data.calendario_pago.dias).toEqual([15, 31]);
        if (!data.confirmar_calendario_hasta) {
          return route.fulfill({ status: 409, json: { error: 'CALENDARIO_CONFIRMACION_REQUERIDA', params: { hasta, desde } } });
        }
        expect(data.confirmar_calendario_hasta).toBe(hasta);
        cambiosGuardados++;
        return route.fulfill({ json: { ...plantilla, calendario_desde: desde, calendario_pago: data.calendario_pago } });
      }
      if (path.endsWith('/pendientes') || path.endsWith('/recurrentes')) return route.fulfill({ json: [plantilla] });
      if (path.endsWith('/gastos')) return route.fulfill({ json: { gastos: [], total: 0, totalMonto: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/taller-demo/gastos');
    await page.getByTitle(/^(Editar|Edit)$/).click();
    const segundo = page.getByLabel(/Segundo día de pago|Second payment day/);
    await segundo.selectOption('31');
    const guardar = page.getByRole('button', { name: /Guardar Cambios|Save Changes/i });
    await guardar.click();
    const confirmacion = page.getByRole('dialog', { name: /Los pagos con cobertura hasta|Payments covering dates through/ });
    await expect(confirmacion).toBeVisible();
    await confirmacion.getByRole('button', { name: /^(Cancelar|Cancel)$/ }).click();
    expect(cambiosGuardados).toBe(0);
    await guardar.click();
    await confirmacion.getByRole('button', { name: /^(Confirmar|Confirm)$/ }).click();
    await expect(segundo).toHaveCount(0);
    expect(cambiosGuardados).toBe(1);
    await expect(page.getByRole('button', { name: ui.confirmar })).toBeVisible();
  });
}

for (const idioma of ['es', 'en'] as const) {
  test('explica el duplicado semanal de Sandra y permite quitar y restablecer el calendario (' + idioma + ')', async ({ page }) => {
    const ui = idioma === 'es' ? castellano : ingles;
    const semanal = { dias: [6], mesPago: 1, inicioSemana: 1, inicioAnio: 1, anterior: false };
    let calendario: typeof semanal | null = null;
    let intentos = 0;
    let confirmacionDeCorte = false;
    const conflicto = {
      periodo: 'semanal', desde: '2026-11-02', hasta: '2026-11-08', con_calendario: false,
      pago: { fecha: '2026-11-03', monto: 500000 },
    };
    await iniciarSesion(page, idioma);
    await page.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      const metodo = route.request().method();
      if (path.endsWith('/regional')) return route.fulfill({ json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
      if (path.endsWith('/categorias')) return route.fulfill({ json: [] });
      if (path.endsWith('/calendario/preview')) {
        return route.fulfill({ json: { fecha: '2026-11-14', desde: '2026-11-09', hasta: '2026-11-15' } });
      }
      if (path.endsWith('/recurrentes/plantilla-a') && metodo === 'PUT') {
        const data = route.request().postDataJSON();
        expect(data.calendario_pago).toBeDefined();
        if (data.calendario_pago && confirmacionDeCorte && !data.confirmar_calendario_hasta) {
          return route.fulfill({ status: 409, json: { error: 'CALENDARIO_CONFIRMACION_REQUERIDA', params: {
            hasta: '2026-11-08', desde: '2026-11-09',
          } } });
        }
        if (data.calendario_pago && confirmacionDeCorte) expect(data.confirmar_calendario_hasta).toBe('2026-11-08');
        calendario = data.calendario_pago;
        if (!calendario) confirmacionDeCorte = true;
        return route.fulfill({ json: { id: 'plantilla-a', ...data } });
      }
      if (path.endsWith('/pendientes') || path.endsWith('/recurrentes')) {
        return route.fulfill({ json: [{
          id: 'plantilla-a', nombre: 'Sandra', frecuencia: 'semanal', dia_semana: 6,
          fecha_inicio: '2026-11-02', monto_estimado: 500000, proxima_fecha: '2026-11-07', calendario_pago: calendario,
        }] });
      }
      if (path.endsWith('/gastos') && metodo === 'POST') {
        expect(route.request().postDataJSON()).toMatchObject({ fecha: '2026-11-07', monto: 500000 });
        intentos++;
        return route.fulfill({ status: 400, json: intentos === 1
          ? { error: 'CODIGO_FUTURO_DESCONOCIDO' }
          : { error: 'GASTO_PERIODO_DUPLICADO', params: conflicto } });
      }
      if (path.endsWith('/gastos')) return route.fulfill({ json: { gastos: [], total: 0, totalMonto: 0 } });
      return route.fulfill({ json: {} });
    });
    await page.goto('/taller-demo/gastos');
    await page.getByRole('button', { name: ui.confirmar }).click();
    await page.getByLabel(ui.fecha, { exact: true }).fill('2026-11-07');
    const registrar = page.getByRole('button', { name: ui.registrar, exact: true });
    await registrar.click();
    await expect(page.getByRole('alert')).toHaveText(/Error registrando gasto|Could not record the expense/i);
    await registrar.click();
    const alerta = page.getByRole('alert');
    await expect(alerta).toHaveText(/500[.,]000/);
    const formato = new Intl.DateTimeFormat(idioma === 'es' ? 'es-CO' : 'en-US', { dateStyle: 'medium', timeZone: 'UTC' });
    for (const dia of [3, 2, 8]) await expect(alerta).toContainText(formato.format(new Date(Date.UTC(2026, 10, dia))));
    await expect(alerta).toContainText(/cambia la fecha|change the payment date/);
    await alerta.getByRole('button', { name: /Configurar calendario|Configure schedule/ }).click();
    const guardar = page.getByRole('button', { name: /Guardar Cambios|Save Changes/i });
    await guardar.click();
    await expect(guardar).toHaveCount(0);

    await page.getByTitle(/^(Editar|Edit)$/).click();
    await page.getByRole('button', { name: /Quitar calendario|Remove schedule/ }).click();
    const confirmacion = page.getByRole('dialog', { name: /conservan su cobertura|keep their coverage/ });
    await confirmacion.getByRole('button', { name: /^(Confirmar|Confirm)$/ }).click();
    await guardar.click();
    await expect(guardar).toHaveCount(0);
    expect(calendario).toBeNull();

    await page.getByTitle(/^(Editar|Edit)$/).click();
    await page.getByRole('button', { name: /Configurar calendario|Configure schedule/ }).click();
    await guardar.click();
    await page.getByRole('dialog', { name: /Los pagos con cobertura hasta|Payments covering dates through/ })
      .getByRole('button', { name: /^(Confirmar|Confirm)$/ }).click();
    await expect(guardar).toHaveCount(0);
    expect(calendario).not.toBeNull();
  });
}
