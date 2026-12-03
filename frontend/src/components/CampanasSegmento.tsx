import { useEffect, useState } from 'react';
import { Loader2, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { useRegional } from '../utils/regional';
import { displayLocale } from '../i18n';
import { generarLinkWhatsApp } from '../utils/whatsapp';
import ModalConfirmacion from './ModalConfirmacion';

const base = '/crm/campanas';
const campos = ['marcas', 'lineas', 'anio_min', 'anio_max', 'atendidos_desde', 'atendidos_hasta', 'servicio_contiene', 'sin_visita_desde'] as const;
type Campo = typeof campos[number];
type Filtros = Partial<Record<Campo, string>>;
type Segmento = Partial<Record<Campo, string | number | string[]>>;
type Objetivo = 'mantenimiento' | 'oferta' | 'reactivacion';
type Estado = 'borrador' | 'aprobada' | 'enviada' | 'cancelada';
interface Persona { cliente_id: string; nombre: string | null; vehiculo: string }
interface Destinatario extends Persona { telefono: string | null; estado: 'pendiente' | 'enviado' | 'descartado' }
interface Conteo { nombre: string; total: number }
interface Preview {
  total: number; excluidos_no_contactar: number; sin_telefono: number; muestra: Persona[];
  resumen: { marcas: Conteo[]; modelos: Conteo[]; servicio: string | null };
}
interface Sugerencia { marca: string; servicio: string | null; total: number; segmento: Segmento }
interface Campana { id: string; nombre: string; segmento: Segmento; mensaje: string; copy_redes: string | null; estado: Estado }
interface Detalle extends Campana { destinatarios: Destinatario[]; redaccion_solicitada: boolean; redacciones_restantes?: number }
const MAX_REDACCIONES = 3;
const variables = ['nombre', 'vehiculo', 'taller', 'oferta'] as const;
interface Historial extends Campana { created_at: string; aprobada_email: string | null; total: number; enviados: number }

const tarjeta = 'rounded-2xl border border-slate-200 bg-white p-4 shadow-sm sm:p-5';
const campo = 'w-full rounded-xl border border-slate-300 px-3 py-2 text-sm';
const principal = 'inline-flex items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white disabled:opacity-50';
const secundario = 'inline-flex items-center justify-center gap-2 rounded-xl border border-slate-200 bg-white px-4 py-2 text-sm font-semibold text-slate-700 disabled:opacity-50';

function filtrosUI(segmento: Segmento): Filtros {
  return Object.fromEntries(Object.entries(segmento).map(([key, val]) => [key, Array.isArray(val) ? val.join(', ') : String(val)]));
}

function telefonoInternacional(telefono: string, emiratos: boolean) {
  const digitos = telefono.replace(/\D/g, '');
  if (!digitos) return '';
  if (telefono.trim().startsWith('+')) return '+' + digitos;
  if (digitos.startsWith('00')) return '+' + digitos.slice(2);
  if (emiratos) return '+971' + (digitos.startsWith('971') ? digitos.slice(3) : digitos.replace(/^0/, ''));
  return digitos;
}

export default function CampanasSegmento() {
  const { t } = useTranslation();
  const { empresaNombre } = useAuth();
  const { regional } = useRegional();
  const [paso, setPaso] = useState(1);
  const [id, setId] = useState<string>();
  const [filtros, setFiltros] = useState<Filtros>({});
  const [preview, setPreview] = useState<Preview>();
  const [sugerencias, setSugerencias] = useState<Sugerencia[]>([]);
  const [historial, setHistorial] = useState<Historial[]>([]);
  const [objetivo, setObjetivo] = useState<Objetivo>('mantenimiento');
  const [nombre, setNombre] = useState('');
  const [mensaje, setMensaje] = useState('');
  const [oferta, setOferta] = useState('');
  const [copy, setCopy] = useState<string | null>(null);
  const [restantes, setRestantes] = useState(MAX_REDACCIONES);
  const redactada = restantes < MAX_REDACCIONES;
  // Los textos se guardan con variables canónicas ({nombre}…) y se muestran en el idioma de la interfaz ({name}…).
  const token = (clave: typeof variables[number]) => t('campanas.tokens.' + clave);
  const aVista = (texto: string) => texto.replace(/\{(nombre|vehiculo|taller|oferta)\}/g, (_m, clave: typeof variables[number]) => '{' + token(clave) + '}');
  const aCanonico = (texto: string) => variables.reduce(
    (acumulado, clave) => acumulado.replaceAll('{' + token(clave) + '}', '{' + clave + '}'), texto);
  const [fuente, setFuente] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [cargando, setCargando] = useState(true);
  const [errorPreview, setErrorCampanaPreview] = useState(false);
  const [estadoAccion, setEstadoAccion] = useState<'' | 'error' | 'empty' | 'popup'>('');
  const [confirmar, setConfirmar] = useState(false);
  const [detalle, setDetalle] = useState<Detalle>();
  const [copiado, setCopiado] = useState(false);

  const segmento = filtrosUIParaAPI(filtros);

  useEffect(() => {
    let activo = true;
    void api.get<Sugerencia[]>(base + '/sugerencias').then(({ data }) => {
      if (activo) setSugerencias(data);
    }).catch(() => { if (activo) setEstadoAccion('error'); });
    void api.get<Historial[]>(base).then(({ data }) => {
      if (activo) setHistorial(data);
    }).catch(() => { if (activo) setEstadoAccion('error'); });
    return () => { activo = false; };
  }, []);

  useEffect(() => {
    if (paso === 3) return;
    const controller = new AbortController();
    const timer = setTimeout(() => {
      void api.post<Preview>(base + '/segmento/vista-previa', filtrosUIParaAPI(filtros), { signal: controller.signal })
        .then(({ data }) => { if (!controller.signal.aborted) setPreview(data); })
        .catch(() => { if (!controller.signal.aborted) setErrorCampanaPreview(true); })
        .finally(() => { if (!controller.signal.aborted) setCargando(false); });
    }, 250);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [filtros, paso]);

  function cambiar(segmentoNuevo: Filtros) {
    setPreview(undefined);
    setCargando(true);
    setErrorCampanaPreview(false);
    setFiltros(segmentoNuevo);
  }

  async function ejecutar(accion: () => Promise<void>) {
    setEstadoAccion('');
    setOcupado(true);
    try { await accion(); }
    catch (err) {
      const response = (err as { response?: { data?: { error?: string } } }).response;
      setEstadoAccion(response?.data?.error === 'segmento_vacio' ? 'empty' : 'error');
    } finally { setOcupado(false); }
  }

  async function actualizarHistorial() {
    const { data } = await api.get<Historial[]>(base);
    setHistorial(data);
  }

  async function redactar() {
    const draftId = id ?? crypto.randomUUID();
    setId(draftId);
    await ejecutar(async () => {
      const { data } = await api.post<{ mensaje: string; copy_redes: string | null; fuente: string; restantes?: number }>(base + '/borrador', { id: draftId, objetivo, segmento });
      setMensaje(data.mensaje);
      setCopy(data.copy_redes);
      setRestantes(data.restantes ?? 0);
      setFuente(data.fuente);
      await actualizarHistorial();
    });
  }

  const final = mensaje.replaceAll('{oferta}', () => oferta.trim() || '{oferta}');
  const copyFinal = copy?.trim()
    ? copy.replaceAll('{oferta}', () => oferta.trim() || '{oferta}').replaceAll('{taller}', () => empresaNombre)
    : null;
  const mensajeValido = Boolean(nombre.trim() && final.trim() && final.length <= 400 && !final.includes('{oferta}') &&
    (!copyFinal || (copyFinal.length <= 300 && !copyFinal.includes('{oferta}'))));
  const pideOferta = mensaje.includes('{oferta}') || Boolean(copy?.includes('{oferta}'));

  async function aprobar() {
    await ejecutar(async () => {
      const draftId = id ?? crypto.randomUUID();
      setId(draftId);
      await api.post(base, { id: draftId, segmento, nombre, mensaje: final, copy_redes: copyFinal });
      await api.post(base + '/' + draftId + '/aprobar');
      setConfirmar(false);
      await abrirCampana(draftId);
      await actualizarHistorial();
    });
  }

  function personalizar(texto: string, persona?: Persona) {
    const valores = { nombre: persona?.nombre || t('campanas.sampleName'), vehiculo: persona?.vehiculo || t('campanas.sampleVehicle'), taller: empresaNombre };
    return texto.replace(/\{(nombre|vehiculo|taller)\}/g, (_match, key: keyof typeof valores) => valores[key]);
  }

  async function abrirCampana(campanaId: string) {
    const { data } = await api.get<Detalle>(base + '/' + campanaId);
    setCopiado(false);
    setId(data.id);
    if (data.estado !== 'borrador') {
      setDetalle(data);
      setPaso(3);
      return;
    }
    setDetalle(undefined);
    cambiar(filtrosUI(data.segmento));
    setNombre(data.nombre);
    setMensaje(data.mensaje);
    setOferta('');
    setCopy(data.copy_redes);
    setRestantes(data.redacciones_restantes ?? (data.redaccion_solicitada ? 0 : MAX_REDACCIONES));
    setFuente('');
    setPaso(2);
  }

  function nuevaCampana() {
    setId(undefined);
    setDetalle(undefined);
    setNombre('');
    setMensaje('');
    setOferta('');
    setCopy(null);
    setFuente('');
    setObjetivo('mantenimiento');
    setRestantes(MAX_REDACCIONES);
    setEstadoAccion('');
    cambiar({});
    setPaso(1);
  }

  function enviar(persona: Destinatario) {
    if (!detalle || !persona.telefono || ocupado) return;
    const telefono = telefonoInternacional(persona.telefono, regional.moneda === 'AED');
    if (!telefono) return;
    const popup = window.open('about:blank', '_blank');
    if (!popup) { setEstadoAccion('popup'); return; }
    popup.opener = null;
    const url = generarLinkWhatsApp(telefono, personalizar(detalle.mensaje, persona));
    const campanaId = detalle.id;
    void ejecutar(async () => {
      try {
        const { data } = await api.post<{ abrir_whatsapp: boolean }>(base + '/' + campanaId + '/destinatarios/' + persona.cliente_id + '/enviado');
        if (data.abrir_whatsapp) popup.location.href = url;
        else popup.close();
        await abrirCampana(campanaId);
        await actualizarHistorial();
      } catch (err) {
        if (!popup.closed) {
          try { if (popup.location.href === 'about:blank') popup.close(); } catch { /* WhatsApp ya está abierto. */ }
        }
        throw err;
      }
    });
  }

  const enviadas = detalle?.destinatarios.filter(persona => persona.estado === 'enviado').length ?? 0;
  const fecha = new Intl.DateTimeFormat(displayLocale(), { dateStyle: 'medium', timeZone: regional.timezone });
  const spinner = <Loader2 size={16} className="animate-spin" aria-hidden="true" />;

  return <div className="space-y-5">
    <div className="flex flex-wrap items-center justify-between gap-3">
      <h2 className="text-lg font-bold text-slate-900">{t('campanas.title')}</h2>
      <button type="button" className={secundario} disabled={ocupado} onClick={nuevaCampana}>{t('campanas.new')}</button>
    </div>
    <ol className="grid grid-cols-3 gap-2 text-xs sm:text-sm">
      {(['segment', 'message', 'approve'] as const).map((key, index) => (
        <li key={key} aria-current={paso === index + 1 ? 'step' : undefined}
          className={paso === index + 1 ? 'rounded-xl bg-indigo-100 p-2 font-semibold text-indigo-800' : 'rounded-xl bg-slate-100 p-2 text-slate-600'}>
          {t('campanas.' + key)}
        </li>
      ))}
    </ol>
    {estadoAccion && <p role="alert" className="rounded-xl bg-red-50 p-3 text-sm text-red-800">{t('campanas.' + estadoAccion)}</p>}

    {paso === 1 && <section className={tarjeta} aria-label={t('campanas.segment')}>
      {sugerencias.length > 0 && <div className="mb-4 grid gap-2 sm:grid-cols-3">
        {sugerencias.map(sugerencia => <button type="button" className={secundario} key={sugerencia.marca}
          onClick={() => { cambiar(filtrosUI(sugerencia.segmento)); setNombre(sugerencia.marca); }}>
          {t('campanas.suggestion', { count: sugerencia.total, brand: sugerencia.marca })}
          {sugerencia.servicio && <span className="text-slate-500">{t('campanas.services.' + sugerencia.servicio)}</span>}
        </button>)}
      </div>}
      <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-4">
        {campos.map(key => <label key={key} className="grid gap-1 text-sm font-medium text-slate-700">
          {t('campanas.filters.' + key)}
          <input className={campo} type={key.startsWith('anio_') ? 'number' : key.startsWith('atendidos_') || key === 'sin_visita_desde' ? 'date' : 'text'}
            maxLength={key === 'servicio_contiene' ? 100 : 400} value={filtros[key] ?? ''}
            onChange={event => cambiar({ ...filtros, [key]: event.target.value })} />
        </label>)}
      </div>
      <div className="my-4 space-y-2 text-sm" role="status">
        {cargando && <span className="flex items-center gap-2">{spinner}{t('campanas.loading')}</span>}
        {errorPreview && <p className="text-red-800">{t('campanas.previewError')}</p>}
        {preview && <>
          <p className="font-semibold text-slate-900">{t('campanas.counts', { count: preview.total, excluded: preview.excluidos_no_contactar, missing: preview.sin_telefono })}</p>
          <Resumen preview={preview} />
        </>}
      </div>
      <button type="button" className={principal} disabled={!preview?.total || cargando} onClick={() => setPaso(2)}>{t('campanas.continue')}</button>
    </section>}

    {paso === 2 && <section className={tarjeta} aria-label={t('campanas.message')}>
      <div className="grid gap-3 sm:grid-cols-2">
        <label className="grid gap-1 text-sm font-medium text-slate-700">{t('campanas.name')}
          <input className={campo} value={nombre} maxLength={120} onChange={event => setNombre(event.target.value)} />
        </label>
        <label className="grid gap-1 text-sm font-medium text-slate-700">{t('campanas.goal')}
          <select className={campo} value={objetivo} disabled={ocupado} onChange={event => setObjetivo(event.target.value as Objetivo)}>
            {(['mantenimiento', 'oferta', 'reactivacion'] as const).map(key => <option key={key} value={key}>{t('campanas.goals.' + key)}</option>)}
          </select>
        </label>
      </div>
      <button type="button" className={principal + ' my-3'} disabled={restantes === 0 || ocupado || !preview?.total} onClick={() => void redactar()}>
        {ocupado ? spinner : <Sparkles size={16} aria-hidden="true" />}
        {redactada ? t('campanas.regenerate', { count: restantes }) : t('campanas.draft')}
      </button>
      {fuente === 'plantilla' && <p role="status" className="mb-2 text-sm text-slate-600">{t('campanas.template')}</p>}
      {redactada && restantes === 0 && <p className="mb-2 text-sm text-slate-600">{t('campanas.noDrafts')}</p>}
      <label className="grid gap-1 text-sm font-medium text-slate-700">{t('campanas.text')}
        <textarea className={campo} rows={4} maxLength={400} value={aVista(mensaje)} onChange={event => setMensaje(aCanonico(event.target.value))} />
      </label>
      <p className="mt-1 text-xs text-slate-600">{t('campanas.characters', { count: final.length })}</p>
      {pideOferta && <label className="mt-3 grid gap-1 text-sm font-medium text-slate-700">
        {t('campanas.offer')} <input className={campo} value={oferta} maxLength={300} onChange={event => setOferta(event.target.value)} />
      </label>}
      <p className="mt-3 rounded-xl bg-slate-50 p-3 text-sm whitespace-pre-wrap">{t('campanas.sample')}{mensaje && <><br />{personalizar(final, preview?.muestra[0])}</>}</p>
      {copy !== null && <label className="mt-4 grid gap-1 text-sm font-medium text-slate-700">{t('campanas.social')}
        <textarea className={campo} rows={3} maxLength={300} value={aVista(copy)} onChange={event => setCopy(aCanonico(event.target.value))} />
        <span className="text-xs font-normal text-slate-500">{t('campanas.socialHint')} · {copyFinal?.length ?? 0} / 300</span>
      </label>}
      <div className="mt-4 flex flex-wrap gap-2">
        <button type="button" className={secundario} disabled={ocupado} onClick={() => setPaso(1)}>{t('campanas.back')}</button>
        <button type="button" className={principal} disabled={ocupado || !preview?.total || !mensajeValido} onClick={() => setConfirmar(true)}>{t('campanas.review')}</button>
      </div>
    </section>}

    {paso === 3 && detalle && <section className={tarjeta} aria-label={t('campanas.approve')}>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <h3 className="text-lg font-bold">{detalle.nombre}</h3>
        <p className="font-semibold tabular-nums" role="status">{t('campanas.progress', { sent: enviadas, total: detalle.destinatarios.length })}</p>
      </div>
      <p className="my-2 text-sm text-slate-600">{t('campanas.manual')}</p>
      {detalle.copy_redes && <button type="button" className={secundario} onClick={() => void ejecutar(async () => {
        await navigator.clipboard.writeText(detalle.copy_redes!);
        setCopiado(true);
      })}>{t(copiado ? 'campanas.copied' : 'campanas.copy')}</button>}
      <ul className="divide-y divide-slate-100">
        {detalle.destinatarios.map(persona => <li key={persona.cliente_id} className="flex flex-wrap items-center justify-between gap-3 py-3">
          <div className="min-w-0 flex-1">
            <p className="font-semibold">{persona.nombre || t('campanas.sampleName')}</p>
            <p className="mt-1 break-words whitespace-pre-wrap text-sm text-slate-600">{personalizar(detalle.mensaje, persona)}</p>
          </div>
          {persona.estado === 'pendiente' && persona.telefono ? <button type="button" className={secundario} disabled={ocupado}
            onClick={() => enviar(persona)}>{ocupado && spinner}{t('campanas.whatsapp')}</button> : <span className="text-sm text-slate-600">{t('campanas.recipient.' + persona.estado)}</span>}
        </li>)}
      </ul>
    </section>}

    <section className={tarjeta} aria-label={t('campanas.history')}>
      <h3 className="mb-2 text-lg font-bold">{t('campanas.history')}</h3>
      {!historial.length && <p className="text-sm text-slate-600">{t('campanas.noHistory')}</p>}
      <ul className="divide-y divide-slate-100">
        {historial.map(item => <li className="py-2" key={item.id}>
          <button type="button" className="w-full rounded-lg p-2 text-left hover:bg-slate-50 disabled:opacity-60" disabled={ocupado}
            onClick={() => void ejecutar(() => abrirCampana(item.id))}>
            <span className="block text-sm font-semibold">{item.nombre}</span>
            <span className="text-xs text-slate-600">{t('campanas.states.' + item.estado)} · {fecha.format(new Date(item.created_at))} · {t('campanas.progress', { sent: item.enviados, total: item.total })}
              {item.aprobada_email && ' · ' + t('campanas.approvedBy', { email: item.aprobada_email })}
            </span>
          </button>
        </li>)}
      </ul>
    </section>

    <ModalConfirmacion isOpen={confirmar} onClose={() => setConfirmar(false)} onConfirm={() => void aprobar()} loading={ocupado}
      tipo="warning" title={t('campanas.confirm', { count: preview?.total ?? 0 })} description={t('campanas.confirmNote')}
      confirmText={t('campanas.approveButton')} cancelText={t('campanas.cancel')}>
      <p className="rounded-2xl bg-slate-50 p-3 text-sm whitespace-pre-wrap">{personalizar(final, preview?.muestra[0])}</p>
    </ModalConfirmacion>
  </div>;
}

function filtrosUIParaAPI(filtros: Filtros): Segmento {
  const segmento: Segmento = {};
  for (const key of campos) {
    const texto = filtros[key]?.trim();
    if (!texto) continue;
    if (key === 'marcas' || key === 'lineas') segmento[key] = texto.split(',').map(item => item.trim()).filter(Boolean);
    else segmento[key] = key.startsWith('anio_') ? Number(texto) : texto;
  }
  return segmento;
}

function Resumen({ preview }: { preview: Preview }) {
  const { t } = useTranslation();
  const conteo = (items: Conteo[]) => items.map(({ nombre, total }) => nombre + ' (' + total + ')').join(', ');
  return <div className="space-y-1 text-slate-600">
    {preview.resumen.marcas.length > 0 && <p>{t('campanas.brands', { names: conteo(preview.resumen.marcas) })}</p>}
    {preview.resumen.modelos.length > 0 && <p>{t('campanas.models', { names: conteo(preview.resumen.modelos) })}</p>}
    {preview.resumen.servicio && <p>{t('campanas.service', { name: t('campanas.services.' + preview.resumen.servicio) })}</p>}
  </div>;
}
