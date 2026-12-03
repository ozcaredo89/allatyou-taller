import { expect, test } from '@playwright/test';
import { simularCampanas } from './fixtures/campanas';

for (const english of [false, true]) {
  test(`segment campaign goes from Audi to two WhatsApp handoffs (${english ? 'en' : 'es'})`, async ({ page, context }, testInfo) => {
    const mock = await simularCampanas(context, english);
    const capturar = async (nombre: string) => {
      if (!english || testInfo.project.name !== 'desktop') return;
      const path = testInfo.outputPath(nombre + '.png');
      await page.screenshot({ path, animations: 'disabled' });
      await testInfo.attach(nombre, { path, contentType: 'image/png' });
    };
    await page.goto('/demo-garage/crm');
    await page.getByRole('button', { name: english ? 'Campaigns' : 'Campañas', exact: true }).click();
    await page.getByRole('button', { name: /18 .*Audi/ }).click();
    await expect(page.getByRole('status').filter({ hasText: /18 (customers|clientes)/ })).toBeVisible();
    await capturar('step-1-segment');
    await page.getByRole('button', { name: english ? 'Continue to message' : 'Continuar al mensaje' }).click();
    await page.getByLabel(english ? 'Goal' : 'Objetivo').selectOption('oferta');
    await page.getByRole('button', { name: english ? 'Draft with AI' : 'Redactar con IA' }).click();
    await page.getByLabel(english ? 'Fill in {offer}' : 'Completar {oferta}').fill(english ? 'AED 50 off' : '$50.000 COP de descuento');
    // Las variables se muestran en el idioma de la interfaz.
    await expect(page.getByLabel(english ? 'WhatsApp message' : 'Mensaje de WhatsApp'))
      .toHaveValue(english ? /\{name\}.*\{vehicle\}.*\{shop\}.*\{offer\}/ : /\{nombre\}.*\{vehiculo\}.*\{taller\}.*\{oferta\}/);
    await expect(page.getByLabel(english ? 'Social media post' : 'Publicación para redes')).toHaveValue(/#Audi/);
    await expect(page.getByRole('button', { name: english ? 'Regenerate with AI (2 left)' : 'Regenerar con IA (quedan 2)' })).toBeEnabled();
    await capturar('step-2-message');
    await page.getByRole('button', { name: english ? 'Review sending' : 'Revisar envío' }).click();
    const modal = page.getByRole('dialog', { name: english ? 'Send to 18 customers' : 'Enviar a 18 clientes' });
    await expect(modal).toBeVisible();
    await modal.getByRole('button', { name: english ? 'Approve campaign' : 'Aprobar campaña' }).click();
    const envio = page.getByRole('region', { name: english ? 'Approve and send' : 'Aprobar y enviar' });
    for (const nombre of ['Omar', 'Priya']) {
      const fila = envio.getByRole('listitem').filter({ has: page.getByText(nombre, { exact: true }) });
      const popup = page.waitForEvent('popup');
      await fila.getByRole('button', { name: english ? 'Open WhatsApp' : 'Abrir WhatsApp' }).click();
      const tab = await popup;
      await tab.waitForURL(/whatsapp\.com\/send/);
      await tab.close();
      await expect(fila.getByText(english ? 'Sent' : 'Enviado', { exact: true })).toBeVisible();
    }
    await expect(envio.getByRole('status')).toHaveText(english ? '2 / 18 sent' : '2 / 18 enviados');
    await expect(envio.getByRole('button', { name: english ? 'Copy text for social media' : 'Copiar texto para redes' })).toBeVisible();
    await capturar('step-3-approve-send');
    expect(mock.ia()).toBe(1);
    expect(mock.campana()?.mensaje).not.toContain('{oferta}');
    expect(mock.campana()?.copy_redes).toContain(english ? 'Demo Garage has AED 50 off' : 'Taller Demo tiene $50.000 COP de descuento');
  });
}
