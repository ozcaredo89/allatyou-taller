import { CamposCalendario, calendarioInicial, useVistaCalendario, type CalendarioPago } from '../components/CalendarioGasto';
import { CuentaOperacion, useOpcionesCaja } from '../components/CajaComun';
import { useSearchParams } from 'react-router-dom';
import { ExpenseFields, ExpenseReceipt } from '../components/ExpenseFields';
import { regionalFormat, useRegional } from '../utils/regional';
import { useLocalizedDialog } from '../components/useLocalizedDialog';
import appI18n, { displayLocale, localizedApiError } from '../i18n';
import { generarLinkWhatsApp } from '../utils/whatsapp';
import React, { useState, useEffect, useRef } from 'react';
import { useNavigate, useParams } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import {
  Plus, Trash2, Loader2, Receipt, AlertCircle, Check, X,
  Repeat, Tag, CalendarClock, Car, Package, Pencil,
} from 'lucide-react';
import api from '../services/api';
import { getBogotaRange, bogotaToday } from '../utils/dateUtils';
import ModalVincularMasivo from '../components/ModalVincularMasivo';
import SelectorVehiculo from '../components/SelectorVehiculo';

// ─── Tipos ───────────────────────────────────────────────────────────────────
interface Categoria {
  id: string;
  nombre: string;
  color: string;
  icono: string;
  es_default: boolean;
}

interface Gasto {
  placa_referencia?: string | null;
  id: string;
  fecha: string;
  periodo_desde?: string | null;
  periodo_hasta?: string | null;
  descripcion: string;
  cuenta_id?: string | null;
  monto: number;
  proveedor?: string;
  comprobante_url?: string;
  tipo: 'unico' | 'recurrente';
  notas?: string;
  ingreso_id?: string;
  item_id?: string;
  taller_categorias_gastos?: Categoria;
  taller_gastos_recurrentes?: { id: string } | null;
  taller_ingresos?: {
    id: string;
    estado: string;
    fecha_ingreso: string;
    taller_vehiculos?: {
      placa: string;
      marca?: string;
      linea?: string;
    };
  };
}

interface Recurrente {
  id: string;
  nombre: string;
  monto_estimado: number;
  frecuencia: string;
  dia_del_mes?: number | null;
  dia_semana?: number | null;
  calendario_pago?: CalendarioPago | null;
  fecha_inicio?: string;
  fecha_fin?: string | null;
  calendario_desde?: string | null;
  notas?: string | null;
  activa: boolean;
  ultimo_registro?: string;
  proxima_fecha?: string | null;
  vencido?: boolean;
  taller_categorias_gastos?: Categoria;
}

type OpcionVencimiento = { fecha: string; desde: string; hasta: string };
type AvisoPago = {
  error: 'VENCIMIENTO_REQUERIDO' | 'PERIODO_ANTERIOR_PENDIENTE';
  params: { anterior?: OpcionVencimiento | null; siguiente?: OpcionVencimiento | null; actual?: OpcionVencimiento | null };
};

type RespuestaCalendario = {
  error?: unknown;
  params?: { periodo?: string; desde?: string; hasta?: string; con_calendario?: boolean; pago?: { fecha: string; monto: number } | null };
};

const CONFLICTOS_PAGO = ['GASTO_PERIODO_DUPLICADO', 'GASTO_PERIODO_SOLAPADO', 'GASTO_ABONO_NOTA_REQUERIDA'];

const FRECUENCIA_VALUES = ['diario', 'semanal', 'quincenal', 'mensual', 'anual'];




