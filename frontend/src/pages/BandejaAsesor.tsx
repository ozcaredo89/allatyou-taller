import { generarLinkWhatsApp } from '../utils/whatsapp';
import { useEffect, useRef, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Link, useParams } from 'react-router-dom';
import { isAxiosError } from 'axios';
import api from '../services/api';
import { nivelesGasolina } from '../utils/nivelesGasolina';
import { Loader2 } from 'lucide-react';
import ModalConfirmacion from '../components/ModalConfirmacion';
import { displayLocale } from '../i18n';
import { useRegional } from '../utils/regional';

interface Session {
  id: string;
  estado: 'bot' | 'escalado' | 'humano' | 'cerrado';
  resumen: string;
  vencida: boolean;
  tomado_por: string | null;
  asesor_email: string | null;
  escalado_en: string | null;
  primera_respuesta_humana_en: string | null;
  placa: string | null;
  contacto_nombre: string | null;
  ultimo_mensaje: string;
  ingreso_id: string | null;
}

interface Summary {
  pendientes: number;
  tomadas_por_asesor_hoy: number;
  escaladas_por_cliente_hoy: number;
  perdidas_30d: number;
  tiempo_promedio_respuesta_seg: number | null;
  peor_tiempo_respuesta_seg: number | null;
}

interface Message {
  id: string;
  autor: 'cliente' | 'bot' | 'asesor';
  contenido: string;
  created_at: string;
}

interface Records {
  clientes: { id: string; nombre_completo: string; telefono: string }[];
  vehiculos: { id: string; placa: string; marca: string; linea: string; cliente_id: string | null }[];
}

interface Thread extends Pick<Session, 'estado' | 'vencida' | 'tomado_por' | 'asesor_email'> {
  mensajes: Message[];
  contacto: { telefono?: string; nombre?: string; whatsapp_asesor?: string };
  vehiculo: { vin?: string; placa?: string; marca?: string; linea?: string; modelo?: string;
    placa_emirato?: string; placa_codigo?: string; placa_numero?: string };
  cliente_id: string | null;
  vehiculo_id: string | null;
  ingreso_id: string | null;
  placa_vinculada: string | null;
}

