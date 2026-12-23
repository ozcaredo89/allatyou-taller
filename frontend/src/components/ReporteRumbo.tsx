import { createContext, useContext, useEffect, useRef, useState, type ReactNode } from 'react';
import { useTranslation } from 'react-i18next';
import {
  Area,
  ComposedChart,
  Line,
  ReferenceDot,
  ReferenceLine,
  ResponsiveContainer,
  Tooltip,
  XAxis,
  YAxis,
} from 'recharts';
import { Compass, Loader2, Play, ArrowUpRight } from 'lucide-react';
import api from '../services/api';
import { regionalFormat, useRegional } from '../utils/regional';
import { bogotaToday } from '../utils/dateUtils';
import { displayLocale } from '../i18n';

type Punto = { fecha: string; valor: number; real: boolean; ingreso: number };
type Pago = { nombre: string; monto: number };
type Caja = { fecha: string; saldo: number; pagos: Pago[] };
type Informe = {
  hoy: string;
  estado: string;
  utilidadReal: number;
  confianza: string;
  error: number | null;
  banda: number;
  cierre: { min: number; max: number; esperado: number };
  diaEquilibrio: string | null;
  faltan: number | null;
  curvaMes: Punto[];
  meses: { fecha: string; valor: number; esperado: number | null; error: number | null }[];
  caja: null | { inicial: number; curva: Caja[]; minimo: Caja };
  pendientes: { cobros: number; comisiones: number };
  datosFaltantes: string[];
  jugadas: { tipo: string; impacto: number; ruta: string; detalle?: string }[];
  baseSimulador: {
    margen: number;
    mano: number;
    total: number;
    tasa: number | null;
    ticket: number;
    fijos: number;
    estimados: number;
  };
};
const keys = ['ventas', 'cobros', 'ganancia', 'margen'] as const;
type Key = (typeof keys)[number];
type Cliente = {
  seguimientoParcial?: boolean;
  nombre: string;
  ventas: number;
  cobros: number | null;
  ganancia: number | null;
  margen: number | null;
};
type Ranking = Record<Key, Cliente[]> & { sinCosto: number; sinCobro: number };
const box = 'min-w-0 rounded-2xl border border-slate-200 bg-white p-4 sm:p-6 space-y-3 shadow-sm';
const btn =
  'rounded-lg border border-indigo-200 px-3 py-2 text-indigo-700 font-semibold hover:bg-indigo-50 disabled:opacity-50';
const head = 'font-bold text-lg text-slate-900';
const links: Record<string, string> = {
  tecnicos: 'equipo',
  historia: 'historial',
  cuentas: 'configuracion/cuentas',
  plantillas: 'gastos',
  gastos: 'gastos',
};
function useText() {
  const { t } = useTranslation();
  const { regional } = useRegional();
  const fmt = regionalFormat(regional, 0);
  const tr = (key: string) => t('rumbo.' + key);
  const pct = (v: number | null) =>
    v === null ? tr('na') : v.toLocaleString(displayLocale(), { style: 'percent', maximumFractionDigits: 1 });
  const date = (s: string) => fmt.date(new Date(s + 'T12:00:00Z'));
  return { tr, pct, date, money: fmt.money, regional };
}
function useDatos<T>(url: string) {
  const [state, set] = useState<{ url: string; data?: T; error?: boolean }>({ url: '' });
  const [version, retry] = useState(0);
  useEffect(() => {
    if (!url) {
      set({ url });
      return;
    }
    const controller = new AbortController();
    set({ url });
    api
      .get<T>(url, { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) set({ url, data });
      })
      .catch(() => {
        if (!controller.signal.aborted) set({ url, error: true });
      });
    return () => controller.abort();
  }, [url, version]);
  return { ...(state.url === url ? state : {}), retry: () => retry(version + 1) };
}
const steps = ['Headline', 'Curve', 'Actions', 'Cash', 'Sim', 'Top'] as const;
type Step = (typeof steps)[number];
const VisibleStep = createContext<Step | undefined>(undefined);

