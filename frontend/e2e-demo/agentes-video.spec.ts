/**
 * Clips de los agentes de IA para el video comercial (no es una suite de pruebas).
 *  - Agente público en la landing del taller (widget embebido) y en la página /chat/:slug.
 *  - Asistente interno del taller (botón ✨ dentro de la app).
 * Toda la data es inventada y la API está simulada. Videos y capturas en test-results-demo/agentes/.
 */
import { readFileSync } from 'node:fs';
import { test, type Browser, type BrowserContext, type Locator, type Page } from '@playwright/test';

const OUT = process.env.MEDIA_OUT ?? 'test-results-demo/agentes';
const PROD_API = 'https://allatyou-taller-production.up.railway.app/api';
const pause = (page: Page, ms: number) => page.waitForTimeout(ms);
const minutesAgo = (m: number) => new Date(Date.now() - m * 60_000).toISOString();
const daysAgo = (d: number) => new Date(Date.now() - d * 86_400_000).toISOString();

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

async function point(page: Page, target: Locator) {
  await target.waitFor({ state: 'visible' });
  await target.scrollIntoViewIfNeeded();
  const box = await target.boundingBox();
  if (!box) return;
  await page.mouse.move(box.x + box.width / 2, box.y + box.height / 2, { steps: 25 });
  await pause(page, 350);
}
async function click(page: Page, target: Locator) { await point(page, target); await target.click(); await pause(page, 700); }
async function type(page: Page, target: Locator, text: string) {
  await click(page, target); await target.pressSequentially(text, { delay: 45 }); await pause(page, 500);
}
async function shot(page: Page, name: string) { await page.screenshot({ path: `${OUT}/${name}.png` }); }

type Device = 'desktop' | 'mobile';
const SIZE = { desktop: { width: 1280, height: 720 }, mobile: { width: 430, height: 932 } };

async function newContext(browser: Browser, device: Device, locale: string, timezoneId: string) {
  const context = await browser.newContext({
    viewport: SIZE[device], deviceScaleFactor: 1, isMobile: device === 'mobile', hasTouch: false,
    recordVideo: { dir: `${OUT}/raw`, size: SIZE[device] }, locale, timezoneId,
  });
  await context.addInitScript(cursorScript);
  return context;
}

async function finish(context: BrowserContext, page: Page, name: string) {
  const video = page.video();
  await context.close();
  await video?.saveAs(`${OUT}/${name}.webm`);
  await video?.delete();
}

/** Turnstile simulado: entrega un token al instante. */
async function fakeTurnstile(context: BrowserContext) {
  await context.route('https://challenges.cloudflare.com/turnstile/v0/api.js?render=explicit', route => route.fulfill({
    contentType: 'text/javascript',
    body: `window.turnstile = { render(el, c) { this.c = c; setTimeout(() => c.callback('token-demo'), 50); return 'w'; },
      reset() { setTimeout(() => this.c.callback('token-demo'), 50); }, remove() {} };`,
  }));
}

// ─── 1. Landing del taller con el agente embebido (español) ──────────────────
const LANDING_Q1 = '¿Cuánto cuesta un cambio de pastillas de freno?';
const LANDING_A1 = 'Para un carro particular, el cambio de **pastillas delanteras** cuesta entre **$ 180.000 y $ 260.000 COP**, con mano de obra incluida. El valor final depende de la marca y se confirma tras una revisión gratuita de 15 minutos.\n\n¿Qué carro tienes?\n[SUGERENCIA: Mazda 3 2019]\n[SUGERENCIA: Chevrolet Spark 2016]';
const LANDING_Q2 = 'Mazda 3 2019. Además chillan al frenar.';
const LANDING_A2 = 'Gracias. En un **Mazda 3 2019**, el chillido suele indicar pastillas al límite. Estimado: **$ 210.000 – $ 240.000 COP** (pastillas + mano de obra). Si los discos están rayados, rectificarlos cuesta **$ 90.000 COP** adicionales.\n\n¿Quieres agendar una cita? Te atendemos hoy mismo.';