function ChatCheckIn({ id, thread, resumen, onRegistered }: { id: string; thread: Thread; resumen: string; onRegistered: () => void }) {
  const { t } = useTranslation();
  const { slug } = useParams();
  const [key, setKey] = useState<string | null>(null);
  const [motivo, setMotivo] = useState('');
  const [km, setKm] = useState('');
  const [fuel, setFuel] = useState('1/2');
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState(false);
  const [created, setCreated] = useState<string | null>(null);
  const [active, setActive] = useState<string | null>(null);
  const linked = Boolean(thread.cliente_id && thread.vehiculo_id);
  const order = created ?? thread.ingreso_id;
  const orderPath = (orderId: string) => `/${slug}/historial/${orderId}`;
  const plate = thread.placa_vinculada || thread.vehiculo.placa;
  const primary = 'rounded-xl bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50';

  async function submit() {
    if (!key || busy) return;
    setBusy(true);
    setError(false);
    try {
      const { data } = await api.post<{ ingreso_id: string }>(`/ai/admin/bandeja/${id}/ingreso`, {
        motivo_visita: motivo.trim(), kilometraje: km === '' ? undefined : Number(km),
        nivel_gasolina: fuel, idempotency_key: key,
      });
      setCreated(data.ingreso_id);
      setKey(null);
      onRegistered();
    } catch (err) {
      const conflict = isAxiosError(err) && err.response?.status === 409 && err.response.data?.error === 'ingreso_activo'
        ? err.response.data.ingreso_id : null;
      if (typeof conflict === 'string') {
        setActive(conflict);
        setKey(null);
      } else setError(true);
    } finally { setBusy(false); }
  }

  return <div className="space-y-2">
    {order ? <Link className="font-medium underline" to={orderPath(order)}>{t('asesor.ingreso.view')}</Link>
      : <button type="button" className={primary} disabled={!linked}
          aria-describedby={!linked ? 'chat-ingreso-help' : undefined} onClick={() => {
            setMotivo(resumen); setKm(''); setFuel('1/2'); setActive(null); setError(false); setKey(crypto.randomUUID());
          }}>{t('asesor.ingreso.action')}</button>}
    {!order && !linked && <p id="chat-ingreso-help">{t('asesor.ingreso.linkRequired')}</p>}
    {created && <p role="status">{t('asesor.ingreso.saved')}</p>}
    {!order && active && <p role="alert">{t('asesor.ingreso.active')} <Link className="underline" to={orderPath(active)}>
      {t('asesor.ingreso.viewActive')}
    </Link></p>}
    {key && <dialog className="m-auto w-[calc(100%-2rem)] max-w-lg rounded-xl bg-white p-6 text-slate-900 shadow-xl backdrop:bg-slate-900/50"
      aria-labelledby="chat-ingreso-title" ref={node => { if (node && !node.open) node.showModal(); }}
      onCancel={event => { event.preventDefault(); if (!busy) setKey(null); }}>
      <h2 id="chat-ingreso-title" className="mb-4 text-xl font-bold">{t('asesor.ingreso.title', { plate })}</h2>
      <form className="space-y-4" onSubmit={event => { event.preventDefault(); void submit(); }}>
        <label className="grid gap-1">{t('nuevo_ingreso.motivo_label')}
          <textarea className="rounded border p-2" rows={3} required value={motivo} onChange={e => setMotivo(e.target.value)} />
        </label>
        <div className="grid grid-cols-2 gap-3">
          <label className="grid gap-1">{t('asesor.ingreso.mileage')}
            <input className="min-w-0 rounded border p-2" type="number" min={0} max={2147483647} value={km} onChange={e => setKm(e.target.value)} />
          </label>
          <label className="grid gap-1">{t('nuevo_ingreso.gasOLINA_label')}
            <select className="min-w-0 rounded border p-2" value={fuel} onChange={e => setFuel(e.target.value)}>
              {nivelesGasolina.map(nivel => <option key={nivel} value={nivel}>
                {nivel === 'Reserva' ? t('asesor.ingreso.reserve') : nivel === 'Lleno' ? t('asesor.ingreso.full') : nivel}
              </option>)}
            </select>
          </label>
        </div>
        {error && <p role="alert">{t('asesor.ingreso.error')}</p>}
        <div className="flex justify-end gap-3">
          <button type="button" disabled={busy} onClick={() => setKey(null)}>{t('asesor.ingreso.cancel')}</button>
          <button type="submit" className={primary} disabled={busy || !motivo.trim()}>{t('asesor.ingreso.action')}</button>
        </div>
      </form>
    </dialog>}
  </div>;
}