function Panel({ id, children }: { id: Step; children: ReactNode }) {
  const current = useContext(VisibleStep);
  if (current && current !== id) return null;
  return (
    <section className={box} data-rumbo={id}>
      {children}
    </section>
  );
}

function Guia({ step, move }: { step: number; move: (i: number) => void }) {
  const { tr } = useText();
  const title = useRef<HTMLHeadingElement>(null);
  useEffect(() => {
    title.current?.focus({ preventScroll: true });
    title.current?.parentElement?.scrollIntoView({ block: 'start' });
  }, [step]);
  const last = step === steps.length - 1;
  return (
    <aside className="rounded-2xl bg-indigo-950 text-white p-5 space-y-4 scroll-mt-24">
      <div className="flex items-center justify-between gap-3 text-xs font-semibold text-indigo-100">
        <span>{tr('fiction')}</span>
        <span className="shrink-0">
          {step + 1} / {steps.length}
        </span>
      </div>
      <div aria-hidden className="flex gap-1">
        {steps.map((k, i) => (
          <span
            key={k}
            className={'flex-1 h-1 rounded-full ' + (i <= step ? 'bg-teal-300' : 'bg-indigo-800')}
          />
        ))}
      </div>
      <h3 className="outline-none text-xl font-bold" tabIndex={-1} ref={title}>
        {tr('guide' + steps[step])}
      </h3>
      <p className="leading-relaxed text-indigo-50">{tr('help' + steps[step])}</p>
      <div className="flex flex-wrap gap-2">
        {step > 0 && (
          <button className="px-3 py-2 border border-indigo-400 rounded-lg" onClick={() => move(step - 1)}>
            {tr('back')}
          </button>
        )}
        <button
          className="px-3 py-2 font-semibold bg-white rounded-lg text-indigo-950"
          onClick={() => move(last ? -1 : step + 1)}
        >
          {tr(last ? 'end' : 'next')}
        </button>
      </div>
      {!last && (
        <button className="underline underline-offset-4 text-indigo-100 py-1" onClick={() => move(-1)}>
          {tr('skip')}
        </button>
      )}
    </aside>
  );
}

