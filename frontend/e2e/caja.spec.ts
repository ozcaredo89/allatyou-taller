import { expect, test } from '@playwright/test';

const opciones = [
  { id: 'cash', nombre: 'Caja de prueba', tipo: 'efectivo', es_predeterminada: true },
  { id: 'bank', nombre: 'Banco de prueba', tipo: 'banco', es_predeterminada: false },
];

for (const idioma of ['es', 'en'] as const) {
  const en = idioma === 'en';
  for (const rol of ['admin', 'tecnico', 'compras'] as const) {
    test(`Caja respeta el perfil ${rol} y el idioma ${idioma}`, async ({ page }, testInfo) => {
      if (testInfo.project.name === 'mobile') await page.setViewportSize({ width: 375, height: 812 });
      let visto = false;
      let guardado: { pagos?: unknown; cuenta_id?: string } | undefined;
      await page.addInitScript(({ rol, idioma }) => {
        const token = 'fixture.' + btoa(JSON.stringify({ rol })) + '.fixture';
        localStorage.setItem('taller_auth', JSON.stringify({
          token, empresaId: 'taller', empresaNombre: 'Taller', empresaSlug: 'demo', email: rol + '@example.test',
        }));
        localStorage.setItem('taller_language_choice', idioma);
      }, { rol, idioma });
      await page.route('**/api/**', async route => {
        const { pathname } = new URL(route.request().url());
        const method = route.request().method();
        if (pathname === '/api/auth/regional') return route.fulfill({ json: { timezone: en ? 'Asia/Dubai' : 'America/Bogota', locale: en ? 'en-AE' : 'es-CO', moneda: en ? 'AED' : 'COP' } });
        if (pathname === '/api/cuentas/opciones') return route.fulfill({ json: { caja_desde: '2026-01-01', hoy: '2099-12-31', cuentas: opciones } });
        if (pathname.startsWith('/api/recorridos/')) {
          if (method === 'PUT') { visto = true; return route.fulfill({ status: 204 }); }
          return route.fulfill({ json: { visto } });
        }
        if (pathname === '/api/cuentas/saldos') return route.fulfill({ json: opciones.map(c => ({ ...c, activa: true, saldo: 500, saldo_inicial: 500, fecha_saldo_inicial: '2026-01-01' })) });
        if (pathname === '/api/cuentas/por-cobrar') return route.fulfill({ json: [] });
        if (pathname === '/api/movimientos') return route.fulfill({ json: { movimientos: [], total: 0, size: 50, resumen: { entradas: 0, salidas: 0 } } });
        if (pathname === '/api/ingresos/orden') {
          if (method === 'PUT') {
            guardado = route.request().postDataJSON();
            return route.fulfill({ json: {} });
          }
          return route.fulfill({ json: { id: 'orden', estado: 'en_reparacion', items_factura: [{ id: 'linea', tipo: 'repuesto', descripcion: 'Filtro', cantidad: 1, precio_unitario: 800000, total: 800000 }],
            taller_vehiculos: { placa: 'XYZ123', marca: 'Kia', linea: 'Rio', taller_clientes: { nombre_completo: 'Prueba' } }, taller_ingresos_tecnicos: [] } });
        }
        if (pathname === '/api/gastos') {
          if (method === 'POST') { guardado = route.request().postDataJSON(); return route.fulfill({ json: { ...guardado, id: 'gasto' } }); }
          return route.fulfill({ json: { gastos: [] } });
        }
        return route.fulfill({ json: [] });
      });

      if (rol === 'admin') {
        await page.goto('/demo/caja');
        const saltar = page.getByRole('button', { name: en ? 'Skip' : 'Saltar', exact: true });
        await expect(saltar).toBeVisible();
        await saltar.click();
        await expect.poll(() => visto).toBe(true);
        await expect(page.getByRole('heading', { name: en ? 'Transactions' : 'Movimientos' })).toBeVisible();
        await page.reload();
        await expect(page.getByRole('heading', { name: en ? 'Transactions' : 'Movimientos' })).toBeVisible();
        await expect(saltar).toHaveCount(0);
        await page.getByRole('button', { name: en ? 'Show guided tour' : 'Ver recorrido guiado' }).click();
        await expect(saltar).toBeVisible();
        await saltar.click();
        await expect(saltar).not.toBeVisible();
        expect(await page.locator('body').evaluate(el => el.scrollWidth)).toBeLessThanOrEqual(page.viewportSize()!.width);
      } else if (rol === 'tecnico') {
        await page.goto('/demo/caja');
        await expect(page.getByRole('alert')).toBeVisible();
        await page.goto('/demo/checkout/orden');
        await page.getByRole('button', { name: en ? 'Skip' : 'Saltar', exact: true }).click();
        await expect.poll(() => page.evaluate(() => window.innerWidth)).toBe(page.viewportSize()!.width);
        await page.getByRole('button', { name: en ? /^deliver vehicle$/i : /^entregar vehículo$/i }).click();
        const pago = page.getByRole('dialog', { name: en ? 'Record payment' : 'Registrar pago' });
        await expect(pago.getByRole('button', { name: opciones[0].nombre })).toHaveAttribute('aria-pressed','true');
        await pago.getByRole('spinbutton', { name: en ? 'Amount' : 'Monto' }).fill('300000');
        await pago.getByRole('button', { name: en ? 'Split payment' : 'Dividir pago' }).click();
        await pago.getByRole('button', { name: en ? 'Save payment and hand over vehicle' : 'Guardar pago y entregar' }).click({ timeout: 8000 });
        await expect.poll(() => guardado?.pagos).toEqual([{ cuenta_id: 'cash', monto: 300000 }, { cuenta_id: 'bank', monto: 500000 }]);
      } else {
        await page.goto('/demo/caja');
        await expect(page).toHaveURL(/\/demo\/compras$/);
        await page.getByRole('combobox', { name: en ? 'Which account paid for this?' : '¿De dónde salió la plata?' }).selectOption('bank');
        await page.getByLabel(en ? /description/i : /descripción/i).fill('Filtro');
        await page.getByLabel(en ? /amount/i : /monto/i).fill('50');
        await page.getByRole('button', { name: en ? 'Record expense' : 'Registrar gasto', exact: true }).click();
        await expect.poll(() => guardado?.cuenta_id).toBe('bank');
      }
    });
  }
}