function ChatRecords({ id, thread, onSaved }: { id: string; thread: Thread; onSaved: () => void }) {
  const { t } = useTranslation();
  const [records, setRecords] = useState<Records>({ clientes: [], vehiculos: [] });
  const [client, setClient] = useState(thread.cliente_id ?? '');
  const [vehicle, setVehicle] = useState(thread.vehiculo_id ?? '');
  const [status, setStatus] = useState<'error' | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(thread.contacto.whatsapp_asesor ?? thread.contacto.telefono ?? '');
  const [plate, setPlate] = useState(thread.vehiculo.placa ?? '');
  const [vin, setVin] = useState(thread.vehiculo.vin ?? '');
  const [name, setName] = useState(thread.contacto.nombre ?? '');
  const [document, setDocument] = useState('');
  const [make, setMake] = useState(thread.vehiculo.marca ?? '');
  const [model, setModel] = useState(thread.vehiculo.linea ?? '');
  const [year, setYear] = useState(thread.vehiculo.modelo ?? '');

  async function run(operation: () => Promise<void>) {
    setBusy(true);
    setStatus(null);
    try { await operation(); } catch { setStatus('error'); } finally { setBusy(false); }
  }

  return <div className="space-y-3">
    <div className="grid gap-2 sm:grid-cols-2">
      <label>{t('asesor.phone')} <input className="w-full rounded border" value={phone} onChange={e => setPhone(e.target.value)} /></label>
      <label>{t('asesor.plate')} <input className="w-full rounded border" value={plate} onChange={e => setPlate(e.target.value)} /></label>
      <label>{t('asesor.vin')} <input className="w-full rounded border" value={vin} onChange={e => setVin(e.target.value)} /></label>
    </div>
    <button type="button" disabled={busy} onClick={() => void run(async () => {
      const { data } = await api.get<Records>('/ai/admin/bandeja/coincidencias', { params: { telefono: phone, placa: plate, vin } });
      setRecords(data);
    })}>{t('asesor.search')}</button>
    <div className="grid gap-2 sm:grid-cols-2">
      <label>{t('asesor.client')} <select className="w-full rounded border" value={client} onChange={e => { setClient(e.target.value); setVehicle(''); }}>
        <option value="">{t('asesor.select')}</option>
        {client && !records.clientes.some(item => item.id === client) && <option value={client}>{t('asesor.linked')}</option>}
        {records.clientes.map(item => <option value={item.id} key={item.id}>{item.nombre_completo}</option>)}
      </select></label>
      <label>{t('asesor.vehicle')} <select className="w-full rounded border" value={vehicle} onChange={e => setVehicle(e.target.value)}>
        <option value="">{t('asesor.select')}</option>
        {vehicle && !records.vehiculos.some(item => item.id === vehicle) && <option value={vehicle}>{t('asesor.linked')}</option>}
        {records.vehiculos.filter(item => !client || item.cliente_id === client).map(item => <option value={item.id} key={item.id}>{item.placa} · {item.marca} {item.linea}</option>)}
      </select></label>
    </div>
    <button type="button" disabled={busy || (!client && !vehicle)} onClick={() => void run(async () => {
      await api.put(`/ai/admin/bandeja/${id}/vinculo`, { cliente_id: client || null, vehiculo_id: vehicle || null });
      onSaved();
    })}>{t('asesor.link')}</button>
    <div className="grid gap-2 sm:grid-cols-2">
      <label>{t('asesor.name')} <input className="w-full rounded border" value={name} onChange={e => setName(e.target.value)} /></label>
      <label>{t('asesor.document')} <input className="w-full rounded border" value={document} onChange={e => setDocument(e.target.value)} /></label>
      <button type="button" disabled={busy || !document.trim() || !name.trim()} onClick={() => void run(async () => {
        const { data } = await api.post<Records['clientes'][number]>('/clientes', { documento: document.trim(), nombre_completo: name.trim(), telefono: phone.trim() });
        setRecords(current => ({ ...current, clientes: [...current.clientes, data] }));
        setClient(data.id);
        setVehicle('');
      })}>{t('asesor.createClient')}</button>
      <label>{t('asesor.make')} <input className="w-full rounded border" value={make} onChange={e => setMake(e.target.value)} /></label>
      <label>{t('asesor.model')} <input className="w-full rounded border" value={model} onChange={e => setModel(e.target.value)} /></label>
      <label>{t('asesor.year')} <input className="w-full rounded border" type="number" value={year} onChange={e => setYear(e.target.value)} /></label>
      <button type="button" disabled={busy || !client || !plate.trim() || !make.trim() || !model.trim() || !year} onClick={() => void run(async () => {
        const { data } = await api.post<Records['vehiculos'][number]>('/vehiculos', {
          cliente_id: client, placa: plate.trim(), marca: make.trim(), linea: model.trim(), modelo_anio: Number(year),
          vin: vin.trim(), placa_emirato: thread.vehiculo.placa_emirato, placa_codigo: thread.vehiculo.placa_codigo,
          placa_numero: thread.vehiculo.placa_numero,
        });
        setRecords(current => ({ ...current, vehiculos: [...current.vehiculos, data] }));
        setVehicle(data.id);
      })}>{t('asesor.createVehicle')}</button>
    </div>
    {status === 'error' && <p role="alert">{t('asesor.error')}</p>}
  </div>;
}

