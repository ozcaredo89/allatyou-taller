import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';

interface Session {
  id: string;
  estado: 'escalado' | 'humano' | 'cerrado';
  resumen: string;
  escalado_en: string;
  primera_respuesta_humana_en: string | null;
}

interface Message {
  id: string;
  autor: 'cliente' | 'bot' | 'asesor';
  contenido: string;
}

interface Records {
  clientes: { id: string; nombre_completo: string; telefono: string }[];
  vehiculos: { id: string; placa: string; marca: string; linea: string; cliente_id: string | null }[];
}

interface Thread {
  mensajes: Message[];
  contacto: { telefono?: string; nombre?: string };
  vehiculo: { vin?: string; placa?: string; marca?: string; linea?: string; modelo?: string;
    placa_emirato?: string; placa_codigo?: string; placa_numero?: string };
  cliente_id: string | null;
  vehiculo_id: string | null;
}

function ChatRecords({ id, thread }: { id: string; thread: Thread }) {
  const { t } = useTranslation();
  const [records, setRecords] = useState<Records>({ clientes: [], vehiculos: [] });
  const [client, setClient] = useState(thread.cliente_id ?? '');
  const [vehicle, setVehicle] = useState(thread.vehiculo_id ?? '');
  const [status, setStatus] = useState<'saved' | 'error' | null>(null);
  const [busy, setBusy] = useState(false);
  const [phone, setPhone] = useState(thread.contacto.telefono ?? '');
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

  return <details className="space-y-3 rounded border p-3">
    <summary>{t('asesor.records')}</summary>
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
      setStatus('saved');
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
    {status === 'saved' && <p role="status">{t('asesor.saved')}</p>}
  </details>;
}

export default function BandejaAsesor() {
  const { t } = useTranslation();
  const [sessions, setSessions] = useState<Session[]>([]);
  const [id, setId] = useState('');
  const [messages, setMessages] = useState<Message[]>([]);
  const [thread, setThread] = useState<Thread | null>(null);
  const [reply, setReply] = useState('');
  const [error, setError] = useState(false);
  const [busy, setBusy] = useState(false);

  const loadSessions = async () => {
    const { data } = await api.get<Session[]>('/ai/admin/bandeja');
    setSessions(data);
  };

  useEffect(() => {
    let active = true;
    let pending = false;
    async function refresh() {
      if (pending) return;
      pending = true;
      try {
        const { data } = await api.get<Session[]>('/ai/admin/bandeja');
        if (active) setSessions(data);
        if (id) {
          const { data } = await api.get<Thread>('/ai/admin/bandeja/' + id);
          if (active) { setThread(data); setMessages(data.mensajes); }
        }
      } catch { if (active) setError(true); }
      finally { pending = false; }
    }
    void refresh();
    const timer = setInterval(() => { if (!document.hidden) void refresh(); }, 5000);
    return () => { active = false; clearInterval(timer); };
  }, [id]);

  async function action(kind: 'responder' | 'cerrar') {
    if (!id || busy) return;
    setBusy(true);
    setError(false);
    try {
      if (kind === 'responder') {
        const { data } = await api.post<Message>('/ai/admin/bandeja/' + id + '/responder', { contenido: reply });
        setMessages(previous => previous.some(message => message.id === data.id) ? previous : [...previous, data]);
        setReply('');
      } else {
        await api.post('/ai/admin/bandeja/' + id + '/cerrar');
        setId('');
        setThread(null);
        setMessages([]);
        setReply('');
      }
      await loadSessions();
    } catch { setError(true); } finally { setBusy(false); }
  }

  const selected = sessions.find(session => session.id === id);
  const minutes = selected?.primera_respuesta_humana_en
    ? Math.floor((Date.parse(selected.primera_respuesta_humana_en) - Date.parse(selected.escalado_en)) / 60000)
    : null;

  return (
    <section>
      <h1 className="text-2xl font-bold">{t('asesor.title')}</h1>
      {error && <p role="alert">{t('asesor.error')}</p>}
      <div className="grid gap-6 md:grid-cols-[1fr_2fr]">
        <ul className="space-y-2">
          {sessions.map(session => <li key={session.id}>
            <button type="button" className="w-full rounded border p-3 text-left" onClick={() => {
              if (id !== session.id) { setMessages([]); setThread(null); setReply(''); setId(session.id); }
            }}>{session.resumen || t('asesor.thread')}</button>
          </li>)}
          {!sessions.length && <li>{t('asesor.empty')}</li>}
        </ul>
        {selected && <div className="space-y-4">
          {minutes !== null && <p>{t('asesor.first', { minutes })}</p>}
          {thread && <ChatRecords key={id} id={id} thread={thread} />}
          <ul className="space-y-2">
            {messages.map(message => <li key={message.id} className="rounded border p-3 whitespace-pre-wrap">{message.contenido}</li>)}
          </ul>
          <form onSubmit={event => { event.preventDefault(); void action('responder'); }}>
            <label className="grid gap-2">
              {t('asesor.reply')}
              <textarea className="rounded border p-2" value={reply} maxLength={4000} onChange={event => setReply(event.target.value)} />
            </label>
            <div className="flex gap-3 py-2">
              <button type="submit" disabled={busy || !reply.trim()}>{t('asesor.send')}</button>
              <button type="button" disabled={busy} onClick={() => void action('cerrar')}>{t('asesor.close')}</button>
            </div>
          </form>
        </div>}
      </div>
    </section>
  );
}