// ─── Componente Principal ─────────────────────────────────────────────────────
const Gastos: React.FC = () => {
  const { regional } = useRegional();
  const caja = useOpcionesCaja();
  const [cuenta, setCuenta] = useState<string | undefined>();
  const [cuentaConfirm, setCuentaConfirm] = useState<string | undefined>();
  const [busquedaCaja] = useSearchParams();
  const gastoCaja = busquedaCaja.get('gasto');
  const hoyCaja = caja.datos?.caja_desde ? caja.datos.hoy : undefined;
  const format = regionalFormat(regional);
  const formatearDinero = format.money;
  const formatearMonto = (value: string) => {
    const digits = value.replace(/\D/g, '');
    return digits ? Number(digits).toLocaleString(regional.locale) : '';
  };
  const { ask, dialog } = useLocalizedDialog();
  const { t } = useTranslation();
  const calendarioFecha = new Intl.DateTimeFormat(displayLocale(), { dateStyle: 'medium', timeZone: 'UTC' });
  const fechaCalendario = (fecha: string) => calendarioFecha.format(new Date(fecha + 'T00:00:00Z'));
  const mensajeCalendario = (respuesta: RespuestaCalendario | undefined, fallback: string) => {
    const { error, params } = respuesta ?? {};
    const claves: Record<string, string> = {
      CALENDARIO_GASTO_INVALIDO: 'calendario_invalido',
      VENCIMIENTO_GASTO_INVALIDO: 'vencimiento_invalido',
      PLANTILLA_GASTO_INEXISTENTE: 'plantilla_inexistente',
      CALENDARIO_CAMBIO_CONCURRENTE: 'calendario_cambio_concurrente',
      PERIODO_ANTERIOR_CAMBIO: 'anterior_cambio',
      GASTO_PERIODO_DUPLICADO: 'duplicado',
      GASTO_PERIODO_SOLAPADO: 'solapado',
      GASTO_ABONO_NOTA_REQUERIDA: 'abono_nota_requerida',
    };
    if (typeof error === 'string' && CONFLICTOS_PAGO.includes(error) && params?.pago && params.desde && params.hasta) {
      return [
        t(error === 'GASTO_PERIODO_SOLAPADO' ? 'gastos.calendario.detalle_solapado' : 'gastos.calendario.detalle_pago', {
          monto: formatearDinero(params.pago.monto), fecha: fechaCalendario(params.pago.fecha),
          desde: fechaCalendario(params.desde), hasta: fechaCalendario(params.hasta),
        }),
        t(params.con_calendario ? 'gastos.calendario.otro_vencimiento' : 'gastos.calendario.otra_fecha'),
        error !== 'GASTO_PERIODO_SOLAPADO' && t('gastos.calendario.instrucciones_abono'),
      ].filter(Boolean).join(' ');
    }
    if (typeof error === 'string' && Object.hasOwn(claves, error)) {
      return t('gastos.calendario.' + claves[error], {
        periodo: t('gastos.calendario.periodo.' + (params?.periodo || 'cubierto')),
      });
    }
    return fallback;
  };
  const descripcionVencimiento = ({ fecha, desde, hasta }: OpcionVencimiento) => t('gastos.calendario.vista', {
    fecha: fechaCalendario(fecha), desde: fechaCalendario(desde), hasta: fechaCalendario(hasta),
  });
  const { slug } = useParams<{ slug: string }>();
  const navigate = useNavigate();

  // ── Estado principal ──
  const [gastos, setGastos] = useState<Gasto[]>([]);
  const [categorias, setCategorias] = useState<Categoria[]>([]);
  const [recurrentes, setRecurrentes] = useState<Recurrente[]>([]);
  const [pendientes, setPendientes] = useState<Recurrente[]>([]);
  const [vistaActiva, setVistaActiva] = useState<'historial' | 'programados'>('historial');
  const [loading, setLoading] = useState(true);
  const [error, setError] = useState('');

  // ── Filtros ──
  const [filtroCategoria, setFiltroCategoria] = useState('');
  const [filtroPreset, setFiltroPreset] = useState<'30dias' | 'este_mes' | 'todos' | 'personalizado'>('30dias');
  const [filtroDesde, setFiltroDesde] = useState(() => getBogotaRange('mes', undefined, regional.timezone).start);
  const [filtroHasta, setFiltroHasta] = useState(() => getBogotaRange('mes', undefined, regional.timezone).end);
  const [totalMonto, setTotalMonto] = useState(0);

  // ── Modal nuevo / editar gasto o plantilla ──
  const [modalOpen, setModalOpen] = useState(false);
  const [modalTab, setModalTab] = useState<'unico' | 'recurrente'>('unico');
  const [editingGastoId, setEditingGastoId] = useState<string | null>(null);
  const [editingRecurrenteId, setEditingRecurrenteId] = useState<string | null>(null);
  const [saving, setSaving] = useState(false);

  // Campos del formulario (gasto único)
  const [form, setForm] = useState({
    fecha: bogotaToday(undefined, regional.timezone),
    categoria_id: '',
    descripcion: '',
    monto: '',
    proveedor: '',
    notas: '',
    comprobante_url: '',
    ingreso_id: '',
    item_id: '',
  });

  // Vehículo (orden) al que se vincula el gasto único
  const [ordenSeleccionada, setOrdenSeleccionada] = useState<any | null>(null);

  // Campos del formulario (recurrente)
  const [formRec, setFormRec] = useState({
    nombre: '',
    categoria_id: '',
    monto_estimado: '',
    frecuencia: 'mensual',
    calendario_pago: calendarioInicial('mensual') as CalendarioPago | null,
    fecha_inicio: bogotaToday(undefined, regional.timezone),
    notas: '',
  });

  // ── Upload de comprobante ──
  const [uploading, setUploading] = useState(false);

  // ── Modal de confirmación de recurrente pendiente ──
  const [confirmRecurrente, setConfirmRecurrente] = useState<Recurrente | null>(null);
  const [montoConfirm, setMontoConfirm] = useState('');
  const [notaConfirm, setNotaConfirm] = useState('');
  const [fechaConfirm, setFechaConfirm] = useState(() => bogotaToday(undefined, regional.timezone));

  const [vencimientoConfirm, setVencimientoConfirm] = useState('');
  const [avisoPago, setAvisoPago] = useState<AvisoPago | null>(null);
  const [ofrecerCalendario, setOfrecerCalendario] = useState(false);
  const plantillaEditandoPago = recurrentes.find(rec => rec.id === gastos.find(gasto => gasto.id === editingGastoId)?.taller_gastos_recurrentes?.id);
  const reportarConflicto = (respuesta: RespuestaCalendario | undefined) => {
    setOfrecerCalendario(typeof respuesta?.error === 'string' && CONFLICTOS_PAGO.includes(respuesta.error) && respuesta.params?.con_calendario === false);
  };
  const vistaPlantilla = useVistaCalendario(formRec.frecuencia,
    modalOpen && modalTab === 'recurrente' ? formRec.calendario_pago : null, formRec.fecha_inicio, false);
  const vistaPago = useVistaCalendario(confirmRecurrente?.frecuencia ?? '',
    confirmRecurrente?.calendario_pago ?? null, vencimientoConfirm, true, {
      inicio: confirmRecurrente?.fecha_inicio, fin: confirmRecurrente?.fecha_fin,
      calendario_desde: confirmRecurrente?.calendario_desde,
    });

  // Mensaje de confirmación tras "Guardar y agregar otro" + foco en la descripción
  const [aviso, setAviso] = useState('');
  const descripcionRef = useRef<HTMLInputElement>(null);

  // Enlace "+ Asociar a un carro" (para categorías distintas de Repuestos)
  const [mostrarVehiculo, setMostrarVehiculo] = useState(false);

  // ── Estado Selección Masiva (Fase 2) ──
  const [seleccionados, setSeleccionados] = useState<Map<string, Gasto>>(new Map());
  const [modalMasivoOpen, setModalMasivoOpen] = useState(false);

  // ── Inicialización ──
  useEffect(() => {
    cargarTodo();
  }, []);

  useEffect(() => {
    cargarGastos();
  }, [filtroCategoria, filtroDesde, filtroHasta, gastoCaja]);

  const cargarTodo = async () => {
    setLoading(true);
    try {
      const [catRes, recRes, pendRes] = await Promise.all([
        api.get('/gastos/categorias').catch(() => ({ data: [] })),
        api.get('/gastos/recurrentes').catch(() => ({ data: [] })),
        api.get('/gastos/recurrentes/pendientes').catch(() => ({ data: [] })),
      ]);
      // Si no hay categorías, inicializar las por defecto
      if (catRes.data.length === 0) {
        await api.post('/gastos/categorias/inicializar').catch(() => null);
        const catRes2 = await api.get('/gastos/categorias').catch(() => ({ data: [] }));
        setCategorias(catRes2.data || []);
      } else {
        setCategorias(catRes.data || []);
      }
      setRecurrentes(recRes.data || []);
      setPendientes(pendRes.data || []);
      await cargarGastos();
    } catch (err: any) {
      setError(appI18n.t("ui.Gastos.could_not_load_data") + (localizedApiError(err?.response?.data?.error, '')));
    } finally {
      setLoading(false);
    }
  };

  const cargarGastos = async () => {
    try {
      const params = new URLSearchParams();
      if (gastoCaja) params.set('gasto_id', gastoCaja);
      else {
        if (filtroCategoria) params.set('categoria_id', filtroCategoria);
        if (filtroDesde) params.set('desde', filtroDesde);
        if (filtroHasta) params.set('hasta', filtroHasta);
      }
      const res = await api.get(`/gastos?${params.toString()}`);
      setGastos(res.data.gastos || []);
      setTotalMonto(
        res.data.totalMonto !== undefined
          ? Number(res.data.totalMonto)
          : (res.data.gastos || []).reduce((acc: number, g: any) => acc + Number(g.monto || 0), 0)
      );
    } catch (err) {
      console.error(err);
    }
  };

  const aplicarPreset = (preset: '30dias' | 'este_mes' | 'todos') => {
    setFiltroPreset(preset);
    if (preset === '30dias') {
      const { start, end } = getBogotaRange('mes', undefined, regional.timezone);
      setFiltroDesde(start);
      setFiltroHasta(end);
    } else if (preset === 'este_mes') {
      const hoy = bogotaToday(undefined, regional.timezone);
      const [y, m] = hoy.split('-');
      setFiltroDesde(`${y}-${m}-01`);
      setFiltroHasta(hoy);
    } else if (preset === 'todos') {
      setFiltroDesde('');
      setFiltroHasta('');
    }
  };

  // ── Upload comprobante ──
  const handleUpload = async (file: File) => {
    try {
      setUploading(true);
      const fd = new FormData();
      fd.append('archivo', file);
      const res = await api.post('/upload', fd, { headers: { 'Content-Type': 'multipart/form-data' } });
      setForm(f => ({ ...f, comprobante_url: res.data.url }));
    } catch {
      setError(appI18n.t('ui.Gastos.could_not_upload_the_receipt'));
    } finally {
      setUploading(false);
    }
  };

  // ── Vehículo del gasto único ──
  const seleccionarOrden = (orden: any) => {
    setOrdenSeleccionada(orden);
    setForm(f => {
      let catId = f.categoria_id;
      if (!catId) {
        const repCat = categorias.find(c => c.nombre.toLowerCase().includes('repuesto'));
        if (repCat) catId = repCat.id;
      }
      return {
        ...f,
        ingreso_id: orden.id,
        item_id: '',
        categoria_id: catId
      };
    });
  };

  const quitarOrdenSeleccionada = () => {
    setOrdenSeleccionada(null);
    setForm(f => ({ ...f, ingreso_id: '', item_id: '' }));
  };

  const handleVehiculoChange = (orden: any | null) => {
    if (orden) seleccionarOrden(orden);
    else quitarOrdenSeleccionada();
  };

  const handleSeleccionarItemOrden = (itemId: string) => {
    setForm(f => {
      const selectedItem = ordenSeleccionada?.items_repuesto?.find((i: any) => i.id === itemId);
      let desc = f.descripcion;
      if (selectedItem && (!desc || desc.startsWith('Compra '))) {
        desc = `Compra ${selectedItem.descripcion}`;
      }
      let catId = f.categoria_id;
      if (!catId) {
        const repCat = categorias.find(c => c.nombre.toLowerCase().includes('repuesto'));
        if (repCat) catId = repCat.id;
      }
      return {
        ...f,
        item_id: itemId,
        descripcion: desc,
        categoria_id: catId
      };
    });
  };

  // ── Guardar o actualizar gasto único ──
  // agregarOtro = true: guarda y deja el formulario abierto conservando fecha, proveedor,
  // categoría, recibo y carro; solo se limpian descripción y monto (facturas con varios repuestos).
  const handleGuardar = async (agregarOtro = false) => {
    if (hoyCaja && form.fecha > hoyCaja) { setError(t('ui.Caja.fecha_invalida')); return; }
    const cuenta_id = cuenta ?? caja.habitual;
    if (!form.descripcion.trim()) { setError(t('gastos.error_descripcion')); return; }
    const monto = parseInt(form.monto.replace(/\D/g, ''), 10);
    if (!monto || monto <= 0) { setError(t('gastos.error_monto')); return; }
    try {
      setSaving(true);
      setError('');
      setAviso('');
      if (editingGastoId) {
        await api.put(`/gastos/${editingGastoId}`, {
          fecha: form.fecha, cuenta_id: cuenta_id || null,
          categoria_id: form.categoria_id || null,
          descripcion: form.descripcion,
          monto,
          proveedor: form.proveedor || null,
          notas: form.notas || null,
          comprobante_url: form.comprobante_url || null,
          ingreso_id: form.ingreso_id || null,
          item_id: form.item_id || null,
        });
        setModalOpen(false);
        resetForm();
      } else {
        await api.post('/gastos', {
          ...form,
          cuenta_id: cuenta_id || null,
          monto,
          tipo: 'unico',
          ingreso_id: form.ingreso_id || null,
          item_id: form.item_id || null,
        });
        if (agregarOtro) {
          setForm(f => ({ ...f, descripcion: '', monto: '', notas: '', item_id: '' }));
          setAviso(t('gastos.gasto_guardado_siguiente'));
          descripcionRef.current?.focus();
        } else {
          setModalOpen(false);
          resetForm();
        }
      }
      await cargarGastos();
    } catch (err: any) {
      reportarConflicto(err?.response?.data);
      setError(mensajeCalendario(err?.response?.data, t('ui.Gastos.could_not_record_the_expense')));
    } finally {
      setSaving(false);
    }
  };

  // ── Guardar o actualizar plantilla recurrente ──
  const handleGuardarRecurrente = async () => {
    if (formRec.calendario_pago && !vistaPlantilla?.vista) { setError(t('gastos.calendario.calendario_invalido')); return; }
    if (!formRec.nombre.trim()) { setError(t('gastos.error_nombre')); return; }
    const monto = parseInt(formRec.monto_estimado.replace(/\D/g, ''), 10);
    if (!monto || monto <= 0) { setError(t('gastos.error_monto_estimado')); return; }
    try {
      setSaving(true);
      setError('');
      const datos = { ...formRec, monto_estimado: monto, categoria_id: formRec.categoria_id || null };
      if (editingRecurrenteId) {
        const url = '/gastos/recurrentes/' + editingRecurrenteId;
        try {
          await api.put(url, datos);
        } catch (err: any) {
          const respuesta = err?.response?.data;
          if (respuesta?.error !== 'CALENDARIO_CONFIRMACION_REQUERIDA') throw err;
          const { hasta, desde } = respuesta.params;
          if (!await ask(t('gastos.calendario.confirmar_cambio', {
            hasta: fechaCalendario(hasta), desde: fechaCalendario(desde),
          }))) return;
          await api.put(url, { ...datos, confirmar_calendario_hasta: hasta });
        }
      } else {
        await api.post('/gastos/recurrentes', datos);
      }
      setModalOpen(false);
      resetForm();
      await cargarTodo();
    } catch (err: any) {
      setError(mensajeCalendario(err?.response?.data, t('gastos.error_monto')));
    } finally {
      setSaving(false);
    }
  };

  // ── Abrir edición de un gasto ejecutado ──
  const handleAbrirEditarGasto = (g: Gasto) => {
    resetForm();
    setEditingGastoId(g.id);
    setCuenta(g.cuenta_id ?? undefined);
    setModalTab('unico');
    setForm({
      fecha: g.fecha || bogotaToday(undefined, regional.timezone),
      categoria_id: g.taller_categorias_gastos?.id || '',
      descripcion: g.descripcion || '',
      monto: formatearMonto(String(g.monto || '')),
      proveedor: g.proveedor || '',
      notas: g.notas || '',
      comprobante_url: g.comprobante_url || '',
      ingreso_id: g.ingreso_id || '',
      item_id: g.item_id || '',
    });
    if (g.ingreso_id && g.taller_ingresos?.taller_vehiculos?.placa) {
      setOrdenSeleccionada({
        id: g.ingreso_id,
        estado: g.taller_ingresos.estado,
        fecha_ingreso: g.taller_ingresos.fecha_ingreso,
        placa: g.taller_ingresos.taller_vehiculos.placa,
        marca: g.taller_ingresos.taller_vehiculos.marca,
        linea: g.taller_ingresos.taller_vehiculos.linea,
      });
      setMostrarVehiculo(true);
    }
    setModalOpen(true);
  };

  // ── Abrir edición de una plantilla recurrente ──
  const handleAbrirEditarRecurrente = (rec: Recurrente, configurar = false) => {
    resetForm();
    setEditingRecurrenteId(rec.id);
    setModalTab('recurrente');
    setFormRec({
      nombre: rec.nombre || '',
      categoria_id: rec.taller_categorias_gastos?.id || '',
      monto_estimado: formatearMonto(String(rec.monto_estimado || '')),
      frecuencia: rec.frecuencia || 'mensual',
      calendario_pago: rec.calendario_pago ?? (configurar ? calendarioInicial(rec.frecuencia,
        rec.dia_del_mes ?? Number(rec.fecha_inicio?.slice(8, 10) || 1),
        rec.dia_semana ?? 1, Number(rec.fecha_inicio?.slice(5, 7) || 1)) : null),
      fecha_inicio: rec.fecha_inicio || bogotaToday(undefined, regional.timezone),
      notas: rec.notas || '',
    });
    setModalOpen(true);
  };

  // ── Eliminar / Desactivar plantilla recurrente ──
  const handleEliminarRecurrente = async (id: string) => {
    if (!await ask(t('gastos.confirm_eliminar_plantilla', '¿Desactivar/eliminar esta plantilla de gasto programado? Los pagos ya registrados en el historial se conservarán.'))) return;
    try {
      await api.delete(`/gastos/recurrentes/${id}`);
      setRecurrentes(prev => prev.filter(r => r.id !== id));
      setPendientes(prev => prev.filter(r => r.id !== id));
    } catch {
      setError(t('gastos.error_eliminar'));
    }
  };

  // ── Confirmar recurrente pendiente o registrar pago de plantilla ──
  const handleConfirmarRecurrente = async (opcion?: 'anterior' | 'ambos' | 'actual') => {
    if (hoyCaja && fechaConfirm > hoyCaja) { setError(t('ui.Caja.fecha_invalida')); return; }
    if (!confirmRecurrente || (confirmRecurrente.calendario_pago && vencimientoConfirm && !vistaPago?.vista)) return;
    const monto = parseInt(montoConfirm.replace(/\D/g, ''), 10);
    if (!monto || monto <= 0) { setError(t('gastos.error_monto')); return; }
    try {
      setSaving(true);
      setError('');
      await api.post('/gastos', {
        fecha: fechaConfirm || bogotaToday(undefined, regional.timezone),
        cuenta_id: (cuentaConfirm ?? caja.habitual) || null,
        categoria_id: confirmRecurrente.taller_categorias_gastos?.id || null,
        descripcion: confirmRecurrente.nombre,
        monto,
        tipo: 'recurrente',
        plantilla_id: confirmRecurrente.id,
        notas: notaConfirm.trim() || undefined,
        vencimiento_programado: confirmRecurrente.calendario_pago ? vencimientoConfirm || undefined : undefined,
        opcion_periodo_anterior: opcion,
        vencimiento_anterior_confirmado: opcion ? avisoPago?.params.anterior?.fecha : undefined,
      });
      setConfirmRecurrente(null);
      await cargarTodo();
    } catch (err: any) {
      const respuesta = err?.response?.data;
      reportarConflicto(respuesta);
      if (respuesta?.error === 'VENCIMIENTO_REQUERIDO' || respuesta?.error === 'PERIODO_ANTERIOR_PENDIENTE') {
        setAvisoPago(respuesta);
      } else {
        setAvisoPago(null);
        setError(mensajeCalendario(respuesta, t('ui.Gastos.could_not_record_the_expense')));
      }
    } finally {
      setSaving(false);
    }
  };

  // ── Eliminar gasto ──
  const handleEliminar = async (id: string) => {
    if (!await ask(t('gastos.confirm_eliminar'))) return;
    try {
      await api.delete(`/gastos/${id}`);
      setGastos(g => g.filter(x => x.id !== id));
      setSeleccionados(prev => {
        if (prev.has(id)) {
          const next = new Map(prev);
          next.delete(id);
          return next;
        }
        return prev;
      });
      await cargarTodo();
    } catch {
      setError(t('gastos.error_eliminar'));
    }
  };

  const resetForm = () => {
    setOfrecerCalendario(false);
    setCuenta(undefined);
    setCuentaConfirm(undefined);
    setEditingGastoId(null);
    setEditingRecurrenteId(null);
    setForm({
      fecha: bogotaToday(undefined, regional.timezone),
      categoria_id: '',
      descripcion: '',
      monto: '',
      proveedor: '',
      notas: '',
      comprobante_url: '',
      ingreso_id: '',
      item_id: '',
    });
    setFormRec({ nombre: '', categoria_id: '', monto_estimado: '', frecuencia: 'mensual', calendario_pago: calendarioInicial('mensual'), fecha_inicio: bogotaToday(undefined, regional.timezone), notas: '' });
    setOrdenSeleccionada(null);
    setMostrarVehiculo(false);
    setAviso('');
    setError('');
  };

  // ── Selección Masiva (Fase 2) ──
  const toggleSeleccionarGasto = (gasto: Gasto) => {
    setSeleccionados(prev => {
      const next = new Map(prev);
      if (next.has(gasto.id)) {
        next.delete(gasto.id);
      } else {
        next.set(gasto.id, gasto);
      }
      return next;
    });
  };

  const toggleSeleccionarTodos = () => {
    if (gastos.length === 0) return;
    const todosSeleccionados = gastos.every(g => seleccionados.has(g.id));
    setSeleccionados(prev => {
      const next = new Map(prev);
      if (todosSeleccionados) {
        gastos.forEach(g => next.delete(g.id));
      } else {
        gastos.forEach(g => next.set(g.id, g));
      }
      return next;
    });
  };

  // El bloque de vehículo se muestra abierto al elegir "Repuestos" (o si ya hay un vehículo);
  // para cualquier otra categoría queda como un enlace discreto.
  const categoriaSeleccionada = categorias.find(c => c.id === form.categoria_id);
  const vehiculoVisible =
    mostrarVehiculo || !!ordenSeleccionada || /repuesto/i.test(categoriaSeleccionada?.nombre || '');

  if (loading) {
    return (
      <div className="flex justify-center items-center h-64">
        <Loader2 className="animate-spin w-10 h-10 text-indigo-600" />
      </div>
    );
  }

  return (
    <div className="max-w-5xl mx-auto space-y-6 pb-12">

      {/* ── Header ── */}
      <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-4">
        <div>
          <h1 className="text-2xl font-bold text-slate-900 flex items-center gap-2">
            <Receipt className="text-red-500" size={26} />
            {t('gastos.title')}
          </h1>
          <p className="text-slate-500 text-sm">{t('gastos.subtitle')}</p>
        </div>
        <div className="flex items-center gap-2">
          <button
            onClick={() => {
              resetForm();
              setModalTab(vistaActiva === 'programados' ? 'recurrente' : 'unico');
              setModalOpen(true);
            }}
            className="flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white font-bold px-5 py-2.5 rounded-xl transition shadow-md cursor-pointer"
          >
            <Plus size={18} />
            {vistaActiva === 'programados'
              ? t('gastos.btn_nueva_plantilla', 'Nueva Plantilla')
              : t('gastos.btn_nuevo')}
          </button>
        </div>
      </div>

      {/* ── Selector de Vista: Historial de Gastos vs Gastos Programados ── */}
      <div className="flex items-center gap-2 border-b border-slate-200 pb-1">
        <button
          type="button"
          onClick={() => setVistaActiva('historial')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition cursor-pointer ${
            vistaActiva === 'historial'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/60'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <Receipt size={16} />
          <span>{t('gastos.vista_historial', 'Historial de Gastos')}</span>
        </button>

        <button
          type="button"
          onClick={() => setVistaActiva('programados')}
          className={`flex items-center gap-2 px-4 py-2.5 rounded-t-xl text-sm font-bold border-b-2 transition cursor-pointer ${
            vistaActiva === 'programados'
              ? 'border-indigo-600 text-indigo-700 bg-indigo-50/60'
              : 'border-transparent text-slate-500 hover:text-slate-800 hover:bg-slate-50'
          }`}
        >
          <Repeat size={16} />
          <span>{t('gastos.vista_programados', 'Gastos Programados')}</span>
          <span className={`text-xs px-2 py-0.5 rounded-full font-bold ${
            pendientes.length > 0
              ? 'bg-amber-100 text-amber-800'
              : 'bg-slate-100 text-slate-600'
          }`}>
            {recurrentes.length}
          </span>
        </button>
      </div>

      {/* ── Banner de Recurrentes Pendientes ── */}
      {pendientes.length > 0 && vistaActiva === 'historial' && (
        <div className="bg-amber-50 border border-amber-300 rounded-2xl p-4 space-y-3">
          <div className="flex items-center justify-between gap-2 flex-wrap">
            <div className="flex items-center gap-2 font-semibold text-amber-800">
              <CalendarClock size={18} />
              {t('gastos.pendientes_banner', { count: pendientes.length })}
            </div>
            <button
              type="button"
              onClick={() => setVistaActiva('programados')}
              className="text-xs font-bold text-amber-800 hover:text-amber-950 underline cursor-pointer"
            >
              {t('gastos.vista_programados', 'Gastos Programados')} ({recurrentes.length})
            </button>
          </div>
          <div className="space-y-2">
            {pendientes.map(p => (
              <div key={p.id} className="flex items-center justify-between gap-3 bg-white rounded-xl px-4 py-3 border border-amber-100 shadow-sm flex-wrap">
                <div>
                  <p className="font-semibold text-slate-800">{p.nombre}</p>
                  <p className="text-xs text-slate-400">
                    <span className="capitalize">{t(`gastos.frecuencia_${p.frecuencia}`, p.frecuencia)}</span>
                    {' · '} {appI18n.t("ui.Gastos.estimated")} {formatearDinero(p.monto_estimado)}
                    {p.proxima_fecha && appI18n.t("ui.Gastos.date", { value1: p.proxima_fecha })}
                  </p>
                </div>
                <div className="flex items-center gap-2">
                  <button
                    type="button"
                    onClick={() => handleAbrirEditarRecurrente(p)}
                    className="p-1.5 text-slate-400 hover:text-indigo-600 hover:bg-slate-100 rounded-lg transition cursor-pointer"
                    title={t('gastos.btn_editar', 'Editar')}
                  >
                    <Pencil size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => handleEliminarRecurrente(p.id)}
                    className="p-1.5 text-slate-400 hover:text-red-600 hover:bg-red-50 rounded-lg transition cursor-pointer"
                    title={t('gastos.btn_eliminar', 'Eliminar')}
                  >
                    <Trash2 size={14} />
                  </button>
                  <button
                    type="button"
                    onClick={() => {
                      setConfirmRecurrente(p);
                      setNotaConfirm('');
                      setAvisoPago(null);
                      setOfrecerCalendario(false);
                      setVencimientoConfirm(p.proxima_fecha || '');
                      setMontoConfirm(formatearMonto(p.monto_estimado.toString()));
                      setFechaConfirm(bogotaToday(undefined, regional.timezone));
                      setCuentaConfirm(undefined);
                      setError('');
                    }}
                    className="flex items-center gap-1.5 bg-amber-500 hover:bg-amber-600 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition cursor-pointer"
                  >
                    <Check size={14} /> {t('gastos.btn_confirmar')}
                  </button>
                </div>
              </div>
            ))}
          </div>
        </div>
      )}

      {error && (
        <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm">
          <AlertCircle size={16} /> {error}
          <button onClick={() => setError('')} className="ml-auto"><X size={14} /></button>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* VISTA: Gastos Programados (Plantillas Recurrentes)               */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'programados' && (
        <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
          {recurrentes.length > 0 ? (
            <div className="divide-y divide-slate-100">
              {recurrentes.map((rec) => {
                const cat = rec.taller_categorias_gastos;
                const esVencido = Boolean(rec.vencido);
                return (
                  <div
                    key={rec.id}
                    className={`p-4 sm:p-5 flex flex-col sm:flex-row sm:items-center justify-between gap-4 hover:bg-slate-50/70 transition ${
                      esVencido ? 'bg-amber-50/30' : ''
                    }`}
                  >
                    <div className="space-y-1.5 min-w-0">
                      <div className="flex items-center gap-2 flex-wrap">
                        <h3 className="font-bold text-slate-900 text-base">{rec.nombre}</h3>
                        {cat && (
                          <span
                            className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-0.5 rounded-full"
                            style={{
                              backgroundColor: (cat.color || '#6366f1') + '20',
                              color: cat.color || '#6366f1',
                            }}
                          >
                            <Tag size={10} /> {cat.nombre}
                          </span>
                        )}
                        <span className="inline-flex items-center gap-1 text-xs font-bold px-2.5 py-0.5 rounded-full bg-indigo-50 text-indigo-700 capitalize">
                          <Repeat size={11} />
                          {t(`gastos.frecuencia_${rec.frecuencia}`, rec.frecuencia)}
                        </span>
                        {esVencido ? (
                          <span className="inline-flex items-center gap-1 text-[11px] font-bold px-2 py-0.5 rounded-full bg-amber-100 text-amber-800 border border-amber-200">
                            <CalendarClock size={11} />
                            {t('gastos.estado_pendiente', 'Pendiente de pago')}
                          </span>
                        ) : (
                          <span className="inline-flex items-center gap-1 text-[11px] font-semibold px-2 py-0.5 rounded-full bg-emerald-50 text-emerald-700 border border-emerald-200">
                            <Check size={11} />
                            {t('gastos.estado_al_dia', 'Al día')}
                          </span>
                        )}
                      </div>

                      <div className="flex flex-wrap items-center gap-x-4 gap-y-1 text-xs text-slate-500">
                        {rec.frecuencia === 'mensual' && rec.dia_del_mes && (
                          <span>
                            {t('gastos.dia_cobro_label', {
                              dia: rec.dia_del_mes,
                              defaultValue: `Día ${rec.dia_del_mes} de cada mes`,
                            })}
                          </span>
                        )}
                        <span>
                          <strong className="text-slate-600">{t('gastos.ultimo_pago_label', 'Último pago')}:</strong>{' '}
                          {rec.ultimo_registro || t('gastos.sin_pagos_previos', 'Sin pagos registrados')}
                        </span>
                        {rec.proxima_fecha && (
                          <span>
                            <strong className="text-slate-600">{t('gastos.proximo_cobro_label', 'Próximo cobro')}:</strong>{' '}
                            <span className={esVencido ? 'text-amber-700 font-bold' : ''}>{rec.proxima_fecha}</span>
                          </span>
                        )}
                      </div>

                      {rec.notas && (
                        <p className="text-xs text-slate-400 italic">{rec.notas}</p>
                      )}
                    </div>

                    <div className="flex sm:flex-col items-center sm:items-end justify-between gap-3 shrink-0 border-t sm:border-t-0 pt-3 sm:pt-0 border-slate-100">
                      <div className="text-left sm:text-right">
                        <p className="text-[10px] font-bold uppercase text-slate-400">{t('gastos.label_monto_est')}</p>
                        <p className="text-lg font-extrabold text-slate-900">{formatearDinero(rec.monto_estimado)}</p>
                      </div>

                      <div className="flex items-center gap-2">
                        <button
                          type="button"
                          onClick={() => {
                            setConfirmRecurrente(rec);
                            setNotaConfirm('');
                            setAvisoPago(null);
                            setOfrecerCalendario(false);
                            setVencimientoConfirm(rec.proxima_fecha || '');
                            setMontoConfirm(formatearMonto(rec.monto_estimado.toString()));
                            setFechaConfirm(bogotaToday(undefined, regional.timezone));
                      setCuentaConfirm(undefined);
                            setError('');
                          }}
                          className={`inline-flex items-center gap-1.5 text-xs font-bold px-3 py-1.5 rounded-lg transition cursor-pointer ${
                            esVencido
                              ? 'bg-amber-500 hover:bg-amber-600 text-white shadow-sm'
                              : 'bg-indigo-50 hover:bg-indigo-100 text-indigo-700'
                          }`}
                        >
                          <Check size={13} />
                          <span>{t('gastos.btn_registrar_pago', 'Registrar pago')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleAbrirEditarRecurrente(rec)}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 text-slate-600 hover:text-indigo-600 hover:border-indigo-200 hover:bg-indigo-50/40 transition cursor-pointer"
                          title={t('gastos.btn_editar', 'Editar')}
                        >
                          <Pencil size={13} />
                          <span className="hidden md:inline">{t('gastos.btn_editar', 'Editar')}</span>
                        </button>

                        <button
                          type="button"
                          onClick={() => handleEliminarRecurrente(rec.id)}
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2.5 py-1.5 rounded-lg border border-slate-200 text-red-500 hover:text-red-700 hover:border-red-200 hover:bg-red-50 transition cursor-pointer"
                          title={t('gastos.btn_eliminar', 'Eliminar')}
                        >
                          <Trash2 size={13} />
                          <span className="hidden md:inline">{t('gastos.btn_eliminar', 'Eliminar')}</span>
                        </button>
                      </div>
                    </div>
                  </div>
                );
              })}
            </div>
          ) : (
            <div className="flex flex-col items-center justify-center py-16 px-4 text-center text-slate-400">
              <Repeat size={48} className="opacity-20 mb-3" />
              <p className="font-semibold text-slate-600">{t('gastos.sin_plantillas', 'No tienes gastos programados')}</p>
              <p className="text-sm max-w-md mt-1">{t('gastos.sin_plantillas_desc', 'Crea plantillas para arriendo, servicios, nómina fija o suscripciones y lleva el control de sus fechas de pago.')}</p>
              <button
                type="button"
                onClick={() => {
                  resetForm();
                  setModalTab('recurrente');
                  setModalOpen(true);
                }}
                className="mt-4 inline-flex items-center gap-2 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-4 py-2.5 rounded-xl transition shadow-sm cursor-pointer"
              >
                <Plus size={15} />
                {t('gastos.btn_nueva_plantilla', 'Nueva Plantilla')}
              </button>
            </div>
          )}
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* VISTA: Historial de Gastos Ejecutados                            */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {vistaActiva === 'historial' && (
        <>
      {/* ── Filtros + Resumen ── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm p-5 space-y-4">
        {/* Presets rápidos */}
        <div className="flex flex-wrap items-center justify-between gap-2 border-b border-slate-100 pb-3">
          <div className="flex items-center gap-1.5 bg-slate-100 p-1 rounded-xl">
            <button
              onClick={() => aplicarPreset('30dias')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                filtroPreset === '30dias' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {appI18n.t("ui.Gastos.30_days")}
            </button>
            <button
              onClick={() => aplicarPreset('este_mes')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                filtroPreset === 'este_mes' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {appI18n.t("ui.Gastos.this_month")}
            </button>
            <button
              onClick={() => aplicarPreset('todos')}
              className={`px-3 py-1.5 rounded-lg text-xs font-bold transition ${
                filtroPreset === 'todos' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500 hover:text-slate-700'
              }`}
            >
              {appI18n.t("ui.Gastos.all")}
            </button>
          </div>
          <span className="text-xs text-slate-400 font-medium">
            {filtroPreset === '30dias'
              ? appI18n.t('ui.Gastos.last_30_days')
              : filtroPreset === 'este_mes'
              ? appI18n.t('ui.Gastos.current_month')
              : filtroPreset === 'todos'
              ? appI18n.t('ui.Gastos.all_time')
              : appI18n.t('ui.Gastos.custom_range')}
          </span>
        </div>

        <div className="flex flex-col sm:flex-row sm:items-end gap-4">
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1">{t('gastos.filtro_categoria')}</label>
            <select
              value={filtroCategoria} onChange={e => setFiltroCategoria(e.target.value)}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            >
              <option value="">{t('gastos.todas')}</option>
              {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
            </select>
          </div>
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1">{t('gastos.desde')}</label>
            <input
              type="date"
              value={filtroDesde}
              onChange={e => {
                setFiltroDesde(e.target.value);
                setFiltroPreset('personalizado');
              }}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
          <div className="flex-1">
            <label className="block text-xs font-bold text-slate-400 uppercase mb-1">{t('gastos.hasta')}</label>
            <input
              type="date"
              value={filtroHasta}
              onChange={e => {
                setFiltroHasta(e.target.value);
                setFiltroPreset('personalizado');
              }}
              className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
            />
          </div>
          <div className="bg-red-50 border border-red-100 rounded-xl px-5 py-3 text-center shrink-0">
            <div className="flex items-center justify-center gap-1.5">
              <p className="text-xs font-bold text-red-400 uppercase">{t('gastos.total_periodo')}</p>
              <span className="text-[10px] bg-red-100 text-red-600 px-1.5 py-0.5 rounded font-semibold">
                {filtroPreset === '30dias'
                  ? appI18n.t('ui.Gastos.30_days')
                  : filtroPreset === 'este_mes'
                  ? appI18n.t('ui.Gastos.this_month')
                  : filtroPreset === 'todos'
                  ? appI18n.t('ui.Gastos.total')
                  : appI18n.t('ui.Gastos.range')}
              </span>
            </div>
            <p className="text-xl font-black text-red-600">{formatearDinero(totalMonto)}</p>
          </div>
        </div>
      </div>

      {/* ── Tabla de Gastos ── */}
      <div className="bg-white rounded-2xl border border-slate-200 shadow-sm overflow-hidden">
        {gastos.length > 0 ? (
          <div className="overflow-x-auto">
            <table className="w-full text-sm">
              <thead>
                <tr className="bg-slate-50 border-b border-slate-200 text-xs font-bold text-slate-500 uppercase tracking-wider">
                  <th className="w-10 px-4 py-3 text-center print:hidden">
                    <input
                      type="checkbox"
                      className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                      checked={gastos.length > 0 && gastos.every(g => seleccionados.has(g.id))}
                      onChange={toggleSeleccionarTodos}
                      title={appI18n.t("ui.Gastos.select_all")}
                    />
                  </th>
                  <th className="text-left px-5 py-3">{t('gastos.col_fecha')}</th>
                  <th className="text-left px-5 py-3">{t('gastos.col_descripcion')}</th>
                  <th className="text-left px-5 py-3">{t('gastos.col_categoria')}</th>
                  <th className="text-right px-5 py-3">{t('gastos.col_monto')}</th>
                  <th className="text-center px-5 py-3 print:hidden">{t('gastos.col_acciones')}</th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {gastos.map(g => (
                  <tr key={g.id} className={`hover:bg-slate-50 transition ${seleccionados.has(g.id) ? 'bg-indigo-50/40' : ''}`}>
                    <td className="w-10 px-4 py-3 text-center print:hidden" onClick={e => e.stopPropagation()}>
                      <input
                        type="checkbox"
                        className="rounded border-slate-300 text-indigo-600 focus:ring-indigo-500 cursor-pointer"
                        checked={seleccionados.has(g.id)}
                        onChange={() => toggleSeleccionarGasto(g)}
                      />
                    </td>
                    <td className="px-5 py-3 text-slate-600 whitespace-nowrap">
                      {g.fecha}
                      {g.periodo_desde && g.periodo_hasta && (
                        <div className="text-xs text-slate-500">{t('gastos.calendario.rango', {
                          desde: fechaCalendario(g.periodo_desde), hasta: fechaCalendario(g.periodo_hasta),
                        })}</div>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      <p className="font-medium text-slate-800">{g.descripcion}</p>
                      {caja.datos?.caja_desde && <p className="text-xs text-slate-500">{g.cuenta_id ? caja.cuentas.find(c => c.id === g.cuenta_id)?.nombre : t('ui.Caja.sin_cuenta')}</p>}
                      {g.proveedor && <p className="text-xs text-slate-400">{g.proveedor}</p>}
                      {g.placa_referencia && !g.taller_ingresos?.taller_vehiculos?.placa && <p className="text-xs text-slate-500">{g.placa_referencia}</p>}
                      {g.tipo === 'recurrente' && (
                        <span className="inline-flex items-center gap-1 text-[10px] bg-blue-50 text-blue-600 px-1.5 py-0.5 rounded mt-0.5 font-bold uppercase">
                          <Repeat size={9} /> {t('gastos.badge_recurrente')}
                        </span>
                      )}
                      {g.taller_ingresos?.taller_vehiculos?.placa && (
                        <div className="mt-1 flex flex-wrap items-center gap-1.5">
                          <button
                            type="button"
                            onClick={() => {
                              const esCerrada = g.taller_ingresos?.estado === 'entregado' || g.taller_ingresos?.estado === 'cancelado';
                              const path = esCerrada
                                ? `/${slug}/historial/${g.ingreso_id}`
                                : `/${slug}/checkout/${g.ingreso_id}`;
                              navigate(path);
                            }}
                            className="inline-flex items-center gap-1 text-[11px] font-bold bg-amber-100 text-amber-900 border border-amber-300 px-1.5 py-0.5 rounded hover:bg-amber-200 transition"
                            title={appI18n.t("ui.Gastos.view_service_order")}
                          >
                            <Car size={11} /> {g.taller_ingresos.taller_vehiculos.placa}
                          </button>
                          {g.item_id && (
                            <span className="inline-flex items-center gap-1 text-[10px] text-indigo-700 bg-indigo-50 border border-indigo-100 px-1.5 py-0.5 rounded">
                              <Package size={10} /> {appI18n.t("ui.Gastos.linked_item")}
                            </span>
                          )}
                        </div>
                      )}
                      {g.comprobante_url && (
                        <a href={g.comprobante_url} target="_blank" rel="noreferrer" className="text-xs text-indigo-500 underline block mt-0.5">
                          {t('gastos.ver_recibo')}
                        </a>
                      )}
                    </td>
                    <td className="px-5 py-3">
                      {g.taller_categorias_gastos ? (
                        <span
                          className="inline-flex items-center gap-1 text-xs font-semibold px-2 py-1 rounded-full"
                          style={{ backgroundColor: (g.taller_categorias_gastos.color || '#6366f1') + '20', color: g.taller_categorias_gastos.color || '#6366f1' }}
                        >
                          <Tag size={10} /> {g.taller_categorias_gastos.nombre}
                        </span>
                      ) : <span className="text-slate-300 text-xs">—</span>}
                    </td>
                    <td className="px-5 py-3 text-right font-bold text-red-600 whitespace-nowrap">
                      {formatearDinero(g.monto)}
                    </td>
                    <td className="px-5 py-3 text-center print:hidden">
                      <div className="inline-flex items-center gap-1">
                        <button
                          type="button"
                          onClick={() => handleAbrirEditarGasto(g)}
                          className="text-slate-400 hover:text-indigo-600 transition p-1 cursor-pointer"
                          title={t('gastos.btn_editar', 'Editar')}
                        >
                          <Pencil size={15} />
                        </button>
                        <button
                          type="button"
                          onClick={() => handleEliminar(g.id)}
                          className="text-red-400 hover:text-red-600 transition p-1 cursor-pointer"
                          title={t('gastos.btn_eliminar', 'Eliminar')}
                        >
                          <Trash2 size={15} />
                        </button>
                      </div>
                    </td>
                  </tr>
                ))}
              </tbody>
            </table>
          </div>
        ) : (
          <div className="flex flex-col items-center justify-center py-16 text-slate-400">
            <Receipt size={48} className="opacity-20 mb-3" />
            <p className="font-semibold">{t('gastos.sin_gastos')}</p>
            <p className="text-sm">{t('gastos.sin_gastos_desc')}</p>
          </div>
        )}
      </div>
        </>
      )}

      {/* ── Barra Flotante de Selección Masiva (Fase 2) ── */}
      {seleccionados.size > 0 && (
        <div className="fixed bottom-6 left-1/2 -translate-x-1/2 bg-slate-900/95 backdrop-blur text-white px-5 py-3 rounded-2xl shadow-2xl flex items-center gap-4 z-40 border border-slate-700 animate-in fade-in slide-in-from-bottom-3">
          <div className="flex items-center gap-2">
            <span className="text-sm font-semibold">{t('gastos.masivo_seleccionados', { count: seleccionados.size })}</span>
            <span className="text-xs text-slate-400">·</span>
            <span className="text-sm font-bold text-emerald-400">
              {t('gastos.masivo_total')} {formatearDinero(Array.from(seleccionados.values()).reduce((acc, x) => acc + x.monto, 0))}
            </span>
          </div>
          <button
            onClick={() => setModalMasivoOpen(true)}
            className="bg-indigo-600 hover:bg-indigo-500 text-white text-xs font-bold px-3.5 py-2 rounded-xl flex items-center gap-1.5 transition shadow-sm"
          >
            <Car size={14} /> {t('gastos.masivo_asociar_vehiculo')}
          </button>
          <button
            onClick={() => setSeleccionados(new Map())}
            className="text-slate-400 hover:text-white text-xs font-semibold px-2 py-1"
          >
            {t('gastos.masivo_deseleccionar')}
          </button>
        </div>
      )}

      {/* ── Modal de Vinculación Masiva (Fase 2) ── */}
      <ModalVincularMasivo
        open={modalMasivoOpen}
        onClose={() => setModalMasivoOpen(false)}
        gastosSeleccionados={Array.from(seleccionados.values())}
        onSuccess={async () => {
          setSeleccionados(new Map());
          await cargarGastos();
        }}
        formatearDinero={formatearDinero}
      />

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* MODAL: Nuevo Gasto / Nueva Plantilla */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {modalOpen && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-end sm:items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-lg max-h-[90vh] overflow-y-auto">
            {/* Header Modal */}
            <div className="flex items-center justify-between p-5 border-b border-slate-100">
              <h2 className="text-lg font-bold text-slate-900">
                {editingGastoId
                  ? t('gastos.modal_editar_gasto', 'Editar Gasto')
                  : editingRecurrenteId
                  ? t('gastos.modal_editar_plantilla', 'Editar Gasto Programado')
                  : t('gastos.modal_title')}
              </h2>
              <button onClick={() => { setModalOpen(false); resetForm(); }} className="p-1 rounded-full hover:bg-slate-100 transition">
                <X size={20} className="text-slate-500" />
              </button>
            </div>

            {/* Tabs: Único / Recurrente (ocultos cuando se está editando un registro existente) */}
            {!editingGastoId && !editingRecurrenteId && (
              <div className="flex gap-1 p-3 bg-slate-50 border-b border-slate-100">
                <button
                  onClick={() => setModalTab('unico')}
                  className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${modalTab === 'unico' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}`}
                >
                  <Receipt size={14} className="inline mr-1" /> {t('gastos.tab_unico')}
                </button>
                <button
                  onClick={() => setModalTab('recurrente')}
                  className={`flex-1 py-2 rounded-lg text-sm font-semibold transition ${modalTab === 'recurrente' ? 'bg-white text-indigo-700 shadow-sm' : 'text-slate-500'}`}
                >
                  <Repeat size={14} className="inline mr-1" /> {t('gastos.tab_recurrente')}
                </button>
              </div>
            )}

            <div className="p-5 space-y-4">
              {error && (
                <div className="flex items-center gap-2 bg-red-50 border border-red-200 text-red-700 rounded-xl p-3 text-sm">
                  <AlertCircle size={14} /> {error}
                </div>
              )}
              {error && ofrecerCalendario && plantillaEditandoPago && (
                <button type="button" className="text-sm text-indigo-700 underline"
                  onClick={() => handleAbrirEditarRecurrente(plantillaEditandoPago, true)}>
                  {t('gastos.calendario.configurar')}
                </button>
              )}
              {aviso && (
                <div className="flex items-center gap-2 bg-emerald-50 border border-emerald-200 text-emerald-700 rounded-xl p-3 text-sm">
                  <Check size={14} /> {aviso}
                </div>
              )}

              {/* ────── FORM: Gasto Único ────── */}
              {modalTab === 'unico' && <>
                <CuentaOperacion caja={caja} fecha={form.fecha} value={cuenta} onChange={setCuenta} />
                <ExpenseFields maxDate={hoyCaja} value={form} change={fields => setForm(current => ({ ...current, ...fields }))}
                  categories={categorias} descriptionRef={descripcionRef} amountText={formatearMonto} order={<>
                  {/* ── Vehículo (opcional): abierto con "Repuestos"; para otras categorías, un enlace discreto ── */}
                  {!vehiculoVisible ? (
                    <button
                      type="button"
                      onClick={() => setMostrarVehiculo(true)}
                      className="flex items-center gap-1.5 text-xs font-semibold text-indigo-600 hover:text-indigo-800"
                    >
                      <Car size={13} /> {t('gastos.asociar_vehiculo_link')}
                    </button>
                  ) : (
                    <div className="border border-indigo-100 bg-indigo-50/30 rounded-xl p-3.5 space-y-3">
                      <label className="text-xs font-bold text-slate-700 flex items-center gap-1.5">
                        <Car size={14} className="text-indigo-600" />
                        {t('gastos.vehiculo_de_la_compra')}
                      </label>

                      <SelectorVehiculo value={ordenSeleccionada} onChange={handleVehiculoChange} />

                      {ordenSeleccionada && (
                        ordenSeleccionada.items_repuesto && ordenSeleccionada.items_repuesto.length > 0 ? (
                          <select
                            value={form.item_id}
                            onChange={e => handleSeleccionarItemOrden(e.target.value)}
                            className="w-full border border-slate-200 rounded-lg px-2.5 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none bg-white"
                          >
                            <option value="">{t('gastos.repuesto_de_orden')}</option>
                            {ordenSeleccionada.items_repuesto.map((item: any) => (
                              <option key={item.id} value={item.id}>
                                {item.descripcion} ({formatearDinero(item.total)})
                              </option>
                            ))}
                          </select>
                        ) : (
                          <p className="text-[11px] text-slate-400 italic">
                            {t('gastos.orden_sin_repuestos_desc')}
                          </p>
                        )
                      )}
                    </div>
                  )}

                  <p className="text-[11px] text-slate-500 bg-blue-50 border border-blue-100 rounded-lg p-2.5">
                    {t('gastos.nota_costo_venta')}
                  </p>

                  </>} />
                <ExpenseReceipt url={form.comprobante_url} uploading={uploading} choose={handleUpload}
                  remove={() => setForm(current => ({ ...current, comprobante_url: '' }))} />
              </>}

              {/* ────── FORM: Gasto Recurrente ────── */}
              {modalTab === 'recurrente' && (
                <>
                  <p className="text-xs text-slate-500 bg-blue-50 border border-blue-100 rounded-lg p-3">
                    {t('gastos.desc_plantilla')}
                  </p>
                  <div>
                    <label htmlFor="nombre-plantilla" className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_nombre_rec')} *</label>
                    <input id="nombre-plantilla" type="text" value={formRec.nombre} onChange={e => setFormRec(f => ({ ...f, nombre: e.target.value }))}
                      placeholder={t('gastos.placeholder_nombre_rec')}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none" />
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_categoria')}</label>
                      <select value={formRec.categoria_id} onChange={e => setFormRec(f => ({ ...f, categoria_id: e.target.value }))}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none">
                        <option value="">{t('gastos.sin_categoria')}</option>
                        {categorias.map(c => <option key={c.id} value={c.id}>{c.nombre}</option>)}
                      </select>
                    </div>
                    <div>
                      <label htmlFor="monto-plantilla" className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_monto_est')} *</label>
                      <input id="monto-plantilla" type="text" value={formRec.monto_estimado} onChange={e => setFormRec(f => ({ ...f, monto_estimado: formatearMonto(e.target.value) }))}
                        placeholder="0"
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none" />
                    </div>
                  </div>
                  <div className="grid grid-cols-2 gap-3">
                    <div>
                      <label htmlFor="frecuencia-plantilla" className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_frecuencia')} *</label>
                      <select id="frecuencia-plantilla" value={formRec.frecuencia} onChange={e => setFormRec(f => ({ ...f, frecuencia: e.target.value, calendario_pago: f.calendario_pago ? calendarioInicial(e.target.value) : null }))}
                        className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none">
                        {FRECUENCIA_VALUES.map(val => (
                          <option key={val} value={val}>{t(`gastos.frecuencia_${val}`)}</option>
                        ))}
                      </select>
                    </div>
                  </div>
                  {formRec.calendario_pago ? (
                    <>
                      <CamposCalendario frecuencia={formRec.frecuencia} valor={formRec.calendario_pago}
                        cambiar={calendario_pago => setFormRec(f => ({ ...f, calendario_pago }))} />
                      <p role="status" className="text-xs text-slate-600">
                        {vistaPlantilla?.vista ? t('gastos.calendario.vista', {
                          fecha: fechaCalendario(vistaPlantilla.vista.fecha),
                          desde: fechaCalendario(vistaPlantilla.vista.desde),
                          hasta: fechaCalendario(vistaPlantilla.vista.hasta),
                        }) : vistaPlantilla?.error ? t('gastos.calendario.calendario_invalido') :
                          t(formRec.fecha_inicio ? 'gastos.calendario.calculando' : 'gastos.calendario.sin_fecha')}
                      </p>
                      {editingRecurrenteId && (
                        <button type="button" className="text-sm text-indigo-700 underline"
                          onClick={async () => {
                            if (await ask(t('gastos.calendario.confirmar_quitar'))) {
                              setFormRec(f => ({ ...f, calendario_pago: null }));
                            }
                          }}>
                          {t('gastos.calendario.quitar')}
                        </button>
                      )}
                    </>
                  ) : (
                    <button type="button" className="text-sm text-indigo-700 underline"
                      onClick={() => setFormRec(f => ({ ...f, calendario_pago: calendarioInicial(f.frecuencia) }))}>
                      {t('gastos.calendario.configurar')}
                    </button>
                  )}
                  <div>
                    <label htmlFor="inicio-plantilla" className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_fecha_inicio')}</label>
                    <input id="inicio-plantilla" type="date" value={formRec.fecha_inicio} onChange={e => setFormRec(f => ({ ...f, fecha_inicio: e.target.value }))}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none" />
                  </div>
                  <div>
                    <label className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_notas')}</label>
                    <textarea value={formRec.notas} onChange={e => setFormRec(f => ({ ...f, notas: e.target.value }))}
                      rows={2} placeholder={t('gastos.placeholder_notas')}
                      className="w-full border border-slate-200 rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none" />
                  </div>
                </>
              )}

              {/* Botones del modal */}
              <div className="flex flex-col-reverse sm:flex-row gap-3 pt-2">
                <button
                  onClick={() => { setModalOpen(false); resetForm(); }}
                  className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-50 transition"
                >
                  {t('gastos.btn_cancelar')}
                </button>
                {modalTab === 'unico' && !editingGastoId && (
                  <button
                    onClick={() => handleGuardar(true)}
                    disabled={saving}
                    className="flex-1 border border-indigo-200 text-indigo-700 py-2.5 rounded-xl font-semibold text-sm hover:bg-indigo-50 transition disabled:opacity-50"
                  >
                    {t('gastos.btn_guardar_agregar_otro')}
                  </button>
                )}
                <button
                  onClick={modalTab === 'unico' ? () => handleGuardar(false) : handleGuardarRecurrente}
                  disabled={saving || (modalTab === 'recurrente' && Boolean(formRec.calendario_pago) && !vistaPlantilla?.vista)}
                  className="flex-1 bg-indigo-600 hover:bg-indigo-700 text-white py-2.5 rounded-xl font-bold text-sm transition disabled:opacity-50 flex items-center justify-center gap-2"
                >
                  {saving ? <Loader2 size={16} className="animate-spin" /> : <Check size={16} />}
                  {editingGastoId || editingRecurrenteId
                    ? t('gastos.btn_guardar_cambios', 'Guardar Cambios')
                    : modalTab === 'unico'
                    ? t('gastos.btn_guardar')
                    : t('gastos.btn_crear_plantilla')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {/* ═══════════════════════════════════════════════════════════════ */}
      {/* MODAL: Confirmar Gasto Recurrente Pendiente */}
      {/* ═══════════════════════════════════════════════════════════════ */}
      {confirmRecurrente && (
        <div className="fixed inset-0 bg-black/40 backdrop-blur-sm z-50 flex items-center justify-center p-4">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-sm max-h-[90vh] overflow-y-auto p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-100 rounded-xl text-amber-600"><CalendarClock size={22} /></div>
              <div>
                <h3 className="font-bold text-slate-900">{t('gastos.confirmar_title')}</h3>
                <p className="text-sm text-slate-500">{confirmRecurrente.nombre}</p>
              </div>
            </div>
            <div className="space-y-3">
              <div>
                <label htmlFor="fecha-pago-recurrente" className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_fecha')}</label>
                <input
                  id="fecha-pago-recurrente" type="date"
                  max={hoyCaja}
                  value={fechaConfirm}
                  onChange={e => { setFechaConfirm(e.target.value); setAvisoPago(null); }}
                  className="w-full border border-slate-200 rounded-xl px-3 py-2 text-sm font-medium text-slate-800 focus:ring-2 focus:ring-amber-400 outline-none"
                />
              </div>
              <CuentaOperacion caja={caja} fecha={fechaConfirm || hoyCaja} value={cuentaConfirm} onChange={setCuentaConfirm} />
              {confirmRecurrente.calendario_pago && (
                <div>
                  <label className="block text-xs font-bold text-slate-500">
                    {t('gastos.calendario.vencimiento')}
                    <input type="date" value={vencimientoConfirm} onChange={e => { setVencimientoConfirm(e.target.value); setAvisoPago(null); setError(''); }}
                      className="w-full border border-slate-200 rounded-xl px-3 py-2 mt-1" />
                  </label>
                  <p role="status" className="text-xs text-slate-600 mt-1">
                    {vistaPago?.vista ? t('gastos.calendario.rango', {
                      desde: fechaCalendario(vistaPago.vista.desde), hasta: fechaCalendario(vistaPago.vista.hasta),
                    }) : vistaPago?.error ? t('gastos.calendario.' + vistaPago.error) :
                      t(vencimientoConfirm ? 'gastos.calendario.calculando' : 'gastos.calendario.sin_fecha')}
                  </p>
                </div>
              )}
              <div>
                <label className="block text-xs font-bold text-slate-500 mb-1">{t('gastos.label_monto_real')}</label>
                <input
                  type="text"
                  value={montoConfirm}
                  onChange={e => setMontoConfirm(formatearMonto(e.target.value))}
                  className="w-full border-2 border-amber-300 rounded-xl px-4 py-3 text-lg font-bold text-slate-800 focus:ring-2 focus:ring-amber-400 outline-none text-center"
                />
                <p className="text-xs text-slate-400 mt-1 text-center">{t('gastos.ajustar_monto')}</p>
              </div>
            </div>
            <label className="block text-xs font-bold text-slate-500">
              {t('gastos.label_notas')}
              <textarea value={notaConfirm} onChange={e => setNotaConfirm(e.target.value)} rows={2}
                className="w-full border border-slate-200 rounded-xl px-3 py-2 mt-1" />
            </label>
            {avisoPago?.error === 'VENCIMIENTO_REQUERIDO' && (
              <div className="rounded-xl bg-amber-50 p-3 space-y-2 text-sm" role="group" aria-label={t('gastos.calendario.elegir_vencimiento')}>
                <p>{t('gastos.calendario.vencimiento_requerido')}</p>
                {[avisoPago.params.anterior, avisoPago.params.siguiente].filter((opcion): opcion is OpcionVencimiento =>
                  Boolean(opcion)).map(opcion => (
                  <button key={opcion.fecha} type="button" className="block text-indigo-700 underline"
                    onClick={() => { setVencimientoConfirm(opcion.fecha); setAvisoPago(null); }}>
                    {descripcionVencimiento(opcion)}
                  </button>
                ))}
                <a className="inline-block text-indigo-700 underline"
                  href={generarLinkWhatsApp('+573113738912', t('gastos.calendario.mensaje_soporte', {
                    lng: 'es', url: window.location.origin + window.location.pathname,
                  }))}
                  target="_blank" rel="noopener noreferrer">{t('gastos.calendario.reportar')}</a>
              </div>
            )}
            {avisoPago?.error === 'PERIODO_ANTERIOR_PENDIENTE' && avisoPago.params.anterior && avisoPago.params.actual && (
              <div className="rounded-xl bg-amber-50 p-3 space-y-2 text-sm" role="group" aria-label={t('gastos.calendario.anterior_pendiente')}>
                <p>{t('gastos.calendario.anterior_pendiente')}</p>
                <p>{descripcionVencimiento(avisoPago.params.anterior)}</p>
                <p>{descripcionVencimiento(avisoPago.params.actual)}</p>
                <p>{t('gastos.calendario.importe_ambos')}</p>
                <button type="button" disabled={saving} className="block text-indigo-700 underline"
                  onClick={() => handleConfirmarRecurrente('anterior')}>{t('gastos.calendario.registrar_anterior')}</button>
                <button type="button" disabled={saving} className="block text-indigo-700 underline"
                  onClick={() => handleConfirmarRecurrente('actual')}>{t('gastos.calendario.registrar_actual')}</button>
                <button type="button" disabled={saving} className="block text-indigo-700 underline"
                  onClick={() => handleConfirmarRecurrente('ambos')}>{t('gastos.calendario.registrar_ambos')}</button>
              </div>
            )}
            {error && <div className="text-sm text-red-700" role="alert">
              <p>{error}</p>
              {ofrecerCalendario && (
                <button type="button" className="mt-2 text-indigo-700 underline"
                  onClick={() => { setConfirmRecurrente(null); handleAbrirEditarRecurrente(confirmRecurrente, true); }}>
                  {t('gastos.calendario.configurar')}
                </button>
              )}
            </div>}
            <div className="flex gap-3">
              <button onClick={() => { setConfirmRecurrente(null); setError(''); }}
                className="flex-1 border border-slate-200 text-slate-600 py-2.5 rounded-xl font-semibold text-sm hover:bg-slate-50 transition">
                {t('gastos.btn_cancelar')}
              </button>
              <button onClick={() => handleConfirmarRecurrente()} disabled={saving || Boolean(avisoPago || (confirmRecurrente.calendario_pago && vencimientoConfirm && !vistaPago?.vista))}
                className="flex-1 bg-amber-500 hover:bg-amber-600 text-white py-2.5 rounded-xl font-bold text-sm transition disabled:opacity-50 flex items-center justify-center gap-2">
                {saving ? <Loader2 size={14} className="animate-spin" /> : <Check size={14} />}
                {t('gastos.btn_registrar')}
              </button>
            </div>
          </div>
        </div>
      )}
      {dialog}
    </div>
  );
};

export default Gastos;