const filters = ['pending', 'all', 'unassigned', 'withOrder', 'expired'] as const;
type Filter = typeof filters[number];

function elapsed(from: string, to: number) {
  return Math.max(0, Math.floor((to - Date.parse(from)) / 1000));
}

function duration(seconds: number | null | undefined) {
  if (seconds == null || !Number.isFinite(seconds)) return '—';
  const minutes = Math.floor(seconds / 60);
  const pad = (value: number) => String(value).padStart(2, '0');
  return minutes >= 60 ? `${Math.floor(minutes / 60)}:${pad(minutes % 60)}` : `${minutes}:${pad(seconds % 60)}`;
}

function isPending(session: Session) {
  return !!session.escalado_en && session.estado !== 'cerrado' && !session.primera_respuesta_humana_en;
}

function CaseCard({ session, selected, now, onClick }: {
  session: Session; selected: boolean; now: number; onClick: () => void;
}) {
  const { t } = useTranslation();
  const status = session.vencida && session.escalado_en && !session.primera_respuesta_humana_en ? 'expiredUnanswered'
    : session.vencida ? 'expired' : session.ingreso_id ? 'registered' : session.estado === 'bot' ? 'unassigned'
    : session.estado === 'escalado' && isPending(session) ? 'waiting' : 'attending';
  const colors = {
    registered: 'bg-emerald-100 text-emerald-800', unassigned: 'bg-slate-100 text-slate-700',
    expiredUnanswered: 'bg-red-100 text-red-800', expired: 'bg-slate-100 text-slate-700',
    waiting: 'bg-amber-100 text-amber-900', attending: 'bg-indigo-100 text-indigo-800',
  };
  const waiting = !session.vencida && isPending(session) && session.escalado_en ? elapsed(session.escalado_en, now) : null;
  const answered = session.primera_respuesta_humana_en && session.escalado_en
    ? elapsed(session.escalado_en, Date.parse(session.primera_respuesta_humana_en)) : null;
  const urgency = waiting === null || waiting < 120 ? 'emerald' : waiting <= 600 ? 'amber' : 'red';
  const waitColors = { emerald: 'text-emerald-700', amber: 'text-amber-800', red: 'text-red-700' };

  return <button type="button" aria-current={selected ? 'true' : undefined} onClick={onClick}
    className={`w-full rounded-2xl border p-3.5 text-left shadow-sm ${selected ? 'border-indigo-400 bg-indigo-50 ring-1 ring-indigo-200' : 'border-slate-200 bg-white hover:border-indigo-300'}`}>
    <span className="flex flex-wrap items-center justify-between gap-2">
      <span className={session.placa ? 'rounded-md border border-slate-200 bg-white px-2 py-0.5 font-mono text-sm font-black uppercase tracking-widest' : 'text-sm font-semibold text-slate-600'}>
        {session.placa || t('asesor.noVehicle')}
      </span>
      <span className={`rounded-full px-2 py-0.5 text-xs font-semibold ${colors[status]}`}>{t(`asesor.caseStatus.${status}`)}</span>
    </span>
    {session.contacto_nombre && <span className="mt-2 block truncate text-sm font-semibold">{session.contacto_nombre}</span>}
    <span className="mt-1 line-clamp-2 break-words text-sm text-slate-600">{session.resumen || session.ultimo_mensaje || t('asesor.thread')}</span>
    {waiting !== null && <span className={`mt-2 flex items-center gap-1.5 text-xs font-semibold tabular-nums ${waitColors[urgency]}`}>
      <span aria-hidden="true" className="size-2 rounded-full bg-current" />
      {t('asesor.waitTime', { time: duration(waiting) })}
    </span>}
    {answered !== null && <span className="mt-2 block text-xs font-medium text-slate-600">{t('asesor.answeredIn', { time: duration(answered) })}</span>}
  </button>;
}

