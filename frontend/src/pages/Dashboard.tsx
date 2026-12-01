import { roleFromToken } from '../utils/userRole';
import { regionalFormat, useRegional } from '../utils/regional';
import appI18n, { displayLocale, localizedApiError } from '../i18n';
import { mostrarCantidadInventario } from '../utils/volumenInventario';
import React, { useEffect, useState, useRef, useMemo } from 'react';
import { Car, CalendarDays, CalendarClock, BellRing, Key, FileText, CheckCircle2, Wrench, Receipt, XCircle, Loader2, AlertTriangle, History, MessageCircle, FileSearch, RotateCcw, Eye, FilePenLine, CheckSquare, Search, Phone, X, Activity, FileEdit, Clock } from 'lucide-react';
import { useNavigate, useParams, useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import { trackEvent } from '../utils/analytics';
import api from '../services/api';
import { useAuth } from '../context/AuthContext';
import { generarLinkWhatsApp } from '../utils/whatsapp';
import CronometroInteligente from '../components/CronometroInteligente';
import ModalAsignarTecnicos from '../components/ModalAsignarTecnicos';
import ModalEditarIngreso from '../components/ModalEditarIngreso';
import ModalSeguimientoIngreso from '../components/ModalSeguimientoIngreso';
import TimelineDrawer from '../components/TimelineDrawer';
import { RentingSyncModal, type RentingSyncItem } from '../components/RentingSyncModal';
import { esCambioAceite, kilometrajeRecepcion, parseKilometraje } from '../services/rentingOdometer';
import { CampoKilometrajeEntrega, KilometrajeRecepcionInfo } from '../components/KilometrajeEntrega';
import { useDashboardCentinela } from '../hooks/useDashboardCentinela';

interface Cliente {
  id: string;
  nombre_completo: string;
  telefono: string;
}

interface Vehiculo {
  id: string;
  placa: string;
  marca: string;
  linea: string;
  modelo_anio?: number;
  taller_clientes: Cliente;
}

interface Ingreso {
  id: string;
  vehiculo_id: string;
  fecha_ingreso: string;
  estado: string;
  estado_desde?: string;
  fecha_entrega_estimada?: string | null;
  ultima_actualizacion_estado?: string | null;
  reprogramaciones_count?: number;
  motivo_demora_actual?: string | null;
  horas_sin_actualizacion?: number;
  requiere_actualizacion?: boolean;
  estado_demora?: 'vencido' | 'en_riesgo' | 'demorado_promedio' | 'a_tiempo';
  motivo_visita: string;
  diagnostico_mecanico?: any;
  items_factura?: any[];
  notas_factura?: string;
  taller_vehiculos: Vehiculo;
  taller_ingresos_tecnicos?: { taller_tecnicos: { id: string; nombre: string } }[];
  aplica_renting?: boolean;
  renting_sync_at?: string;
  kilometraje?: number | null;
}

const estadoColors: Record<string, string> = {
  recepcion: 'bg-blue-100 text-blue-800 border-blue-200',
  diagnostico: 'bg-yellow-100 text-yellow-800 border-yellow-200',
  cotizacion: 'bg-orange-100 text-orange-800 border-orange-200',
  esperando_aprobacion: 'bg-cyan-100 text-cyan-800 border-cyan-200',
  en_reparacion: 'bg-purple-100 text-purple-800 border-purple-200',
};

interface EstadoConfig {
  id: string;
  labelKey: string;
  defaultLabel: string;
  icon: React.ComponentType<{ size?: number; className?: string }>;
  colors: {
    active: string;
    inactive: string;
    badgeActive: string;
    badgeInactive: string;
  };
}

const ESTADOS_CONFIG: EstadoConfig[] = [
  {
    id: 'recepcion',
    labelKey: 'estado.recepcion',
    defaultLabel: 'Recepción',
    icon: Car,
    colors: {
      active: 'bg-blue-600 text-white border-blue-600 shadow-xs',
      inactive: 'bg-blue-50/80 text-blue-800 border-blue-200/80 hover:bg-blue-100',
      badgeActive: 'bg-blue-700 text-white',
      badgeInactive: 'bg-blue-200/70 text-blue-900',
    },
  },
  {
    id: 'diagnostico',
    labelKey: 'estado.diagnostico',
    defaultLabel: 'Diagnóstico',
    icon: FileSearch,
    colors: {
      active: 'bg-amber-600 text-white border-amber-600 shadow-xs',
      inactive: 'bg-amber-50/80 text-amber-800 border-amber-200/80 hover:bg-amber-100',
      badgeActive: 'bg-amber-700 text-white',
      badgeInactive: 'bg-amber-200/70 text-amber-900',
    },
  },
  {
    id: 'cotizacion',
    labelKey: 'estado.cotizacion',
    defaultLabel: 'Cotizando',
    icon: Receipt,
    colors: {
      active: 'bg-orange-600 text-white border-orange-600 shadow-xs',
      inactive: 'bg-orange-50/80 text-orange-800 border-orange-200/80 hover:bg-orange-100',
      badgeActive: 'bg-orange-700 text-white',
      badgeInactive: 'bg-orange-200/70 text-orange-900',
    },
  },
  {
    id: 'esperando_aprobacion',
    labelKey: 'estado.esperando_aprobacion',
    defaultLabel: 'Esperando Aprobación',
    icon: Clock,
    colors: {
      active: 'bg-cyan-600 text-white border-cyan-600 shadow-xs',
      inactive: 'bg-cyan-50/80 text-cyan-800 border-cyan-200/80 hover:bg-cyan-100',
      badgeActive: 'bg-cyan-700 text-white',
      badgeInactive: 'bg-cyan-200/70 text-cyan-900',
    },
  },
  {
    id: 'en_reparacion',
    labelKey: 'estado.en_reparacion',
    defaultLabel: 'En Reparación',
    icon: Wrench,
    colors: {
      active: 'bg-purple-600 text-white border-purple-600 shadow-xs',
      inactive: 'bg-purple-50/80 text-purple-800 border-purple-200/80 hover:bg-purple-100',
      badgeActive: 'bg-purple-700 text-white',
      badgeInactive: 'bg-purple-200/70 text-purple-900',
    },
  },
];

const normalizeString = (s: string) => s ? s.toLowerCase().normalize('NFD').replace(/[\u0300-\u036f]/g, '') : '';

const Dashboard: React.FC = () => {
  const { empresaNombre, token } = useAuth();
  const canSeeFinance = roleFromToken(token) === 'admin';
  const { regional } = useRegional();
  const format = regionalFormat(regional);
  const [mostradorHoy, setMostradorHoy] = useState<{ ventas: number; ingreso: number; utilidad: number } | null>(null);
  const [avisoInventario, setAvisoInventario] = useState('');
  useEffect(() => {
    if (!canSeeFinance) return;
    const abort = new AbortController();
    api.get('/inventario/ventas/hoy', { signal: abort.signal })
      .then(({ data }) => setMostradorHoy(data))
      .catch(error => {
        if (!abort.signal.aborted) console.error('Error consultando ventas de mostrador:', error);
      });
    return () => abort.abort();
  }, [canSeeFinance]);
  const [ingresos, setIngresos] = useState<Ingreso[]>([]);
  const [promediosSLA, setPromediosSLA] = useState<Record<string, number>>({});
  const [intervaloSeguimiento, setIntervaloSeguimiento] = useState<number>(6);
  const [soloAlertasDemora, setSoloAlertasDemora] = useState<boolean>(false);
  const [ingresoParaSeguimiento, setIngresoParaSeguimiento] = useState<Ingreso | null>(null);
  const [loading, setLoading] = useState(true);
  const [searchTerm, setSearchTerm] = useState('');
  const [filtroEstado, setFiltroEstado] = useState<string | null>(null);
  const searchInputRef = useRef<HTMLInputElement>(null);
  const navigate = useNavigate();
  const { slug } = useParams<{ slug: string }>();
  const location = useLocation();
  const { t } = useTranslation();

  // Conteo dinámico de vehículos por estado
  const conteoPorEstado = useMemo(() => {
    const counts: Record<string, number> = {
      recepcion: 0,
      diagnostico: 0,
      cotizacion: 0,
      esperando_aprobacion: 0,
      en_reparacion: 0,
    };
    ingresos.forEach(ing => {
      if (counts[ing.estado] !== undefined) {
        counts[ing.estado]++;
      } else {
        counts[ing.estado] = (counts[ing.estado] || 0) + 1;
      }
    });
    return counts;
  }, [ingresos]);

  // Cancellation modal state
  const [cancelTarget, setCancelTarget] = useState<Ingreso | null>(null);
  const [motivoCancelacion, setMotivoCancelacion] = useState('');
  const [cancelling, setCancelling] = useState(false);

  // Assign technicians modal state
  const [ingresoParaAsignar, setIngresoParaAsignar] = useState<Ingreso | null>(null);

  // Ver Diagnóstico modal state
  const [ingresoVerDiag, setIngresoVerDiag] = useState<Ingreso | null>(null);

  // Ver Orden modal state (solo lectura)
  const [ingresoVerOrden, setIngresoVerOrden] = useState<Ingreso | null>(null);

  // Rediagnosticar confirm state
  const [rediagTarget, setRediagTarget] = useState<Ingreso | null>(null);
  const [rediagnosticando, setRediagnosticando] = useState(false);

  // Entregar Vehículo state
  const [entregarTarget, setEntregarTarget] = useState<Ingreso | null>(null);
  const [entregando, setEntregando] = useState(false);
  const [kmEntrega, setKmEntrega] = useState('');
  const [kmEntregaError, setKmEntregaError] = useState('');
  const [entregaError, setEntregaError] = useState('');
  useEffect(() => { setKmEntrega(''); setKmEntregaError(''); setEntregaError(''); }, [entregarTarget?.id]);

  // Timeline Drawer state
  const [ingresoParaTimeline, setIngresoParaTimeline] = useState<Ingreso | null>(null);

  // Editar Entrada state
  const [ingresoParaEditar, setIngresoParaEditar] = useState<Ingreso | null>(null);

  // Sincronización Renting state
  const [showRentingModal, setShowRentingModal] = useState(false);
  const [rentingModalData, setRentingModalData] = useState<{
    ingresoId: string;
    placa: string;
    date?: string;
    description?: string;
    items: RentingSyncItem[];
    kilometrajeEntrega?: number;
    requiereOdometro?: boolean;
  }>({ ingresoId: '', placa: '', items: [] });

  useEffect(() => {
    const handleKeyDown = (e: KeyboardEvent) => {
      if (e.key === '/' && document.activeElement?.tagName !== 'INPUT' && document.activeElement?.tagName !== 'TEXTAREA') {
        e.preventDefault();
        searchInputRef.current?.focus();
      }
    };
    window.addEventListener('keydown', handleKeyDown);
    return () => window.removeEventListener('keydown', handleKeyDown);
  }, []);

  const fetchIngresos = async (silent = false) => {
    try {
      if (!silent) setLoading(true);
      const { data } = await api.get('/ingresos/activos');
      setIngresos(data?.ingresos || []);
      setPromediosSLA(data?.promediosSLA || {});
      if (data?.intervaloSeguimientoHoras) {
        setIntervaloSeguimiento(data.intervaloSeguimientoHoras);
      }
    } catch (error) {
      console.error('Error fetching ingresos:', error);
    } finally {
      if (!silent) setLoading(false);
    }
  };

  const handleCambiarIntervalo = async (horas: 4 | 6 | 10) => {
    try {
      setIntervaloSeguimiento(horas);
      await api.put('/ingresos/config/seguimiento', { intervalo_seguimiento_horas: horas });
      fetchIngresos(true);
    } catch (err) {
      console.error('Error actualizando intervalo de seguimiento:', err);
    }
  };

  const isAnyModalOpen = Boolean(
    cancelTarget ||
    ingresoParaAsignar ||
    ingresoVerDiag ||
    ingresoVerOrden ||
    rediagTarget ||
    entregarTarget ||
    ingresoParaTimeline ||
    ingresoParaEditar ||
    ingresoParaSeguimiento ||
    showRentingModal
  );

  const { isManualRefreshing, lastSyncedAt, checkCentinela, registerUserActivity } = useDashboardCentinela({
    onRefresh: () => fetchIngresos(true),
    intervalMs: 30000,
    minCheckIntervalMs: 8000,
    pause: isAnyModalOpen,
  });

  useEffect(() => {
    fetchIngresos();
  }, []);

  // ── Identificar duplicados ──
  const findDuplicates = () => {
    const counts: Record<string, Ingreso[]> = {};
    ingresos.forEach(ing => {
      const vid = ing.vehiculo_id;
      if (vid) {
        if (!counts[vid]) counts[vid] = [];
        counts[vid].push(ing);
      }
    });
    // Retorna array de arreglos de ingresos duplicados
    return Object.values(counts)
      .filter(arr => arr.length > 1)
      .sort((a, b) => (a[0]?.taller_vehiculos?.placa || '').localeCompare(b[0]?.taller_vehiculos?.placa || ''));
  };
  const duplicates = findDuplicates();

  const confirmarCancelacion = async () => {
    if (!cancelTarget || !motivoCancelacion.trim()) return;
    try {
      setCancelling(true);
      await api.put(`/ingresos/${cancelTarget.id}`, {
        estado: 'cancelado',
        motivo_cancelacion: motivoCancelacion.trim(),
      });
      setCancelTarget(null);
      setMotivoCancelacion('');
      fetchIngresos();
    } catch (err) {
      console.error('Error cancelando:', err);
    } finally {
      setCancelling(false);
    }
  };

  const confirmarRediagnosticar = async () => {
    if (!rediagTarget) return;
    try {
      setRediagnosticando(true);
      await api.post(`/ingresos/${rediagTarget.id}/rediagnosticar`);
      const targetId = rediagTarget.id;
      setRediagTarget(null);
      fetchIngresos();
      navigate(`/${slug}/diagnostico/${targetId}`);
    } catch (err) {
      console.error('Error rediagnosticando:', err);
    } finally {
      setRediagnosticando(false);
    }
  };

  const confirmarEntrega = async () => {
    if (!entregarTarget) return;
    const requiereOdometro = Boolean(entregarTarget.aplica_renting && entregarTarget.items_factura?.some(esCambioAceite));
    const kilometrajeEntrega = requiereOdometro
      ? kilometrajeRecepcion(entregarTarget) ?? parseKilometraje(kmEntrega)
      : undefined;
    if (kilometrajeEntrega === null) { setKmEntregaError(t('ui.KilometrajeEntrega.invalid_odometer')); return; }
    try {
      setEntregando(true);
      setEntregaError('');
      const res = await api.put(`/ingresos/${entregarTarget.id}`, {
        estado: 'entregado',
        kilometraje_entrega: kilometrajeEntrega
      });
      const faltantes: string[] = res.data?.inventario_faltantes ?? [];
      setAvisoInventario(faltantes.length
        ? t('ui.Checkout.vehicle_delivered_stock_deduction_is_still_pending', { value1: faltantes.join(', ') })
        : '');
      fetchIngresos();
      
      const targetBackup = entregarTarget;
      setEntregarTarget(null);

      // Si califica para Renting y no está sincronizado, abrir modal de confirmación
      if (res.data?.renting_info?.aplica_renting && !res.data?.renting_info?.ya_sincronizado) {
        setRentingModalData({
          ingresoId: targetBackup.id,
          placa: res.data.renting_info.prefill?.placa || targetBackup.taller_vehiculos?.placa || '',
          date: res.data.renting_info.prefill?.date,
          description: res.data.renting_info.prefill?.description,
          kilometrajeEntrega,
          requiereOdometro,
          items: res.data.renting_info.prefill?.items || []
        });
        setShowRentingModal(true);
      }
    } catch (err: any) {
      setEntregaError(localizedApiError(err.response?.data?.error, appI18n.t('ui.Dashboard.deliver_error')));
    } finally {
      setEntregando(false);
    }
  };

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <div className="animate-spin rounded-full h-12 w-12 border-b-2 border-indigo-600"></div>
      </div>
    );
  }

  // Calcula totales para el modal de orden
  const calcularTotales = (ingreso: Ingreso) => {
    const items = ingreso.items_factura || [];
    const suma = items.reduce((acc: number, i: any) => acc + (i.total || 0), 0);
    return suma.toLocaleString(regional.locale);
  };

  return (
    <div className="space-y-6">

      {/* ── Cancellation Modal ── */}
      {cancelTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-red-100 rounded-full"><AlertTriangle size={22} className="text-red-600" /></div>
              <div>
                <h3 className="font-bold text-slate-900 text-lg">{t('cancel_modal.title')}</h3>
                <p className="text-slate-500 text-sm">{t('cancel_modal.vehicle')} <strong>{cancelTarget.taller_vehiculos?.placa}</strong></p>
              </div>
            </div>
            <p className="text-slate-600 text-sm">{t('cancel_modal.warning')}</p>
            <textarea rows={3} className="w-full border border-slate-200 bg-slate-50 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-red-500 outline-none resize-none" placeholder={t('cancel_modal.placeholder')} value={motivoCancelacion} onChange={e => setMotivoCancelacion(e.target.value)} autoFocus />
            <div className="flex gap-3 justify-end">
              <button onClick={() => { setCancelTarget(null); setMotivoCancelacion(''); }} className="px-5 py-2 border border-slate-200 rounded-lg text-slate-600 font-medium hover:bg-slate-50 transition">{t('cancel_modal.btn_back')}</button>
              <button onClick={confirmarCancelacion} disabled={cancelling || !motivoCancelacion.trim()} className="px-5 py-2 bg-red-600 hover:bg-red-700 text-white font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-2">
                {cancelling ? <Loader2 size={16} className="animate-spin" /> : <XCircle size={16} />}
                {t('cancel_modal.btn_confirm')}
              </button>
            </div>
          </div>
        </div>
      )}

      {/* ── Entregar Vehículo Modal ── */}
      {entregarTarget && (() => {
        const items = Array.isArray(entregarTarget.items_factura) ? entregarTarget.items_factura : [];
        const tieneManoObra = items.some((i: any) => i.tipo === 'mano_obra');
        const tieneTecnicos = Array.isArray(entregarTarget.taller_ingresos_tecnicos) && entregarTarget.taller_ingresos_tecnicos.length > 0;
        const faltaTecnicoMO = tieneManoObra && !tieneTecnicos;
        const requiereOdometro = Boolean(entregarTarget.aplica_renting && items.some(esCambioAceite));
        const kmRecepcion = kilometrajeRecepcion(entregarTarget);

        return (
          <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
            <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6">
              <div className="flex items-center gap-3 text-emerald-600 mb-4">
                <CheckSquare size={28} />
                <h2 className="text-xl font-bold text-slate-900">{t('checkout.btn_entregar')}</h2>
              </div>
              <p className="text-slate-600 mb-4">
                {appI18n.t("ui.Dashboard.confirm_delivery_of_vehicle")} <strong>{entregarTarget.taller_vehiculos?.placa}</strong>{appI18n.t("ui.Dashboard.the_order_will_move_to_the_delivered_vehicle")}
              </p>

              {faltaTecnicoMO && (
                <div className="bg-amber-50 border border-amber-300 rounded-xl p-3.5 mb-5 text-xs text-amber-900 flex items-start gap-2.5">
                  <AlertTriangle size={18} className="text-amber-600 shrink-0 mt-0.5" />
                  <div>
                    <strong className="font-bold block text-amber-950">{appI18n.t("ui.Dashboard.attention_labor_without_an_assigned_technician")}</strong>
                    <p className="mt-1 leading-relaxed">
                      {appI18n.t("ui.Dashboard.this_order_includes_billed_labor_without_an_assigned")}
                    </p>
                    <button
                      type="button"
                      onClick={() => {
                        const target = entregarTarget;
                        setEntregarTarget(null);
                        setIngresoParaAsignar(target);
                      }}
                      className="mt-2.5 text-xs font-bold text-indigo-700 hover:text-indigo-900 bg-white border border-indigo-200 hover:bg-indigo-50 px-2.5 py-1.5 rounded-lg inline-flex items-center gap-1 shadow-xs transition cursor-pointer"
                    >
                      <Wrench size={13} /> {appI18n.t("ui.Dashboard.assign_a_technician_before_delivery")}
                    </button>
                  </div>
                </div>
              )}

              {requiereOdometro && kmRecepcion !== null && (
                <div className="mb-5"><KilometrajeRecepcionInfo km={kmRecepcion} /></div>
              )}
              {requiereOdometro && kmRecepcion === null && (
                <div className="mb-5">
                  <CampoKilometrajeEntrega
                    value={kmEntrega}
                    onChange={(v) => { setKmEntrega(v); setKmEntregaError(''); }}
                    error={kmEntregaError}
                    autoFocus
                    onEnter={confirmarEntrega}
                  />
                </div>
              )}

              {entregaError && (
                <div className="bg-red-50 border border-red-200 rounded-xl p-3 mb-5 text-sm text-red-700 flex items-start gap-2">
                  <AlertTriangle size={16} className="shrink-0 mt-0.5" /> {entregaError}
                </div>
              )}

              <div className="flex gap-3 justify-end">
                <button onClick={() => setEntregarTarget(null)} className="px-4 py-2 border border-slate-200 rounded-lg text-slate-600 font-medium hover:bg-slate-50 transition cursor-pointer">{t('diagnostico.btn_cancelar')}</button>
                <button onClick={confirmarEntrega} disabled={entregando} className="px-4 py-2 bg-emerald-600 hover:bg-emerald-700 text-white font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-2 cursor-pointer">
                  {entregando ? <Loader2 size={16} className="animate-spin" /> : <CheckSquare size={16} />}
                  {t('checkout.btn_entregar')}
                </button>
              </div>
            </div>
          </div>
        );
      })()}

      {/* ── Assign Technicians Modal ── */}
      {ingresoParaAsignar && (
        <ModalAsignarTecnicos
          ingresoId={ingresoParaAsignar.id}
          tecnicosAsignadosIds={(ingresoParaAsignar.taller_ingresos_tecnicos || []).map((t: any) => t.taller_tecnicos?.id).filter(Boolean)}
          onClose={() => setIngresoParaAsignar(null)}
          onSuccess={() => { setIngresoParaAsignar(null); fetchIngresos(); }}
        />
      )}

      {/* ── Ver Diagnóstico Modal (solo lectura) ── */}
      {ingresoVerDiag && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-indigo-100 rounded-full"><FileSearch size={20} className="text-indigo-600" /></div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">{appI18n.t("ui.Dashboard.diagnosis")}</h3>
                  <p className="text-slate-500 text-sm">{appI18n.t("ui.Dashboard.plate")} <strong>{ingresoVerDiag.taller_vehiculos?.placa}</strong></p>
                </div>
              </div>
              <button onClick={() => setIngresoVerDiag(null)} className="text-slate-400 hover:text-slate-700 transition"><XCircle size={22} /></button>
            </div>
            <div className="bg-slate-50 rounded-xl p-4 space-y-3">
              <div>
                <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">{appI18n.t("ui.Dashboard.reason_for_visit")}</p>
                <p className="text-slate-800 text-sm leading-relaxed">{ingresoVerDiag.motivo_visita || '—'}</p>
              </div>
              {ingresoVerDiag.diagnostico_mecanico && Object.keys(ingresoVerDiag.diagnostico_mecanico).length > 0 ? (
                <div>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">{appI18n.t("ui.Dashboard.mechanical_diagnosis")}</p>
                  <div className="space-y-2">
                    {Object.entries(ingresoVerDiag.diagnostico_mecanico).map(([sistema, detalle]: [string, any]) => (
                      detalle?.estado && detalle.estado !== 'buen_estado' ? (
                        <div key={sistema} className="bg-white border border-slate-200 rounded-lg p-3">
                          <p className="font-semibold text-slate-800 capitalize text-sm">{t(`diagnostico.sistemas.${sistema}`, { defaultValue: sistema.replace(/_/g, ' ') })}</p>
                          <p className="text-xs text-slate-500 mt-0.5">{appI18n.t("ui.Dashboard.status")} <span className="font-medium text-amber-600">{t(`estado.${detalle.estado}`, { defaultValue: detalle.estado.replace(/_/g, ' ') })}</span></p>
                          {detalle.notas && <p className="text-xs text-slate-600 mt-1">"{detalle.notas}"</p>}
                        </div>
                      ) : null
                    ))}
                  </div>
                </div>
              ) : (
                <p className="text-sm text-slate-400 italic">{appI18n.t("ui.Dashboard.no_mechanical_diagnosis_recorded")}</p>
              )}
            </div>
            <button onClick={() => setIngresoVerDiag(null)} className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition text-sm">{appI18n.t("ui.Dashboard.close")}</button>
          </div>
        </div>
      )}

      {/* ── Visualizar Orden Modal (solo lectura) ── */}
      {ingresoVerOrden && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg p-6 space-y-4 max-h-[85vh] overflow-y-auto">
            <div className="flex items-center justify-between">
              <div className="flex items-center gap-3">
                <div className="p-2 bg-emerald-100 rounded-full"><Receipt size={20} className="text-emerald-600" /></div>
                <div>
                  <h3 className="font-bold text-slate-900 text-lg">{appI18n.t("ui.Dashboard.service_order")}</h3>
                  <p className="text-slate-500 text-sm">{appI18n.t("ui.Dashboard.plate")} <strong>{ingresoVerOrden.taller_vehiculos?.placa}</strong></p>
                </div>
              </div>
              <button onClick={() => setIngresoVerOrden(null)} className="text-slate-400 hover:text-slate-700 transition"><XCircle size={22} /></button>
            </div>

            <div className="bg-slate-50 rounded-xl p-4 space-y-3">
              {ingresoVerOrden.items_factura && ingresoVerOrden.items_factura.length > 0 ? (
                <>
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-2">{appI18n.t("ui.Dashboard.services_and_parts")}</p>
                  <div className="space-y-2">
                    {ingresoVerOrden.items_factura.map((item: any) => (
                      <div key={item.id} className="bg-white border border-slate-200 rounded-lg px-3 py-2 flex justify-between items-center">
                        <div>
                          <p className="font-medium text-slate-800 text-sm">{item.descripcion}</p>
                          <p className="text-xs text-slate-500">{item.tipo === 'repuesto' ? appI18n.t("ui.Dashboard.part") : appI18n.t("ui.Dashboard.labor")} {appI18n.t("ui.Dashboard.qty")} {mostrarCantidadInventario(item)}</p>
                        </div>
                        <p className="font-bold text-slate-800 text-sm">{format.money(item.total)}</p>
                      </div>
                    ))}
                  </div>
                  <div className="border-t border-slate-200 pt-3 flex justify-between items-center">
                    <span className="font-bold text-slate-700">{appI18n.t("ui.Dashboard.total")}</span>
                    <span className="text-xl font-black text-indigo-700">${calcularTotales(ingresoVerOrden)}</span>
                  </div>
                </>
              ) : (
                <p className="text-sm text-slate-400 italic text-center py-2">{appI18n.t("ui.Dashboard.no_items_have_been_added_to_the_order")}</p>
              )}
              {ingresoVerOrden.notas_factura && (
                <div className="border-t border-slate-100 pt-3">
                  <p className="text-xs font-semibold text-slate-500 uppercase tracking-wider mb-1">{appI18n.t("ui.Dashboard.notes")}</p>
                  <p className="text-sm text-slate-600 italic">"{ingresoVerOrden.notas_factura}"</p>
                </div>
              )}
            </div>
            <button onClick={() => setIngresoVerOrden(null)} className="w-full py-2.5 bg-slate-100 hover:bg-slate-200 text-slate-700 font-medium rounded-xl transition text-sm">{appI18n.t("ui.Dashboard.close")}</button>
          </div>
        </div>
      )}

      {/* ── Rediagnosticar Confirm Modal ── */}
      {rediagTarget && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2 bg-amber-100 rounded-full"><RotateCcw size={20} className="text-amber-600" /></div>
              <div>
                <h3 className="font-bold text-slate-900 text-lg">{appI18n.t("ui.Dashboard.diagnose_again_2")}</h3>
                <p className="text-slate-500 text-sm">{appI18n.t("ui.Dashboard.plate")} <strong>{rediagTarget.taller_vehiculos?.placa}</strong></p>
              </div>
            </div>
            <p className="text-slate-600 text-sm leading-relaxed">
              {appI18n.t("ui.Dashboard.the_vehicle_will_return_to")} <strong>{appI18n.t("ui.Dashboard.diagnosis")}</strong>{appI18n.t("ui.Dashboard.the_current_repair_time_will_be_saved_and")}
            </p>
            <div className="flex gap-3 justify-end">
              <button onClick={() => setRediagTarget(null)} className="px-5 py-2 border border-slate-200 rounded-lg text-slate-600 font-medium hover:bg-slate-50 transition">{appI18n.t("ui.Dashboard.cancel")}</button>
              <button onClick={confirmarRediagnosticar} disabled={rediagnosticando} className="px-5 py-2 bg-amber-500 hover:bg-amber-600 text-white font-bold rounded-lg transition disabled:opacity-50 flex items-center gap-2">
                {rediagnosticando ? <Loader2 size={16} className="animate-spin" /> : <RotateCcw size={16} />}
                {appI18n.t("ui.Dashboard.yes_diagnose_again")}
              </button>
            </div>
          </div>
        </div>
      )}

      {avisoInventario && <p role="status" className="mb-4 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">{avisoInventario}</p>}
      {mostradorHoy && mostradorHoy.ventas > 0 && (
        <div className="mb-4 rounded-xl border border-slate-200 bg-white px-4 py-3 text-sm text-slate-700">
          <span className="font-semibold">{appI18n.t("ui.Dashboard.counter_sales_today")}</span>
          {appI18n.t('ui.Dashboard.revenue')}{format.money(mostradorHoy.ingreso)}
          {appI18n.t('ui.Dashboard.profit')}{format.money(mostradorHoy.utilidad)}
        </div>
      )}

      {/* ── Header ── */}
      <div className="flex flex-col md:flex-row justify-between items-start md:items-center mb-6 gap-4">
        <div>
          <h1 className="text-3xl font-bold text-slate-900 tracking-tight flex items-center gap-3">
            {t('dashboard.title')}
            {ingresos.length > 0 && (
              <span
                className="bg-indigo-100 text-indigo-700 text-sm font-bold px-3 py-1 rounded-full shadow-sm"
                title={`${ingresos.length} ${t('dashboard.vehiculos_activos', 'vehículos activos')}`}
              >
                {ingresos.length}
              </span>
            )}
          </h1>
          <div className="flex flex-wrap items-center gap-3 mt-1">
            <p className="text-slate-500 text-sm">{t('dashboard.subtitle')}</p>
            {lastSyncedAt && (
              <span className="inline-flex items-center gap-1.5 text-xs text-slate-400 border-l border-slate-200 pl-3">
                <span className="w-1.5 h-1.5 rounded-full bg-emerald-500" />
                <span>
                  {t('dashboard.actualizado', 'Actualizado')}{' '}
                  {lastSyncedAt.toLocaleTimeString(displayLocale(), { hour: '2-digit', minute: '2-digit' })}
                </span>
              </span>
            )}
          </div>
        </div>
        <div className="flex flex-col sm:flex-row items-center gap-3 w-full md:w-auto">
          {/* Botón de Refresco Centinela */}
          <button
            onClick={() => checkCentinela(true)}
            disabled={isManualRefreshing}
            title={t('dashboard.sincronizar_ahora', 'Sincronizar cambios ahora')}
            className="flex items-center justify-center gap-2 border border-slate-200 bg-white text-slate-600 hover:text-indigo-600 hover:border-indigo-300 px-3.5 py-2 rounded-xl font-medium text-sm transition shadow-sm w-full sm:w-auto disabled:opacity-60 cursor-pointer"
          >
            <RotateCcw size={15} className={isManualRefreshing ? 'animate-spin text-indigo-600' : ''} />
            <span className="text-xs sm:text-sm">
              {isManualRefreshing ? t('dashboard.refrescando', 'Actualizando...') : t('dashboard.btn_refrescar', 'Refrescar')}
            </span>
          </button>

          <div className="relative w-full sm:w-64">
            <Search className="absolute left-3 top-1/2 -translate-y-1/2 text-slate-400" size={18} />
            <input 
              ref={searchInputRef}
              type="text" 
              placeholder={appI18n.t("ui.Dashboard.search_by_plate_or_customer_press")}
              value={searchTerm}
              onFocus={() => {
                registerUserActivity();
                checkCentinela();
              }}
              onChange={(e) => {
                registerUserActivity();
                setSearchTerm(e.target.value);
              }}
              className="w-full pl-10 pr-10 py-2 bg-white border border-slate-200 rounded-xl text-sm focus:ring-2 focus:ring-indigo-500 outline-none transition-shadow shadow-sm"
            />
            {searchTerm && (
              <button 
                onClick={() => setSearchTerm('')}
                className="absolute right-3 top-1/2 -translate-y-1/2 text-slate-400 hover:text-slate-600 transition-colors"
                title={appI18n.t("ui.Dashboard.clear_search")}
              >
                <X size={16} />
              </button>
            )}
          </div>
          <button
            onClick={() => {
              trackEvent('dashboard.click_historial_salidas', { from_path: location.pathname });
              navigate(`/${slug}/historial`);
            }}
            className="flex items-center justify-center gap-2 border border-slate-200 bg-white text-slate-600 hover:text-indigo-600 hover:border-indigo-300 px-4 py-2 rounded-xl font-medium text-sm transition shadow-sm w-full sm:w-auto"
          >
            <History size={16} /> {t('dashboard.btn_historial')}
          </button>
        </div>
      </div>

      {/* ── Conteo por Estado y Filtros Rápidos ── */}
      {ingresos.length > 0 && (
        <div className="space-y-3 mb-6">
          <div className="flex items-center gap-2 overflow-x-auto pb-1 scrollbar-none sm:flex-wrap">
            {/* Botón Todos */}
            <button
              type="button"
              onClick={() => setFiltroEstado(null)}
              className={`px-3.5 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 border cursor-pointer ${
                filtroEstado === null
                  ? 'bg-slate-900 text-white border-slate-900 shadow-xs'
                  : 'bg-white text-slate-600 border-slate-200 hover:border-slate-300 hover:bg-slate-50'
              }`}
            >
              <span>{t('dashboard.todos', 'Todos')}</span>
              <span
                className={`px-1.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                  filtroEstado === null ? 'bg-slate-800 text-white' : 'bg-slate-100 text-slate-700'
                }`}
              >
                {ingresos.length}
              </span>
            </button>

            {/* Chips por Estado */}
            {ESTADOS_CONFIG.map(est => {
              const count = conteoPorEstado[est.id] || 0;
              const isSelected = filtroEstado === est.id;
              const Icon = est.icon;

              return (
                <button
                  key={est.id}
                  type="button"
                  onClick={() => setFiltroEstado(prev => (prev === est.id ? null : est.id))}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 shrink-0 border cursor-pointer ${
                    isSelected
                      ? est.colors.active
                      : `${est.colors.inactive} ${count === 0 ? 'opacity-55' : ''}`
                  }`}
                  title={`${t(est.labelKey, est.defaultLabel)}: ${count}`}
                >
                  <Icon size={14} className={isSelected ? 'text-white' : ''} />
                  <span>{t(est.labelKey, est.defaultLabel)}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-extrabold min-w-[20px] text-center ${
                      isSelected ? est.colors.badgeActive : est.colors.badgeInactive
                    }`}
                  >
                    {count}
                  </span>
                </button>
              );
            })}
          </div>

          {/* Barra de alerta de demoras + frecuencia de seguimiento */}
          <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
            {(() => {
              const totalAlertas = ingresos.filter(
                (i) => i.requiere_actualizacion || (i.estado_demora && i.estado_demora !== 'a_tiempo')
              ).length;
              return (
                <button
                  type="button"
                  onClick={() => setSoloAlertasDemora((prev) => !prev)}
                  className={`px-3 py-1.5 rounded-xl text-xs font-bold transition flex items-center gap-2 border cursor-pointer ${
                    soloAlertasDemora
                      ? 'bg-red-600 text-white border-red-600 shadow-sm'
                      : totalAlertas > 0
                        ? 'bg-amber-50 text-amber-800 border-amber-300 hover:bg-amber-100'
                        : 'bg-slate-50 text-slate-500 border-slate-200 hover:bg-slate-100'
                  }`}
                >
                  <BellRing size={14} />
                  <span>{appI18n.t("ui.Dashboard.overdue_awaiting_updates")}</span>
                  <span
                    className={`px-1.5 py-0.5 rounded-full text-[11px] font-extrabold ${
                      soloAlertasDemora ? 'bg-white/25 text-white' : totalAlertas > 0 ? 'bg-amber-200 text-amber-900' : 'bg-slate-200 text-slate-600'
                    }`}
                  >
                    {totalAlertas}
                  </span>
                </button>
              );
            })()}

            <div className="flex items-center gap-1.5 text-xs text-slate-600 bg-slate-50 border border-slate-200 rounded-xl px-2.5 py-1">
              <Clock size={13} className="text-slate-400" />
              <span className="hidden sm:inline">{appI18n.t("ui.Dashboard.remind_me_to_update_every")}</span>
              {([4, 6, 10] as const).map((h) => (
                <button
                  key={h}
                  type="button"
                  onClick={() => handleCambiarIntervalo(h)}
                  className={`px-2 py-0.5 rounded-lg font-bold transition cursor-pointer ${
                    intervaloSeguimiento === h
                      ? 'bg-indigo-600 text-white'
                      : 'text-slate-600 hover:bg-slate-200'
                  }`}
                >
                  {h}h
                </button>
              ))}
            </div>
          </div>

          {/* Indicador de filtro activo */}
          {filtroEstado && (
            <div className="flex items-center gap-2 text-xs text-slate-600 bg-slate-50 border border-slate-200 px-3 py-1 rounded-xl w-fit">
              <span>{t('dashboard.filtrando_por', 'Mostrando solo')}:</span>
              <span className="font-bold text-slate-800 capitalize">
                {t(`estado.${filtroEstado}`, filtroEstado)}
              </span>
              <button
                onClick={() => setFiltroEstado(null)}
                className="ml-1 text-slate-400 hover:text-slate-700 font-bold p-0.5 rounded cursor-pointer transition flex items-center gap-1 hover:bg-slate-200/50"
                title={t('dashboard.limpiar_filtro', 'Mostrar todos')}
              >
                <X size={12} />
                <span className="text-[11px] font-medium">{t('dashboard.limpiar_filtro', 'Mostrar todos')}</span>
              </button>
            </div>
          )}
        </div>
      )}

      {/* ── Alerta de Vehículos Duplicados ── */}
      {duplicates.length > 0 && (
        <div className="mb-6 bg-red-50 border border-red-200 rounded-2xl p-6 shadow-sm">
          <div className="flex items-start gap-4">
            <div className="bg-red-100 p-3 rounded-full shrink-0">
              <AlertTriangle className="text-red-600 w-6 h-6" />
            </div>
            <div className="flex-1">
              <h3 className="text-lg font-bold text-red-900">{appI18n.t("ui.Dashboard.duplicate_vehicles_detected")}</h3>
              <p className="text-red-700 text-sm mt-1 mb-4">
                {appI18n.t("ui.Dashboard.the_following_vehicles_have_more_than_one_active")}
              </p>
              
              <div className="space-y-4">
                {duplicates.map((grupo, idx) => (
                  <div key={idx} className="bg-white border border-red-100 rounded-xl p-4 shadow-sm flex flex-col md:flex-row md:items-center justify-between gap-4">
                    <div className="flex items-center gap-3">
                      <div className="bg-slate-100 p-2 rounded-lg"><Car size={20} className="text-slate-600" /></div>
                      <div>
                        <p className="font-bold text-slate-900 text-lg tracking-widest">{grupo[0].taller_vehiculos?.placa}</p>
                        <p className="text-xs text-slate-500">{grupo.length} {appI18n.t("ui.Dashboard.active_visits")}</p>
                      </div>
                    </div>
                    
                    <div className="flex flex-col gap-2 w-full md:w-auto">
                      {grupo.map(ing => (
                        <div key={ing.id} className="flex items-center justify-between gap-4 bg-slate-50 border border-slate-200 px-3 py-2 rounded-lg">
                          <div>
                            <p className="text-xs font-semibold text-slate-700 uppercase">{t(`estado.${ing.estado}`)}</p>
                            <p className="text-[10px] text-slate-500">{format.dateTime(new Date(ing.fecha_ingreso))}</p>
                          </div>
                          <div className="flex gap-2">
                            {/* Botón rápido según estado para gestionar la salida */}
                            {['recepcion', 'diagnostico'].includes(ing.estado) && (
                              <button onClick={() => navigate(`/${slug}/diagnostico/${ing.id}`)} className="px-3 py-1 bg-indigo-600 text-white text-xs font-medium rounded-md hover:bg-indigo-700 transition">{appI18n.t("ui.Dashboard.diagnose")}</button>
                            )}
                            {['cotizacion', 'esperando_aprobacion'].includes(ing.estado) && (
                              <button onClick={() => navigate(`/${slug}/checkout/${ing.id}`)} className="px-3 py-1 bg-orange-500 text-white text-xs font-medium rounded-md hover:bg-orange-600 transition">{appI18n.t("ui.Dashboard.create_order")}</button>
                            )}
                            {ing.estado === 'en_reparacion' && (
                              <button onClick={() => setEntregarTarget(ing)} className="px-3 py-1 bg-emerald-600 text-white text-xs font-medium rounded-md hover:bg-emerald-700 transition">{appI18n.t("ui.Dashboard.deliver")}</button>
                            )}
                            <button onClick={() => setIngresoParaEditar(ing)} className="px-2 py-1 border border-indigo-200 text-indigo-600 hover:bg-indigo-50 text-xs font-medium rounded-md transition" title={t('card.btn_editar_ingreso', 'Editar Entrada')}>
                              <FileEdit size={13} />
                            </button>
                            <button onClick={() => setCancelTarget(ing)} className="px-3 py-1 border border-red-200 text-red-600 hover:bg-red-50 text-xs font-medium rounded-md transition" title={appI18n.t("ui.Dashboard.cancel_visit")}>
                              {appI18n.t("ui.Dashboard.cancel")}
                            </button>
                          </div>
                        </div>
                      ))}
                    </div>
                  </div>
                ))}
              </div>
            </div>
          </div>
        </div>
      )}


      {/* ── Cards ── */}
      {(() => {
        const term = normalizeString(searchTerm);
        const ingresosFiltrados = ingresos.filter(ing => {
          if (filtroEstado && ing.estado !== filtroEstado) {
            return false;
          }
          if (soloAlertasDemora) {
            const tieneAlerta = Boolean(ing.requiere_actualizacion) || (ing.estado_demora && ing.estado_demora !== 'a_tiempo');
            if (!tieneAlerta) return false;
          }
          const placa = normalizeString(ing.taller_vehiculos?.placa ?? '');
          const cliente = normalizeString(ing.taller_vehiculos?.taller_clientes?.nombre_completo ?? '');
          const marca = normalizeString(ing.taller_vehiculos?.marca ?? '');
          return placa.includes(term) || cliente.includes(term) || marca.includes(term);
        });

        if (ingresos.length === 0) {
          return (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-12 text-center flex flex-col items-center">
              <div className="bg-slate-50 p-4 rounded-full mb-4"><CheckCircle2 size={48} className="text-slate-300" /></div>
              <h3 className="text-xl font-medium text-slate-900">{t('dashboard.no_vehicles')}</h3>
              <p className="text-slate-500 mt-2 max-w-md">{t('dashboard.no_vehicles_desc')}</p>
            </div>
          );
        }

        if (ingresosFiltrados.length === 0) {
          return (
            <div className="bg-white rounded-2xl shadow-sm border border-slate-200 p-12 text-center flex flex-col items-center">
              <div className="bg-slate-50 p-4 rounded-full mb-4"><Search size={48} className="text-slate-300" /></div>
              <h3 className="text-xl font-medium text-slate-900">
                {searchTerm
                  ? appI18n.t("ui.Dashboard.no_results_found_for", { value1: searchTerm })
                  : t('dashboard.no_encontrados_estado', 'No hay vehículos en este estado')}
              </h3>
              <p className="text-slate-500 mt-2 mb-4">
                {searchTerm
                  ? appI18n.t('ui.Dashboard.search_again')
                  : appI18n.t('ui.Dashboard.empty_stage')}
              </p>
              <button
                onClick={() => {
                  setSearchTerm('');
                  setFiltroEstado(null);
                }}
                className="px-4 py-2 bg-indigo-50 text-indigo-700 hover:bg-indigo-100 rounded-lg font-medium transition text-sm cursor-pointer"
              >
                {t('dashboard.ver_todos', 'Ver todos los vehículos')}
              </button>
            </div>
          );
        }

        return (
          <div className="grid grid-cols-1 md:grid-cols-2 lg:grid-cols-3 gap-6">
            {ingresosFiltrados.map((ingreso) => {
            const enDiagnostico = ['recepcion', 'diagnostico'].includes(ingreso.estado);
            const enOrden = ['esperando_aprobacion', 'en_reparacion'].includes(ingreso.estado);
            const tieneOrden = enOrden && Array.isArray(ingreso.items_factura) && ingreso.items_factura.length > 0;

            return (
              <div key={ingreso.id} className="bg-white rounded-2xl shadow-sm border border-slate-200 overflow-hidden hover:shadow-md transition-shadow duration-300 flex flex-col">
                <div className="p-6 flex-1">
                  <div className="flex justify-between items-start mb-4">
                  {/* Cabecera semántica no interactiva — la acción de bitácora está en el footer */}
                  <div className="flex items-center gap-3 w-full">
                    <div className="bg-slate-100 p-3 rounded-xl text-slate-700">
                      <Car size={24} />
                    </div>
                    <div className="flex-1 min-w-0">
                      <h3 className="text-xl font-bold text-slate-900 leading-tight">
                        {ingreso.taller_vehiculos?.placa}
                      </h3>
                      <p className="text-sm font-bold text-slate-800 bg-indigo-50 px-2 py-0.5 rounded inline-block mt-1 border border-indigo-100">
                        {ingreso.taller_vehiculos?.marca} {ingreso.taller_vehiculos?.linea} {ingreso.taller_vehiculos?.modelo_anio ? ` - ${ingreso.taller_vehiculos.modelo_anio}` : ''}
                      </p>
                    </div>
                  </div>
                    <span className={`px-3 py-1 rounded-full text-xs font-semibold border ${estadoColors[ingreso.estado] || 'bg-slate-100 text-slate-800 border-slate-200'}`}>
                      {t(`estado.${ingreso.estado}`)}
                    </span>
                  </div>

                  {ingreso.estado_desde && (
                    <div className="mt-2 flex justify-end">
                      <CronometroInteligente estadoDesde={ingreso.estado_desde} promedioHistorico={promediosSLA[ingreso.estado] || 0} />
                    </div>
                  )}

                  <div className="space-y-2.5 mt-4">
                    <div className="flex items-center justify-between text-slate-600 text-sm group">
                      <div className="flex items-center gap-3 min-w-0 flex-1">
                        <FileText size={15} className="text-slate-400 shrink-0" />
                        <span className="truncate" title={ingreso.motivo_visita}>
                          <span className="font-medium text-slate-900 mr-1">{t('card.motivo')}</span>
                          {ingreso.motivo_visita}
                        </span>
                      </div>
                      <button
                        onClick={() => setIngresoParaEditar(ingreso)}
                        className="text-indigo-600 hover:text-indigo-800 p-1 hover:bg-indigo-50 rounded-md transition shrink-0 ml-1.5 cursor-pointer opacity-80 group-hover:opacity-100"
                        title={t('card.btn_editar_ingreso', 'Editar entrada del vehículo')}
                      >
                        <FileEdit size={14} />
                      </button>
                    </div>
                    <div className="flex items-start gap-3 text-slate-600 text-sm">
                      <Key size={15} className="text-slate-400 shrink-0 mt-0.5" />
                      <div className="flex flex-col">
                        <span>
                          <span className="font-medium text-slate-900 mr-1">{t('card.cliente')}</span>
                          {ingreso.taller_vehiculos?.taller_clientes?.nombre_completo}
                        </span>
                        <span className="text-slate-500 text-xs mt-1 flex items-center gap-1.5 bg-slate-50 px-2 py-1 rounded-md border border-slate-100 self-start">
                          <Phone size={12} className="text-slate-400" /> {ingreso.taller_vehiculos?.taller_clientes?.telefono || appI18n.t("ui.Dashboard.no_phone_number")}
                        </span>
                      </div>
                    </div>
                    <div className="flex items-center gap-3 text-slate-600 text-sm">
                      <CalendarDays size={15} className="text-slate-400 shrink-0" />
                      <span>
                        <span className="font-medium text-slate-900 mr-1">{t('card.ingreso')}</span>
                        {format.date(new Date(ingreso.fecha_ingreso))}
                      </span>
                    </div>

                    {/* Promesa de salida y seguimiento periódico */}
                    <div className="flex flex-wrap items-center justify-between gap-2 pt-1">
                      {ingreso.fecha_entrega_estimada ? (
                        <div
                          className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-semibold border ${
                            ingreso.estado_demora === 'vencido'
                              ? 'bg-red-50 text-red-700 border-red-200'
                              : ingreso.estado_demora === 'en_riesgo'
                                ? 'bg-amber-50 text-amber-800 border-amber-200'
                                : 'bg-emerald-50 text-emerald-700 border-emerald-200'
                          }`}
                        >
                          <CalendarClock size={13} />
                          <span>
                            {appI18n.t("ui.Dashboard.est_delivery")}{' '}
                            {new Date(ingreso.fecha_entrega_estimada).toLocaleString(displayLocale(), {
                              day: '2-digit',
                              month: 'short',
                              hour: '2-digit',
                              minute: '2-digit'
                            })}
                          </span>
                          {ingreso.estado_demora === 'vencido' && <span className="font-extrabold">{appI18n.t("ui.Dashboard.overdue")}</span>}
                          {ingreso.estado_demora === 'en_riesgo' && <span className="font-extrabold">{appI18n.t("ui.Dashboard.at_risk")}</span>}
                        </div>
                      ) : (
                        <span className="text-xs text-slate-400 italic flex items-center gap-1">
                          <CalendarClock size={12} /> {appI18n.t("ui.Dashboard.no_estimated_date")}
                        </span>
                      )}

                      <button
                        type="button"
                        onClick={() => setIngresoParaSeguimiento(ingreso)}
                        className={`inline-flex items-center gap-1.5 px-2.5 py-1 rounded-lg text-xs font-bold border transition cursor-pointer ${
                          ingreso.requiere_actualizacion
                            ? 'bg-amber-100 text-amber-900 border-amber-300 hover:bg-amber-200 animate-pulse'
                            : 'bg-slate-50 text-slate-700 border-slate-200 hover:bg-indigo-50 hover:text-indigo-700 hover:border-indigo-200'
                        }`}
                        title={appI18n.t("ui.Dashboard.record_a_progress_update_or_reschedule_delivery")}
                      >
                        <BellRing size={12} />
                        <span>
                          {ingreso.requiere_actualizacion
                            ? appI18n.t("ui.Dashboard.post_update_h", { value1: ingreso.horas_sin_actualizacion })
                            : appI18n.t('ui.Dashboard.report_progress')}
                        </span>
                      </button>
                    </div>
                    {ingreso.taller_ingresos_tecnicos && ingreso.taller_ingresos_tecnicos.length > 0 ? (
                      <div className="flex items-start gap-3 text-slate-600 text-sm">
                        <Wrench size={15} className="text-slate-400 shrink-0 mt-0.5" />
                        <span>
                          <span className="font-medium text-slate-900 mr-1">{t('dashboard.tecnicos')}:</span>
                          {ingreso.taller_ingresos_tecnicos.map(t => t.taller_tecnicos?.nombre).filter(Boolean).join(', ')}
                        </span>
                      </div>
                    ) : (
                      Array.isArray(ingreso.items_factura) && ingreso.items_factura.some((i: any) => i.tipo === 'mano_obra') ? (
                        <div className="flex items-center gap-2 bg-amber-50 text-amber-800 text-xs px-2.5 py-1.5 rounded-lg border border-amber-200">
                          <AlertTriangle size={14} className="text-amber-600 shrink-0" />
                          <span><strong>{appI18n.t("ui.Dashboard.no_technician")}</strong> {appI18n.t("ui.Dashboard.labor_pending_commission")}</span>
                        </div>
                      ) : null
                    )}
                  </div>
                </div>

                {/* ── Botones de acción ── */}
                <div className="bg-slate-50 px-4 py-3 border-t border-slate-200 flex flex-wrap gap-2">

                  {/* Asignar técnicos — siempre */}
                  {(() => {
                    const cardTieneManoObra = Array.isArray(ingreso.items_factura) && ingreso.items_factura.some((i: any) => i.tipo === 'mano_obra');
                    const cardSinTecnico = !ingreso.taller_ingresos_tecnicos || ingreso.taller_ingresos_tecnicos.length === 0;
                    const cardAlertaTecnico = cardTieneManoObra && cardSinTecnico;

                    return (
                      <button
                        onClick={() => setIngresoParaAsignar(ingreso)}
                        className={`w-full flex items-center justify-center gap-2 font-medium py-2 px-3 rounded-lg transition text-sm mb-1 cursor-pointer ${
                          cardAlertaTecnico
                            ? 'border border-amber-300 bg-amber-50 hover:bg-amber-100 text-amber-800 font-semibold'
                            : 'border border-indigo-200 text-indigo-700 hover:bg-indigo-50'
                        }`}
                      >
                        <Wrench size={15} /> {t('dashboard.asignar_tecnicos')}
                      </button>
                    );
                  })()}

                  {/* Botones de Diagnóstico extra: Ver diagnóstico (solo en_reparacion) + Rediagnosticar */}
                  {ingreso.estado === 'en_reparacion' && (
                    <>
                      <button onClick={() => setIngresoVerDiag(ingreso)} className="flex-1 flex items-center justify-center gap-1.5 border border-slate-200 text-slate-600 hover:bg-slate-100 font-medium py-2 px-3 rounded-lg transition text-sm" title={appI18n.t("ui.Dashboard.view_diagnosis")}>
                        <FileSearch size={15} /> {appI18n.t("ui.Dashboard.view_diagnosis")}
                      </button>
                      <button onClick={() => setRediagTarget(ingreso)} className="flex-1 flex items-center justify-center gap-1.5 border border-amber-200 text-amber-700 hover:bg-amber-50 font-medium py-2 px-3 rounded-lg transition text-sm" title={appI18n.t("ui.Dashboard.diagnose_again")}>
                        <RotateCcw size={15} /> {appI18n.t("ui.Dashboard.diagnose_again")}
                      </button>
                    </>
                  )}

                  {/* Botones de Orden: Visualizar + Editar (solo si ya tiene ítems guardados) */}
                  {tieneOrden && (
                    <>
                      <button onClick={() => setIngresoVerOrden(ingreso)} className="flex-1 flex items-center justify-center gap-1.5 border border-slate-200 text-slate-600 hover:bg-slate-100 font-medium py-2 px-3 rounded-lg transition text-sm">
                        <Eye size={15} /> {appI18n.t("ui.Dashboard.view_order")}
                      </button>
                      <button onClick={() => navigate(`/${slug}/checkout/${ingreso.id}?edit=true`)} className="flex-1 flex items-center justify-center gap-1.5 border border-indigo-200 text-indigo-700 hover:bg-indigo-50 font-medium py-2 px-3 rounded-lg transition text-sm">
                        <FilePenLine size={15} /> {appI18n.t("ui.Dashboard.edit_order")}
                      </button>
                    </>
                  )}

                  {/* Cancelar — siempre */}
                  <button onClick={() => setCancelTarget(ingreso)} className="flex items-center justify-center gap-1.5 border border-red-200 text-red-600 hover:bg-red-50 font-medium py-2 px-3 rounded-lg transition text-sm flex-none" title={t('cancel_modal.title')}>
                    <XCircle size={15} />
                  </button>

                  {/* WhatsApp — siempre */}
                  <button onClick={() => window.open(generarLinkWhatsApp(ingreso.taller_vehiculos?.taller_clientes?.telefono || '', t('whatsapp.msg_proceso', { nombre: ingreso.taller_vehiculos?.taller_clientes?.nombre_completo, taller: empresaNombre || 'TallerPro', placa: ingreso.taller_vehiculos?.placa })), '_blank')} className="flex items-center justify-center gap-1.5 border border-green-200 text-green-600 hover:bg-green-50 font-medium py-2 px-3 rounded-lg transition text-sm flex-none" title={t('whatsapp.btn_contactar')}>
                    <MessageCircle size={15} />
                  </button>

                  {/* Editar Entrada — siempre disponible */}
                  <button
                    onClick={() => setIngresoParaEditar(ingreso)}
                    className="flex items-center justify-center gap-1.5 border border-indigo-200 text-indigo-600 hover:bg-indigo-50 font-medium py-2 px-3 rounded-lg transition text-sm flex-none cursor-pointer"
                    title={t('card.btn_editar_ingreso', 'Editar entrada del vehículo')}
                  >
                    <FileEdit size={15} />
                  </button>

                  {/* Bitácora — abre TimelineDrawer */}
                  <button
                    onClick={() => {
                      trackEvent('dashboard.click_card_bitacora', { estado: ingreso.estado, from_path: location.pathname });
                      setIngresoParaTimeline(ingreso);
                    }}
                    className="flex items-center justify-center gap-1.5 border border-indigo-200 text-indigo-600 hover:bg-indigo-50 font-medium py-2 px-3 rounded-lg transition text-sm flex-none"
                    title={t('card.btn_bitacora')}
                  >
                    <Activity size={15} />
                  </button>

                  {/* Botón principal por estado */}
                  {enDiagnostico ? (
                    <button onClick={() => navigate(`/${slug}/diagnostico/${ingreso.id}`)} className="flex-1 flex justify-center items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-medium py-2 px-4 rounded-lg transition-colors text-sm">
                      <Wrench size={15} /> {t('card.btn_diagnostico')}
                    </button>
                  ) : ['cotizacion', 'en_reparacion', 'esperando_aprobacion'].includes(ingreso.estado) && !tieneOrden ? (
                    <button onClick={() => navigate(`/${slug}/checkout/${ingreso.id}`)} className="flex-1 flex justify-center items-center gap-2 bg-orange-500 hover:bg-orange-600 text-white font-medium py-2 px-4 rounded-lg transition-colors text-sm">
                      <FilePenLine size={15} /> {appI18n.t("ui.Dashboard.create_service_order")}
                    </button>
                  ) : ingreso.estado === 'en_reparacion' && tieneOrden ? (
                    <button onClick={() => setEntregarTarget(ingreso)} className="flex-1 flex justify-center items-center gap-2 bg-emerald-600 hover:bg-emerald-700 text-white font-medium py-2 px-4 rounded-lg transition-colors text-sm">
                      <CheckSquare size={15} /> {t('checkout.btn_entregar')}
                    </button>
                  ) : null}

                </div>
              </div>
            );
          })}
        </div>
      );
      })()}

      {/* ── Timeline Drawer ── */}
      {ingresoParaTimeline && (
        <TimelineDrawer
          ingresoId={ingresoParaTimeline.id}
          vehiculoInfo={{
            placa:   ingresoParaTimeline.taller_vehiculos?.placa || '',
            marca:   ingresoParaTimeline.taller_vehiculos?.marca || '',
            linea:   ingresoParaTimeline.taller_vehiculos?.linea || '',
            cliente: ingresoParaTimeline.taller_vehiculos?.taller_clientes?.nombre_completo || '',
            estado:  ingresoParaTimeline.estado,
          }}
          onClose={() => setIngresoParaTimeline(null)}
        />
      )}

      {/* ── Modal Editar Entrada ── */}
      {ingresoParaEditar && (
        <ModalEditarIngreso
          ingresoId={ingresoParaEditar.id}
          onClose={() => setIngresoParaEditar(null)}
          onSuccess={() => {
            setIngresoParaEditar(null);
            fetchIngresos();
          }}
        />
      )}

      {/* ── Modal Seguimiento Periódico / Reprogramar Salida ── */}
      {ingresoParaSeguimiento && (
        <ModalSeguimientoIngreso
          ingreso={ingresoParaSeguimiento}
          onClose={() => setIngresoParaSeguimiento(null)}
          onSuccess={(abrirBitacora) => {
            if (abrirBitacora) setIngresoParaTimeline(ingresoParaSeguimiento);
            setIngresoParaSeguimiento(null);
            fetchIngresos();
          }}
        />
      )}

      {/* ── Modal Sincronizar con Renting ── */}
      {showRentingModal && rentingModalData.ingresoId && (
        <RentingSyncModal
          isOpen={showRentingModal}
          onClose={() => {
            setShowRentingModal(false);
            fetchIngresos();
          }}
          ingresoId={rentingModalData.ingresoId}
          placa={rentingModalData.placa}
          initialDate={rentingModalData.date}
          initialDescription={rentingModalData.description}
          initialItems={rentingModalData.items}
          kilometrajeEntrega={rentingModalData.kilometrajeEntrega}
          requiereOdometro={rentingModalData.requiereOdometro}
          onSuccess={() => {
            fetchIngresos();
          }}
        />
      )}
    </div>
  );
};

export default Dashboard;
