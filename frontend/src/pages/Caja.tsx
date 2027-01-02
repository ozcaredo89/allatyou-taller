import { useEffect, useState } from 'react';
import type { FormEvent } from 'react';
import { Link, useParams } from 'react-router-dom';
import { ArrowDownLeft, ArrowLeftRight, ArrowUpRight, Download, Settings, Wallet } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import AyudaRecorrido from '../recorridos/AyudaRecorrido';
import { useRecorrido } from '../recorridos/useRecorrido';
import { useRegional } from '../utils/regional';
import api from '../services/api';
import { bogotaToday, getBogotaRange } from '../utils/dateUtils';
import { CrearPrimeraCuenta, DialogoCaja, errorCaja, iconosCuenta, inputCaja, primarioCaja, secundarioCaja, SelectorCuenta, useCajaDinero, useCuentas, useOpcionesCaja } from '../components/CajaComun';
import type { Cuenta, Movimiento } from '../components/CajaComun';

type Tipo = 'transferencia' | 'manual' | 'ajuste';
type Periodo = 'hoy' | 'semana' | 'mes' | 'rango';
interface FilaCobro { id: string; placa: string; pendiente: number }
interface Pagina { movimientos: Movimiento[]; total: number; size: number; resumen: { entradas: number; salidas: number } }
const razones = ['gasto_eliminado', 'gasto_editado', 'entrega_anulada', 'venta_anulada'];

function FormMovimiento({ tipo, cuentas, inicial, cerrar, actualizar }: {
  tipo: Tipo; cuentas: Cuenta[]; inicial: string; cerrar: () => void; actualizar: () => void;
}) {
  const { t } = useTranslation();
  const { dinero } = useCajaDinero();
  const [cuenta, setCuenta] = useState(inicial);
  const [destino, setDestino] = useState('');
  const [sentido, setSentido] = useState('entrada');
  const [monto, setMonto] = useState('');
  const [error, setError] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [operacion] = useState(() => crypto.randomUUID());
  const saldo = Number(cuentas.find(c => c.id === cuenta)?.saldo ?? 0);
  const diferencia = Math.round((Number(monto) - saldo) * 100) / 100;
  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (ocupado) return;
    const form = new FormData(e.currentTarget);
    setOcupado(true);
    setError('');
    try {
      await api.post(tipo === 'transferencia' ? '/movimientos/transferencia' : '/movimientos', {
        tipo: tipo === 'manual' ? sentido : tipo, cuenta_id: cuenta, destino_id: destino || null, monto: Number(monto),
        concepto: form.get('concepto'), notas: form.get('notas'), operacion_id: operacion,
        saldo_esperado: tipo === 'ajuste' ? saldo : null,
      });
      actualizar();
      cerrar();
    } catch (err) {
      const key = errorCaja(err);
      if (key === 'saldo_cambio') actualizar();
      setError(key);
    } finally {
      setOcupado(false);
    }
  }
  return <DialogoCaja titulo={t('ui.Caja.acciones.' + tipo)} cerrar={cerrar} ocupado={ocupado}>
    <form onSubmit={guardar} className="space-y-4">
      <fieldset disabled={ocupado} className="space-y-3">
        <SelectorCuenta cuentas={cuentas} value={cuenta} onChange={id => { setCuenta(id); if (destino === id) setDestino(''); }}
          label={t(tipo === 'transferencia' ? 'ui.Caja.cuenta_origen' : 'ui.Caja.cuenta')} />
        {tipo === 'transferencia' && <SelectorCuenta name="destino_id" cuentas={cuentas.filter(c => c.id !== cuenta)} value={destino} onChange={setDestino} label={t('ui.Caja.cuenta_destino')} />}
        {tipo === 'manual' && <>
          <label className="block text-sm font-medium">{t('ui.Caja.tipo')}<select className={inputCaja} value={sentido} onChange={e => setSentido(e.target.value)}>
            <option value="entrada">{t('ui.Caja.entro')}</option><option value="salida">{t('ui.Caja.salio')}</option>
          </select></label>
          <label className="block text-sm font-medium">{t('ui.Caja.concepto')}<input className={inputCaja} name="concepto" required maxLength={200} /></label>
        </>}
        {tipo === 'ajuste' && <p className="rounded-lg bg-slate-100 p-3 text-sm">{t('ui.Caja.saldo_sistema', { monto: dinero(saldo) })}</p>}
        <label className="block text-sm font-medium">{t(tipo === 'ajuste' ? 'ui.Caja.contado' : 'ui.Caja.monto')}
          <input className={inputCaja} type="number" required min={tipo === 'ajuste' ? 0 : 0.01} step="0.01" inputMode="decimal" value={monto} onChange={e => setMonto(e.target.value)} />
        </label>
        {tipo === 'ajuste' && monto !== '' && <p role="status" className="text-sm font-semibold">{t('ui.Caja.diferencia', { monto: dinero(diferencia) })}</p>}
        <label className="block text-sm font-medium">{t('ui.Caja.notas')}<textarea className={inputCaja} name="notas" rows={2} required={tipo === 'ajuste' && diferencia !== 0} /></label>
      </fieldset>
      {error && <p role="alert" className="text-sm text-red-700">{t('ui.Caja.' + error)}</p>}
      <div className="flex justify-end"><button type="submit" disabled={ocupado} className={primarioCaja}>{t(ocupado ? 'ui.Caja.guardando' : tipo === 'ajuste' ? 'ui.Caja.confirmar_cuadre' : 'ui.Caja.guardar')}</button></div>
    </form>
  </DialogoCaja>;
}

