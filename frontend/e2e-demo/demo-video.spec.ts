/**
 * Clips del video comercial con un taller ficticio ("Demo Garage", en-AE, AED).
 * Toda la data es inventada y la API está simulada: muestra el flujo real de la interfaz.
 */
import { simularCampanas } from '../e2e/fixtures/campanas';
import { test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

const slug = 'demo-garage';
const shop = 'Demo Garage';
const regional = { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' };
const advisor = 'sara@demogarage.ae';
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

// ─── Ritmo humano y cursor visible ────────────────────────────────────────────
const cursorScript = () => {
  const install = () => {
    if (document.getElementById('demo-cursor')) return;
    const dot = document.createElement('div');
    dot.id = 'demo-cursor';
    Object.assign(dot.style, {
      position: 'fixed', width: '22px', height: '22px', borderRadius: '50%', zIndex: '2147483647',
      background: 'rgba(79,70,229,.35)', border: '2px solid rgba(79,70,229,.9)', pointerEvents: 'none',
      transform: 'translate(-50%,-50%)', transition: 'width .12s, height .12s', left: '-50px', top: '-50px',
    });
    document.body.append(dot);
    addEventListener('mousemove', e => { dot.style.left = e.clientX + 'px'; dot.style.top = e.clientY + 'px'; }, true);
    addEventListener('mousedown', () => { dot.style.width = dot.style.height = '14px'; }, true);
    addEventListener('mouseup', () => { dot.style.width = dot.style.height = '22px'; }, true);
  };
  if (document.body) install(); else addEventListener('DOMContentLoaded', install);
};

const pause = (page: Page, ms: number) => page.waitForTimeout(ms);

async function point(page: Page, target: Locator) {
  await target.waitFor({ state: 'visible' });
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  await pause(page, 350);
}

async function click(page: Page, target: Locator) {
  await point(page, target);
  await target.click();
  await pause(page, 700);
}

async function type(page: Page, target: Locator, text: string) {
  await click(page, target);
  await target.pressSequentially(text, { delay: 45 });
  await pause(page, 500);
}

async function staffContext(browser: Browser, rol: 'admin' | 'compras', mobile = false): Promise<BrowserContext> {
  const context = await browser.newContext(mobile ? {
    viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, isMobile: true, hasTouch: false,
    recordVideo: { dir: 'test-results-demo/videos', size: { width: 430, height: 932 } },
    locale: 'en-AE', timezoneId: 'Asia/Dubai',
  } : {
    viewport: { width: 1280, height: 720 },
    recordVideo: { dir: 'test-results-demo/videos', size: { width: 1280, height: 720 } },
    locale: 'en-AE', timezoneId: 'Asia/Dubai',
  });
  await context.addInitScript(cursorScript);
  await context.addInitScript(({ slug, shop, regional, advisor, rol }) => {
    localStorage.setItem('taller_language_choice', 'en');
    localStorage.setItem('taller_auth', JSON.stringify({
      token: 'header.' + btoa(JSON.stringify({ rol })) + '.signature',
      empresaId: 'demo-shop', empresaNombre: shop, empresaSlug: slug, regional, email: advisor,
    }));
  }, { slug, shop, regional, advisor, rol });
  return context;
}

// ─── Datos del taller demo ─────────────────────────────────────────────────────
const customers = [
  { id: 'c1', nombre_completo: 'Omar Haddad', telefono: '+971 50 000 1201' },
  { id: 'c2', nombre_completo: 'Priya Nair', telefono: '+971 50 000 1202' },
  { id: 'c3', nombre_completo: 'James Carter', telefono: '+971 50 000 1203' },
  { id: 'c4', nombre_completo: 'Layla Saeed', telefono: '+971 50 000 1204' },
  { id: 'c5', nombre_completo: 'Daniel Costa', telefono: '+971 50 000 1205' },
  { id: 'c6', nombre_completo: 'Aisha Rahman', telefono: '+971 50 000 1206' },
];

function car(id: string, placa: string, marca: string, linea: string, anio: number, c: number) {
  return { id, placa, marca, linea, modelo_anio: anio, taller_clientes: customers[c] };
}

function order(id: string, vehiculo: ReturnType<typeof car>, estado: string, motivo: string, dias: number,
  enEstadoMin: number, demora: 'a_tiempo' | 'en_riesgo' | 'vencido') {
  return {
    id, vehiculo_id: vehiculo.id, fecha_ingreso: daysAgo(dias), estado, estado_desde: minutesAgo(enEstadoMin),
    motivo_visita: motivo, taller_vehiculos: vehiculo, items_factura: [],
    fecha_entrega_estimada: new Date(Date.now() + (demora === 'vencido' ? -1 : 1) * 86_400_000).toISOString(),
    estado_demora: demora, kilometraje: 40_000 + dias * 1_000,
  };
}

const checkedInOrder = order('o-new', car('v-new', 'DXB A 48213', 'Toyota', 'Camry', 2021, 0),
  'recepcion', 'Oil change and brake inspection', 0, 1, 'a_tiempo');

function dashboardOrders(includeNew: boolean) {
  return [
    ...(includeNew ? [checkedInOrder] : []),
    order('o1', car('v1', 'DXB B 20931', 'Nissan', 'Patrol', 2020, 1), 'diagnostico', 'Engine check light', 1, 40, 'a_tiempo'),
    order('o2', car('v2', 'SHJ 3 77120', 'Kia', 'Sportage', 2019, 2), 'cotizacion', 'AC not cooling', 2, 180, 'en_riesgo'),
    order('o3', car('v3', 'DXB K 11845', 'Ford', 'Explorer', 2018, 3), 'esperando_aprobacion', 'Front suspension noise', 3, 300, 'a_tiempo'),
    order('o4', car('v4', 'AUH 12 5521', 'Hyundai', 'Tucson', 2022, 4), 'en_reparacion', 'Brake pads and discs', 2, 90, 'a_tiempo'),
    order('o5', car('v5', 'DXB F 90213', 'Mitsubishi', 'Pajero', 2017, 5), 'en_reparacion', 'Gearbox leak', 6, 2_000, 'vencido'),
  ];
}

const sla = { recepcion: 30, diagnostico: 120, cotizacion: 90, esperando_aprobacion: 240, en_reparacion: 600 };

// ─── Rutas simuladas comunes ─────────────────────────────────────────────────
async function routeCommon(context: BrowserContext, extra: (path: string, url: URL, route: import('@playwright/test').Route) => Promise<boolean | void>) {
  await context.route('**/api/**', async route => {
    const url = new URL(route.request().url());
    const path = url.pathname;
    if (await extra(path, url, route)) return;
    if (path.startsWith('/api/auth/regional')) return route.fulfill({ json: regional });
    if (path === '/api/inventario/ventas/hoy') return route.fulfill({ json: { ventas: 0, ingreso: 0, utilidad: 0 } });
    if (path === '/api/cuentas/opciones') return route.fulfill({ json: { cuentas: [
      { id: 'cash-sara', nombre: 'Cash · Purchasing', tipo: 'efectivo', es_predeterminada: true },
    ] } });
    if (path === '/api/gastos/categorias') return route.fulfill({ json: [
      { id: 'parts', nombre: 'Spare parts', color: '#4f46e5', icono: '🔧' },
      { id: 'supplies', nombre: 'Supplies', color: '#0ea5e9', icono: '🧴' },
      { id: 'transport', nombre: 'Transport', color: '#f59e0b', icono: '🚚' },
    ] });
    return route.fulfill({ json: path.endsWith('s') ? [] : {} });
  });
}

/** Factura de prueba renderizada como imagen. */
async function receiptImage(browser: Browser): Promise<Buffer> {
  const page = await browser.newPage({ viewport: { width: 420, height: 620 } });
  await page.setContent(`<body style="margin:0;background:#e2e8f0;display:grid;place-items:center;height:620px;font-family:'Courier New',monospace">
    <div style="width:360px;background:#fff;padding:26px;box-shadow:0 8px 24px #0002;transform:rotate(-1.5deg)">
      <div style="text-align:center;font-weight:700;font-size:20px">AL NOOR AUTO PARTS</div>
      <div style="text-align:center;font-size:12px">Ras Al Khor Ind. 2 · Dubai · TRN 100000000000003</div>
      <hr><div style="font-size:13px">TAX INVOICE  #INV-20431<br>Date: 2026-12-02  10:41</div><hr>
      <table style="width:100%;font-size:13px"><tr><td>Oil filter x2</td><td align=right>38.00</td></tr>
      <tr><td>Brake pads (front)</td><td align=right>145.00</td></tr><tr><td>Wiper blades</td><td align=right>32.00</td></tr>
      <tr><td>VAT 5%</td><td align=right>10.75</td></tr></table><hr>
      <div style="display:flex;justify-content:space-between;font-weight:700;font-size:18px"><span>TOTAL AED</span><span>225.75</span></div>
      <div style="text-align:center;font-size:12px;margin-top:14px">Paid CASH · Thank you!</div></div></body>`);
  const buffer = await page.screenshot();
  await page.close();
  return buffer;
}

// ─── T07 + T08: la consulta llega sola, el asesor la toma y responde en vivo ────
test('T07-T08 inbox, take over and live reply', async ({ browser }) => {
  const sessionId = '6f1b2c4e-1111-4a5b-9c3d-000000000001';
  const token = 'd'.repeat(43);
  const question = 'Hi! My Land Cruiser is leaking oil under the engine. Can you check it today?';
  const botAnswer = 'Thanks! An oil leak needs an inspection to find the source. Would you like to book a visit or talk to an advisor?';
  const joined = 'An advisor joined the conversation.';
  const reply = "Hi, I'm Sara from Demo Garage. Bring it in at 4 PM and we'll inspect it right away.";
  let estado = 'bot';
  let customerAsked = false;
  const messages: { id: string; autor: string; contenido: string; created_at: string }[] = [];

  const staff = await routeContext(await staffContext(browser, 'admin'));
  const customerContext = await browser.newContext({
    viewport: { width: 430, height: 932 }, deviceScaleFactor: 1, isMobile: true,
    recordVideo: { dir: 'test-results-demo/videos', size: { width: 430, height: 932 } }, locale: 'en-AE', timezoneId: 'Asia/Dubai',
  });
  await customerContext.addInitScript(() => localStorage.setItem('taller_language_choice', 'en'));
  await routeContext(customerContext);

  async function routeContext(context: BrowserContext) {
    await routeCommon(context, async (path, url, route) => {
      const sessions = () => [
        ...(customerAsked ? [{ id: sessionId, estado, resumen: question, placa: null, contacto_nombre: 'Khalid M.',
          ultimo_mensaje: messages.at(-1)?.contenido ?? question, vencida: false, tomado_por: estado === 'humano' ? 'sara' : null,
          asesor_email: estado === 'humano' ? advisor : null, escalado_en: estado === 'humano' ? minutesAgo(0.3) : null,
          primera_respuesta_humana_en: messages.some(m => m.contenido === reply) ? minutesAgo(0) : null, ingreso_id: null }] : []),
        { id: 's2', estado: 'escalado', resumen: 'Need a quote for 4 new tyres, 265/65 R17', placa: 'DXB C 55120', contacto_nombre: 'Maria Lopez',
          ultimo_mensaje: 'Can someone confirm the price?', vencida: false, tomado_por: null, asesor_email: null,
          escalado_en: minutesAgo(1.6), primera_respuesta_humana_en: null, ingreso_id: null },
        { id: 's3', estado: 'humano', resumen: 'AC blowing warm air — Kia Sportage', placa: 'SHJ 3 77120', contacto_nombre: 'Priya Nair',
          ultimo_mensaje: 'Perfect, see you tomorrow.', vencida: false, tomado_por: 'sara', asesor_email: advisor,
          escalado_en: minutesAgo(52), primera_respuesta_humana_en: minutesAgo(50.9), ingreso_id: null },
        { id: 's4', estado: 'humano', resumen: 'Brake pads and discs — Hyundai Tucson', placa: 'AUH 12 5521', contacto_nombre: 'Daniel Costa',
          ultimo_mensaje: 'Your vehicle has been checked in.', vencida: false, tomado_por: 'sara', asesor_email: advisor,
          escalado_en: minutesAgo(130), primera_respuesta_humana_en: minutesAgo(129), ingreso_id: 'o4' },
        { id: 's5', estado: 'bot', resumen: 'What time do you open on Saturday?', placa: null, contacto_nombre: null,
          ultimo_mensaje: 'We open Saturday 8:00–14:00.', vencida: false, tomado_por: null, asesor_email: null,
          escalado_en: null, primera_respuesta_humana_en: null, ingreso_id: null },
      ];
      if (path === '/api/ai/admin/bandeja/resumen') return void route.fulfill({ json: {
        pendientes: 1, tomadas_por_asesor_hoy: 3, escaladas_por_cliente_hoy: 5, perdidas_30d: 0,
        tiempo_promedio_respuesta_seg: 68, peor_tiempo_respuesta_seg: 140, respondidas_hoy: 8, sin_escalar_hoy: 4,
      } }) ?? true;
      if (path === '/api/ai/admin/bandeja') return void route.fulfill({ json: sessions() }) ?? true;
      if (path === `/api/ai/admin/bandeja/${sessionId}/tomar`) {
        estado = 'humano';
        messages.push({ id: 'j', autor: 'asesor', contenido: joined, created_at: new Date().toISOString() });
        return void route.fulfill({ json: { estado, tomado_por: 'sara', asesor_email: advisor } }) ?? true;
      }
      if (path === `/api/ai/admin/bandeja/${sessionId}/responder`) {
        const message = { id: 'r', autor: 'asesor', contenido: reply, created_at: new Date().toISOString() };
        messages.push(message);
        return void route.fulfill({ status: 201, json: message }) ?? true;
      }
      if (path === `/api/ai/admin/bandeja/${sessionId}`) return void route.fulfill({ json: {
        estado, vencida: false, tomado_por: estado === 'humano' ? 'sara' : null, asesor_email: estado === 'humano' ? advisor : null,
        mensajes: messages, contacto: { nombre: 'Khalid M.' }, vehiculo: {}, cliente_id: null, vehiculo_id: null, ingreso_id: null, placa_vinculada: null,
      } }) ?? true;
      if (path.startsWith('/api/ai/admin/bandeja/s')) {
        const s = sessions().find(item => path.endsWith(item.id));
        return void route.fulfill({ json: { ...s, mensajes: [
          { id: 'a', autor: 'cliente', contenido: s?.resumen ?? '', created_at: minutesAgo(3) },
          { id: 'b', autor: 'bot', contenido: 'An advisor will confirm this for you shortly.', created_at: minutesAgo(2.9) },
        ], contacto: {}, vehiculo: {}, cliente_id: null, vehiculo_id: null, placa_vinculada: s?.placa ?? null } }) ?? true;
      }
      if (path === '/api/ai/public/chat') {
        customerAsked = true;
        messages.push({ id: 'q', autor: 'cliente', contenido: question, created_at: new Date().toISOString() },
          { id: 'a', autor: 'bot', contenido: botAnswer, created_at: new Date().toISOString() });
        await new Promise(r => setTimeout(r, 1400));
        return void route.fulfill({ json: { text: botAnswer, sesion_token: token, estado: 'bot', proveedor: 'gemini' } }) ?? true;
      }
      if (path.startsWith('/api/ai/public/sesion/') && path.endsWith('/mensajes')) {
        return void route.fulfill({ json: { estado, mensajes: messages } }) ?? true;
      }
    });
    return context;
  }

  const advisorPage = await staff.newPage();
  const customer = await customerContext.newPage();
  await customer.goto('/chat/' + slug);
  await advisorPage.goto(`/${slug}/bandeja`);
  await pause(advisorPage, 2500);
  await point(advisorPage, advisorPage.getByText('Average response today'));
  await point(advisorPage, advisorPage.getByRole('button', { name: /4 new tyres/ }));
  await pause(advisorPage, 1500);

  // El cliente escribe desde el celular.
  await click(customer, customer.getByRole('button', { name: 'Open virtual assistant' }));
  await type(customer, customer.getByRole('textbox', { name: 'Type your message' }), question);
  await click(customer, customer.getByRole('button', { name: 'Send message' }));
  await customer.getByText(botAnswer).waitFor();
  await pause(customer, 1500);

  // Aparece sola en la bandeja; el asesor la toma y responde.
  await advisorPage.reload();
  await pause(advisorPage, 1500);
  await click(advisorPage, advisorPage.getByRole('button', { name: /Land Cruiser/ }));
  await pause(advisorPage, 1200);
  await click(advisorPage, advisorPage.getByRole('button', { name: 'Take over chat' }));
  await type(advisorPage, advisorPage.getByLabel('Reply', { exact: true }), reply);
  await click(advisorPage, advisorPage.getByRole('button', { name: 'Send reply' }));
  await customer.getByText(reply).waitFor({ timeout: 30_000 });
  await pause(customer, 2500);
  await pause(advisorPage, 500);
  await staff.close();
  await customerContext.close();
});

// ─── T09 + T10: del chat a la orden en un clic, y el tablero ───────────────────
test('T09-T10 check in from chat and dashboard', async ({ browser }) => {
  const sessionId = '6f1b2c4e-2222-4a5b-9c3d-000000000002';
  const summary = 'Oil change and brake inspection — Toyota Camry 2021';
  let checkedIn = false;
  const context = await staffContext(browser, 'admin');
  await routeCommon(context, async (path, _url, route) => {
    if (path === '/api/ai/admin/bandeja/resumen') return void route.fulfill({ json: {
      pendientes: 0, tomadas_por_asesor_hoy: 3, escaladas_por_cliente_hoy: 5, perdidas_30d: 0,
      tiempo_promedio_respuesta_seg: 68, peor_tiempo_respuesta_seg: 140 } }) ?? true;
    if (path === '/api/ai/admin/bandeja') return void route.fulfill({ json: [{
      id: sessionId, estado: 'humano', resumen: summary, placa: 'DXB A 48213', contacto_nombre: 'Omar Haddad',
      ultimo_mensaje: 'Great, I can come at 5 PM.', vencida: false, tomado_por: 'sara', asesor_email: advisor,
      escalado_en: minutesAgo(9), primera_respuesta_humana_en: minutesAgo(8), ingreso_id: checkedIn ? 'o-new' : null }] }) ?? true;
    if (path === `/api/ai/admin/bandeja/${sessionId}/ingreso`) {
      checkedIn = true;
      await new Promise(r => setTimeout(r, 600));
      return void route.fulfill({ status: 201, json: { ingreso_id: 'o-new', estado: 'recepcion' } }) ?? true;
    }
    if (path === `/api/ai/admin/bandeja/${sessionId}`) return void route.fulfill({ json: {
      estado: 'humano', vencida: false, tomado_por: 'sara', asesor_email: advisor, contacto: { nombre: 'Omar Haddad' },
      vehiculo: { marca: 'Toyota', linea: 'Camry', modelo: '2021' }, cliente_id: 'c1', vehiculo_id: 'v-new',
      placa_vinculada: 'DXB A 48213', ingreso_id: checkedIn ? 'o-new' : null,
      mensajes: [
        { id: '1', autor: 'cliente', contenido: 'How much is an oil change for a 2021 Camry?', created_at: minutesAgo(12) },
        { id: '2', autor: 'bot', contenido: 'Oil change estimate: AED 180 – AED 240. The final price is confirmed after inspection.', created_at: minutesAgo(11.9) },
        { id: '3', autor: 'cliente', contenido: 'My brakes also squeak. Can someone help?', created_at: minutesAgo(9) },
        { id: '4', autor: 'asesor', contenido: "Hi Omar, Sara here. We can do both today — when can you come?", created_at: minutesAgo(8) },
        { id: '5', autor: 'cliente', contenido: 'Great, I can come at 5 PM.', created_at: minutesAgo(6) },
        ...(checkedIn ? [{ id: '6', autor: 'asesor', contenido: "Your vehicle DXB A 48213 has been checked in. We'll keep you posted on its progress.", created_at: new Date().toISOString() }] : []),
      ] } }) ?? true;
    if (path === '/api/ingresos/activos') return void route.fulfill({ json: {
      ingresos: dashboardOrders(checkedIn), promediosSLA: sla, intervaloSeguimientoHoras: 6 } }) ?? true;
  });
  const page = await context.newPage();
  await page.goto(`/${slug}/bandeja`);
  await pause(page, 1500);
  await click(page, page.getByRole('button', { name: /Toyota Camry/ }));
  await pause(page, 2000);
  await click(page, page.getByRole('button', { name: 'Check in vehicle', exact: true }));
  const modal = page.getByRole('dialog');
  const mileage = modal.getByRole('spinbutton');
  await type(page, mileage, '48250');
  await point(page, modal.getByRole('combobox'));
  await modal.getByRole('combobox').selectOption('3/4');
  await pause(page, 700);
  await click(page, modal.getByRole('button', { name: 'Check in vehicle' }));
  await page.getByRole('link', { name: 'View order' }).waitFor();
  await pause(page, 2200);
  await page.goto(`/${slug}`);
  await pause(page, 2500);
  await point(page, page.getByText('DXB A 48213').first());
  await pause(page, 1500);
  await page.mouse.wheel(0, 500);
  await pause(page, 2500);
  await page.mouse.wheel(0, -500);
  await pause(page, 1200);
  await context.close();
});

// ─── T12: el comprador registra un gasto desde el celular ──────────────────────
test('T12 purchasing app snaps a receipt', async ({ browser }) => {
  const image = await receiptImage(browser);
  const context = await staffContext(browser, 'compras', true);
  const saved: unknown[] = [];
  await routeCommon(context, async (path, _url, route) => {
    const method = route.request().method();
    if (path === '/api/upload') {
      await new Promise(r => setTimeout(r, 500));
      return void route.fulfill({ json: { url: 'https://demo.invalid/receipt.png' } }) ?? true;
    }
    if (path === '/api/ai/ocr/factura') {
      await new Promise(r => setTimeout(r, 1800));
      return void route.fulfill({ json: { campos: { proveedor: 'Al Noor Auto Parts', fecha: '2026-12-02', total: 225.75, categoria: 'Spare parts' } } }) ?? true;
    }
    if (path === '/api/gastos/ordenes-compra') return void route.fulfill({ json: [
      { id: 'o4', fecha_ingreso: daysAgo(2), estado: 'en_reparacion' }] }) ?? true;
    if (path === '/api/gastos' && method === 'POST') {
      const data = route.request().postDataJSON();
      const expense = { ...data, id: 'e-new', categoria: 'Spare parts' };
      saved.push(expense);
      return void route.fulfill({ json: expense }) ?? true;
    }
    if (path === '/api/gastos') return void route.fulfill({ json: { gastos: [
      { id: 'e1', fecha: '2026-12-01', descripcion: 'Engine oil 5W-30 (20 L)', monto: 310, proveedor: 'Gulf Lubricants', placa_referencia: 'DXB B 20931' },
      { id: 'e2', fecha: '2026-12-01', descripcion: 'Bulbs H7 x4', monto: 48, proveedor: 'City Auto Spares', placa_referencia: '' },
    ] } }) ?? true;
  });
  const page = await context.newPage();
  await page.goto(`/${slug}/compras`);
  await pause(page, 2000);
  await type(page, page.getByLabel(/description/i), 'Brake pads, filters and wipers');
  await page.locator('input[type=file]').setInputFiles({ name: 'receipt.png', mimeType: 'image/png', buffer: image });
  await pause(page, 1500);
  await click(page, page.getByRole('button', { name: 'Read invoice with AI' }));
  await page.getByLabel(/amount/i).and(page.locator('[value="225.75"]')).waitFor().catch(() => undefined);
  await pause(page, 2200);
  await type(page, page.getByLabel('Plate', { exact: true }), 'AUH 12 5521');
  await click(page, page.getByRole('button', { name: 'Find orders' }));
  const workOrder = page.getByLabel('Work order');
  await point(page, workOrder);
  await workOrder.selectOption('o4');
  await pause(page, 1200);
  await click(page, page.getByRole('button', { name: 'Record expense' }));
  await page.getByText('Expense recorded.').waitFor();
  await pause(page, 2500);
  await context.close();
});

// ─── T13: el administrador ve el gasto con su comprobante ──────────────────────
test('T13 admin sees the expense with its receipt', async ({ browser }) => {
  const image = await receiptImage(browser);
  const context = await staffContext(browser, 'admin');
  await context.route('https://demo.invalid/**', route => route.fulfill({ contentType: 'image/png', body: image }));
  await routeCommon(context, async (path, _url, route) => {
    if (path === '/api/gastos') return void route.fulfill({ json: { totalMonto: 1408.75, gastos: [
      { id: 'e-new', fecha: '2026-12-02', descripcion: 'Brake pads, filters and wipers', monto: 225.75, proveedor: 'Al Noor Auto Parts',
        comprobante_url: 'https://demo.invalid/receipt.png', tipo: 'unico', placa_referencia: 'AUH 12 5521', ingreso_id: 'o4',
        taller_categorias_gastos: { id: 'parts', nombre: 'Spare parts', color: '#4f46e5', icono: '🔧' },
        taller_ingresos: { id: 'o4', estado: 'en_reparacion', fecha_ingreso: daysAgo(2), taller_vehiculos: { placa: 'AUH 12 5521', marca: 'Hyundai', linea: 'Tucson' } } },
      { id: 'e1', fecha: '2026-12-01', descripcion: 'Engine oil 5W-30 (20 L)', monto: 310, proveedor: 'Gulf Lubricants', tipo: 'unico',
        taller_categorias_gastos: { id: 'supplies', nombre: 'Supplies', color: '#0ea5e9', icono: '🧴' }, ingreso_id: null },
      { id: 'e2', fecha: '2026-12-01', descripcion: 'Shop rent — December', monto: 650, proveedor: 'Al Quoz Properties', tipo: 'recurrente',
        taller_categorias_gastos: { id: 'transport', nombre: 'Transport', color: '#f59e0b', icono: '🚚' }, ingreso_id: null },
      { id: 'e3', fecha: '2026-11-30', descripcion: 'Parts delivery', monto: 223, proveedor: 'QuickMove', tipo: 'unico',
        taller_categorias_gastos: { id: 'transport', nombre: 'Transport', color: '#f59e0b', icono: '🚚' }, ingreso_id: null },
    ] } }) ?? true;
  });
  const page = await context.newPage();
  await page.goto(`/${slug}/gastos`);
  await pause(page, 2500);
  const row = page.getByText('Brake pads, filters and wipers').first();
  await point(page, row);
  await pause(page, 1500);
  const receipt = page.getByRole('link', { name: /receipt|voucher|view/i }).first();
  if (await receipt.count()) await point(page, receipt);
  await pause(page, 2500);
  await context.close();
});


test('T15 targeted campaign', async ({ browser }) => {
  const context = await staffContext(browser, 'admin');
  await context.grantPermissions(['clipboard-read', 'clipboard-write'], { origin: 'http://localhost:5173' });
  await simularCampanas(context, true);
  const page = await context.newPage();
  const video = page.video();
  await page.goto('/demo-garage/crm');
  await click(page, page.getByRole('button', { name: 'Campaigns', exact: true }));
  await click(page, page.getByRole('button', { name: /18 .*Audi/ }));
  await pause(page, 1400);
  await click(page, page.getByRole('button', { name: 'Continue to message' }));
  await point(page, page.getByLabel('Goal'));
  await page.getByLabel('Goal').selectOption('oferta');
  await click(page, page.getByRole('button', { name: 'Draft with AI' }));
  await page.getByRole('button', { name: /Regenerate with AI/ }).waitFor();
  await pause(page, 900);
  await type(page, page.getByLabel('Fill in {offer}'), 'AED 50 off');
  await point(page, page.getByLabel('Social media post'));
  await pause(page, 1800);
  await click(page, page.getByRole('button', { name: 'Review sending' }));
  await click(page, page.getByRole('button', { name: 'Approve campaign' }));
  const envio = page.getByRole('region', { name: 'Approve and send' });
  for (const nombre of ['Omar', 'Priya']) {
    const fila = envio.getByRole('listitem').filter({ has: page.getByText(nombre, { exact: true }) });
    const popup = page.waitForEvent('popup');
    await click(page, fila.getByRole('button', { name: 'Open WhatsApp' }));
    await (await popup).close();
    await fila.getByText('Sent', { exact: true }).waitFor();
  }
  await envio.getByText('2 / 18 sent').waitFor();
  await pause(page, 900);
  await click(page, envio.getByRole('button', { name: 'Copy text for social media' }));
  await envio.getByRole('button', { name: 'Text copied' }).waitFor();
  await pause(page, 1600);
  await context.close();
  await video?.saveAs('test-results-demo/videos/T15-targeted-campaign.webm');
});
