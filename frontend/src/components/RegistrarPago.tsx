import { useId, useState } from 'react';
import { Plus, Trash2 } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { DialogoCaja, errorCaja, iconosCuenta, inputCaja, primarioCaja, secundarioCaja, useCajaDinero, useOpcionesCaja } from './CajaComun';

export interface DatosPago {
  pagos: { cuenta_id: string; monto: number }[];
  notas: string;
  operacion_pago_id: string;
}

export default function RegistrarPago({ saldo, entrega, cerrar, guardar, vistaGuia }: {
  saldo: number; entrega?: boolean; cerrar: () => void; guardar?: (datos: DatosPago) => Promise<void>; vistaGuia?: boolean;
}) {
  const { t } = useTranslation();
  const formulario = useId();
  const { dinero } = useCajaDinero();
  const cuentas = useOpcionesCaja(!vistaGuia);
  const activas = vistaGuia ? [
    { id: 'efectivo', tipo: 'efectivo' as const, nombre: t('ui.Caja.tipos.efectivo') },
    { id: 'banco', tipo: 'banco' as const, nombre: t('ui.Caja.tipos.banco') },
  ] : cuentas.cuentas;
  const habitual = vistaGuia ? activas[0].id : cuentas.habitual;
  const [filas, setFilas] = useState([{ id: 0, cuenta: '', monto: saldo > 0 ? String(saldo) : '' }]);
  const [notas, setNotas] = useState('');
  const [ocupado, setOcupado] = useState(false);
  const [error, setError] = useState('');
  const [operacion] = useState(() => crypto.randomUUID());
  const pagos = filas.map(f => ({ cuenta_id: f.cuenta || habitual, monto: Number(f.monto) }));
  const falta = Math.round((saldo - pagos.reduce((acc, p) => acc + p.monto, 0)) * 100) / 100;
  const libres = activas.filter(c => !pagos.some(p => p.cuenta_id === c.id));
  const permitido = cuentas.datos && falta >= 0 && pagos.every(p => activas.some(c => c.id === p.cuenta_id) && p.monto > 0);
  async function enviar(conPago: boolean) {
    if (vistaGuia || !guardar) return;
    setOcupado(true);
    setError('');
    try {
      await guardar({ pagos: conPago ? pagos : [], notas: notas.trim(), operacion_pago_id: operacion });
    } catch (err) {
      setError(errorCaja(err));
    } finally {
      setOcupado(false);
    }
  }
  return <DialogoCaja titulo={t(entrega ? 'ui.Caja.registrar_pago' : 'ui.Caja.registrar_abono')} cerrar={cerrar} ocupado={ocupado} vistaGuia={vistaGuia}
    pie={<footer className="grid gap-2 sm:flex sm:flex-wrap sm:justify-end">
        {entrega && <button type="button" data-recorrido="pago-pendiente" onClick={() => void enviar(false)} disabled={ocupado} className={saldo > 0 ? secundarioCaja : primarioCaja}>{t(saldo > 0 ? 'ui.Caja.entregar_sin_pago' : 'ui.Caja.entregar')}</button>}
        {saldo > 0 && <button form={formulario} type="submit" disabled={!permitido || ocupado} className={primarioCaja}>{t(ocupado ? 'ui.Caja.guardando' : entrega ? 'ui.Caja.cobrar_entregar' : 'ui.Caja.guardar_abono')}</button>}
      </footer>}>
    <p className="text-sm text-slate-500">{t('ui.Caja.pendiente')}</p>
    <p className="mb-5 text-3xl font-black tracking-tight text-slate-900">{dinero(saldo)}</p>
    <form id={formulario} className="space-y-4" onSubmit={e => { e.preventDefault(); if (permitido && !ocupado) void enviar(true); }}>
      {saldo > 0 && <>
        {!vistaGuia && !cuentas.datos && !cuentas.error && <p role="status">{t('ui.Caja.cargando')}</p>}
        {!vistaGuia && cuentas.error && <button type="button" onClick={cuentas.recargar} className={secundarioCaja}>{t('ui.Caja.reintentar_cuentas')}</button>}
        {!vistaGuia && cuentas.datos && !cuentas.cuentas.length && <p className="text-sm text-slate-600">{t('ui.Caja.sin_cuentas')}</p>}
        {!!activas.length && <>
          <fieldset data-recorrido="pago-cuenta">
            <legend className="mb-2 text-sm font-semibold">{t('ui.Caja.donde_entro')}</legend>
            <div className="grid grid-cols-2 gap-2 sm:grid-cols-3">
              {activas.map(c => {
                const Icon = iconosCuenta[c.tipo];
                const selected = pagos[0].cuenta_id === c.id;
                return <button type="button" aria-pressed={selected} key={c.id}
                  disabled={ocupado || pagos.slice(1).some(p => p.cuenta_id === c.id)}
                  className={`flex min-h-16 flex-col items-start gap-1 rounded-xl border p-3 text-left text-sm font-semibold disabled:opacity-40 ${selected ? 'border-indigo-500 bg-indigo-50 text-indigo-800' : 'border-slate-200 hover:border-indigo-300'}`}
                  onClick={() => setFilas(current => current.map((f, i) => i === 0 ? { ...f, cuenta: c.id } : f))}>
                  <Icon size={18} />{c.nombre}
                </button>;
              })}
            </div>
          </fieldset>
          {filas.map((f, index) => <div key={f.id} className="flex items-end gap-2">
            {index > 0 && <label className="min-w-0 flex-1 text-sm font-medium">{t('ui.Caja.cuenta')}
              <select className={inputCaja} disabled={ocupado} value={f.cuenta} onChange={e => setFilas(current => current.map(row => row.id === f.id ? { ...row, cuenta: e.target.value } : row))}>
                {activas.filter(c => c.id === f.cuenta || libres.includes(c)).map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
              </select>
            </label>}
            <label className="min-w-0 flex-1 text-sm font-medium">{t('ui.Caja.monto')}
              <input className={inputCaja} type="number" step="0.01" min="0.01" inputMode="decimal" required disabled={ocupado} value={f.monto}
                onChange={e => setFilas(current => current.map(row => row.id === f.id ? { ...row, monto: e.target.value } : row))} />
            </label>
            {index > 0 && <button type="button" aria-label={t('ui.Caja.quitar_fila')} className={secundarioCaja} disabled={ocupado}
              onClick={() => setFilas(current => current.filter(row => row.id !== f.id))}><Trash2 size={18} /></button>}
          </div>)}
          {!!libres.length && <button type="button" data-recorrido="pago-dividir" disabled={ocupado} className="inline-flex items-center gap-1 text-sm font-semibold text-indigo-700"
            onClick={() => setFilas(current => [...current, { id: Math.max(...current.map(f => f.id)) + 1, cuenta: libres[0].id, monto: falta > 0 ? String(falta) : '' }])}>
            <Plus size={16} />{t('ui.Caja.dividir')}
          </button>}
          <p role="status" className={`rounded-xl px-3 py-2 text-sm font-semibold ${falta < 0 ? 'bg-red-50 text-red-700' : falta === 0 ? 'bg-emerald-50 text-emerald-800' : 'bg-amber-50 text-amber-900'}`}>
            {falta === 0 ? t('ui.Caja.cubierto') : t(falta < 0 ? 'ui.Caja.sobra_monto' : 'ui.Caja.falta_monto', { monto: dinero(Math.abs(falta)) })}
          </p>
        </>}
      </>}
      <label className="block text-sm font-medium">{t('ui.Caja.notas')}
        <textarea className={inputCaja} rows={2} value={notas} onChange={e => setNotas(e.target.value)} disabled={ocupado} />
      </label>
      {error && <p role="alert" className="text-sm text-red-700">{t('ui.Caja.' + error)}</p>}

    </form>
  </DialogoCaja>;
}