function AnularMovimiento({ movimiento, cerrar, actualizar }: { movimiento: Movimiento; cerrar: () => void; actualizar: () => void }) {
  const { t } = useTranslation();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  async function anular(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    const motivo = String(new FormData(e.currentTarget).get('motivo') ?? '').trim();
    if (!motivo || ocupado) return;
    setOcupado(true);
    setError('');
    try {
      await api.post(`/movimientos/${movimiento.id}/anular`, { motivo });
      actualizar();
      cerrar();
    } catch (err) {
      setError(errorCaja(err));
    } finally {
      setOcupado(false);
    }
  }
  return <DialogoCaja titulo={t('ui.Caja.anular')} cerrar={cerrar} ocupado={ocupado}>
    <form className="space-y-3" onSubmit={anular}>
      {movimiento.origen === 'transferencia' && <p className="text-sm text-slate-600">{t('ui.Caja.anular_transferencia')}</p>}
      <label className="block text-sm font-medium">{t('ui.Caja.motivo')}<input name="motivo" className={inputCaja} required disabled={ocupado} /></label>
      {error && <p role="alert" className="text-sm text-red-700">{t('ui.Caja.' + error)}</p>}
      <button type="submit" className={primarioCaja} disabled={ocupado}>{t(ocupado ? 'ui.Caja.guardando' : 'ui.Caja.anular')}</button>
    </form>
  </DialogoCaja>;
}

const acciones = [{ tipo: 'transferencia', Icon: ArrowLeftRight }, { tipo: 'manual', Icon: ArrowDownLeft }, { tipo: 'ajuste', Icon: Wallet }] as const;

