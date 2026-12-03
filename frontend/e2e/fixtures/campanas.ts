import type { BrowserContext } from '@playwright/test';

export async function simularCampanas(context: BrowserContext, english: boolean, slug = 'demo-garage') {
  const regional = english ? { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' }
    : { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' };
  const shop = english ? 'Demo Garage' : 'Taller Demo';
  const email = 'advisor@example.test';
  const nombres = ['Omar', 'Priya', 'James', 'Layla', 'Daniel', 'Aisha', 'Khalid', 'Maria', 'Ahmed', 'Sofia',
    'Rashid', 'Elena', 'Yusuf', 'Hannah', 'Tariq', 'Nadia', 'Victor', 'Mariam'];
  const recipients = Array.from({ length: 18 }, (_, index) => ({
    cliente_id: 'customer-' + index, nombre: nombres[index],
    vehiculo: 'Audi ' + (index % 2 ? 'A4' : 'Q5'), telefono: english ? '+971 50 000 1200' : '+57 300 000 1200',
    estado: 'pendiente',
  }));
  const segmento = { marcas: ['Audi'], atendidos_desde: '2026-11-04', atendidos_hasta: '2026-12-03' };
  const preview = { total: 18, excluidos_no_contactar: 2, sin_telefono: 1, muestra: recipients.slice(0, 2),
    resumen: { marcas: [{ nombre: 'Audi', total: 18 }], modelos: [{ nombre: 'Audi Q5', total: 9 }], servicio: 'aceite' } };
  let campana: { id: string; nombre: string; mensaje: string; segmento: object; estado: string; copy_redes: string | null } | undefined;
  let ia = 0;
  await context.addInitScript(({ regional, shop, email, slug, english }) => {
    localStorage.setItem('taller_language_choice', english ? 'en' : 'es');
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
      empresaId: 'demo-shop', empresaNombre: shop, empresaSlug: slug, email, regional,
    }));
  }, { regional, shop, email, slug, english });
  await context.route(/https:\/\/(?:api|web)\.whatsapp\.com\/send/, route => route.fulfill({
    contentType: 'text/html', body: '<title>WhatsApp demo</title><p>Demo WhatsApp link</p>',
  }));
  await context.route('**/api/**', async route => {
    const req = route.request();
    const path = new URL(req.url()).pathname;
    if (path.startsWith('/api/auth/regional')) return route.fulfill({ json: regional });
    if (path.endsWith('/campanas/sugerencias')) return route.fulfill({ json: [{ marca: 'Audi', total: 18, servicio: 'aceite', segmento }] });
    if (path.endsWith('/segmento/vista-previa')) return route.fulfill({ json: preview });
    if (path.endsWith('/campanas/borrador')) {
      ia++;
      const { id } = req.postDataJSON();
      return route.fulfill({ json: {
        id, fuente: 'ia', restantes: 3 - ia,
        copy_redes: english ? 'Audi owners: your oil change is due 🔧 {taller} has {oferta} this month. Book now! #Audi #CarCare'
          : 'Dueños de Audi: llegó la hora del cambio de aceite 🔧 {taller} tiene {oferta} este mes. ¡Agenda ya! #Audi',
        mensaje: english ? 'Hi {nombre}, book an oil change for your {vehiculo} at {taller} and enjoy {oferta}.'
          : 'Hola {nombre}, agenda un cambio de aceite para tu {vehiculo} en {taller} y disfruta {oferta}.',
      } });
    }
    if (path.endsWith('/campanas') && req.method() === 'POST') {
      const data = req.postDataJSON();
      campana = { ...data, estado: 'borrador' };
      return route.fulfill({ status: 201, json: campana });
    }
    if (path.endsWith('/campanas')) return route.fulfill({ json: campana ? [{
      ...campana, created_at: new Date().toISOString(), aprobada_email: email, total: 18,
      enviados: recipients.filter(person => person.estado === 'enviado').length,
    }] : [] });
    if (path.endsWith('/aprobar') && campana) {
      campana.estado = 'aprobada';
      return route.fulfill({ json: campana });
    }
    if (path.endsWith('/enviado')) {
      const customer = recipients.find(person => path.endsWith('/' + person.cliente_id + '/enviado'));
      if (!customer) return route.fulfill({ status: 404, json: {} });
      customer.estado = 'enviado';
      return route.fulfill({ json: { estado: 'enviado', abrir_whatsapp: true } });
    }
    if (campana && path.endsWith('/campanas/' + campana.id)) return route.fulfill({ json: { ...campana, destinatarios: recipients } });
    if (path.endsWith('/resenas')) return route.fulfill({ json: [] });
    if (path.endsWith('/resenas/stats')) return route.fulfill({ json: { pendientes: 0, solicitadas: 0, recibidas: 0, descartadas: 0 } });
    return route.fulfill({ json: {} });
  });
  return { ia: () => ia, campana: () => campana };
}
