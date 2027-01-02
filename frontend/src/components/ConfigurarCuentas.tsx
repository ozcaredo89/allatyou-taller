import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { Archive, Plus, RotateCcw } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AyudaRecorrido from '../recorridos/AyudaRecorrido';
import { useRecorrido } from '../recorridos/useRecorrido';
import api from '../services/api';
import { useRegional } from '../utils/regional';
import { bogotaToday } from '../utils/dateUtils';
import { CrearPrimeraCuenta, DialogoCaja, errorCaja, iconosCuenta, inputCaja, primarioCaja, secundarioCaja, useCajaDinero, useCuentas } from './CajaComun';
import type { Cuenta } from './CajaComun';

// Nombre y pista salen de ui.Caja.presets.<key> y ui.Caja.presets_pista.<key>, en el idioma del usuario.
interface PresetCuenta {
  key: 'efectivo' | 'nequi' | 'daviplata' | 'davivienda' | 'bold';
  tipo: Cuenta['tipo'];
  detalle?: string;
  pista?: boolean;
}

const presetsCuenta: PresetCuenta[] = [
  { key: 'efectivo', tipo: 'efectivo' },
  { key: 'nequi', tipo: 'billetera', pista: true },
  { key: 'daviplata', tipo: 'billetera', pista: true },
  { key: 'davivienda', tipo: 'banco', pista: true },
  { key: 'bold', tipo: 'datafono', detalle: 'Bold' },
];

function EditorCuenta({ cuenta, preset, cerrar, actualizado, vistaGuia, inicio, hoy }: {
  cuenta: Cuenta | null; preset?: PresetCuenta; cerrar: () => void; actualizado: () => void; vistaGuia?: boolean; inicio?: string | null; hoy: string;
}) {
  const { t } = useTranslation();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado || vistaGuia) return;
    const form = new FormData(e.currentTarget);
    const datos = {
      caja_desde: form.get('caja_desde') || undefined,
      nombre: String(form.get('nombre') ?? '').trim(),
      tipo: form.get('tipo'),
      titular: String(form.get('titular') ?? '').trim() || null,
      detalle: String(form.get('detalle') ?? '').trim() || null,
      saldo_inicial: Number(form.get('saldo_inicial')),
      fecha_saldo_inicial: form.get('fecha_saldo_inicial'),
      orden: Number(form.get('orden')),
      es_predeterminada: form.has('predeterminada'),
    };
    setOcupado(true);
    setError('');
    try {
      if (cuenta) await api.put(`/cuentas/${cuenta.id}`, datos);
      else await api.post('/cuentas', datos);
      actualizado();
      cerrar();
    } catch (err) {
      setError(errorCaja(err));
    } finally {
      setOcupado(false);
    }
  }

  return <DialogoCaja titulo={t(cuenta ? 'ui.Caja.editar_cuenta' : 'ui.Caja.nueva_cuenta')} cerrar={cerrar} ocupado={ocupado} vistaGuia={vistaGuia}>
    <form className="space-y-4" onSubmit={guardar}>
      <fieldset disabled={ocupado} className="grid gap-3 sm:grid-cols-2">
        <label className="text-sm font-medium sm:col-span-2">{t('ui.Caja.nombre')}<input className={inputCaja} name="nombre" required maxLength={100} defaultValue={cuenta?.nombre ?? (preset ? t('ui.Caja.presets.' + preset.key) : '')} /></label>
        <label className="text-sm font-medium">{t('ui.Caja.tipo')}<select className={inputCaja} name="tipo" defaultValue={cuenta?.tipo ?? preset?.tipo ?? 'efectivo'}>
          {Object.keys(iconosCuenta).map(tipo => <option key={tipo} value={tipo}>{t('ui.Caja.tipos.' + tipo)}</option>)}
        </select></label>
        <label className="text-sm font-medium">{t('ui.Caja.titular')}<input className={inputCaja} maxLength={100} name="titular" defaultValue={cuenta?.titular ?? ''} /></label>
        <label className="text-sm font-medium sm:col-span-2">{t('ui.Caja.detalle')}<input className={inputCaja} maxLength={120} name="detalle" defaultValue={cuenta?.detalle ?? preset?.detalle ?? ''} placeholder={preset?.pista ? t('ui.Caja.presets_pista.' + preset.key) : t('ui.Caja.detalle_placeholder')} /></label>
        {!inicio && !vistaGuia && <label className="text-sm font-medium">{t('ui.Caja.caja_desde')}
          <input className={inputCaja} name="caja_desde" type="date" max={hoy} defaultValue={hoy} required />
        </label>}
        <label data-recorrido="cuentas-saldo-inicial" className="text-sm font-medium">{t('ui.Caja.saldo_inicial')}<input className={inputCaja} name="saldo_inicial" type="number" step="0.01" inputMode="decimal" defaultValue={cuenta?.saldo_inicial ?? 0} required /></label>
        <label className="text-sm font-medium">{t('ui.Caja.desde')}<input className={inputCaja} name="fecha_saldo_inicial" type="date" min={inicio ?? undefined} max={hoy} defaultValue={cuenta?.fecha_saldo_inicial ?? hoy} required /></label>
        <label className="text-sm font-medium">{t('ui.Caja.orden')}<input className={inputCaja} name="orden" type="number" min="0" step="1" defaultValue={cuenta?.orden ?? 0} /></label>
        {cuenta?.activa !== false && <label data-recorrido="cuentas-predeterminada" className="flex items-center gap-2 self-center text-sm font-medium">
          <input type="checkbox" name="predeterminada" defaultChecked={cuenta?.es_predeterminada} />{t('ui.Caja.predeterminada')}
        </label>}
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-700">{t('ui.Caja.' + error)}</p>}
      <div className="flex justify-end"><button className={primarioCaja} type="submit" disabled={ocupado}>{t(ocupado ? 'ui.Caja.guardando' : 'ui.Caja.guardar')}</button></div>
    </form>
  </DialogoCaja>;
}

