import { useEffect, useId, useRef, useState } from 'react';
import type { ReactNode } from 'react';
import { Link, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { Banknote, CreditCard, Landmark, Smartphone, Wallet, X } from 'lucide-react';
import { isAxiosError } from 'axios';
import { regionalFormat, useRegional } from '../utils/regional';
import api from '../services/api';

export interface Cuenta {
  id: string;
  nombre: string;
  tipo: 'efectivo' | 'banco' | 'billetera' | 'datafono' | 'otro';
  titular: string | null;
  detalle: string | null;
  saldo: number;
  saldo_inicial: number;
  fecha_saldo_inicial: string;
  orden: number;
  activa: boolean;
  es_predeterminada: boolean;
}

export interface Movimiento {
  id: string;
  cuenta: string;
  fecha: string;
  concepto: string;
  placa?: string;
  notas?: string;
  origen: string;
  ingreso_id?: string;
  gasto_id?: string;
  monto: number;
  tipo: 'entrada' | 'salida';
  saldo_acumulado: number;
  anulado: boolean;
  anulado_motivo?: string;
}

export const iconosCuenta = { efectivo: Banknote, banco: Landmark, billetera: Smartphone, datafono: CreditCard, otro: Wallet };
export const inputCaja = 'w-full rounded-xl border border-slate-300 bg-white px-3 py-2.5 text-slate-900 focus:border-indigo-500 focus:outline-none focus:ring-2 focus:ring-indigo-100';
export const secundarioCaja = 'rounded-xl border border-slate-200 bg-white px-4 py-2.5 text-sm font-semibold text-slate-700 hover:bg-slate-50 disabled:opacity-50';
export const primarioCaja = 'rounded-xl bg-indigo-600 px-4 py-2.5 text-sm font-semibold text-white hover:bg-indigo-700 disabled:opacity-50';

export function useCajaDinero() {
  const { regional } = useRegional();
  return { dinero: regionalFormat(regional, 2).money, locale: regional.locale };
}

export function errorCaja(error: unknown): string {
  const key = isAxiosError(error) && error.response?.data?.error;
  return typeof key === 'string' && key.startsWith('caja_') ? key.slice(5) : 'no_disponible';
}

export function useCuentas(enabled = true) {
  const [cuentas, setCuentas] = useState<Cuenta[]>([]);
  const [estado, setEstado] = useState<'loading' | 'ready' | 'error'>('loading');
  const [version, setVersion] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const controller = new AbortController();
    api.get<Cuenta[]>('/cuentas/saldos', { signal: controller.signal })
      .then(({ data }) => {
        if (!controller.signal.aborted) {
          setCuentas(data);
          setEstado('ready');
        }
      }).catch(() => {
        if (!controller.signal.aborted) setEstado('error');
      });
    return () => controller.abort();
  }, [enabled, version]);
  const activas = cuentas.filter(c => c.activa);
  return {
    cuentas, activas, estado,
    habitual: (activas.find(c => c.es_predeterminada) ?? activas[0])?.id ?? '',
    recargar: () => { setEstado('loading'); setVersion(v => v + 1); },
  };
}

export type OpcionCuenta = Pick<Cuenta, 'id' | 'nombre' | 'tipo' | 'detalle' | 'es_predeterminada'>;
export interface OpcionesCaja { caja_desde: string | null; hoy: string; cuentas: OpcionCuenta[] }

export function useOpcionesCaja(enabled = true) {
  const [datos, setDatos] = useState<OpcionesCaja | null>(null);
  const [error, setError] = useState(false);
  const [version, refrescar] = useState(0);
  useEffect(() => {
    if (!enabled) return;
    const abort = new AbortController();
    api.get<OpcionesCaja>('/cuentas/opciones', { signal: abort.signal })
      .then(({ data }) => {
        if (!abort.signal.aborted && Array.isArray(data?.cuentas)) setDatos(data);
      }).catch(() => { if (!abort.signal.aborted) setError(true); });
    return () => abort.abort();
  }, [enabled, version]);
  const cuentas = datos?.cuentas ?? [];
  return {
    datos, cuentas, error, habitual: (cuentas.find(c => c.es_predeterminada) ?? cuentas[0])?.id ?? '',
    recargar: () => { setError(false); refrescar(v => v + 1); },
  };
}

export function CuentaOperacion({ caja, fecha, value, onChange, etiqueta }: {
  caja: ReturnType<typeof useOpcionesCaja>; fecha?: string; value?: string; onChange: (id: string) => void; etiqueta?: string;
}) {
  const { t } = useTranslation();
  if (!caja.datos && caja.error) return <button type="button" className={secundarioCaja} onClick={caja.recargar}>{t('ui.Caja.reintentar_cuentas')}</button>;
  if (!caja.datos?.caja_desde || (fecha && fecha < caja.datos.caja_desde)) return null;
  return <SelectorCuenta cuentas={caja.cuentas} value={value ?? caja.habitual} onChange={onChange}
    label={etiqueta ?? t('ui.Caja.cuenta_gasto')} />;
}