async function landingContext(browser: Browser, device: Device) {
  const context = await newContext(browser, device, 'es-CO', 'America/Bogota');
  const bundle = readFileSync('dist/embed/chatbot.js', 'utf8');
  let turn = 0;
  const log: { autor: string; contenido: string }[] = [];
  await context.route('https://taller.allatyou.com/embed/chatbot.js', route => route.fulfill({ contentType: 'text/javascript', body: bundle }));
  await fakeTurnstile(context);
  await context.route(`${PROD_API}/**`, async route => {
    const request = route.request();
    const path = new URL(request.url()).pathname;
    const headers = { 'Access-Control-Allow-Origin': '*' };
    if (request.method() === 'OPTIONS') return route.fulfill({ status: 204, headers: {
      ...headers, 'Access-Control-Allow-Methods': 'GET, POST', 'Access-Control-Allow-Headers': 'content-type, cf-turnstile-token' } });
    if (path.includes('/auth/regional/')) return route.fulfill({ headers, json: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' } });
    if (path.endsWith('/chat')) {
      turn++;
      const text = turn === 1 ? LANDING_A1 : LANDING_A2;
      log.push({ autor: 'cliente', contenido: turn === 1 ? LANDING_Q1 : LANDING_Q2 }, { autor: 'bot', contenido: text });
      await new Promise(r => setTimeout(r, 1500));
      return route.fulfill({ headers, json: { text, sesion_token: 'e'.repeat(43), estado: 'bot', telefono_taller: '573000000000' } });
    }
    if (path.endsWith('/lead')) { await new Promise(r => setTimeout(r, 700)); return route.fulfill({ headers, json: { ok: true } }); }
    if (path.endsWith('/escalar')) return route.fulfill({ headers, json: { estado: 'escalado' } });
    return route.fulfill({ headers, json: { estado: 'bot', mensajes: log.map((m, i) => ({ id: String(i), ...m, created_at: new Date().toISOString() })) } });
  });
  return context;
}

for (const device of ['desktop', 'mobile'] as const) {
  test(`A landing con agente IA (${device})`, async ({ browser }) => {
    const context = await landingContext(browser, device);
    const page = await context.newPage();
    await page.goto('/landing/eurofrenos/index.html', { waitUntil: 'load' });
    await pause(page, 2500);
    await shot(page, `A-${device}-01-landing`);
    for (let i = 0; i < 4; i++) { await page.mouse.wheel(0, device === 'mobile' ? 600 : 450); await pause(page, 900); }
    await shot(page, `A-${device}-02-servicios`);
    await page.mouse.wheel(0, -5000); await pause(page, 1200);

    // El visitante abre el asesor IA desde el botón de la landing.
    await click(page, page.getByRole('button', { name: /Cotizar con Asesor IA/ }));
    const dialog = page.getByRole('dialog', { name: /Eurofrenos/ });
    await pause(page, 1500);
    await shot(page, `A-${device}-03-saludo-agente`);
    await click(page, dialog.getByRole('button', { name: LANDING_Q1 }));
    await dialog.getByText(/180\.000/).waitFor({ timeout: 15_000 });
    await pause(page, 1200);
    await shot(page, `A-${device}-04-cotizacion`);

    // Tras la cotización el agente ofrece agendar: formulario con autorización Ley 1581.
    const modal = page.locator('.ai-modal');
    await modal.waitFor({ timeout: 10_000 });
    await pause(page, 1200);
    await type(page, modal.getByPlaceholder(/Juan/), 'Andrés Gómez');
    await type(page, modal.locator('input[type=tel]'), '3000000000');
    await type(page, modal.getByPlaceholder(/Chevrolet/), 'Mazda');
    await type(page, modal.getByPlaceholder(/Spark/), '3 2019');
    await click(page, modal.locator('input[type=checkbox]'));
    await shot(page, `A-${device}-05-cita-habeas-data`);
    await click(page, modal.locator('.ai-submit-btn'));
    await dialog.getByText(/registrado tu solicitud/).waitFor({ timeout: 10_000 });
    await pause(page, 2200);
    await shot(page, `A-${device}-06-cita-registrada`);

    // Sigue preguntando: el agente afina el diagnóstico.
    await type(page, dialog.getByRole('textbox', { name: /escribe tu mensaje/i }), LANDING_Q2);
    await click(page, dialog.getByRole('button', { name: /enviar mensaje/i }));
    await dialog.getByText(/rectificarlos/).waitFor({ timeout: 15_000 });
    await pause(page, 3000);
    await shot(page, `A-${device}-07-diagnostico`);
    await finish(context, page, `A-landing-agente-${device}`);
  });
}

// ─── 2. Página pública del agente en inglés (/chat/:slug) ─────────────────────
for (const device of ['desktop', 'mobile'] as const) {
  test(`B public agent page EN (${device})`, async ({ browser }) => {
    const context = await newContext(browser, device, 'en-AE', 'Asia/Dubai');
    await context.addInitScript(() => localStorage.setItem('taller_language_choice', 'en'));
    await fakeTurnstile(context);
    let turn = 0;
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.startsWith('/api/auth/regional')) return route.fulfill({ json: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' } });
      if (path === '/api/ai/public/chat') {
        turn++;
        await new Promise(r => setTimeout(r, 1500));
        return route.fulfill({ json: { estado: 'bot', sesion_token: 'f'.repeat(43), text: turn === 1
          ? 'For most cars, replacing the **front brake pads** costs **AED 350 – 520**, labor included. We confirm the final price after a free 15-minute check.\n\nWhich car do you drive?\n[SUGERENCIA: Toyota Camry 2021]\n[SUGERENCIA: Nissan Patrol 2020]'
          : 'Thanks! For a **Toyota Camry 2021**, front pads are **AED 380 – 450**. Squeaking usually means the pads are worn out, so it is best not to wait.\n\nWould you like to book a visit today?' } });
      }
      if (path === '/api/ai/public/lead') return route.fulfill({ json: { ok: true } });
      return route.fulfill({ json: {} });
    });
    const page = await context.newPage();
    await page.goto('/chat/demo-garage');
    await pause(page, 1500);
    await click(page, page.getByRole('button', { name: 'Open virtual assistant' }));
    const dialog = page.getByRole('dialog');
    await pause(page, 1200);
    await shot(page, `B-${device}-01-greeting`);
    await click(page, dialog.getByRole('button', { name: /brake pads/i }).first());
    await dialog.getByText(/AED 350/).waitFor({ timeout: 15_000 });
    await pause(page, 2000);
    await shot(page, `B-${device}-02-quote`);
    await click(page, dialog.getByRole('button', { name: 'Toyota Camry 2021' }));
    await dialog.getByText(/AED 380/).waitFor({ timeout: 15_000 });
    await pause(page, 2500);
    await shot(page, `B-${device}-03-diagnosis`);
    await finish(context, page, `B-public-agent-en-${device}`);
  });
}

// ─── 3. Asistente interno del taller (ES y EN) ───────────────────────────────
const SHOPS = {
  es: { slug: 'taller-demo', shop: 'Taller Demo', email: 'admin@tallerdemo.co', regional: { timezone: 'America/Bogota', locale: 'es-CO', moneda: 'COP' },
    plates: ['JKL 482', 'MNP 913', 'QRS 207', 'TUV 655', 'WXY 318'],
    cars: [['Mazda', '3', 2019], ['Chevrolet', 'Spark GT', 2018], ['Renault', 'Duster', 2020], ['Kia', 'Picanto', 2021], ['Toyota', 'Hilux', 2017]],
    people: ['Andrés Gómez', 'Laura Ríos', 'Carlos Mejía', 'Paola Herrera', 'Jorge Castaño'],
    reasons: ['Cambio de pastillas', 'Revisión aire acondicionado', 'Ruido en suspensión', 'Mantenimiento 40.000 km', 'Falla eléctrica'],
    q1: '¿Cuántos carros hay hoy en el taller?',
    a1: 'Hoy hay 5 carros en el taller:\n\n• 2 en reparación (TUV 655, WXY 318)\n• 1 esperando aprobación del cliente (QRS 207)\n• 1 en cotización (MNP 913)\n• 1 en diagnóstico (JKL 482)\n\n⚠️ WXY 318 lleva más tiempo del esperado en reparación.\n[SUGERENCIA: ¿Cuánto hemos facturado hoy?]\n[SUGERENCIA: ¿Qué cotizaciones están pendientes?]',
    q2: '¿Cuánto hemos facturado hoy?',
    a2: 'Hoy llevas $ 2.340.000 COP facturados en 4 órdenes entregadas. Tu promedio diario es $ 1.980.000 COP, así que vas 18 % por encima. 💪\n\nLa orden más alta fue TUV 655 (Kia Picanto): $ 890.000.\n[SUGERENCIA: ¿Qué cotizaciones están pendientes?]',
    fab: 'Abrir asistente virtual' },
  en: { slug: 'demo-garage', shop: 'Demo Garage', email: 'admin@demogarage.ae', regional: { timezone: 'Asia/Dubai', locale: 'en-AE', moneda: 'AED' },
    plates: ['DXB B 20931', 'SHJ 3 77120', 'DXB K 11845', 'AUH 12 5521', 'DXB F 90213'],
    cars: [['Nissan', 'Patrol', 2020], ['Kia', 'Sportage', 2019], ['Ford', 'Explorer', 2018], ['Hyundai', 'Tucson', 2022], ['Mitsubishi', 'Pajero', 2017]],
    people: ['Priya Nair', 'James Carter', 'Layla Saeed', 'Daniel Costa', 'Aisha Rahman'],
    reasons: ['Engine check light', 'AC not cooling', 'Front suspension noise', 'Brake pads and discs', 'Gearbox leak'],
    q1: 'How many cars are in the shop today?',
    a1: 'There are 5 cars in the shop today:\n\n• 2 in repair (AUH 12 5521, DXB F 90213)\n• 1 waiting for customer approval (DXB K 11845)\n• 1 being quoted (SHJ 3 77120)\n• 1 in diagnosis (DXB B 20931)\n\n⚠️ DXB F 90213 is taking longer than expected.\n[SUGERENCIA: How much have we billed today?]\n[SUGERENCIA: Which quotes are still pending?]',
    q2: 'How much have we billed today?',
    a2: 'Today you have billed AED 6,840 across 4 delivered orders. Your daily average is AED 5,790, so you are 18% above it. 💪\n\nThe biggest order was AUH 12 5521 (Hyundai Tucson): AED 2,150.\n[SUGERENCIA: Which quotes are still pending?]',
    fab: 'Open virtual assistant' },
} as const;

for (const lang of ['es', 'en'] as const) for (const device of ['desktop', 'mobile'] as const) {
  test(`C in-app assistant ${lang} (${device})`, async ({ browser }) => {
    const S = SHOPS[lang];
    const context = await newContext(browser, device, S.regional.locale, S.regional.timezone);
    await context.addInitScript(({ S, lang }) => {
      localStorage.setItem('taller_language_choice', lang);
      localStorage.setItem('taller_auth', JSON.stringify({
        token: 'header.' + btoa(JSON.stringify({ rol: 'admin' })) + '.signature',
        empresaId: 'demo-shop', empresaNombre: S.shop, empresaSlug: S.slug, regional: S.regional, email: S.email,
      }));
    }, { S, lang });
    const estados = ['diagnostico', 'cotizacion', 'esperando_aprobacion', 'en_reparacion', 'en_reparacion'];
    const ingresos = S.plates.map((placa, i) => ({
      id: 'o' + i, vehiculo_id: 'v' + i, fecha_ingreso: daysAgo(i + 1), estado: estados[i], estado_desde: minutesAgo([40, 180, 300, 90, 2000][i]),
      motivo_visita: S.reasons[i], items_factura: [], kilometraje: 40_000 + i * 7_000,
      fecha_entrega_estimada: new Date(Date.now() + (i === 4 ? -1 : 1) * 86_400_000).toISOString(),
      estado_demora: i === 4 ? 'vencido' : i === 1 ? 'en_riesgo' : 'a_tiempo',
      taller_vehiculos: { id: 'v' + i, placa, marca: S.cars[i][0], linea: S.cars[i][1], modelo_anio: S.cars[i][2],
        taller_clientes: { id: 'c' + i, nombre_completo: S.people[i], telefono: '+00 000 000 00' + i } },
    }));
    let turn = 0;
    await context.route('**/api/**', async route => {
      const path = new URL(route.request().url()).pathname;
      if (path.startsWith('/api/auth/regional')) return route.fulfill({ json: S.regional });
      if (path === '/api/ingresos/activos') return route.fulfill({ json: { ingresos, promediosSLA: { recepcion: 30, diagnostico: 120, cotizacion: 90, esperando_aprobacion: 240, en_reparacion: 600 }, intervaloSeguimientoHoras: 6 } });
      if (path === '/api/ai/chat') {
        turn++;
        await new Promise(r => setTimeout(r, 1600));
        return route.fulfill({ json: { text: turn === 1 ? S.a1 : S.a2 } });
      }
      return route.fulfill({ json: path.endsWith('s') ? [] : {} });
    });
    const page = await context.newPage();
    await page.goto(`/${S.slug}`);
    await pause(page, 2500);
    await shot(page, `C-${lang}-${device}-01-tablero`);
    await click(page, page.getByTitle(S.fab));
    await pause(page, 1200);
    const box = page.getByPlaceholder(lang === 'es' ? /pregunta/i : /question/i);
    await type(page, box, S.q1);
    await box.press('Enter');
    await page.getByText(/5 (carros|cars)/).first().waitFor({ timeout: 15_000 });
    await pause(page, 2500);
    await shot(page, `C-${lang}-${device}-02-carros-en-taller`);
    await click(page, page.getByRole('button', { name: S.q2 }).first());
    await page.getByText(/18 ?%/).first().waitFor({ timeout: 15_000 });
    await pause(page, 3000);
    await shot(page, `C-${lang}-${device}-03-facturado-hoy`);
    await finish(context, page, `C-asistente-interno-${lang}-${device}`);
  });
}
