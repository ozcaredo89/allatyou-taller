import { useEffect, useRef, useState, type FormEvent } from 'react';
import appI18n, { displayLocale, localizedApiError } from '../i18n';
import api from '../services/api';

interface Herramienta {
  id: string;
  codigo: string;
  nombre: string;
  marca: string | null;
  cantidad: number;
  estado: 'operativa' | 'mantenimiento' | 'baja';
  ubicacion: string | null;
  valor_estimado: number;
  notas: string | null;
}

const campo = 'block w-full rounded-lg border border-slate-300 bg-white px-3 py-2';
const boton = 'rounded-lg border border-slate-300 px-3 py-2 hover:bg-slate-50 disabled:opacity-50';
const principal = 'rounded-lg bg-indigo-600 px-3 py-2 font-medium text-white hover:bg-indigo-700 disabled:opacity-50';
const moneda = (v: number) => new Intl.NumberFormat(displayLocale(), { style: 'currency', currency: 'COP', maximumFractionDigits: 0 }).format(v);

const estadoBadge: Record<Herramienta['estado'], string> = {
  operativa: 'bg-emerald-100 text-emerald-800',
  mantenimiento: 'bg-amber-100 text-amber-800',
  baja: 'bg-slate-200 text-slate-700',
};

export default function HerramientasInventario() {
  const [herramientas, setHerramientas] = useState<Herramienta[]>([]);
  const [busqueda, setBusqueda] = useState('');
  const [cargando, setCargando] = useState(true);
  const [error, setError] = useState('');
  const [version, setVersion] = useState(0);
  const [modal, setModal] = useState<{ abierta: boolean; item?: Herramienta }>({ abierta: false });
  const [guardando, setGuardando] = useState(false);
  const [errorModal, setErrorModal] = useState('');
  const [confirmarEliminar, setConfirmarEliminar] = useState(false);
  const dialog = useRef<HTMLDialogElement>(null);

  useEffect(() => {
    const abort = new AbortController();
    api.get<Herramienta[]>('/inventario/herramientas', { signal: abort.signal })
      .then(({ data }) => { setHerramientas(data); setError(''); })
      .catch(err => { if (!abort.signal.aborted) setError(localizedApiError(err, appI18n.t('ui.Inventario.tools_load_error'))); })
      .finally(() => { if (!abort.signal.aborted) setCargando(false); });
    return () => abort.abort();
  }, [version]);

  useEffect(() => {
    if (modal.abierta) dialog.current?.showModal();
    else dialog.current?.close();
  }, [modal.abierta]);

  function abrir(item?: Herramienta) {
    setErrorModal('');
    setConfirmarEliminar(false);
    setModal({ abierta: true, item });
  }

  async function guardar(e: FormEvent<HTMLFormElement>) {
    e.preventDefault();
    if (guardando) return;
    const form = new FormData(e.currentTarget);
    const val = (k: string) => String(form.get(k) ?? '').trim();
    const payload = {
      codigo: val('codigo'),
      nombre: val('nombre'),
      marca: val('marca'),
      cantidad: Number(val('cantidad')),
      estado: val('estado'),
      ubicacion: val('ubicacion'),
      valor_estimado: Number(val('valor_estimado') || 0),
      notas: val('notas'),
    };
    setGuardando(true);
    setErrorModal('');
    try {
      if (modal.item) await api.put(`/inventario/herramientas/${modal.item.id}`, payload);
      else await api.post('/inventario/herramientas', payload);
      setModal({ abierta: false });
      setVersion(v => v + 1);
    } catch (err) {
      setErrorModal(localizedApiError(err, appI18n.t('ui.Inventario.tools_save_error')));
    } finally {
      setGuardando(false);
    }
  }

  const visibles = herramientas.filter(h =>
    `${h.codigo} ${h.nombre} ${h.marca ?? ''} ${h.ubicacion ?? ''}`.toLowerCase().includes(busqueda.trim().toLowerCase())
  );
  const totalUnidades = visibles.reduce((acc, h) => acc + h.cantidad, 0);
  const totalValor = visibles.reduce((acc, h) => acc + Number(h.valor_estimado) * h.cantidad, 0);

  return (
    <section className="space-y-4">
      <div className="rounded-xl border border-indigo-200 bg-indigo-50 p-3 text-sm text-indigo-950">
        {appI18n.t('ui.Inventario.tools_guide')}
      </div>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-3">
          <input
            className={`${campo} w-64 sm:w-80`}
            placeholder={appI18n.t('ui.Inventario.tools_search')}
            aria-label={appI18n.t('ui.Inventario.tools_search')}
            value={busqueda}
            onChange={e => setBusqueda(e.target.value)}
          />
          <span className="text-sm text-slate-600">
            {totalUnidades} {appI18n.t('ui.Inventario.tools_units')} · {appI18n.t('ui.Inventario.tools_estimated_total')}: <strong>{moneda(totalValor)}</strong>
          </span>
        </div>
        <button type="button" className={principal} onClick={() => abrir()}>
          {appI18n.t('ui.Inventario.new_tool')}
        </button>
      </div>

      {error && <p role="alert" className="text-red-700">{error}</p>}
      {cargando ? <p role="status">{appI18n.t('ui.Inventario.loading_tools')}</p> : visibles.length ? (
        <>
          <div className="grid gap-3 md:hidden">
            {visibles.map(h => (
              <article key={h.id} className="rounded-xl border bg-white p-4 space-y-2">
                <div className="flex items-start justify-between gap-2">
                  <div>
                    <h2 className="font-semibold">{h.nombre}</h2>
                    <p className="text-xs text-slate-500">{[h.codigo, h.marca, h.ubicacion].filter(Boolean).join(' · ')}</p>
                  </div>
                  <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${estadoBadge[h.estado]}`}>
                    {appI18n.t(`ui.Inventario.tool_status_${h.estado}`)}
                  </span>
                </div>
                <p className="text-sm"><strong>{h.cantidad}</strong> {appI18n.t('ui.Inventario.tools_units')} · {moneda(Number(h.valor_estimado))}</p>
                {h.notas && <p className="text-xs text-slate-600">{h.notas}</p>}
                <button type="button" className={boton} onClick={() => abrir(h)}>{appI18n.t('ui.Inventario.edit')}</button>
              </article>
            ))}
          </div>
          <div className="hidden md:block overflow-x-auto rounded-xl border border-slate-200 bg-white">
            <table className="w-full text-left text-sm [&_td]:px-3 [&_td]:py-3 [&_th]:p-3">
              <thead className="bg-slate-50">
                <tr>
                  <th>{appI18n.t('ui.Inventario.code')}</th>
                  <th>{appI18n.t('ui.Inventario.tool_name')}</th>
                  <th>{appI18n.t('ui.NuevoIngreso.make')}</th>
                  <th>{appI18n.t('ui.Inventario.quantity')}</th>
                  <th>{appI18n.t('ui.Inventario.tool_location')}</th>
                  <th>{appI18n.t('ui.Inventario.tool_status')}</th>
                  <th>{appI18n.t('ui.Inventario.tool_value')}</th>
                  <th>{appI18n.t('ui.Inventario.actions')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {visibles.map(h => (
                  <tr key={h.id}>
                    <td className="font-mono">{h.codigo}</td>
                    <td>
                      <div className="font-medium">{h.nombre}</div>
                      {h.notas && <div className="text-xs text-slate-500">{h.notas}</div>}
                    </td>
                    <td>{h.marca || '—'}</td>
                    <td><strong>{h.cantidad}</strong></td>
                    <td>{h.ubicacion || '—'}</td>
                    <td>
                      <span className={`rounded-full px-2.5 py-0.5 text-xs font-medium ${estadoBadge[h.estado]}`}>
                        {appI18n.t(`ui.Inventario.tool_status_${h.estado}`)}
                      </span>
                    </td>
                    <td>{moneda(Number(h.valor_estimado))}</td>
                    <td><button type="button" className={boton} onClick={() => abrir(h)}>{appI18n.t('ui.Inventario.edit')}</button></td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        </>
      ) : !error && <p className="text-slate-600">{appI18n.t('ui.Inventario.no_tools')}</p>}

      <dialog ref={dialog} className="m-auto max-h-[90vh] w-[min(92vw,32rem)] rounded-2xl bg-white p-5 shadow-xl backdrop:bg-slate-900/50"
        onCancel={e => { e.preventDefault(); if (!guardando) setModal({ abierta: false }); }}>
        {modal.abierta && (
          <form onSubmit={guardar} className="space-y-3">
            <h2 className="text-lg font-semibold">
              {modal.item ? appI18n.t('ui.Inventario.edit_tool') : appI18n.t('ui.Inventario.new_tool')}
            </h2>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.code')}</span>
                <input required className={campo} name="codigo" defaultValue={modal.item?.codigo ?? ''} placeholder={appI18n.t('ui.Inventario.tool_code_placeholder')} />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.quantity')}</span>
                <input required className={campo} name="cantidad" type="number" min="0" step="1" defaultValue={modal.item?.cantidad ?? 1} />
              </label>
            </div>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.tool_name')}</span>
              <input required className={campo} name="nombre" defaultValue={modal.item?.nombre ?? ''} placeholder={appI18n.t('ui.Inventario.tool_name_placeholder')} />
            </label>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span className="font-medium text-slate-700">{appI18n.t('ui.NuevoIngreso.make')}</span>
                <input className={campo} name="marca" defaultValue={modal.item?.marca ?? ''} />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.tool_status')}</span>
                <select className={campo} name="estado" defaultValue={modal.item?.estado ?? 'operativa'}>
                  <option value="operativa">{appI18n.t('ui.Inventario.tool_status_operativa')}</option>
                  <option value="mantenimiento">{appI18n.t('ui.Inventario.tool_status_mantenimiento')}</option>
                  <option value="baja">{appI18n.t('ui.Inventario.tool_status_baja')}</option>
                </select>
              </label>
            </div>
            <div className="grid gap-3 sm:grid-cols-2">
              <label className="block space-y-1 text-sm">
                <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.tool_location')}</span>
                <input className={campo} name="ubicacion" defaultValue={modal.item?.ubicacion ?? ''} placeholder={appI18n.t('ui.Inventario.tool_location_placeholder')} />
              </label>
              <label className="block space-y-1 text-sm">
                <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.tool_value')}</span>
                <input className={campo} name="valor_estimado" type="number" min="0" step="1000" defaultValue={modal.item?.valor_estimado ?? 0} />
              </label>
            </div>
            <label className="block space-y-1 text-sm">
              <span className="font-medium text-slate-700">{appI18n.t('ui.Inventario.notes')}</span>
              <textarea className={campo} name="notas" rows={2} defaultValue={modal.item?.notas ?? ''} />
            </label>
            {errorModal && <p role="alert" className="text-sm text-red-700">{errorModal}</p>}
            <div className="flex flex-wrap justify-end gap-2 pt-2">
              {modal.item && (
                <button type="button" className="mr-auto rounded-lg border border-red-300 px-3 py-2 text-red-700 hover:bg-red-50 disabled:opacity-50"
                  disabled={guardando} onClick={async () => {
                    if (!confirmarEliminar) { setConfirmarEliminar(true); return; }
                    setGuardando(true);
                    try {
                      await api.delete(`/inventario/herramientas/${modal.item!.id}`);
                      setModal({ abierta: false });
                      setVersion(v => v + 1);
                    } catch (err) {
                      setErrorModal(localizedApiError(err, appI18n.t('ui.Inventario.tools_save_error')));
                    } finally { setGuardando(false); }
                  }}>
                  {confirmarEliminar ? appI18n.t('ui.Inventario.confirm_delete') : appI18n.t('ui.Inventario.delete_product')}
                </button>
              )}
              <button type="button" className={boton} disabled={guardando} onClick={() => setModal({ abierta: false })}>
                {appI18n.t('ui.Inventario.close')}
              </button>
              <button type="submit" className={principal} disabled={guardando}>
                {guardando ? appI18n.t('ui.Inventario.saving') : appI18n.t('ui.Inventario.save')}
              </button>
            </div>
          </form>
        )}
      </dialog>
    </section>
  );
}
