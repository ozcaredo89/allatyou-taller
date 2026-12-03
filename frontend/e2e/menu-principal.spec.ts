import { expect, test, type Page } from '@playwright/test';

async function signIn(page: Page, language: 'es' | 'en', role = 'admin') {
  await page.addInitScript(({ language, role }) => {
    localStorage.setItem('taller_language_choice', language);
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'header.' + btoa(JSON.stringify({ rol: role })) + '.signature',
      empresaId: 'taller-demo', empresaSlug: 'taller-demo', empresaNombre: 'Taller Demo',
    }));
  }, { language, role });
  await page.route('**/api/**', route => {
    const path = new URL(route.request().url()).pathname;
    if (path.endsWith('/auth/regional')) return route.fulfill({ json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
    if (path.endsWith('/bandeja/resumen')) return route.fulfill({ json: { pendientes: 3 } });
    if (path.endsWith('/gastos')) return route.fulfill({ json: { gastos: [] } });
    return route.fulfill({ json: [] });
  });
}

for (const language of ['es', 'en'] as const) {
  test(`menú sin desborde y capturas en ${language}`, async ({ page }, testInfo) => {
    test.skip(testInfo.project.name !== 'desktop');
    await signIn(page, language);
    await page.goto('/taller-demo/bandeja');
    const nav = page.getByRole('navigation');
    const labels = language === 'es' ? ['Panel', 'Bandeja', 'Historial', 'Reportes', 'Finanzas', 'Taller', 'Nuevo ingreso']
      : ['Dashboard', 'Inbox', 'History', 'Reports', 'Finance', 'Workshop', 'New check-in'];
    const finance = nav.getByRole('button', { name: labels[4], exact: true });
    for (const width of [1280, 1024]) {
      await page.setViewportSize({ width, height: 900 });
      for (const [index, label] of labels.entries()) {
        const control = index === 4 || index === 5 ? nav.getByRole('button', { name: label, exact: true })
          : nav.getByRole('link', { name: index === 1 ? new RegExp('^' + label) : label, exact: index !== 1 });
        await expect(control).toBeVisible();
        if (index >= 1 && index <= 3) {
          const text = control.getByText(label, { exact: true });
          if (width === 1280) await expect(text).toBeVisible();
          else await expect(text).toBeHidden();
          await expect(control).toHaveAttribute('title', label);
        }
      }
      expect(await nav.evaluate(node => node.scrollWidth <= node.clientWidth)).toBe(true);
      await finance.focus();
      await page.keyboard.press('ArrowDown');
      await expect(nav.getByRole('menuitem').first()).toBeFocused();
      await page.screenshot({ path: testInfo.outputPath(`menu-${width}-${language}.png`), animations: 'disabled' });
      await page.keyboard.press('Escape');
      await expect(finance).toBeFocused();
      await expect(finance).toHaveAttribute('aria-expanded', 'false');
    }
  });
}

test('los grupos muestran destinos, resaltan la ruta y responden al mouse', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await signIn(page, 'es');
  await page.goto('/taller-demo/bandeja');
  const nav = page.getByRole('navigation');
  const finance = nav.getByRole('button', { name: 'Finanzas' });
  const workshop = nav.getByRole('button', { name: 'Taller', exact: true });
  await workshop.hover();
  await expect(workshop).toHaveAttribute('aria-expanded', 'true');
  await expect(nav.getByRole('menuitem')).toHaveText(['Inventario', 'Equipo', 'CRM']);
  // El menú abierto cubre el título: el clic de "afuera" va a un punto del contenido que no tapa.
  const heading = await page.getByRole('heading', { level: 1 }).boundingBox();
  await page.mouse.click(heading!.x + 4, heading!.y + heading!.height / 2);
  await expect(workshop).toHaveAttribute('aria-expanded', 'false');

  for (const [label, path] of [['Caja', 'caja'], ['Gastos', 'gastos'], ['Registrar gasto', 'compras'], ['Liquidaciones', 'liquidaciones']]) {
    await page.goto('/taller-demo/bandeja');
    await finance.focus();
    await page.keyboard.press('Space');
    await expect(nav.getByRole('menuitem')).toHaveText(['Caja', 'Gastos', 'Registrar gasto', 'Liquidaciones']);
    await nav.getByRole('menuitem', { name: label, exact: true }).click();
    await expect(page).toHaveURL('/taller-demo/' + path);
    if (path === 'gastos') await expect(finance).toHaveClass(/bg-indigo-600/);
  }
});

test('Técnico conserva Taller y sus módulos permitidos', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'desktop');
  await signIn(page, 'es', 'tecnico');
  await page.goto('/taller-demo/bandeja');
  await expect(page.getByRole('button', { name: 'Finanzas' })).toHaveCount(0);
  await page.getByRole('button', { name: 'Taller', exact: true }).click();
  await expect(page.getByRole('menuitem')).toHaveText(['Inventario', 'CRM']);
});

test('drawer móvil agrupa módulos y destaca el nuevo ingreso', async ({ page }, testInfo) => {
  test.skip(testInfo.project.name !== 'mobile');
  await signIn(page, 'es');
  await page.goto('/taller-demo/bandeja');
  await page.getByRole('button', { name: 'Abrir menú' }).click();
  const drawer = page.getByRole('dialog', { name: 'Menú de navegación' });
  await expect(drawer.getByRole('heading')).toHaveText(['Operación', 'Finanzas', 'Taller']);
  await expect(drawer.getByRole('link').first()).toHaveText('Nuevo ingreso');
  await page.screenshot({ path: testInfo.outputPath('menu-movil.png'), animations: 'disabled' });
});
