import RegistrarPago from '../components/RegistrarPago';
import { DialogoCaja, errorCaja, primarioCaja, secundarioCaja, useCajaDinero } from '../components/CajaComun';
import { roleFromToken } from '../utils/userRole';
import appI18n from "../i18n";
import React, { useEffect, useState } from 'react';
import { useParams, useNavigate } from 'react-router-dom';
import { ArrowLeft, Loader2, XCircle, Receipt, Wrench, Edit, FileEdit, Gauge, Fuel, FileText, CheckCircle2, AlertCircle } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { RentabilidadRepuestos } from '../components/RentabilidadRepuestos';
import ModalEditarIngreso from '../components/ModalEditarIngreso';
import { RentingSyncModal } from '../components/RentingSyncModal';
import { mostrarCantidadInventario, type UnidadVolumen } from '../utils/volumenInventario';

interface ItemFactura {
  id: string;
  tipo: 'repuesto' | 'mano_obra';
  descripcion: string;
  cantidad: number;
  unidad_captura?: UnidadVolumen;
  cantidad_captura?: number;
  precio_unitario_captura?: number;
  contenido_aceite_litros?: number;
  precio_unitario: number;
  total: number;
  categoria_crm?: 'aceite' | 'frenos' | 'aire' | 'general' | null;
}

