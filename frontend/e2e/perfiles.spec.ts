import { expect, test } from '@playwright/test';

const workshop = { id: 'demo-id', nombre: 'Taller Demo', slug: 'taller-demo' };
const regional = { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' };

test('elegir taller no envía OTP y el botón explícito sí', async ({ page }) => {
  let sends = 0;
  await page.route('**/api/auth/empresas', route => route.fulfill({ json: [workshop] }));
  await page.route('**/api/auth/request-otp', route => {
    sends++;
    expect(route.request().postDataJSON()).toEqual({ empresa_id: workshop.id, email: 'admin@example.invalid' });
    return route.fulfill({ json: { success: true } });
  });
  await page.goto('/login');
  const select = page.locator('#empresa-select');
  await select.selectOption(workshop.id);
  await page.locator('form').getByRole('button', { name: /continuar|seleccionar/i }).click();
  await expect(page.getByPlaceholder('admin@taller.com')).toBeVisible();
  expect(sends).toBe(0);
  await page.getByPlaceholder('admin@taller.com').fill('admin@example.invalid');
  await page.getByRole('button', { name: 'Enviarme un código' }).click();
  await expect(page.getByPlaceholder('000000')).toBeVisible();
  expect(sends).toBe(1);
});

test('el enlace de compras preselecciona y entra con contraseña', async ({ page }) => {
  const token = 'header.' + Buffer.from(JSON.stringify({ rol: 'compras' })).toString('base64url') + '.signature';
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/empresas')) return route.fulfill({ json: [workshop] });
    if (path.endsWith('/login-password')) return route.fulfill({ json: { token, empresa: workshop } });
    if (path.endsWith('/regional')) return route.fulfill({ json: regional });
    if (path.endsWith('/categorias')) return route.fulfill({ json: [] });
    return route.fulfill({ json: { gastos: [] } });
  });
  await page.goto('/login?modo=compras&taller=taller-demo');
  await page.getByPlaceholder('admin@taller.com').fill('buyer@example.invalid');
  await page.locator('input[type=password]').fill('fixture-only');
  await expect(page.getByRole('button', { name: 'Enviarme un código' })).toHaveCount(0);
  await page.locator('form button[type=submit]').click();
  await expect(page).toHaveURL(/\/taller-demo\/compras$/);
});

for (const role of ['admin', 'compras', 'tecnico'] as const) {
  test('el acceso instalable respeta el rol ' + role, async ({ page }) => {
    await page.addInitScript(({ role, workshop }) => {
      localStorage.setItem('taller_auth', JSON.stringify({
        token: 'header.' + btoa(JSON.stringify({ rol: role })) + '.signature',
        empresaId: workshop.id, empresaSlug: workshop.slug, empresaNombre: workshop.nombre,
      }));
    }, { role, workshop });
    await page.route('**/api/**', route => {
      const url = new URL(route.request().url());
      if (url.pathname.endsWith('/regional')) return route.fulfill({ json: regional });
      if (url.pathname.endsWith('/categorias')) return route.fulfill({ json: [] });
      if (url.pathname.endsWith('/gastos')) {
        expect(url.searchParams.get('mios')).toBe('true');
        return route.fulfill({ json: { gastos: [{ id: 'mine', fecha: '2026-12-01', monto: 1000, descripcion: 'Mi comprobante' }] } });
      }
      return route.fulfill({ json: {} });
    });
    await page.goto('/registrar-gasto');
    if (role === 'tecnico') await expect(page.getByRole('alert')).toHaveText('Sin acceso');
    else {
      await expect(page).toHaveURL(/\/taller-demo\/compras$/);
      await expect(page.getByText(/Mi comprobante/)).toBeVisible();
    }
  });
}

test('el acceso instalable sin sesión abre el último taller en login', async ({ page }) => {
  await page.addInitScript(() => localStorage.setItem('taller_last_slug', 'taller-demo'));
  await page.route('**/api/auth/empresas', route => route.fulfill({ json: [workshop] }));
  await page.goto('/registrar-gasto');
  await expect(page).toHaveURL(/\/login\?modo=compras&taller=taller-demo$/);
  await expect(page.getByPlaceholder('admin@taller.com')).toBeVisible();
});

test('el manifest solo se ofrece en el flujo de gastos autorizado', async ({ page }) => {
  await page.addInitScript(workshop => {
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
      empresaId: workshop.id, empresaSlug: workshop.slug, empresaNombre: workshop.nombre,
    }));
  }, workshop);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    return route.fulfill({ json: path.endsWith('/regional') ? regional
      : path.endsWith('/categorias') || path.endsWith('/empresas') ? [] : { gastos: [], ingresos: [] } });
  });
  const manifest = page.locator('link[rel=manifest]');
  for (const path of ['/chat/taller-demo', '/kiosco/taller-demo', '/taller-demo']) {
    await page.goto(path);
    await expect(manifest).toHaveCount(0);
  }
  await page.goto('/registrar-gasto');
  await expect(page).toHaveURL(/\/compras$/);
  await expect(manifest).toHaveAttribute('href', '/registrar-gasto.webmanifest');
});

test('el técnico conserva reportes operativos sin consultar finanzas', async ({ page }) => {
  let financeRequests = 0;
  await page.addInitScript(workshop => {
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'header.' + btoa(JSON.stringify({ rol: 'tecnico' })) + '.signature',
      empresaId: workshop.id, empresaSlug: workshop.slug, empresaNombre: workshop.nombre,
    }));
  }, workshop);
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/regional')) return route.fulfill({ json: regional });
    if (/finanzas|liquidaciones|\/gastos|\/ventas\/hoy/.test(path)) financeRequests++;
    return route.fulfill({ json: { detalleVehiculos: [], promediosGlobales: {}, resumen: { totalOrdenes: 1, facturacionTotal: 999999 } } });
  });
  const operational = page.waitForResponse(response => response.url().includes('/reportes/operaciones'));
  await page.goto('/taller-demo/reportes?tab=financiero&view=gastos');
  await operational;
  await expect(page.getByRole('button', { name: /financiero/i })).toHaveCount(0);
  await expect(page.getByText('999.999', { exact: false })).toHaveCount(0);
  expect(financeRequests).toBe(0);
  for (const path of ['gastos', 'liquidaciones', 'compras']) {
    await page.goto('/taller-demo/' + path);
    await expect(page.getByRole('alert')).toHaveText('Sin acceso');
    await expect(page.locator('link[rel=manifest]')).toHaveCount(0);
  }
});