function Cargando({ clients = false }: { clients?: boolean }) {
  const { tr } = useText();
  return (
    <div className={box} role="status" aria-live="polite">
      <div className="flex gap-3 items-center font-semibold text-indigo-800">
        <Loader2 aria-hidden size={22} className="shrink-0 motion-safe:animate-spin" />
        {tr(clients ? 'loadingClients' : 'loadingReport')}
      </div>
      {!clients && <p>{tr('waitReport')}</p>}
      <div aria-hidden className="motion-safe:animate-pulse space-y-3">
        <div className="h-6 bg-slate-100 w-2/5 rounded-lg" />
        <div className="h-3 bg-slate-100 w-3/4 rounded-lg" />
        {clients ? (
          <div className="h-3 bg-slate-100 w-1/2 rounded-lg" />
        ) : (
          <div className="flex items-end gap-2 h-28">
            {[20, 38, 30, 45, 55, 42, 65, 75, 64, 82, 92].map((h) => (
              <span key={h} style={{ height: h + '%' }} className="flex-1 rounded-t bg-indigo-50" />
            ))}
          </div>
        )}
      </div>
    </div>
  );
}
function Espera({
  error,
  retry,
  clients = false,
}: {
  error?: boolean;
  retry: () => void;
  clients?: boolean;
}) {
  const { tr } = useText();
  if (!error) return <Cargando clients={clients} />;
  return (
    <p className={box} role="alert">
      {tr('error')}{' '}
      <button className={btn} onClick={retry}>
        {tr('retry')}
      </button>
    </p>
  );
}
function ejemplo(u: number, rent: string): Informe {
  const fecha = (i: number) => new Date(Date.UTC(2026, 5, i)).toISOString().slice(0, 10);
  const curvaMes = Array.from({ length: 30 }, (_, i) => ({
    fecha: fecha(i + 1),
    real: i < 15,
    ingreso: 1000 * u,
    valor: (-8000 + (i + 1) * 400) * u,
  }));
  const curva = Array.from({ length: 91 }, (_, i) => ({
    fecha: fecha(i + 15),
    saldo: (7000 + i * 400 - 8000 * Math.floor((i + 25) / 30)) * u,
    pagos: (i + 25) % 30 === 0 ? [{ nombre: rent, monto: 8000 * u }] : [],
  }));
  return {
    hoy: fecha(15),
    estado: 'listo',
    utilidadReal: 2000 * u,
    confianza: 'media',
    error: 0.15,
    banda: 0.15,
    cierre: { min: 3400 * u, esperado: 4000 * u, max: 4600 * u },
    diaEquilibrio: fecha(20),
    faltan: null,
    curvaMes,
    meses: [0.1, 0.2, 0.15].map((error, i) => ({
      fecha: '2026-0' + (i + 3) + '-01',
      valor: 2000 * u,
      esperado: 2000 * u * (1 + error),
      error,
    })),
    caja: { inicial: 7000 * u, curva, minimo: curva[5] },
    pendientes: { cobros: 3500 * u, comisiones: 500 * u },
    datosFaltantes: [],
    jugadas: [
      { tipo: 'cobrar', impacto: 3500 * u, ruta: 'caja' },
      { tipo: 'aprobar', impacto: 1600 * u, ruta: '' },
      { tipo: 'volver', detalle: '15', impacto: 600 * u, ruta: 'crm' },
    ],
    baseSimulador: {
      margen: 0.4,
      mano: 40000 * u,
      total: 91000 * u,
      tasa: 0.3,
      ticket: 1000 * u,
      fijos: 8000 * u,
      estimados: 0,
    },
  };
}
function Clientes({ demo, hoy, u, slug }: { demo: boolean; hoy: string; u: number; slug: string }) {
  const { tr, pct, money } = useText();
  const [key, sort] = useState<Key>('ventas'),
    [period, choose] = useState('month');
  const first = hoy.slice(0, 8) + '01';
  const [start, from] = useState(first),
    [end, to] = useState(hoy);
  const a = period === 'custom' ? start : period === 'all' ? '1900-01-01' : first,
    b = period === 'custom' ? end : hoy;
  const valid = a && b && a <= b && b <= hoy;
  const query = useDatos<Ranking>(
    demo || !valid ? '' : '/ingresos/reportes/proyeccion/clientes?start=' + a + '&end=' + b,
  );
  const rows: Cliente[] = demo
    ? ['Nova', 'Atlas', 'Luna', 'Orion', 'Sol', 'Vega']
        .map((nombre, i) => {
          const ventas = (8000 - i * 800) * u,
            ganancia = [800, 3200, 1600, 2800, 1200, 500][i] * u;
          return {
            nombre,
            ventas,
            ganancia,
            margen: ganancia / ventas,
            cobros: i ? ventas : 3000 * u,
            fecha: i === 5 ? '2026-05-12' : '2026-06-1' + i,
          };
        })
        .filter((f) => f.fecha >= a && f.fecha <= b)
        .sort((x, y) => y[key] - x[key])
        .slice(0, 5)
    : query.data?.[key] || [];
  const format = (v: number | null, k: Key) => (v === null ? '—' : k === 'margen' ? pct(v) : money(v));
  return (
    <Panel id="Top">
      <h2 className={head}>{tr('top')}</h2>
      <div className="flex flex-wrap gap-2">
        <select
          aria-label={tr('top')}
          className={btn}
          value={key}
          onChange={(e) => sort(e.target.value as Key)}
        >
          {keys.map((k) => (
            <option key={k} value={k}>
              {tr(k)}
            </option>
          ))}
        </select>
        <select
          aria-label={tr('from')}
          className={btn}
          value={period}
          onChange={(e) => choose(e.target.value)}
        >
          {['month', 'all', 'custom'].map((k) => (
            <option key={k} value={k}>
              {tr(k)}
            </option>
          ))}
        </select>
        {period === 'custom' && (
          <>
            {[true, false].map((isStart) => (
              <label key={String(isStart)}>
                {tr(isStart ? 'from' : 'to')}{' '}
                <input
                  className={btn}
                  type="date"
                  max={hoy}
                  value={isStart ? start : end}
                  onChange={(e) => (isStart ? from : to)(e.target.value)}
                />
              </label>
            ))}
          </>
        )}
      </div>
      <p>{tr('rankIntro')}</p>
      {!demo && (
        <p className="rounded-lg p-3 bg-slate-50">
          {tr('paymentHint')}{' '}
          <a className="text-indigo-700 underline" href={'/' + slug + '/caja'}>
            {tr('open')}
          </a>
        </p>
      )}
      <details>
        <summary className="cursor-pointer text-indigo-700 font-semibold">{tr('howRank')}</summary>
        <p className="mt-2">{tr('rankDetails')}</p>
      </details>
      {!valid ? (
        <p>{tr('invalid')}</p>
      ) : !demo && !query.data ? (
        <Espera {...query} clients />
      ) : !rows.length ? (
        <p>{tr('empty')}</p>
      ) : (
        rows.map((r, i) => (
          <div key={i} className="border-t border-slate-100 pt-3">
            <div className="flex flex-wrap justify-between gap-1 font-bold text-slate-900">
              <span className="break-all">
                {i + 1}. {r.nombre}
              </span>
              <span className="text-indigo-700">
                {tr(key)} · {format(r[key], key)}
              </span>
            </div>
            <div className="flex flex-wrap gap-x-4 text-xs">
              {keys
                .filter((k) => k !== key)
                .map((k) => (
                  <span key={k}>
                    {k === 'cobros' && !r.cobros ? (
                      tr(r.cobros === null ? 'untracked' : 'noPayments')
                    ) : (
                      <>
                        {tr(k)} {format(r[k], k)}
                      </>
                    )}
                  </span>
                ))}
            </div>
            {r.seguimientoParcial && <p className="text-xs text-amber-800">{tr('partialTracking')}</p>}
            {r.ganancia === null && <p className="text-xs">{tr('costHint')}</p>}
          </div>
        ))
      )}
      {!!query.data?.sinCosto && (
        <a className="block text-indigo-700" href={'/' + slug + '/gastos'}>
          {tr('missingCost')} · {query.data.sinCosto}
        </a>
      )}
      {!!query.data?.sinCobro && (
        <a className="block text-indigo-700" href={'/' + slug + '/caja'}>
          {tr('missingPay')} · {query.data.sinCobro}
        </a>
      )}
    </Panel>
  );
}
function Simulador({ r }: { r: Informe }) {
  const { tr, pct, money, date } = useText();
  const [precio, setPrecio] = useState(0),
    [autos, setAutos] = useState(0),
    [cambio, setCambio] = useState(0);
  const b = r.baseSimulador;
  let delta = -cambio,
    dia = '';
  for (const p of r.curvaMes) {
    if (!p.real)
      delta +=
        (((precio / 100) * p.ingreso * b.mano) / b.total) * (1 - (b.tasa ?? 0)) +
        (autos / 7) * b.ticket * b.margen;
    if (p.valor + delta < 0) dia = '';
    else if (!dia) dia = p.fecha;
  }
  const campo = (key: string, value: number, set: (n: number) => void, disabled = false, min?: number) => (
    <label>
      {tr(key)}
      <input
        className="w-full mt-1 border border-slate-300 rounded-lg p-2 disabled:bg-slate-100"
        type="number"
        value={value}
        disabled={disabled}
        min={min}
        onChange={(e) => set(Math.max(min ?? -Infinity, Number(e.target.value)))}
      />
    </label>
  );
  return (
    <Panel id="Sim">
      <h2 className={head}>{tr('sim')}</h2>
      <p>{tr('basis')}</p>
      <p>
        {tr('rate')} {pct(b.tasa)} · {tr('ticket')} {money(b.ticket)}
      </p>
      <div className="grid sm:grid-cols-3 gap-3">
        {campo('price', precio, setPrecio, b.tasa === null, -100)}
        {campo('cars', autos, setAutos, !b.ticket, 0)}
        {campo('change', cambio, setCambio, false, -b.fijos)}
      </div>
      <p className="font-bold text-indigo-700" aria-live="polite">
        {money(r.cierre.esperado + delta)} · {dia ? tr('break') + ' ' + date(dia) : tr('never')}
      </p>
      <button
        className={btn}
        onClick={() => {
          setPrecio(0);
          setAutos(0);
          setCambio(0);
        }}
      >
        {tr('reset')}
      </button>
    </Panel>
  );
}
function Pronostico({ r, demo, slug }: { r: Informe; demo: boolean; slug: string }) {
  const { tr, pct, date, money, regional } = useText();
  const { cierre: c, caja, baseSimulador: b } = r;
  const verde = c.min > 0,
    rojo = c.max <= 0;
  const dias = r.curvaMes.filter((p) => !p.real).length;
  const data = r.curvaMes.map((p, i) => {
    const amplitud = p.real ? 0 : ((c.max - c.esperado) * (i + 1 - r.curvaMes.length + dias)) / dias;
    return {
      ...p,
      actual: p.real ? p.valor : null,
      proyeccion: p.fecha >= r.hoy ? p.valor : null,
      rango: [p.valor - amplitud, p.valor + amplitud],
    };
  });
  data.unshift({
    fecha: '',
    real: true,
    ingreso: 0,
    valor: -b.fijos,
    actual: -b.fijos,
    proyeccion: null,
    rango: [-b.fijos, -b.fijos],
  });
  const min = Math.min(0, ...data.map((p) => p.rango[0])),
    max = Math.max(0, ...data.map((p) => p.rango[1]));
  const stop = max / (max - min || 1);
  const axis = (n: number) => n.toLocaleString(regional.locale, { notation: 'compact' });
  return (
    <>
      <Panel id="Headline">
        <div className="flex flex-wrap justify-between gap-2">
          <h2 className={head}>{tr('headline')}</h2>
          <strong
            className={
              'rounded-full px-3 py-1 text-xs ' +
              (verde
                ? 'bg-emerald-100 text-emerald-800'
                : rojo
                  ? 'bg-rose-100 text-rose-800'
                  : 'bg-amber-100 text-amber-900')
            }
          >
            {tr(verde ? 'green' : rojo ? 'red' : 'amber')}
          </strong>
        </div>
        <p className="text-3xl font-bold tracking-tight text-slate-900 break-words">{money(c.esperado)}</p>
        <p>
          {tr('range')} · {money(c.min)} – {money(c.max)}
        </p>
        <p>
          {tr('actual')} · {money(r.utilidadReal)} · {date(r.hoy)}
        </p>
        <details className="rounded-xl bg-slate-50 p-3">
          <summary className="cursor-pointer font-semibold">
            {tr(r.confianza === 'baja' ? 'low' : 'medium')} · {tr('history')} {pct(r.error)}
          </summary>
          <p className="my-2">
            {tr('explain')} ±{pct(r.banda)}
          </p>
          {r.meses.map((m) => (
            <p key={m.fecha}>
              {m.fecha.slice(0, 7)} · {tr('future')} {m.esperado === null ? '—' : money(m.esperado)} ·{' '}
              {tr('real')} {money(m.valor)} · {pct(m.error)}
            </p>
          ))}
        </details>
      </Panel>
      <Panel id="Curve">
        <h2 className={head}>{tr('curve')}</h2>
        <strong>{r.diaEquilibrio ? tr('break') + ' ' + date(r.diaEquilibrio) : tr('never')}</strong>
        {r.faltan !== null && (
          <p>
            {tr('short')} · {money(r.faltan)}
          </p>
        )}
        {b.margen <= 0 && <p className="text-rose-700">{tr('negative')}</p>}
        <ResponsiveContainer width="100%" height={245}>
          <ComposedChart data={data} margin={{ right: 10, top: 12 }}>
            <defs>
              <linearGradient id="rumbo-color" x1="0" y1="12" x2="0" y2="210" gradientUnits="userSpaceOnUse">
                <stop offset={stop} stopColor="#059669" />
                <stop offset={stop} stopColor="#e11d48" />
              </linearGradient>
            </defs>
            <XAxis dataKey="fecha" tickFormatter={(v) => String(v).slice(-2)} fontSize={11} />
            <YAxis domain={[min, max]} tickFormatter={axis} width={52} fontSize={11} />
            <Tooltip
              labelFormatter={(v) => (v ? date(String(v)) : tr('fixed'))}
              formatter={(v) =>
                Array.isArray(v) ? v.map((n) => money(Number(n))).join(' – ') : money(Number(v))
              }
            />
            <ReferenceLine y={0} stroke="#64748b" />
            <Area
              dataKey="rango"
              name={tr('range')}
              fill="#a5b4fc"
              fillOpacity={0.45}
              stroke="none"
              isAnimationActive={false}
            />
            {['actual', 'proyeccion'].map((k, i) => (
              <Line
                key={k}
                dataKey={k}
                name={tr(i ? 'future' : 'real')}
                stroke="url(#rumbo-color)"
                strokeWidth={3}
                strokeDasharray={i ? '6 4' : undefined}
                dot={false}
                isAnimationActive={false}
              />
            ))}
            {r.diaEquilibrio && (
              <ReferenceDot
                x={r.diaEquilibrio}
                y={data.find((p) => p.fecha === r.diaEquilibrio)?.valor}
                r={7}
                fill="#059669"
                stroke="white"
                strokeWidth={2}
              />
            )}
          </ComposedChart>
        </ResponsiveContainer>
        <p>{tr('method')}</p>
        <p>
          {tr('ventas')} {money(b.total)} · {tr('direct')} {money(b.total * (1 - b.margen))}
        </p>
        <p>
          {tr('margin')} {pct(b.margen)} · {tr('fixed')} {money(b.fijos)}
        </p>
        <p>
          {tr('fixedHint')} {b.estimados > 0 && tr('reserve') + ' ' + money(b.estimados)}
        </p>
      </Panel>
      <Panel id="Actions">
        <h2 className={head}>{tr('actions')}</h2>
        <p>{tr('separate')}</p>
        {!r.jugadas.length && <p>{tr('none')}</p>}
        <div className="grid md:grid-cols-3 gap-3">
          {r.jugadas.map((j, i) => (
            <article key={i} className="rounded-xl bg-indigo-50 p-4 space-y-2">
              <h3 className="font-semibold text-indigo-950">
                {tr(j.tipo)} {j.detalle && ' · ' + j.detalle}
              </h3>
              <p className="text-xl font-bold text-indigo-700">{money(j.impacto)}</p>
              <p>{tr(j.tipo + 'Hint')}</p>
              {!demo && (
                <a
                  className="inline-flex gap-1 items-center font-semibold text-indigo-700"
                  href={'/' + slug + '/' + j.ruta}
                >
                  {tr('open')}
                  <ArrowUpRight size={16} />
                </a>
              )}
            </article>
          ))}
        </div>
      </Panel>
      <Panel id="Cash">
        <h2 className={head}>{tr('cash')}</h2>
        {caja ? (
          <>
            <p>
              {tr('balance')} · {money(caja.inicial)}
            </p>
            <p className={caja.minimo.saldo < 0 ? 'font-bold text-rose-700' : 'font-bold'}>
              {tr('minimum')} · {money(caja.minimo.saldo)} · {date(caja.minimo.fecha)}
            </p>
            {caja.minimo.pagos.map((p, i) => (
              <p key={i}>
                {p.nombre} −{money(p.monto)}
              </p>
            ))}
            <ResponsiveContainer width="100%" height={190}>
              <ComposedChart data={caja.curva}>
                <XAxis
                  dataKey="fecha"
                  tickFormatter={(v) => String(v).slice(5)}
                  fontSize={11}
                  minTickGap={25}
                />
                <YAxis width={52} tickFormatter={axis} fontSize={11} />
                <Tooltip labelFormatter={(v) => date(String(v))} formatter={(v) => money(Number(v))} />
                <ReferenceLine y={0} stroke="#e11d48" />
                <Line
                  dataKey="saldo"
                  name={tr('cash')}
                  stroke="#4f46e5"
                  strokeWidth={2}
                  dot={false}
                  isAnimationActive={false}
                />
              </ComposedChart>
            </ResponsiveContainer>
            <p>{tr('flow')}</p>
          </>
        ) : (
          <a href={'/' + slug + '/configuracion/cuentas'} className="text-indigo-700">
            {tr('cuentas')}
          </a>
        )}
        <p>
          {tr('due')} {money(r.pendientes.cobros)} · {tr('fees')} {money(r.pendientes.comisiones)}
        </p>
      </Panel>
      <Simulador r={r} />
    </>
  );
}
export default function ReporteRumbo({ slug }: { slug: string }) {
  const { tr, regional } = useText();
  const [demo, toggle] = useState(false);
  const [step, setStep] = useState(-1);
  const start = useRef<HTMLButtonElement>(null);
  const move = (i: number) => {
    setStep(i);
    if (i < 0) {
      start.current?.focus({ preventScroll: true });
      start.current?.scrollIntoView({ block: 'nearest' });
    }
  };
  useEffect(() => {
    if (step < 0) return;
    const escape = (e: KeyboardEvent) => {
      if (e.key === 'Escape') move(-1);
    };
    window.addEventListener('keydown', escape);
    return () => window.removeEventListener('keydown', escape);
  }, [step]);

  const query = useDatos<Informe>(demo ? '' : '/ingresos/reportes/proyeccion');
  const u = regional.moneda === 'COP' ? 1000 : 1;
  const r = demo ? ejemplo(u, tr('rent')) : query.data;
  return (
    <div className="space-y-4 text-sm text-slate-600 min-w-0">
      <div className="flex flex-wrap justify-between items-center gap-2">
        <h2 className="flex items-center gap-2 font-bold text-indigo-800 text-xl">
          <Compass />
          {tr('title')}
        </h2>
        <div className="flex flex-wrap gap-2">
          <button
            ref={start}
            className="bg-indigo-600 text-white rounded-lg px-3 py-2 font-semibold hover:bg-indigo-700"
            onClick={() => {
              toggle(true);
              move(0);
            }}
          >
            <Play className="inline mr-1" size={14} />
            {tr('guided')}
          </button>
          <button
            className={btn}
            onClick={() => {
              move(-1);
              toggle(!demo);
            }}
          >
            {tr(demo ? 'exit' : 'demo')}
          </button>
        </div>
      </div>
      {demo && step < 0 && <p className="bg-amber-50 text-amber-900 p-3 rounded-xl">{tr('sample')}</p>}
      {r?.datosFaltantes
        .filter((k) => k !== 'cuentas' || r.estado === 'aprendiendo')
        .map((k) => (
          <a key={k} className="block text-indigo-700 underline" href={'/' + slug + '/' + links[k]}>
            {tr(k)}
          </a>
        ))}
      <div className={step >= 0 ? 'grid lg:grid-cols-[18rem_minmax(0,1fr)] gap-4 items-start' : 'space-y-4'}>
        {step >= 0 && <Guia step={step} move={move} />}
        <VisibleStep.Provider value={steps[step]}>
          {!r ? (
            <Espera {...query} />
          ) : r.estado === 'aprendiendo' ? (
            <p className={box}>{tr('learn')}</p>
          ) : (
            <Pronostico key={'modelo' + demo} r={r} demo={demo} slug={slug} />
          )}
          <Clientes
            key={String(demo)}
            demo={demo}
            hoy={r?.hoy || bogotaToday(undefined, regional.timezone)}
            u={u}
            slug={slug}
          />
        </VisibleStep.Provider>
      </div>
      <p className="text-xs">{tr('note')}</p>
    </div>
  );
}