export default function Caja() {
  const { t } = useTranslation();
  const { slug } = useParams();
  const { dinero, locale } = useCajaDinero();
  const { regional } = useRegional();
  const opcionesCaja = useOpcionesCaja();
  const activa = Boolean(opcionesCaja.datos?.caja_desde);
  const cuentas = useCuentas(activa);
  const [cuenta, setCuenta] = useState('');
  const [periodo, setPeriodo] = useState<Periodo>('mes');
  const [rango, setRango] = useState(() => ({ start: bogotaToday(undefined, regional.timezone).slice(0, 7) + '-01', end: bogotaToday(undefined, regional.timezone) }));
  const [page, setPage] = useState(1);
  const [version, setVersion] = useState(0);
  const [resultado, setResultado] = useState<{ consulta: string; datos?: Pagina; error?: string } | null>(null);
  const [pendientes, setPendientes] = useState<FilaCobro[] | null>(null);
  const [errorCobros, setErrorCobros] = useState(false);
  const [exportando, setExportando] = useState(false);
  const [errorExportar, setErrorExportar] = useState(false);
  const [tipo, setTipo] = useState<Tipo | null>(null);
  const [anular, setAnular] = useState<Movimiento | null>(null);
  const recorrido = useRecorrido('tu-caja', activa && cuentas.estado !== 'loading' && !tipo && !anular);

  const { start: desde, end: hasta } = periodo === 'rango' ? rango : periodo === 'mes' ?
    { start: bogotaToday(undefined, regional.timezone).slice(0, 7) + '-01', end: bogotaToday(undefined, regional.timezone) } : getBogotaRange(periodo, undefined, regional.timezone);
  const rangoValido = Boolean(desde && hasta && desde <= hasta);
  const consulta = JSON.stringify([desde, hasta, cuenta, page, version]);
  const datos = resultado?.consulta === consulta ? resultado.datos : undefined;
  const error = resultado?.consulta === consulta ? resultado.error : undefined;
  useEffect(() => {
    const controller = new AbortController();
    if (!activa || !rangoValido) return;
    api.get<Pagina>('/movimientos', { signal: controller.signal, params: { desde, hasta, cuenta_id: cuenta || undefined, page } })
      .then(({ data }) => { if (!controller.signal.aborted) setResultado({ consulta, datos: data }); })
      .catch(err => { if (!controller.signal.aborted) setResultado({ consulta, error: errorCaja(err) }); });
    return () => controller.abort();
  }, [activa, desde, hasta, cuenta, page, consulta, rangoValido]);

  useEffect(() => {
    if (!activa) return;
    const controller = new AbortController();
    api.get<FilaCobro[]>('/cuentas/por-cobrar', { signal: controller.signal })
      .then(({ data }) => { if (!controller.signal.aborted) { setPendientes(data); setErrorCobros(false); } })
      .catch(() => { if (!controller.signal.aborted) setErrorCobros(true); });
    return () => controller.abort();
  }, [activa, version]);

  const actualizar = () => { setVersion(v => v + 1); cuentas.recargar(); };
  const cambiarFiltro = () => { setPage(1); setErrorExportar(false); };
  const concepto = (m: Movimiento) => m.origen === 'manual' || m.origen === 'gasto' ? m.concepto : t('ui.Caja.origen.' + m.origen);
  const razon = (m: Movimiento) => razones.includes(m.anulado_motivo ?? '') ? t('ui.Caja.motivos.' + m.anulado_motivo) : m.anulado_motivo ?? '';
  const fecha = (d: string) => new Intl.DateTimeFormat(locale, { dateStyle: 'medium', timeZone: 'UTC' }).format(new Date(d));

  async function exportar() {
    setExportando(true);
    setErrorExportar(false);
    try {
      const rows = [[t('ui.Caja.fecha'), t('ui.Caja.concepto'), t('ui.Caja.cuenta'), t('ui.Caja.monto'), t('ui.Caja.saldo_acumulado'), t('ui.Caja.notas'), t('ui.Caja.anulado'), t('ui.Caja.motivo')]];
      let pagina = 1;
      let quedan: boolean;
      do {
        const { data } = await api.get<Pagina>('/movimientos', { params: { desde, hasta, cuenta_id: cuenta || undefined, page: pagina } });
        for (const m of data.movimientos) rows.push([m.fecha, [concepto(m), m.placa].filter(Boolean).join(' · '), m.cuenta,
          String(m.tipo === 'entrada' ? m.monto : -m.monto), String(m.saldo_acumulado), m.notas ?? '', m.anulado ? t('ui.Caja.anulado') : '', razon(m)]);
        quedan = pagina * data.size < data.total;
        pagina++;
      } while (quedan);
      const csv = rows.map(row => row.map(cell => '"' + (/^[\s]*[=+\-@]/.test(cell) && !/^-?\d+(\.\d+)?$/.test(cell) ? "'" : '') + cell.replaceAll('"', '""') + '"').join(',')).join('\r\n');
      const url = URL.createObjectURL(new Blob(['\ufeff', csv], { type: 'text/csv;charset=utf-8' }));
      const a = document.createElement('a');
      a.href = url;
      a.download = `${t('ui.Caja.archivo')}-${desde}-${hasta}.csv`;
      a.click();
      setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch {
      setErrorExportar(true);
    } finally {
      setExportando(false);
    }
  }

  const disponible = cuentas.cuentas.reduce((total, c) => total + Number(c.saldo), 0);
  return <main className="mx-auto max-w-6xl space-y-5 pb-12">
    <header className="flex flex-wrap items-center justify-between gap-3">
      <h1 data-recorrido="caja-encabezado" className="text-2xl font-black tracking-tight text-slate-900">{t('ui.Caja.titulo')}</h1>
      <div className="flex flex-wrap items-center gap-2">
        <Link className={secundarioCaja + ' inline-flex items-center gap-2'} to={`/${slug}/configuracion/cuentas`}><Settings size={16} />{t('ui.Caja.configurar')}</Link>
        {activa && <AyudaRecorrido {...recorrido} />}
      </div>
    </header>

    {!activa && <div className="rounded-xl border border-slate-200 bg-white p-4">
      {opcionesCaja.datos ? <CrearPrimeraCuenta cuentas={{ cuentas: [], recargar: opcionesCaja.recargar }} enlace={false} /> :
        opcionesCaja.error ? <button type="button" className={secundarioCaja} onClick={opcionesCaja.recargar}>{t('ui.Caja.reintentar_cuentas')}</button>
        : <p role="status">{t('ui.Caja.cargando')}</p>}
    </div>}
    {activa && <><section aria-label={t('ui.Caja.total_disponible')}>
      {cuentas.estado === 'loading' && <p role="status" className="text-sm text-slate-500">{t('ui.Caja.cargando')}</p>}
      {cuentas.estado === 'error' && <button type="button" className={secundarioCaja} onClick={cuentas.recargar}>{t('ui.Caja.reintentar_cuentas')}</button>}
      {cuentas.estado === 'ready' && <>
        <div className="grid grid-cols-1 gap-3 sm:grid-cols-2 lg:grid-cols-3 xl:grid-cols-4">
          <button type="button" data-recorrido="caja-saldos" aria-pressed={!cuenta} onClick={() => { if (cuenta) { setCuenta(''); cambiarFiltro(); } }}
            className={`rounded-2xl bg-slate-900 p-4 text-left text-white ${!cuenta ? 'ring-2 ring-indigo-500 ring-offset-2' : ''}`}>
            <Wallet aria-hidden size={19} className="text-indigo-300" /><p className="mt-2 text-sm text-slate-300">{t('ui.Caja.total_disponible')}</p>
            <p className="mt-1 break-words text-2xl font-black tabular-nums">{dinero(disponible)}</p>
          </button>
          {cuentas.cuentas.map(c => {
            const Icon = iconosCuenta[c.tipo];
            return <button type="button" key={c.id} aria-pressed={cuenta === c.id} onClick={() => { if (cuenta !== c.id) { setCuenta(c.id); cambiarFiltro(); } }}
              className={`rounded-2xl border bg-white p-4 text-left hover:border-indigo-300 ${cuenta === c.id ? 'border-indigo-500 ring-2 ring-indigo-200' : 'border-slate-200'}`}>
              <Icon aria-hidden size={19} className="text-indigo-600" />
              <p className="mt-2 break-words text-sm font-semibold text-slate-600">{c.nombre}{!c.activa && ' · ' + t('ui.Caja.archivada')}</p>
              {c.detalle && <p className="truncate text-xs text-slate-500">{c.detalle}</p>}
              <p className="mt-1 break-words text-2xl font-black tabular-nums text-slate-900">{dinero(c.saldo)}</p>
            </button>;
          })}
        </div>
        {!cuentas.activas.length && <div className="mt-3"><CrearPrimeraCuenta cuentas={cuentas} enlace={false} /></div>}
      </>}
    </section>

    <div className="flex flex-wrap gap-2">
      {acciones.map(({ tipo: accion, Icon }) => <button type="button" key={accion} data-recorrido={'caja-' + accion} className={secundarioCaja + ' inline-flex items-center gap-2'}
        disabled={cuentas.estado !== 'ready' || cuentas.activas.length < (accion === 'transferencia' ? 2 : 1)} onClick={() => setTipo(accion)}>
        <Icon size={17} className="text-indigo-600" />{t('ui.Caja.acciones.' + accion)}
      </button>)}
    </div>

    <section className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <header className="flex flex-wrap items-center justify-between gap-3">
        <h2 data-recorrido="caja-movimientos" className="text-lg font-bold">{t('ui.Caja.movimientos')}</h2>
        <button type="button" className={secundarioCaja + ' inline-flex items-center gap-2'} disabled={exportando || !datos?.total} onClick={() => void exportar()}>
          <Download size={16} />{t(exportando ? 'ui.Caja.exportando' : 'ui.Caja.exportar')}
        </button>
      </header>
      {errorExportar && <p role="alert" className="text-sm text-red-700">{t('ui.Caja.no_disponible')}</p>}
      <div className="flex flex-wrap gap-1 rounded-xl bg-slate-100 p-1">
        {(['hoy', 'semana', 'mes', 'rango'] as const).map(p => <button type="button" key={p} aria-pressed={periodo === p}
          className={`flex-1 rounded-lg px-3 py-2 text-sm font-semibold ${periodo === p ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-600 hover:text-slate-950'}`}
          onClick={() => { if (periodo !== p) { setPeriodo(p); cambiarFiltro(); } }}>{t('ui.Caja.periodos.' + p)}</button>)}
      </div>
      {periodo === 'rango' && <form className="grid items-end gap-2 sm:grid-cols-[1fr_1fr_auto]" onSubmit={e => {
        e.preventDefault();
        const form = new FormData(e.currentTarget);
        setRango({ start: String(form.get('desde')), end: String(form.get('hasta')) });
        cambiarFiltro();
      }}>
        <label className="text-sm font-medium">{t('ui.Caja.desde')}<input type="date" name="desde" required className={inputCaja} defaultValue={rango.start} /></label>
        <label className="text-sm font-medium">{t('ui.Caja.hasta')}<input type="date" name="hasta" required className={inputCaja} defaultValue={rango.end} /></label>
        <button type="submit" className={secundarioCaja}>{t('ui.Caja.aplicar_rango')}</button>
      </form>}
      {!rangoValido ? <p role="alert" className="text-sm text-red-700">{t('ui.Caja.rango_invalido')}</p> :
        error ? <div role="alert" className="flex flex-wrap items-center gap-2 text-sm text-red-700">{t('ui.Caja.' + error)}
          <button type="button" className={secundarioCaja} onClick={actualizar}>{t('ui.Caja.reintentar')}</button></div> :
        !datos ? <p role="status" className="text-sm text-slate-500">{t('ui.Caja.cargando')}</p> : <>
          <dl className="grid grid-cols-1 gap-2 sm:grid-cols-3">
            <div className="rounded-xl bg-emerald-50 p-3 text-emerald-800"><dt className="flex items-center gap-1 text-xs font-semibold"><ArrowDownLeft size={14} />{t('ui.Caja.entro')}</dt><dd className="break-words font-bold">{dinero(datos.resumen.entradas)}</dd></div>
            <div className="rounded-xl bg-red-50 p-3 text-red-800"><dt className="flex items-center gap-1 text-xs font-semibold"><ArrowUpRight size={14} />{t('ui.Caja.salio')}</dt><dd className="break-words font-bold">{dinero(datos.resumen.salidas)}</dd></div>
            <div className="rounded-xl bg-slate-100 p-3"><dt className="text-xs font-semibold">{t('ui.Caja.neto')}</dt><dd className="break-words font-bold">{dinero(datos.resumen.entradas - datos.resumen.salidas)}</dd></div>
          </dl>
          {!datos.movimientos.length && <p className="py-3 text-sm text-slate-500">{t('ui.Caja.sin_movimientos')}</p>}
          <ul className="divide-y divide-slate-100">{datos.movimientos.map(m => <li key={m.id} className="flex flex-wrap justify-between gap-2 py-3 sm:flex-nowrap">
            <div className="min-w-0 flex-1">
              <p className={`break-words font-semibold ${m.anulado ? 'line-through text-slate-500' : ''}`}>
                {m.ingreso_id ? <Link className="text-indigo-700 hover:underline" to={`/${slug}/historial/${m.ingreso_id}`}>{concepto(m)}{m.placa ? ' · ' + m.placa : ''}</Link> :
                  m.gasto_id && !m.anulado ? <Link className="text-indigo-700 hover:underline" to={`/${slug}/gastos?gasto=${m.gasto_id}`}>{concepto(m)}</Link> : concepto(m)}
              </p>
              <p className="break-words text-xs text-slate-500">{fecha(m.fecha)} · {m.cuenta}</p>
              {m.notas && <p className="break-words text-sm text-slate-600">{m.notas}</p>}
              {m.anulado && <p className="break-words text-xs font-medium text-red-700">{t('ui.Caja.anulado')} · {razon(m)}</p>}
            </div>
            <div className="text-right">
              <p className={`font-bold tabular-nums ${m.anulado ? 'text-slate-500 line-through' : m.tipo === 'entrada' ? 'text-emerald-700' : 'text-red-700'}`}>{m.tipo === 'entrada' ? '+' : '−'}{dinero(m.monto)}</p>
              <p className="text-xs text-slate-500">{t('ui.Caja.saldo_acumulado')} {dinero(m.saldo_acumulado)}</p>
              {!m.anulado && m.origen !== 'gasto' && m.origen !== 'venta_mostrador' && <button type="button" className="text-xs text-indigo-700 underline" onClick={() => setAnular(m)}>{t('ui.Caja.anular')}</button>}
            </div>
          </li>)}</ul>
          {datos.total > datos.size && <div className="flex flex-wrap items-center justify-between gap-2">
            <button type="button" className={secundarioCaja} disabled={page === 1} onClick={() => setPage(p => p - 1)}>{t('ui.Caja.anterior')}</button>
            <p className="text-sm text-slate-600">{t('ui.Caja.pagina', { pagina: page, total: Math.ceil(datos.total / datos.size) })}</p>
            <button type="button" className={secundarioCaja} disabled={page * datos.size >= datos.total} onClick={() => setPage(p => p + 1)}>{t('ui.Caja.siguiente')}</button>
          </div>}
        </>}
    </section>

    <section className="space-y-2 rounded-2xl border border-slate-200 bg-white p-4 sm:p-5">
      <h2 className="text-lg font-bold">{t('ui.Caja.por_cobrar')}</h2>
      {errorCobros ? <button type="button" className={secundarioCaja} onClick={actualizar}>{t('ui.Caja.reintentar_cobros')}</button> :
        !pendientes ? <p role="status" className="text-sm text-slate-500">{t('ui.Caja.cargando')}</p> :
        !pendientes.length ? <p className="text-sm text-slate-500">{t('ui.Caja.sin_cobros')}</p> :
        <ul className="max-h-64 divide-y divide-slate-100 overflow-y-auto">{pendientes.map(p => <li key={p.id}>
          <Link className="flex justify-between gap-2 py-2 text-sm font-semibold text-indigo-700 hover:underline" to={`/${slug}/historial/${p.id}`}>
            <span>{p.placa || t('ui.Caja.orden_servicio')}</span><span>{dinero(p.pendiente)}</span>
          </Link></li>)}</ul>}
    </section>
    {tipo && <FormMovimiento tipo={tipo} cuentas={cuentas.activas}
      inicial={cuentas.activas.some(c => c.id === cuenta) ? cuenta : cuentas.habitual} cerrar={() => setTipo(null)} actualizar={actualizar} />}
    {anular && <AnularMovimiento movimiento={anular} cerrar={() => setAnular(null)} actualizar={actualizar} />}
    </>}
  </main>;
}
