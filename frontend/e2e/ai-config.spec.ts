import { expect, test } from '@playwright/test';

for (const idioma of ['es', 'en'] as const) {
  test(`guarda la información del taller y la recupera al recargar (${idioma})`, async ({ page }) => {
    const regional = idioma === 'es'
      ? { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' }
      : { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' };
    const valores = ['Cra. 15 # 92-30', 'https://maps.example.com/123', 'Lun–Vie 8:00–18:00', 'Frenos', 'Cajas automáticas'];
    const campos = ['direccion', 'enlace_mapa', 'horario', 'servicios_si', 'servicios_no'];
    const labels = idioma === 'es'
      ? ['Dirección', 'Enlace a Google Maps', 'Horario de atención', 'Servicios que sí hacemos', 'Servicios que no hacemos']
      : ['Address', 'Google Maps link', 'Opening hours', 'Services we offer', 'Services we don’t offer'];
    let config = { activo: true, modo_precios: 'rangos', presupuesto_diario_usd: 0.5 };
    await page.addInitScript(regional => {
      localStorage.setItem('taller_auth', JSON.stringify({
        token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
        empresaId: 'shop-a', empresaNombre: 'Taller A', empresaSlug: 'shop-a', regional,
      }));
    }, regional);
    await page.route('**/api/**', async route => {
      const { pathname } = new URL(route.request().url());
      if (pathname === '/api/auth/regional') return route.fulfill({ json: regional });
      if (pathname === '/api/ai/admin/usage') return route.fulfill({ status: 503, json: {} });
      if (pathname === '/api/ai/admin/config') {
        if (route.request().method() === 'PUT') {
          const body = route.request().postDataJSON();
          if (body.enlace_mapa.startsWith('http:')) return route.fulfill({ status: 400, json: { campo: 'enlace_mapa' } });
          expect(body).toMatchObject(Object.fromEntries(campos.map((campo, index) => [campo, valores[index]])));
          config = body;
        }
        return route.fulfill({ json: config });
      }
      return route.fulfill({ json: [] });
    });
    await page.goto('/shop-a/configuracion');
    const inputs = labels.map(label => page.getByLabel(label, { exact: true }));
    for (const [index, input] of inputs.entries()) {
      await expect(input).toHaveValue('');
      await input.fill(valores[index]);
    }
    const save = page.getByRole('button', { name: idioma === 'es' ? /Guardar Configuración/i : /Save Settings/i });
    await inputs[1].fill('http://maps.example.com');
    await save.click();
    await expect(page.getByText(idioma === 'es' ? /Ingresa un enlace HTTPS/ : /Enter a valid HTTPS/)).toBeVisible();
    await inputs[1].fill(valores[1]);
    await save.click();
    await expect(page.getByText(idioma === 'es' ? 'Configuración guardada.' : 'Settings saved.')).toBeVisible();
    await page.reload();
    for (const [index, input] of inputs.entries()) await expect(input).toHaveValue(valores[index]);
  });
}