export default function ConfigurarCuentas() {
  const { t } = useTranslation();
  const { slug } = useParams();
  const { dinero } = useCajaDinero();
  const { regional } = useRegional();
  const { cuentas, activas, estado, recargar } = useCuentas();
  const [editor, setEditor] = useState<{ cuenta: Cuenta | null; preset?: PresetCuenta } | null>(null);
  const [vistaGuia, setVistaGuia] = useState(false);
  const recorrido = useRecorrido('configura-tus-cuentas', !editor, setVistaGuia);
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');

  const [inicio, setInicio] = useState<{ caja_desde: string | null; hoy: string; editable: boolean }>();
  const [corte, setCorte] = useState('');
  const hoy = inicio?.hoy ?? bogotaToday(undefined, regional.timezone);
  useEffect(() => {
    if (estado !== 'ready') return;
    const abort = new AbortController();
    api.get('/cuentas/inicio', { signal: abort.signal }).then(({ data }) => {
      setInicio(data); setCorte(data.caja_desde ?? '');
    }).catch(() => undefined);
    return () => abort.abort();
  }, [estado]);

  async function guardarCorte(e: FormEvent<HTMLFormElement>) {
    e.preventDefault(); setOcupado(true); setError('');
    try { await api.put('/cuentas/inicio', { caja_desde: corte }); recargar(); }
    catch (err) { setError(errorCaja(err)); }
    finally { setOcupado(false); }
  }

  async function actualizar(cuenta: Cuenta) {
    setOcupado(true);
    setError('');
    try {
      if (cuenta.activa) await api.patch(`/cuentas/${cuenta.id}/archivar`);
      else await api.put(`/cuentas/${cuenta.id}`, { activa: true });
      recargar();
    } catch (err) {
      setError(errorCaja(err));
    } finally {
      setOcupado(false);
    }
  }
  return <section className="space-y-4">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <div><h2 className="text-xl font-bold text-slate-900">{t('ui.Caja.configurar')}</h2>
        <Link to={`/${slug}/caja`} className="text-sm font-semibold text-indigo-700 hover:underline">{t('ui.Caja.ver_caja')}</Link></div>
      <div className="flex items-center gap-2">
        <button type="button" data-recorrido="cuentas-nueva" onClick={() => setEditor({ cuenta: null })} className={primarioCaja + ' inline-flex items-center gap-2'}><Plus size={16} />{t('ui.Caja.nueva_cuenta')}</button>
        <AyudaRecorrido {...recorrido} />
      </div>
    </header>
    {inicio?.caja_desde && <form className="flex flex-wrap items-end gap-2 rounded-xl border border-slate-200 bg-white p-3" onSubmit={guardarCorte}>
      <label className="block text-sm font-semibold">{t('ui.Caja.caja_desde')}
        <input className={inputCaja} type="date" required max={hoy} value={corte} disabled={!inicio.editable || ocupado}
          onChange={e => setCorte(e.target.value)} />
      </label>
      {inicio.editable && <button className={secundarioCaja} disabled={ocupado || corte === inicio.caja_desde}>{t('ui.Caja.guardar')}</button>}
    </form>}
    {error && <p role="alert" className="text-sm text-red-700">{t('ui.Caja.' + error)}</p>}
    {estado === 'loading' && <p role="status">{t('ui.Caja.cargando')}</p>}
    {estado === 'error' && <button type="button" onClick={recargar} className={secundarioCaja}>{t('ui.Caja.reintentar_cuentas')}</button>}
    {estado === 'ready' && !activas.length && <CrearPrimeraCuenta cuentas={{ cuentas, recargar }} enlace={false} />}
    {estado === 'ready' && <div className="rounded-xl border border-slate-200 bg-slate-50 p-3">
      <p className="mb-2 text-xs font-semibold uppercase tracking-wide text-slate-500">{t('ui.Caja.agregar_rapido')}</p>
      <div className="flex flex-wrap gap-2">
        {presetsCuenta.map(preset => {
          const Icon = iconosCuenta[preset.tipo];
          const nombre = t('ui.Caja.presets.' + preset.key);
          const existente = cuentas.find(c => c.nombre.trim().toLowerCase() === nombre.toLowerCase());
          // Si ya existe archivada, el botón la abre para reactivarla en vez de duplicarla.
          const aviso = existente ? t(existente.activa ? 'ui.Caja.preset_existe' : 'ui.Caja.preset_archivada') : undefined;
          return <button key={preset.key} type="button" disabled={ocupado || existente?.activa} title={aviso}
            onClick={() => existente ? void actualizar(existente) : setEditor({ cuenta: null, preset })}
            className={secundarioCaja + ' inline-flex items-center gap-1.5 py-1.5 text-xs'}>
            <Icon size={14} className="text-indigo-600" />{nombre}
            {existente && !existente.activa && <span className="text-slate-500">· {t('ui.Caja.reactivar')}</span>}
          </button>;
        })}
      </div>
    </div>}
    <ul className="space-y-2">{cuentas.map(cuenta => {
      const Icon = iconosCuenta[cuenta.tipo];
      return <li key={cuenta.id} className="flex flex-wrap items-center gap-3 rounded-xl border border-slate-200 bg-white p-3">
        <Icon size={20} className="text-indigo-600" />
        <div className="min-w-32 flex-1">
          <p className="break-words font-semibold">{cuenta.nombre}</p>
          <p className="text-xs text-slate-500">{dinero(cuenta.saldo)}{cuenta.detalle ? ' · ' + cuenta.detalle : ''}{cuenta.titular ? ' · ' + cuenta.titular : ''}{cuenta.es_predeterminada ? ' · ' + t('ui.Caja.predeterminada') : ''}</p>
        </div>
        <button type="button" className={secundarioCaja} disabled={ocupado} onClick={() => setEditor({ cuenta })}>{t('ui.Caja.editar')}</button>
        <button type="button" className={secundarioCaja + ' inline-flex items-center gap-1'} disabled={ocupado} onClick={() => void actualizar(cuenta)}>
          {cuenta.activa ? <Archive size={15} /> : <RotateCcw size={15} />}{t(cuenta.activa ? 'ui.Caja.archivar' : 'ui.Caja.reactivar')}
        </button>
      </li>;
    })}</ul>
    {vistaGuia && <EditorCuenta cuenta={null} hoy={hoy} vistaGuia cerrar={() => setVistaGuia(false)} actualizado={() => undefined} />}
    {editor && <EditorCuenta cuenta={editor.cuenta} preset={editor.preset} hoy={hoy} inicio={inicio?.caja_desde} cerrar={() => setEditor(null)} actualizado={recargar} />}
  </section>;
}