export function SelectorCuenta({ cuentas, value, onChange, label, opcional = false, name = 'cuenta_id' }: {
  cuentas: (OpcionCuenta & { activa?: boolean })[]; value: string; onChange: (id: string) => void; label: string; opcional?: boolean; name?: string;
}) {
  const { t } = useTranslation();
  return <label className="block space-y-1 text-sm font-medium text-slate-700">
    <span>{label}</span>
    <select className={inputCaja} name={name} value={value} onChange={e => onChange(e.target.value)} required={!opcional}>
      <option value="" disabled={!opcional}>{t(opcional ? 'ui.Caja.sin_cuenta' : 'ui.Caja.seleccionar_cuenta')}</option>
      {cuentas.filter(c => c.activa !== false || c.id === value).map(c =>
        <option key={c.id} value={c.id}>{c.nombre}{c.detalle ? ` (${c.detalle})` : ''}{c.activa !== false ? '' : ' · ' + t('ui.Caja.archivada')}</option>)}
    </select>
  </label>;
}

export function CrearPrimeraCuenta({ cuentas, enlace = true }: { cuentas: Pick<ReturnType<typeof useCuentas>, 'cuentas' | 'recargar'>; enlace?: boolean }) {
  const { t } = useTranslation();
  const { slug } = useParams();
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  async function crear() {
    setOcupado(true);
    setError('');
    try {
      await api.post('/cuentas', { nombre: t('ui.Caja.tipos.efectivo'), tipo: 'efectivo', es_predeterminada: true });
      cuentas.recargar();
    } catch (err) {
      const key = errorCaja(err);
      if (key === 'duplicado') cuentas.recargar();
      setError(key);
    } finally {
      setOcupado(false);
    }
  }
  return <div className="space-y-2 rounded-xl bg-slate-50 p-3 text-sm">
    <p>{t('ui.Caja.sin_cuentas')}</p>
    <div className="flex flex-wrap items-center gap-3">
      {!cuentas.cuentas.some(c => c.tipo === 'efectivo') &&
        <button type="button" className={secundarioCaja} onClick={() => void crear()} disabled={ocupado}>{t(ocupado ? 'ui.Caja.guardando' : 'ui.Caja.crear_efectivo')}</button>}
      {enlace && <Link className="font-semibold text-indigo-700 underline" to={`/${slug}/configuracion/cuentas`}>{t('ui.Caja.configurar')}</Link>}
    </div>
    {error && <p role="alert" className="text-red-700">{t('ui.Caja.' + error)}</p>}
  </div>;
}

export function DialogoCaja({ titulo, cerrar, ocupado, children, pie, vistaGuia = false }: {
  titulo: string; cerrar: () => void; ocupado?: boolean; children: ReactNode; pie?: ReactNode; vistaGuia?: boolean;
}) {
  const dialog = useRef<HTMLDialogElement>(null);
  const heading = useId();
  const { t } = useTranslation();
  useEffect(() => {
    const element = dialog.current;
    element?.showModal();
    return () => element?.close();
  }, []);
  const panel = 'm-auto max-h-[calc(100dvh-2rem)] w-[calc(100%-2rem)] max-w-[34rem] overflow-hidden rounded-2xl bg-white text-slate-900 shadow-2xl';
  const contenido = <>
    <header className="mb-5 flex items-center justify-between gap-3">
      <h2 id={heading} className="text-lg font-bold">{titulo}</h2>
      {!vistaGuia && <button type="button" aria-label={t('ui.Caja.cerrar')} disabled={ocupado} onClick={cerrar} className="rounded-lg p-2 text-slate-500 hover:bg-slate-100"><X size={20} /></button>}
    </header>
    {vistaGuia && <p className="mb-3 rounded-lg bg-indigo-50 px-3 py-2 text-sm font-medium text-indigo-800">{t('recorridos.ejemplo')}</p>}
    {children}
  </>;
  const caja = <div className="flex max-h-[calc(100dvh-2rem)] flex-col">
    <div className="min-h-0 overflow-y-auto p-5 sm:p-6">{contenido}</div>
    {pie && <div className="shrink-0 border-t border-slate-100 bg-white px-5 py-3 sm:px-6">{pie}</div>}
  </div>;
  if (vistaGuia) return <div className={panel + ' fixed inset-0 z-50 h-fit'} inert>{caja}</div>;
  return <dialog ref={dialog} aria-labelledby={heading} onCancel={e => { e.preventDefault(); if (!ocupado) cerrar(); }}
    className={panel + ' fixed inset-0 h-fit backdrop:bg-slate-950/55'}>{caja}</dialog>;
}