const HistorialDetalle: React.FC = () => {
  const { id, slug } = useParams<{ id: string; slug: string }>();
  const navigate = useNavigate();
  const { empresaNombre, token } = useAuth();
  const canSeeFinance = roleFromToken(token) === 'admin';
  const { t } = useTranslation();
  const [ingreso, setIngreso] = useState<any>(null);
  const [gastos, setGastos] = useState<any[]>([]);
  const [loading, setLoading] = useState(true);
  const [showEditIngresoModal, setShowEditIngresoModal] = useState(false);
  const [showPago, setShowPago] = useState(false);
  const [showReabrir, setShowReabrir] = useState(false);
  const [reabriendo, setReabriendo] = useState(false);
  const [errorCajaOrden, setErrorCajaOrden] = useState('');
  const { dinero } = useCajaDinero();
  const [showRentingModal, setShowRentingModal] = useState(false);

  useEffect(() => {
    api.get(`/ingresos/${id}`)
      .then(r => setIngreso(r.data))
      .catch(console.error)
      .finally(() => setLoading(false));

    if (canSeeFinance) api.get(`/gastos?ingreso_id=${id}`)
      .then(r => setGastos(r.data?.gastos || []))
      .catch(console.error);
  }, [id, canSeeFinance]);

  if (loading) return <div className="flex justify-center items-center h-64"><Loader2 className="animate-spin w-8 h-8 text-indigo-600" /></div>;
  if (!ingreso) return <div className="p-8 text-center text-red-500">{t('diagnostico.error_load')}</div>;

  const vehiculo = ingreso.taller_vehiculos;
  const cliente = vehiculo?.taller_clientes;
  const items: ItemFactura[] = ingreso.items_factura || [];
  const diagnostico = ingreso.diagnostico_mecanico || {};
  const total = items.reduce((acc: number, i: ItemFactura) => acc + (i.total || 0), 0);
  const isCancelado = ingreso.estado === 'cancelado';
  const pagado = Number(ingreso.total_pagado ?? 0);
  const diferencia = Math.round((total - pagado) * 100) / 100;

  async function reabrir(anular: boolean) {
    setReabriendo(true);
    setErrorCajaOrden('');
    try {
      await api.put(`/ingresos/${id}`, { estado: 'en_reparacion', anular_pagos: anular });
      navigate(`/${slug}/checkout/${id}`);
    } catch (error) {
      setErrorCajaOrden(errorCaja(error));
    } finally {
      setReabriendo(false);
    }
  }

  return (
    <div className="max-w-4xl mx-auto space-y-6 pb-12">
      {showPago && <RegistrarPago saldo={diferencia} cerrar={() => setShowPago(false)} guardar={async datos => {
        await api.post(`/ingresos/${id}/pagos`, { pagos: datos.pagos, notas: datos.notas, operacion_id: datos.operacion_pago_id });
        const { data } = await api.get(`/ingresos/${id}/pagos`);
        setIngreso((anterior: typeof ingreso) => ({ ...anterior, total_pagado: data.total_pagado, estado_pago: data.estado_pago }));
        setShowPago(false);
      }} />}
      {showReabrir && <DialogoCaja titulo={t('ui.Caja.reabrir_orden')} cerrar={() => setShowReabrir(false)} ocupado={reabriendo}>
        <p className="mb-4 text-sm text-slate-600">{t(pagado > 0 ? 'ui.Caja.confirmar_reapertura_pagos' : 'ui.Caja.confirmar_reapertura')}</p>
        {errorCajaOrden && <p role="alert" className="mb-3 text-sm text-red-700">{t('ui.Caja.' + errorCajaOrden)}</p>}
        <div className="flex flex-wrap justify-end gap-2">
          <button type="button" className={secundarioCaja} disabled={reabriendo} onClick={() => setShowReabrir(false)}>{t('ui.Caja.cerrar')}</button>
          <button type="button" className={pagado > 0 ? secundarioCaja : primarioCaja} disabled={reabriendo} onClick={() => void reabrir(false)}>{t(pagado > 0 ? 'ui.Caja.conservar_pagos' : 'ui.Caja.reabrir_orden')}</button>
          {pagado > 0 && <button type="button" className={primarioCaja} disabled={reabriendo} onClick={() => void reabrir(true)}>{t('ui.Caja.anular_pagos')}</button>}
        </div>
      </DialogoCaja>}
      {canSeeFinance && ingreso.estado === 'entregado' && ingreso.estado_pago && <section className="flex flex-wrap items-center justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-4 print:hidden">
        <div>
          <h2 className="font-bold text-slate-900">{t('ui.Caja.estado.' + ingreso.estado_pago)}</h2>
          <p className="text-sm text-slate-600">{t('ui.Caja.monto_pagado', { monto: dinero(pagado) })}</p>
          {diferencia !== 0 && <p className="text-sm font-semibold">{t(diferencia > 0 ? 'ui.Caja.falta_monto' : 'ui.Caja.sobra_monto', { monto: dinero(Math.abs(diferencia)) })}</p>}
        </div>
        <div className="flex flex-wrap gap-2">
          <button type="button" className={secundarioCaja} onClick={() => { setErrorCajaOrden(''); setShowReabrir(true); }}>{t('ui.Caja.reabrir_orden')}</button>
          {diferencia > 0 && <button type="button" className={primarioCaja} onClick={() => setShowPago(true)}>{t('ui.Caja.registrar_abono')}</button>}
        </div>
      </section>}
      <div className="flex items-center gap-4 print:hidden">
        <button onClick={() => navigate(`/${slug}/historial`)} className="p-2 bg-white border border-slate-200 rounded-full shadow-sm hover:bg-slate-100 transition">
          <ArrowLeft size={20} className="text-slate-700" />
        </button>
        <h1 className="text-2xl font-bold text-slate-900">{t('historial.detalle_title')}</h1>
        <span className={`text-xs font-bold px-3 py-1 rounded-full border ${isCancelado ? 'bg-red-50 text-red-700 border-red-200' : 'bg-emerald-50 text-emerald-700 border-emerald-200'}`}>
          {isCancelado ? `✗ ${t('estado.cancelado')}` : `✓ ${t('estado.entregado')}`}
        </span>
        {!isCancelado && ingreso?.aplica_renting && (
          ingreso.renting_sync_at ? (
            <span className="text-xs font-semibold px-2.5 py-1 rounded-full bg-emerald-100 text-emerald-800 border border-emerald-300 flex items-center gap-1 shadow-2xs">
              <CheckCircle2 size={13} className="text-emerald-700" /> {appI18n.t("ui.HistorialDetalle.renting_synced")}
            </span>
          ) : (
            <button
              type="button"
              onClick={() => setShowRentingModal(true)}
              className="text-xs font-bold px-3 py-1 rounded-full bg-amber-100 hover:bg-amber-200 text-amber-900 border border-amber-300 flex items-center gap-1.5 shadow-2xs transition-colors cursor-pointer"
            >
              <AlertCircle size={13} className="text-amber-700" /> {appI18n.t("ui.HistorialDetalle.renting_expense_pending_create_expense")}
            </button>
          )
        )}
        <div className="ml-auto flex items-center gap-2">
          <button
            onClick={() => setShowEditIngresoModal(true)}
            className="flex items-center gap-2 bg-slate-100 border border-slate-200 text-slate-700 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-slate-200 transition cursor-pointer"
            title={t('editar_ingreso.btn_editar_entrada', 'Editar Entrada')}
          >
            <FileEdit size={16} /> {t('editar_ingreso.btn_editar_entrada', 'Editar Entrada')}
          </button>
          {!isCancelado && (
            <button
              onClick={() => navigate(`/${slug}/checkout/${ingreso.id}?edit=true`)}
              className="flex items-center gap-2 bg-indigo-50 border border-indigo-200 text-indigo-700 px-4 py-2 rounded-lg text-sm font-semibold hover:bg-indigo-100 transition"
            >
              <Edit size={16} /> {appI18n.t("ui.HistorialDetalle.edit_order")}
            </button>
          )}
        </div>
      </div>

      {isCancelado && ingreso.motivo_cancelacion && (
        <div className="bg-red-50 border border-red-200 rounded-xl px-4 py-3 flex items-start gap-3">
          <XCircle size={18} className="text-red-500 mt-0.5 shrink-0" />
          <div>
            <p className="font-semibold text-red-700 text-sm">{t('historial.motivo_cancelacion')}</p>
            <p className="text-red-600 text-sm">{ingreso.motivo_cancelacion}</p>
          </div>
        </div>
      )}

      <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6 grid grid-cols-2 gap-6">
        <div>
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">{t('card.cliente').replace(':', '')}</p>
          <p className="font-bold text-slate-800 text-lg">{cliente?.nombre_completo}</p>
          <p className="text-slate-500 text-sm">{appI18n.t("ui.HistorialDetalle.id")} {cliente?.documento}</p>
          <p className="text-slate-500 text-sm">{appI18n.t("ui.HistorialDetalle.phone")} {cliente?.telefono}</p>
        </div>
        <div className="text-right">
          <p className="text-xs font-bold text-slate-400 uppercase tracking-wider mb-2">{t('checkout.vehiculo')}</p>
          <p className="font-bold text-slate-800 text-2xl tracking-widest">{vehiculo?.placa}</p>
          <p className="text-slate-500 text-sm">{vehiculo?.marca} {vehiculo?.linea}</p>
          {ingreso.tecnico_asignado && <p className="text-slate-500 text-sm mt-1">{t('card.tecnico').replace(':', '')} <strong>{ingreso.tecnico_asignado}</strong></p>}
        </div>

        {/* Datos de Entrada / Recepción */}
        <div className="border-t border-slate-100 mt-2 pt-4 col-span-2">
          <div className="flex items-center justify-between mb-2">
            <span className="text-xs font-bold text-slate-400 uppercase tracking-wider flex items-center gap-1.5">
              <FileText size={13} className="text-slate-400" /> {t('editar_ingreso.datos_recepcion', 'Datos de Recepción')}
            </span>
            <button
              onClick={() => setShowEditIngresoModal(true)}
              className="text-indigo-600 hover:text-indigo-800 text-xs font-semibold flex items-center gap-1 cursor-pointer"
            >
              <FileEdit size={12} /> {t('editar_ingreso.btn_editar_entrada', 'Editar Entrada')}
            </button>
          </div>
          <div className="grid grid-cols-1 sm:grid-cols-3 gap-3">
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 sm:col-span-2">
              <p className="text-xs font-bold text-slate-500 uppercase">{t('editar_ingreso.motivo_titulo', 'Motivo de Entrada')}</p>
              <p className="font-semibold text-slate-800 text-sm mt-0.5">{ingreso.motivo_visita || t('editar_ingreso.no_especificado', 'No especificado')}</p>
              {ingreso.observaciones_recepcion && (
                <p className="text-xs text-slate-500 italic mt-1">{appI18n.t("ui.HistorialDetalle.notes")}{ingreso.observaciones_recepcion}"</p>
              )}
            </div>
            <div className="bg-slate-50 p-3.5 rounded-xl border border-slate-100 flex flex-col justify-center space-y-2">
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="flex items-center gap-1"><Gauge size={13} className="text-slate-400" /> {t('editar_ingreso.kilometraje_label', 'Kilometraje')}:</span>
                <span className="font-bold text-slate-800">{ingreso.kilometraje !== undefined && ingreso.kilometraje !== null ? `${Number(ingreso.kilometraje).toLocaleString('es-CO')} km` : '—'}</span>
              </div>
              <div className="flex items-center justify-between text-xs text-slate-600">
                <span className="flex items-center gap-1"><Fuel size={13} className="text-slate-400" /> {t('editar_ingreso.nivel_gasolina_label', 'Combustible')}:</span>
                <span className="font-bold text-slate-800">{ingreso.nivel_gasolina || '—'}</span>
              </div>
            </div>
          </div>
        </div>
      </div>

      {/* Diagnóstico Read-Only */}
      {Object.keys(diagnostico).length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <h3 className="font-bold text-slate-700 flex items-center gap-2 mb-4"><Wrench size={16} /> {t('historial.diagnostico_registrado')}</h3>
          <div className="space-y-3">
            {Object.entries(diagnostico).map(([key, val]: any) => {
              if (!val || (val.estado === 'buen_estado' && !val.notas && (!val.fallas_comunes || val.fallas_comunes.length === 0))) return null;
              return (
                <div key={key} className="flex gap-3 text-sm border-b border-slate-100 pb-2 last:border-0">
                  <span className="font-semibold text-slate-700 capitalize w-32 shrink-0">{t(`diagnostico.sistemas.${key}`) || key.replace(/_/g, ' ')}</span>
                  <div>
                    <span className={`text-xs font-bold uppercase ${val.estado === 'danado' ? 'text-red-600' : val.estado === 'revisar' ? 'text-amber-600' : 'text-emerald-600'}`}>{t(`estado.${val.estado}`) || val.estado?.replace('_', ' ')}</span>
                    {val.fallas_comunes?.length > 0 && <p className="text-slate-500 text-xs mt-0.5">{val.fallas_comunes.map((falla: string) => t(`diagnostico.fallas_catalogo.${falla}`, { defaultValue: falla })).join(' · ')}</p>}
                    {val.notas && <p className="text-slate-600 mt-0.5 italic">"{val.notas}"</p>}
                  </div>
                </div>
              );
            })}
          </div>
        </div>
      )}

      {/* Items Factura Read-Only */}
      {items.length > 0 && (
        <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-6">
          <h3 className="font-bold text-slate-700 flex items-center gap-2 mb-4"><Receipt size={16} /> {t('historial.servicios_facturados')}</h3>
          <table className="w-full text-sm">
            <thead>
              <tr className="text-xs font-bold text-slate-400 uppercase border-b border-slate-200">
                <th className="pb-2 text-left">{t('checkout.col_desc')}</th>
                <th className="pb-2 text-center">{t('checkout.col_tipo')}</th>
                <th className="pb-2 text-right">{t('checkout.col_cant')}</th>
                <th className="pb-2 text-right">{t('checkout.col_precio')}</th>
                <th className="pb-2 text-right">{t('checkout.col_total')}</th>
              </tr>
            </thead>
            <tbody className="divide-y divide-slate-100">
              {items.map((item) => (
                <tr key={item.id}>
                  <td className="py-2 text-slate-800 font-medium">{item.descripcion}</td>
                  <td className="py-2 text-center">
                    <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${item.tipo === 'repuesto' ? 'bg-blue-50 text-blue-700' : 'bg-purple-50 text-purple-700'}`}>
                      {item.tipo === 'repuesto' ? t('checkout.repuesto') : t('checkout.mano_obra')}
                    </span>
                  </td>
                  <td className="py-2 text-right text-slate-600">{mostrarCantidadInventario(item)}</td>
                  <td className="py-2 text-right text-slate-600">${(item.precio_unitario_captura ?? item.precio_unitario).toLocaleString('es-CO')}{item.unidad_captura ? ` / ${item.precio_unitario_captura == null ? 'litro' : item.unidad_captura}` : item.contenido_aceite_litros ? appI18n.t("ui.HistorialDetalle.container") : ''}</td>
                  <td className="py-2 text-right font-bold text-slate-800">${item.total.toLocaleString('es-CO')}</td>
                </tr>
              ))}
            </tbody>
            <tfoot>
              <tr className="border-t-2 border-slate-800">
                <td colSpan={4} className="pt-3 text-right font-bold text-slate-800">{t('checkout.total').toUpperCase()}</td>
                <td className="pt-3 text-right font-black text-indigo-700 text-lg">${total.toLocaleString('es-CO')}</td>
              </tr>
            </tfoot>
          </table>
          {ingreso.notas_factura && (
            <p className="mt-4 text-sm text-slate-500 italic border-t border-slate-100 pt-3">{t('checkout.notas')} {ingreso.notas_factura}</p>
          )}
        </div>
      )}

      {/* Rentabilidad de repuestos en solo lectura */}
      {canSeeFinance && <RentabilidadRepuestos
        itemsFactura={items}
        gastos={gastos}
        estadoOrden={ingreso.estado}
        readOnly={true}
      />}

      <div className="text-center text-slate-400 text-sm">
        <p>{t('checkout.footer_2')} {empresaNombre || 'TallerPro'}.</p>
      </div>

      {showEditIngresoModal && id && (
        <ModalEditarIngreso
          ingresoId={id}
          onClose={() => setShowEditIngresoModal(false)}
          onSuccess={() => {
            setShowEditIngresoModal(false);
            api.get(`/ingresos/${id}`)
              .then(r => setIngreso(r.data))
              .catch(console.error);
          }}
        />
      )}

      {showRentingModal && id && (
        <RentingSyncModal
          isOpen={showRentingModal}
          onClose={() => setShowRentingModal(false)}
          ingresoId={id}
          placa={vehiculo?.placa || ''}
          initialDate={new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date())}
          initialDescription={`[Taller Orden #${id}] ${ingreso.motivo_visita || ''}`.trim()}
          initialItems={items
            .filter((it: any) => typeof it?.total === 'number' && it.total > 0 && it.descripcion)
            .map((it: any) => ({
              item: it.descripcion,
              category: 'Mantenimiento',
              amount: it.total
            }))}
          onSuccess={() => {
            api.get(`/ingresos/${id}`)
              .then(r => setIngreso(r.data))
              .catch(console.error);
          }}
        />
      )}
    </div>
  );
};

export default HistorialDetalle;