export default function BandejaAsesor() {
  const { t } = useTranslation();
  const { regional } = useRegional();
  const [sessions, setSessions] = useState<Session[] | null>(null);
  const [summary, setSummary] = useState<Summary | null>(null);
  const [filter, setFilter] = useState<Filter>('all');
  const [id, setId] = useState('');
  const [thread, setThread] = useState<Thread | null>(null);
  const [reply, setReply] = useState('');
  const [loadError, setLoadError] = useState(false);
  const [threadError, setThreadError] = useState(false);
  const [actionError, setActionError] = useState(false);
  const [busy, setBusy] = useState(false);
  const [recordsOpen, setRecordsOpen] = useState(false);
  const [confirmClose, setConfirmClose] = useState(false);
  const [retry, setRetry] = useState(0);
  const [now, setNow] = useState(Date.now);
  const messageList = useRef<HTMLDivElement>(null);
  const replyField = useRef<HTMLTextAreaElement>(null);
  const selected = sessions?.find(session => session.id === id);
  const estado = thread?.estado ?? selected?.estado;
  const vencida = thread?.vencida ?? selected?.vencida;
  const puedeResponder = !vencida && (estado === 'escalado' || estado === 'humano');
  const whatsapp = thread?.contacto.whatsapp_asesor;
  const linkWhatsApp = whatsapp && /^\+[1-9]\d{7,14}$/.test(whatsapp)
    ? generarLinkWhatsApp(whatsapp, t('asesor.callback.message')) : '';
  const asesorEmail = thread?.asesor_email ?? selected?.asesor_email;
  const responseSeconds = selected?.escalado_en && selected.primera_respuesta_humana_en
    ? elapsed(selected.escalado_en, Date.parse(selected.primera_respuesta_humana_en)) : null;
  const messages = thread?.mensajes ?? [];
  const lastMessageId = messages.at(-1)?.id;
  const date = new Intl.DateTimeFormat(displayLocale(), { dateStyle: 'medium', timeZone: regional.timezone });
  const time = new Intl.DateTimeFormat(displayLocale(), { timeStyle: 'short', timeZone: regional.timezone });

  useEffect(() => {
    const timer = setInterval(() => setNow(Date.now()), 1000);
    return () => clearInterval(timer);
  }, []);

  useEffect(() => {
    const controller = new AbortController();
    async function refresh() {
      if (document.visibilityState !== 'visible') return;
      try {
        const { data } = await api.get<Session[]>('/ai/admin/bandeja', { signal: controller.signal, params: filter === 'expired' ? { vencidas: true } : undefined });
        if (!controller.signal.aborted) { setSessions(data); setLoadError(false); }
      } catch { if (!controller.signal.aborted) setLoadError(true); }
    }
    async function refreshSummary() {
      if (document.visibilityState !== 'visible') return;
      try {
        const { data } = await api.get<Summary>('/ai/admin/bandeja/resumen', { signal: controller.signal });
        if (!controller.signal.aborted && typeof data.pendientes === 'number') setSummary(data);
      } catch { /* The list stays available if summary retrieval fails. */ }
    }
    void refresh();
    void refreshSummary();
    const casesTimer = setInterval(refresh, 5000);
    const summaryTimer = setInterval(refreshSummary, 30_000);
    return () => { controller.abort(); clearInterval(casesTimer); clearInterval(summaryTimer); };
  }, [filter, retry]);

  useEffect(() => {
    if (!id) return;
    const controller = new AbortController();
    async function refresh() {
      if (document.visibilityState !== 'visible') return;
      try {
        const { data } = await api.get<Thread>(`/ai/admin/bandeja/${id}`, { signal: controller.signal });
        if (!controller.signal.aborted) { setThread(data); setThreadError(false); }
      } catch { if (!controller.signal.aborted) setThreadError(true); }
    }
    void refresh();
    const timer = setInterval(refresh, 5000);
    return () => { controller.abort(); clearInterval(timer); };
  }, [id, retry]);

  useEffect(() => {
    const list = messageList.current;
    if (list) list.scrollTop = list.scrollHeight;
  }, [id, lastMessageId]);

  useEffect(() => {
    const field = replyField.current;
    if (!field) return;
    field.style.height = 'auto';
    field.style.height = `${field.scrollHeight}px`;
  }, [reply, id]);

  function select(nextId: string) {
    if (id === nextId || busy) return;
    setThread(null);
    setReply('');
    setThreadError(false);
    setActionError(false);
    setRecordsOpen(false);
    setId(nextId);
  }

  async function action(kind: 'responder' | 'cerrar' | 'tomar') {
    if (!id || busy || (kind === 'responder' && (!reply.trim() || !puedeResponder))) return;
    setBusy(true);
    setActionError(false);
    try {
      if (kind === 'responder') {
        const { data } = await api.post<Message>(`/ai/admin/bandeja/${id}/responder`, { contenido: reply.trim() });
        setThread(previous => previous && !previous.mensajes.some(item => item.id === data.id)
          ? { ...previous, mensajes: [...previous.mensajes, data] } : previous);
        setReply('');
      } else if (kind === 'tomar') {
        const { data } = await api.post<Pick<Session, 'estado' | 'tomado_por' | 'asesor_email'>>('/ai/admin/bandeja/' + id + '/tomar');
        setSessions(current => current?.map(item => item.id === id ? { ...item, ...data } : item) ?? null);
        setThread(current => current && { ...current, ...data });
      } else {
        await api.post(`/ai/admin/bandeja/${id}/cerrar`);
        setSessions(current => current?.filter(item => item.id !== id) ?? []);
        setId('');
        setThread(null);
        setReply('');
        setConfirmClose(false);
      }
      setRetry(value => value + 1);
    } catch { setActionError(true); setConfirmClose(false); } finally { setBusy(false); }
  }

  const visible = (sessions ?? []).filter(session => filter === 'all' || filter === 'expired'
    || (filter === 'pending' && isPending(session))
    || (filter === 'unassigned' && session.estado === 'bot')
    || (filter === 'withOrder' && session.ingreso_id));
  const stats = [
    ['pending', summary?.pendientes ?? (sessions ? sessions.filter(isPending).length : '—')],
    ['average', duration(summary?.tiempo_promedio_respuesta_seg)],
    ['worst', duration(summary?.peor_tiempo_respuesta_seg)],
    ['takenToday', summary?.tomadas_por_asesor_hoy ?? '—'],
    ['escalatedToday', summary?.escaladas_por_cliente_hoy ?? '—'],
    ['lost30d', summary?.perdidas_30d ?? '—'],
  ] as const;
  const retryButton = <button type="button" className="font-semibold text-indigo-700 underline" onClick={() => setRetry(value => value + 1)}>{t('asesor.retry')}</button>;

  return <section className="space-y-4 text-slate-900">
    <div className={id ? 'hidden lg:block' : ''}>
      <h1 className="mb-3 text-3xl font-bold tracking-tight">{t('asesor.title')}</h1>
      <div className="grid grid-cols-3 gap-2 sm:gap-3 xl:grid-cols-6">
        {stats.map(([label, value]) => <div key={label} className="rounded-2xl border border-slate-200 bg-white p-2.5 shadow-sm sm:p-4">
          <p className="text-xs font-medium text-slate-600 sm:text-sm">{t(`asesor.stats.${label}`)}</p>
          <p className="mt-1 text-xl font-bold tabular-nums sm:text-2xl">{value}</p>
        </div>)}
      </div>
    </div>
    <div className="grid gap-4 lg:grid-cols-[360px_minmax(0,1fr)]">
      <aside className={id ? 'hidden lg:block' : ''}>
        <div className="mb-3 flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
          {filters.map(key => <button type="button" key={key} aria-pressed={filter === key}
            onClick={() => {
              if ((filter === 'expired') !== (key === 'expired')) {
                select('');
                setSessions(null);
              }
              setFilter(key);
            }} disabled={busy} className={`rounded-lg px-2 py-2 text-xs font-semibold ${filter === key ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-700'}`}>
            {t(`asesor.filters.${key}`)}
          </button>)}
        </div>
        {loadError && <p role="alert" className="mb-3 rounded-xl bg-red-50 p-3 text-sm text-red-800">{t('asesor.error')} {retryButton}</p>}
        {sessions === null && !loadError && <div role="status" aria-label={t('asesor.loading')} className="space-y-2">
          {[0, 1, 2].map(item => <div key={item} className="h-24 animate-pulse rounded-2xl bg-slate-200" />)}
        </div>}
        {sessions && !visible.length && <p className="rounded-2xl border border-dashed border-slate-300 bg-white p-5 text-sm text-slate-600">
          {filter === 'pending' ? t('asesor.noPending') : t('asesor.empty')}
        </p>}
        <ul className="space-y-2 lg:max-h-[calc(100dvh-17rem)] lg:overflow-y-auto">
          {visible.map(session => <li key={session.id}>
            <CaseCard session={session} selected={session.id === id} now={now} onClick={() => select(session.id)} />
          </li>)}
        </ul>
      </aside>
      {id ? <article className="fixed inset-0 z-[60] flex min-w-0 flex-col bg-white lg:static lg:h-[max(32rem,calc(100dvh-15rem))] lg:rounded-2xl lg:border lg:border-slate-200 lg:shadow-sm">
        <header className="shrink-0 space-y-2 border-b border-slate-200 p-3 sm:p-4">
          <button type="button" className="text-sm font-semibold text-indigo-700 lg:hidden" onClick={() => select('')} disabled={busy}>{t('asesor.back')}</button>
          <h2 className="truncate text-lg font-bold">{selected?.placa || t('asesor.noVehicle')}</h2>
          {responseSeconds !== null && <p className="text-xs text-slate-600 lg:hidden">{t('asesor.answeredIn', { time: duration(responseSeconds) })}</p>}
          {asesorEmail && <p className="text-sm text-slate-600">{t('asesor.assignedTo', { email: asesorEmail })}</p>}
          <div className="flex flex-wrap items-start gap-2 text-sm">
            {estado === 'bot' && !vencida && <button type="button"
              className="flex items-center gap-2 rounded-xl bg-indigo-600 px-3 py-2 font-semibold text-white disabled:opacity-50"
              disabled={!thread || busy} onClick={() => void action('tomar')}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}{t('asesor.takeChat')}
            </button>}
            <button type="button" className="rounded-xl bg-slate-100 px-3 py-2 font-semibold disabled:opacity-50"
              disabled={!thread} onClick={() => setRecordsOpen(true)}>{t('asesor.linkRecords')}</button>
            {linkWhatsApp && <a href={linkWhatsApp} target="_blank" rel="noopener noreferrer"
              className="rounded-xl bg-emerald-100 px-3 py-2 font-semibold text-emerald-900">
              {t('asesor.callback.contact')}
            </a>}
            {thread && puedeResponder && <ChatCheckIn key={id} id={id} thread={thread} resumen={selected?.resumen ?? ''}
              onRegistered={() => setRetry(value => value + 1)} />}
            <button type="button" className="rounded-xl px-3 py-2 font-semibold text-red-700 hover:bg-red-50"
              disabled={busy} onClick={() => setConfirmClose(true)}>{t('asesor.closeCase')}</button>
          </div>
        </header>
        <div ref={messageList} className="min-h-0 flex-1 overflow-y-auto bg-slate-50 p-3 sm:p-5">
          {threadError && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t('asesor.error')} {retryButton}</p>}
          {!thread && !threadError && <div role="status" aria-label={t('asesor.loading')} className="h-16 w-2/3 animate-pulse rounded-2xl bg-slate-200" />}
          <ol className="space-y-2">
            {messages.map((message, index) => {
              const messageDate = message.created_at ? new Date(message.created_at) : null;
              const day = messageDate ? date.format(messageDate) : '';
              const previous = messages[index - 1]?.created_at;
              const newDay = day && (!previous || date.format(new Date(previous)) !== day);
              const bubble = message.autor === 'asesor' ? 'ml-auto bg-indigo-600 text-white'
                : message.autor === 'bot' ? 'border border-slate-200 bg-white' : 'bg-slate-200 text-slate-900';
              return <li key={message.id}>
                {newDay && <p className="my-3 text-center text-xs font-medium text-slate-500">{day}</p>}
                <div className={`w-fit max-w-[88%] break-words rounded-2xl px-3 py-2 text-sm ${bubble}`}>
                  {message.autor === 'bot' && <p className="mb-1 text-xs font-semibold text-slate-500">{t('asesor.bot')}</p>}
                  <p className="whitespace-pre-wrap">{message.contenido}</p>
                  {messageDate && <time className="mt-1 block text-right text-xs opacity-80" dateTime={message.created_at}>{time.format(messageDate)}</time>}
                </div>
              </li>;
            })}
          </ol>
        </div>
        <form className="shrink-0 border-t border-slate-200 bg-white p-3 sm:p-4" onSubmit={event => { event.preventDefault(); void action('responder'); }}>
          {actionError && <p role="alert" className="mb-2 text-red-700">{t('asesor.error')}</p>}
          <label className="mb-1 block text-sm font-medium" htmlFor="advisor-reply">{t('asesor.reply')}</label>
          <div className="flex items-end gap-2">
            <textarea ref={replyField} id="advisor-reply" rows={1} className="max-h-36 min-h-11 min-w-0 flex-1 resize-none rounded-xl border border-slate-300 p-2.5"
              value={reply} maxLength={4000} disabled={!thread || !puedeResponder}
              onChange={event => setReply(event.target.value)} onKeyDown={event => {
                if (event.key === 'Enter' && !event.shiftKey && !event.nativeEvent.isComposing) {
                  event.preventDefault();
                  void action('responder');
                }
              }} />
            <button type="submit" className="flex min-h-11 items-center gap-2 rounded-xl bg-indigo-600 px-3 text-sm font-semibold text-white disabled:opacity-50"
              disabled={busy || !reply.trim() || !thread || !puedeResponder}>
              {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}{t('asesor.send')}
            </button>
          </div>
        </form>
        <ModalConfirmacion isOpen={confirmClose} loading={busy} onClose={() => setConfirmClose(false)}
          onConfirm={() => void action('cerrar')} title={t('asesor.closeCase')} description={t('asesor.closeDescription')}
          confirmText={t('asesor.closeCase')} cancelText={t('asesor.ingreso.cancel')} tipo="warning">
          <p className="rounded-2xl border border-slate-100 bg-slate-50 p-4 text-sm">{selected?.placa || selected?.resumen || t('asesor.noVehicle')}</p>
        </ModalConfirmacion>
      </article> : <p className="hidden rounded-2xl border border-dashed border-slate-300 bg-white p-8 text-center text-slate-600 lg:block">{t('asesor.selectCase')}</p>}
    </div>
    {recordsOpen && thread && <dialog ref={node => { if (node && !node.open) node.showModal(); }}
      aria-label={t('asesor.linkRecords')} onCancel={() => setRecordsOpen(false)}
      className="m-auto max-h-[90dvh] w-[calc(100%-2rem)] max-w-xl rounded-3xl border border-slate-100 bg-white p-4 shadow-2xl backdrop:bg-slate-950/50 sm:p-6">
      <div className="mb-3 flex items-center justify-between gap-3">
        <h2 className="text-lg font-bold">{t('asesor.linkRecords')}</h2>
        <button type="button" className="font-semibold text-indigo-700" onClick={() => setRecordsOpen(false)}>{t('asesor.done')}</button>
      </div>
      <ChatRecords key={id} id={id} thread={thread} onSaved={() => { setRecordsOpen(false); setRetry(value => value + 1); }} />
    </dialog>}
  </section>;
}
