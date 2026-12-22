import RegistrarPago from '../components/RegistrarPago';
import type { DatosPago } from '../components/RegistrarPago';
import { useOpcionesCaja } from '../components/CajaComun';
import AyudaRecorrido from '../recorridos/AyudaRecorrido';
import { useRecorrido } from '../recorridos/useRecorrido';
import { roleFromToken } from '../utils/userRole';
import { regionalFormat, useRegional } from '../utils/regional';
import appI18n, { localizedApiError } from '../i18n';
import { useLocalizedDialog } from '../components/useLocalizedDialog';
import React, { useState, useEffect, useMemo, useRef } from 'react';
import { useParams, useNavigate, useSearchParams } from 'react-router-dom';
import { Printer, CheckSquare, Loader2, ArrowLeft, Plus, Trash2, Package, Wrench, MessageCircle, ThumbsUp, Edit2, Check, X, Car, Phone, FileText, AlertTriangle, Users, FileEdit, Gauge, Fuel, AlertCircle, CheckCircle2 } from 'lucide-react';
import { pareceManoObra } from '../utils/tipoItemUtils';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { isAxiosError } from 'axios';
import type { ProductoInventario } from './Inventario';
import { aCuartos, aLitros, factorLitros, mostrarCantidadInventario, mostrarCuartos, pluralVolumen, type UnidadVolumen } from '../utils/volumenInventario';
import { useAuth } from '../context/AuthContext';
import { RentabilidadRepuestos } from '../components/RentabilidadRepuestos';
import { ModalVincularGasto } from '../components/ModalVincularGasto';
import ModalAsignarTecnicos from '../components/ModalAsignarTecnicos';
import ModalEditarIngreso from '../components/ModalEditarIngreso';
import { RentingSyncModal, type RentingSyncItem } from '../components/RentingSyncModal';
import { CATEGORIA_CAMBIO_ACEITE, esCambioAceite, kilometrajeRecepcion } from '../services/rentingOdometer';
import { ModalKilometrajeEntrega } from '../components/KilometrajeEntrega';
import { generarLinkWhatsApp } from '../utils/whatsapp';
import { ModalConfirmacion } from '../components/ModalConfirmacion';

interface SugerenciaAceite {
  nombre: string;
  viscosidad: string | null;
  fecha: string | null;
  unidad_captura: UnidadVolumen | null;
  cantidad_captura: string | null;
  litros: string;
  producto: ProductoInventario | null;
  sustituto: boolean | null;
  cantidad_stock: string | null;
}

interface ItemFactura {
  id: string;
  tipo: 'repuesto' | 'mano_obra';
  descripcion: string;
  cantidad: number;
  precio_unitario: number;
  total: number;
  categoria_crm?: 'aceite' | 'frenos' | 'aire' | 'general' | null;
  justificacion?: string;
  inventario_item_id?: string;
  unidad_captura?: UnidadVolumen;
  cantidad_captura?: number;
  precio_unitario_captura?: number;
  contenido_aceite_litros?: number;
}

interface ItemCatalogoSugerencia {
  descripcion: string;
  tipo: 'repuesto' | 'mano_obra';
  categoria_crm: 'aceite' | 'frenos' | 'aire' | 'general' | null;
  precio_sugerido: number;
  precio_promedio: number;
  precio_min: number;
  precio_max: number;
  ocurrencias: number;
  ocurrencias_totales: number;
  vehiculo_match: boolean;
  inventario?: ProductoInventario;
}



function calcularTotalLinea(cantidad: number, precio: number) {
  const milesimas = Math.round(cantidad * 1000);
  const centavos = Math.round(precio * 100);
  return Math.round(milesimas * centavos / 1000) / 100;
}

function normalizarParaFiltro(texto: string): string {
  return texto
    .trim()
    .toLowerCase()
    .normalize('NFD')
    .replace(/[\u0300-\u036f]/g, '');
}

const Checkout: React.FC = () => {
  const { regional } = useRegional();
  const format = regionalFormat(regional, 2);
  const decimal = regional.locale === 'es-CO' ? ',' : '.';
  const grouping = decimal === ',' ? '.' : ',';
  const leerPrecio = (texto: string) => Number(texto.split(grouping).join('').replace(decimal, '.')) || 0;
  const formatearPrecio = (precio: number) => precio.toLocaleString(regional.locale, { maximumFractionDigits: 2 });
  const { ask, dialog } = useLocalizedDialog();
  const { id, slug } = useParams<{ id: string, slug: string }>();
  const navigate = useNavigate();
  const { empresaNombre, token } = useAuth();
  const canSeeFinance = roleFromToken(token) === 'admin';
  const { t } = useTranslation();
  const [searchParams] = useSearchParams();
  const isEditMode = searchParams.get('edit') === 'true';
  
  const [ingreso, setIngreso] = useState<any>(null);
  const [loading, setLoading] = useState(true);
  const [saving, setSaving] = useState(false);
  const [notificando, setNotificando] = useState(false);
  const [aprobando, setAprobando] = useState(false);
  const [entregando, setEntregando] = useState(false);
  const [pagoPendiente, setPagoPendiente] = useState<{ km?: number } | null>(null);
  const [vistaGuia, setVistaGuia] = useState(false);
  const opcionesCaja = useOpcionesCaja();
  const [error, setError] = useState('');

  // Facturación
  const [items, setItems] = useState<ItemFactura[]>([]);
  const [notasFactura, setNotasFactura] = useState('');

  // Nuevo ítem (form inline)
  const [showForm, setShowForm] = useState(false);
  const [ultimoAceite, setUltimoAceite] = useState<SugerenciaAceite | null>(null);
  const [mostrarWhatsApp, setMostrarWhatsApp] = useState(false);
  const [expenseDialog, setExpenseDialog] = useState<{ titleKey: string; action?: () => Promise<void> }>();
  const [nuevoTipo, setNuevoTipo] = useState<'repuesto' | 'mano_obra'>('repuesto');
  const [nuevoDesc, setNuevoDesc] = useState('');
  const [nuevoCant, setNuevoCant] = useState(1);
  const [unidadCaptura, setUnidadCaptura] = useState<UnidadVolumen>('cuarto');
  const [nuevoPrecio, setNuevoPrecio] = useState<string>('');
  const [nuevoCategoria, setNuevoCategoria] = useState<ItemFactura['categoria_crm']>(null);

  // Autocompletado aprendido de repuestos y mano de obra
  const [productosBodega, setProductosBodega] = useState<ProductoInventario[]>([]);
  const [catalogoItems, setCatalogoItems] = useState<ItemCatalogoSugerencia[]>([]);
  const [showSugerencias, setShowSugerencias] = useState(false);
  const [sugerenciaIdx, setSugerenciaIdx] = useState(-1);
  const [sugerenciaAplicada, setSugerenciaAplicada] = useState<ItemCatalogoSugerencia | null>(null);
  const granelNuevo = nuevoTipo === 'repuesto' && !!sugerenciaAplicada?.inventario?.es_granel;
  const cantidadNuevaStock = granelNuevo ? aLitros(nuevoCant, unidadCaptura) : nuevoCant;
  const autocompletarRef = useRef<HTMLDivElement>(null);

  // Edición inline de ítem existente
  const [editingItemId, setEditingItemId] = useState<string | null>(null);
  const [editTipo, setEditTipo] = useState<'repuesto' | 'mano_obra'>('repuesto');
  const [editDesc, setEditDesc] = useState('');
  const [editCant, setEditCant] = useState(1);
  const [editPrecio, setEditPrecio] = useState<string>('');
  const [editCategoria, setEditCategoria] = useState<ItemFactura['categoria_crm']>(null);

  // Justificación IA por ítem
  const [justificandoItemId, setJustificandoItemId] = useState<string | null>(null);
  const [popoverItemId, setPopoverItemId] = useState<string | null>(null);

  // Gastos vinculados a la orden
  const [gastos, setGastos] = useState<any[]>([]);
  const [modalGastoOpen, setModalGastoOpen] = useState(false);
  const [modalGastoItemId, setModalGastoItemId] = useState<string | null>(null);
  const [modalGastoItemDesc, setModalGastoItemDesc] = useState<string>('');
  const [modalGastoTab, setModalGastoTab] = useState<'nuevo' | 'existente'>('nuevo');

  // Técnicos y validación de liquidación
  const [showModalTecnicos, setShowModalTecnicos] = useState(false);
  const [showConfirmEntregarSinTecnico, setShowConfirmEntregarSinTecnico] = useState(false);
  // Kilometraje al entregar con cambio de aceite (flota Renting): guarda el "force" de la entrega pendiente
  const [kmEntregaPendiente, setKmEntregaPendiente] = useState<{ force: boolean } | null>(null);
  const [showModalEditarIngreso, setShowModalEditarIngreso] = useState(false);

  // Sincronización Renting
  const [showRentingModal, setShowRentingModal] = useState(false);
  const [rentingModalData, setRentingModalData] = useState<{
    placa: string;
    date?: string;
    description?: string;
    items: RentingSyncItem[];
    kilometrajeEntrega?: number;
    requiereOdometro?: boolean;
  }>({ placa: '', items: [] });

  // Fix #5: Close popover on outside click
  useEffect(() => {
    if (!popoverItemId) return;
    const handler = () => setPopoverItemId(null);
    document.addEventListener('mousedown', handler);
    return () => document.removeEventListener('mousedown', handler);
  }, [popoverItemId]);

  const cargarGastos = async () => {
    if (!canSeeFinance) return;
    if (!id) return;
    try {
      const res = await api.get(`/gastos?ingreso_id=${id}`);
      setGastos(res.data?.gastos || []);
    } catch (err) {
      console.error('[cargarGastos] Error:', err);
    }
  };

  useEffect(() => {
    cargarIngreso();
    cargarGastos();
  }, [id]);

  const cargarCatalogoItems = async (marca?: string, linea?: string) => {
    try {
      const params = new URLSearchParams({ limit: '80' });
      if (marca) params.set('marca', marca);
      if (linea) params.set('linea', linea);
      const { data } = await api.get(`/ingresos/catalogo-items?${params.toString()}`);
      setCatalogoItems(Array.isArray(data?.items) ? data.items : []);
    } catch (err) {
      console.error('[cargarCatalogoItems] Error:', err);
    }
  };

  useEffect(() => {
    if (!ingreso) return;
    const v = ingreso.taller_vehiculos;
    cargarCatalogoItems(v?.marca, v?.linea);
  }, [ingreso?.id, ingreso?.taller_vehiculos?.marca, ingreso?.taller_vehiculos?.linea]);

  useEffect(() => {
    if (!showSugerencias) return;
    const handleClickOutside = (e: MouseEvent) => {
      if (autocompletarRef.current && !autocompletarRef.current.contains(e.target as Node)) {
        setShowSugerencias(false);
      }
    };
    document.addEventListener('mousedown', handleClickOutside);
    return () => document.removeEventListener('mousedown', handleClickOutside);
  }, [showSugerencias]);

  useEffect(() => {
    const abort = new AbortController();
    api.get<ProductoInventario[]>('/inventario/items', { signal: abort.signal })
      .then(({ data }) => setProductosBodega(data))
      .catch(error => { if (!abort.signal.aborted) console.error('Error cargando inventario:', error); });
    return () => abort.abort();
  }, [id]);

  const vehiculoId = ingreso?.vehiculo_id ?? ingreso?.taller_vehiculos?.id;
  useEffect(() => {
    if (!vehiculoId) return;
    const abort = new AbortController();
    api.get<SugerenciaAceite | null>('/inventario/aceites/sugerencia', { params: { vehiculo_id: vehiculoId }, signal: abort.signal })
      .then(({ data }) => setUltimoAceite(data))
      .catch(error => { if (!abort.signal.aborted) console.error('Error cargando el último aceite:', error); });
    return () => abort.abort();
  }, [vehiculoId]);

  const sugerenciasFiltradas = useMemo(() => {
    const q = normalizarParaFiltro(nuevoDesc);
    const buscaAceite = /aceite|lubricante|\b\d{1,2}w\s*-?\s*\d{2}\b|\bsae\s+\d{1,2}\b/i.test(q);
    const bodega: ItemCatalogoSugerencia[] = nuevoTipo === 'repuesto'
      ? productosBodega
        .filter(producto => producto.activo && (normalizarParaFiltro(`${producto.codigo} ${producto.nombre} ${producto.viscosidad ?? ''} ${producto.marca ?? ''}`).includes(q)
          || buscaAceite && producto.tipo_producto === 'aceite' && /^(aceite|lubricante)$/.test(q)))
        .sort((a, b) => buscaAceite ? Number(b.tipo_producto === 'aceite') - Number(a.tipo_producto === 'aceite') : 0)
        .slice(0, q ? 8 : 4)
        .map(producto => ({
          descripcion: producto.nombre, tipo: 'repuesto', categoria_crm: producto.tipo_producto === 'aceite' ? 'aceite' : null,
          precio_sugerido: producto.precio_venta, precio_promedio: producto.precio_venta,
          precio_min: producto.precio_venta, precio_max: producto.precio_venta,
          ocurrencias: 0, ocurrencias_totales: 0, vehiculo_match: false, inventario: producto,
        }))
      : [];
    const historico = catalogoItems.filter(item => item.tipo === nuevoTipo && normalizarParaFiltro(item.descripcion).includes(q));
    return [...bodega, ...historico].slice(0, 8);
  }, [catalogoItems, productosBodega, nuevoTipo, nuevoDesc]);

  function agregarUltimoAceite() {
    const producto = ultimoAceite?.producto;
    if (!producto || !ultimoAceite.cantidad_stock || items.some(item => item.inventario_item_id === producto.id)) return;
    const cantidad = Number(ultimoAceite.cantidad_stock);
    const cuartos = ultimoAceite.unidad_captura === 'cuarto' && ultimoAceite.cantidad_captura != null
      ? Number(ultimoAceite.cantidad_captura) : aCuartos(Number(ultimoAceite.litros));
    const precioCuarto = leerPrecio(formatearPrecio(producto.precio_venta * factorLitros.cuarto));
    setItems(prev => [...prev, {
      id: crypto.randomUUID(), tipo: 'repuesto', descripcion: producto.nombre, cantidad,
      inventario_item_id: producto.id, categoria_crm: 'aceite', precio_unitario: producto.precio_venta,
      total: producto.es_granel ? calcularTotalLinea(cuartos, precioCuarto) : calcularTotalLinea(cantidad, producto.precio_venta),
      ...(producto.es_granel ? { unidad_captura: 'cuarto' as const, cantidad_captura: cuartos, precio_unitario_captura: precioCuarto } : {}),
      contenido_aceite_litros: producto.contenido_litros ?? undefined,
    }]);
  }

  const stockInsuficiente = (producto: ProductoInventario, cantidad: number) => {
    const solicitado = items.reduce((total, item) =>
      item.inventario_item_id === producto.id ? total + item.cantidad : total, cantidad);
    const entregado = ingreso?.estado === 'entregado'
      ? (ingreso.items_factura as ItemFactura[] | undefined)?.reduce((total, item) =>
        item.inventario_item_id === producto.id ? total + item.cantidad : total, 0) ?? 0
      : 0;
    return Math.round(solicitado * 1000) > Math.round((producto.stock_actual + entregado) * 1000);
  };

  const handleOpenModalGasto = (itemId?: string, itemDesc?: string, tab: 'nuevo' | 'existente' = 'nuevo') => {
    setModalGastoItemId(itemId || null);
    setModalGastoItemDesc(itemDesc || '');
    setModalGastoTab(tab);
    setModalGastoOpen(true);
  };

  const handleDesvincularGastoDeItem = (gastoId: string) => {
    setExpenseDialog({
      titleKey: 'ui.Checkout.unlink_this_expense_from_the_part_it_will',
      action: async () => {
        try {
          await api.patch(`/gastos/${gastoId}/vinculo`, { ingreso_id: id, item_id: null });
          await cargarGastos();
        } catch (err) {
          console.error('[handleDesvincularGastoDeItem] Error:', err);
        }
      },
    });
  };

  const handleDesvincularGastoDeOrden = (gastoId: string) => {
    setExpenseDialog({
      titleKey: 'ui.Checkout.unlink_this_expense_from_the_order',
      action: async () => {
        try {
          await api.patch(`/gastos/${gastoId}/vinculo`, { ingreso_id: null, item_id: null });
          await cargarGastos();
        } catch (err) {
          console.error('[handleDesvincularGastoDeOrden] Error:', err);
        }
      },
    });
  };

  const cargarIngreso = async () => {
    try {
      const { data } = await api.get(`/ingresos/${id}`);
      setIngreso(data);
      setItems(data.items_factura || []);
      setNotasFactura(data.notas_factura || '');
    } catch {
      setError(t('diagnostico.error_load'));
    } finally {
      setLoading(false);
    }
  };

  // Formatea el valor visualmente con separadores de miles
  const formatCurrencyInput = (value: string) => {
    const [entero, fraccion] = value.split(decimal);
    const digitos = entero.replace(/\D/g, '');
    const base = digitos ? Number(digitos).toLocaleString(regional.locale) : '';
    return fraccion === undefined ? base : `${base || '0'}${decimal}${fraccion.replace(/\D/g, '').slice(0, 2)}`;
  };

  const handlePrecioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setNuevoPrecio(formatCurrencyInput(e.target.value));
  };

  const detectarCategoria = (texto: string): ItemFactura['categoria_crm'] => {
    const lowerVal = texto.toLowerCase();
    if (lowerVal.includes('aceite')) return 'aceite';
    if (lowerVal.includes('freno') || lowerVal.includes('pastilla')) return 'frenos';
    if (lowerVal.includes('aire')) return 'aire';
    return null;
  };

  const handleDescChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setNuevoDesc(val);
    setSugerenciaAplicada(null);
    setShowSugerencias(true);
    setSugerenciaIdx(-1);
    setNuevoCategoria(detectarCategoria(val));
  };

  const seleccionarSugerencia = (sug: ItemCatalogoSugerencia) => {
    setNuevoDesc(sug.descripcion);
    setUnidadCaptura('cuarto');
    setNuevoPrecio(sug.precio_sugerido > 0 ? formatearPrecio(sug.precio_sugerido * (sug.inventario?.es_granel ? factorLitros.cuarto : 1)) : '');
    setNuevoCategoria(sug.categoria_crm ?? detectarCategoria(sug.descripcion));
    setSugerenciaAplicada(sug);
    setShowSugerencias(false);
    setSugerenciaIdx(-1);
  };

  const handleDescKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!showSugerencias || sugerenciasFiltradas.length === 0) return;
    if (e.key === 'ArrowDown') {
      e.preventDefault();
      setSugerenciaIdx(prev => (prev + 1) % sugerenciasFiltradas.length);
    } else if (e.key === 'ArrowUp') {
      e.preventDefault();
      setSugerenciaIdx(prev => (prev <= 0 ? sugerenciasFiltradas.length - 1 : prev - 1));
    } else if (e.key === 'Enter' && sugerenciaIdx >= 0) {
      e.preventDefault();
      seleccionarSugerencia(sugerenciasFiltradas[sugerenciaIdx]);
    } else if (e.key === 'Escape') {
      setShowSugerencias(false);
    }
  };

  const agregarItem = async () => {
    const precioNumerico = leerPrecio(nuevoPrecio);
    if (!nuevoDesc.trim() || cantidadNuevaStock <= 0 || Math.abs(nuevoCant * 1000 - Math.round(nuevoCant * 1000)) > 0.000001 || isNaN(precioNumerico) || precioNumerico < 0) return;
    let tipoFinal = nuevoTipo;
    if (tipoFinal === 'repuesto' && !sugerenciaAplicada?.inventario && pareceManoObra(nuevoDesc)) {
      const cambiar = await ask(
        appI18n.t("ui.Checkout.looks_like_labor_but_is_marked_as", { value1: nuevoDesc.trim() }) + "\n\n" +
        appI18n.t("ui.Checkout.confirm_to_save_as_labor_cancel_to")
      );
      if (cambiar) tipoFinal = 'mano_obra';
    }
    const precioCatalogo = sugerenciaAplicada?.inventario?.precio_venta ?? 0;
    const precioPorLitro = granelNuevo && precioNumerico === leerPrecio(formatearPrecio(precioCatalogo * factorLitros[unidadCaptura]))
      ? precioCatalogo : Math.round(precioNumerico / factorLitros[unidadCaptura] * 100) / 100;
    const newItem: ItemFactura = {
      id: crypto.randomUUID(),
      tipo: tipoFinal,
      descripcion: nuevoDesc.trim(),
      cantidad: cantidadNuevaStock,
      precio_unitario: granelNuevo ? precioPorLitro : precioNumerico,
      total: calcularTotalLinea(nuevoCant, precioNumerico),
      categoria_crm: nuevoCategoria,
      inventario_item_id: tipoFinal === 'repuesto' ? sugerenciaAplicada?.inventario?.id : undefined,
      contenido_aceite_litros: tipoFinal === 'repuesto' ? sugerenciaAplicada?.inventario?.contenido_litros ?? undefined : undefined,
      ...(granelNuevo ? { unidad_captura: unidadCaptura, cantidad_captura: nuevoCant, precio_unitario_captura: precioNumerico } : {}),
    };
    setItems(prev => [...prev, newItem]);
    setNuevoDesc(''); setNuevoCant(1); setNuevoPrecio(''); setNuevoCategoria(null);
    setSugerenciaAplicada(null); setShowSugerencias(false); setSugerenciaIdx(-1);
    setShowForm(false);
  };

  const eliminarItem = async (itemId: string) => {
    const tieneGastos = gastos.some(g => g.item_id === itemId);
    if (tieneGastos) {
      const confirma = await ask(t('gastos.confirm_eliminar_item_con_gastos'));
      if (!confirma) return;
      // Inmediatamente desvincular del ítem en el estado local para que pase a costos generales sin esperar recarga
      setGastos(prev => prev.map(g => g.item_id === itemId ? { ...g, item_id: null } : g));
    }
    setItems(prev => prev.filter(i => i.id !== itemId));
  };

  const startEdit = (item: ItemFactura) => {
    setEditingItemId(item.id);
    setEditTipo(item.tipo);
    setEditDesc(item.descripcion);
    setEditCant(item.cantidad_captura ?? item.cantidad);
    setEditPrecio(formatearPrecio(item.precio_unitario_captura ?? item.precio_unitario));
    setEditCategoria(item.categoria_crm || null);
  };

  const cancelEdit = () => {
    setEditingItemId(null);
  };

  const handleJustificarRepuesto = async (item: ItemFactura) => {
    setJustificandoItemId(item.id);
    try {
      const diagnosticoTexto = ingreso?.diagnostico_mecanico
        ? Object.entries(ingreso.diagnostico_mecanico)
            .filter(([, v]: any) => v && v.estado !== 'buen_estado')
            .map(([k, v]: any) => `${k}: ${v.estado}${v.notas ? ` (${v.notas})` : ''}`)
            .join(', ')
        : '';

      const { data } = await api.post('/ai/justificar-repuesto', {
        descripcion_repuesto: item.descripcion,
        diagnostico_general: diagnosticoTexto || undefined,
      });

      setItems(prev =>
        prev.map(i =>
          i.id === item.id ? { ...i, justificacion: data.justificacion } : i
        )
      );
      setPopoverItemId(item.id);
    } catch {
      // Silencioso: el usuario puede reintentar
    } finally {
      setJustificandoItemId(null);
    }
  };

  const handleEditPrecioChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    setEditPrecio(formatCurrencyInput(e.target.value));
  };

  const handleEditDescChange = (e: React.ChangeEvent<HTMLInputElement>) => {
    const val = e.target.value;
    setEditDesc(val);
    const lowerVal = val.toLowerCase();
    if (lowerVal.includes('aceite')) {
      setEditCategoria('aceite');
    } else if (lowerVal.includes('freno') || lowerVal.includes('pastilla')) {
      setEditCategoria('frenos');
    } else if (lowerVal.includes('aire')) {
      setEditCategoria('aire');
    } else {
      setEditCategoria(null);
    }
  };

  const saveEdit = async () => {
    if (!editingItemId) return;
    const precioNumerico = leerPrecio(editPrecio);
    if (!editDesc.trim() || editCant <= 0 || Math.abs(editCant * 1000 - Math.round(editCant * 1000)) > 0.000001 || isNaN(precioNumerico) || precioNumerico < 0) return;
    let tipoFinal = editTipo;
    if (tipoFinal === 'repuesto' && !items.find(item => item.id === editingItemId)?.inventario_item_id && pareceManoObra(editDesc)) {
      const cambiar = await ask(
        appI18n.t("ui.Checkout.looks_like_labor_but_is_marked_as", { value1: editDesc.trim() }) + "\n\n" +
        appI18n.t("ui.Checkout.confirm_to_save_as_labor_cancel_to")
      );
      if (cambiar) tipoFinal = 'mano_obra';
    }
    
    setItems(prev => prev.map(item => {
      if (item.id === editingItemId) {
        const unidad = tipoFinal === 'repuesto' ? item.unidad_captura : undefined;
        const precioBase = unidad
          ? precioNumerico === item.precio_unitario_captura ? item.precio_unitario : Math.round(precioNumerico / factorLitros[unidad] * 100) / 100
          : precioNumerico;
        return {
          ...item,
          tipo: tipoFinal,
          descripcion: editDesc.trim(),
          cantidad: unidad ? aLitros(editCant, unidad) : editCant,
          precio_unitario: precioBase,
          total: calcularTotalLinea(editCant, precioNumerico),
          categoria_crm: editCategoria,
          inventario_item_id: tipoFinal === 'repuesto' ? item.inventario_item_id : undefined,
          unidad_captura: unidad,
          cantidad_captura: unidad ? editCant : undefined,
          precio_unitario_captura: unidad ? precioNumerico : undefined,
          contenido_aceite_litros: tipoFinal === 'repuesto' ? item.contenido_aceite_litros : undefined,
        };
      }
      return item;
    }));
    setEditingItemId(null);
  };

  const total = items.reduce((acc, i) => acc + i.total, 0);
  const mostrarCantidad = (item: ItemFactura) => mostrarCantidadInventario(item,
    productosBodega.some(producto => producto.id === item.inventario_item_id && producto.unidad === 'litro'));

  // Guarda la orden y pone estado = cotizacion
  const handleGuardarOrden = async () => {
    try {
      setSaving(true);
      setError('');

      if (isEditMode) {
        // Modo edición: guarda historial de enmiendas
        const snapshot = {
          fecha: new Date().toISOString(),
          items_anteriores: ingreso.items_factura || [],
          notas_anteriores: ingreso.notas_factura || '',
        };
        const historialEnmiendas = ingreso.historial_enmiendas || [];
        historialEnmiendas.push(snapshot);
        const { data } = await api.put(`/ingresos/${id}`, {
          items_factura: items,
          notas_factura: notasFactura,
          historial_enmiendas: historialEnmiendas,
        });
        setIngreso((prev: any) => ({ ...prev, ...data }));
      } else {
        // Primera vez: guarda y avanza a cotizacion
        const { data } = await api.put(`/ingresos/${id}`, {
          items_factura: items,
          notas_factura: notasFactura,
          estado: 'cotizacion',
        });
        setIngreso((prev: any) => ({ ...prev, ...data }));
      }
      await cargarGastos();
      const v = ingreso?.taller_vehiculos;
      cargarCatalogoItems(v?.marca, v?.linea);
    } catch (err) {
      setError(isAxiosError(err) ? localizedApiError(err.response?.data?.error, appI18n.t('ui.Checkout.could_not_save_the_order')) : appI18n.t('ui.Checkout.could_not_save_the_order'));
    } finally {
      setSaving(false);
    }
  };

  function mensajeCotizacion() {
    const vehiculo = ingreso?.taller_vehiculos;
    const cliente = vehiculo?.taller_clientes;
    const formatCOP = (valor: number, conservarCentavos = false) => format.money(conservarCentavos ? valor : Math.round(valor));

    // 2. Resumen de diagnóstico mecánico relevante
    const diagnosticoMecanico = ingreso?.diagnostico_mecanico || {};
    const fallasDiagnostico = Object.entries(diagnosticoMecanico)
      .filter(([, val]: any) => val && (val.estado === 'danado' || val.estado === 'revisar' || val.notas))
      .map(([key, val]: any) => {
        const sistema = key.replace(/_/g, ' ');
        const estado = val.estado === 'danado' ? '⚠️ Requiere cambio' : '🔍 Revisión sugerida';
        const detalle = val.notas ? ` - ${val.notas}` : '';
        return `  • *${sistema.toUpperCase()}*: ${estado}${detalle}`;
      });

    const seccionDiagnostico = fallasDiagnostico.length > 0
      ? `📋 *Diagnóstico Principal:*\n${fallasDiagnostico.join('\n')}\n\n`
      : '';

    // 3. Desglose de ítems con justificaciones IA en cursiva
    const desgloseItems = items
      .map((item, idx) => {
        const lineaItem = `${idx + 1}. *${item.descripcion}* (Cant: ${mostrarCantidad(item)}) - ${formatCOP(item.total, !!item.unidad_captura)}`;
        const lineaJustificacion = item.justificacion?.trim()
          ? `\n   _${item.justificacion.trim()}_`
          : '';
        return `${lineaItem}${lineaJustificacion}`;
      })
      .join('\n\n');

    // 4. Mensaje completo con formato WhatsApp Markdown
    const mensajeWhatsApp = [
      `👋 ¡Hola *${cliente?.nombre_completo || 'Estimado(a) Cliente'}*!`,
      `Le saludamos de *${empresaNombre || 'TallerPro'}*. A continuación le compartimos el detalle y cotización del servicio para su vehículo:\n`,
      `🚗 *Vehículo:* ${vehiculo?.marca || ''} ${vehiculo?.linea || ''} ${vehiculo?.modelo_anio ? `(${vehiculo.modelo_anio})` : ''}`.trim(),
      `🏷️ *Placa:* *${vehiculo?.placa || 'N/A'}*\n`,
      seccionDiagnostico,
      `🛠️ *Desglose de Servicios y Repuestos:*`,
      desgloseItems,
      `\n--------------------------------`,
      `*TOTAL:* *${formatCOP(total, items.some(item => !!item.unidad_captura))}*`,
      `--------------------------------\n`,
      `¿Nos confirma si aprueba estos trabajos para proceder? ¡Quedamos muy atentos!`,
    ]
      .filter(line => line !== '')
      .join('\n');

    // 5. Guard de longitud: wa.me trunca silenciosamente mensajes muy largos
    const WA_MAX_CHARS = 3000;
    return mensajeWhatsApp.length > WA_MAX_CHARS
      ? `${mensajeWhatsApp.slice(0, WA_MAX_CHARS)}...\n_(Mensaje recortado por longitud)_`
      : mensajeWhatsApp;

  }

  // Notifica al cliente por WhatsApp con cotización detallada y enriquecida
  const handleNotificarCliente = async () => {
    // 1. Abrir pestaña inmediatamente para prevenir el bloqueo de popups del navegador
    const newWindow = window.open('about:blank', '_blank');

    try {
      setNotificando(true);
      setError('');

      const vehiculo = ingreso?.taller_vehiculos;
      const cliente = vehiculo?.taller_clientes;
      const telefono = cliente?.telefono?.replace(/[\s-]/g, '') || '';

      if (!telefono) {
        if (newWindow) newWindow.close();
        setError(appI18n.t('ui.Checkout.the_customer_has_no_phone_number_on_file'));
        return;
      }

      // Normalizar al formato internacional sin '+' para wa.me
      // Strips all non-digits, then prepends 57 (Colombia) only if the number
      // doesn't already carry the country code (12+ digits starting with 57).
      const soloDigitos = telefono.replace(/\D/g, '');
      const telefonoLimpio = soloDigitos.startsWith('57') && soloDigitos.length >= 12
        ? soloDigitos
        : `57${soloDigitos}`;

      const waUrl = generarLinkWhatsApp(telefonoLimpio, mensajeCotizacion());

      if (newWindow) newWindow.location.href = waUrl;

      // 6. Guardar y avanzar estado de la orden
      const nuevoEstado = ['esperando_aprobacion', 'en_reparacion', 'entregado'].includes(ingreso.estado)
        ? undefined
        : 'esperando_aprobacion';

      const { data } = await api.put(`/ingresos/${id}`, {
        items_factura: items,
        notas_factura: notasFactura,
        ...(nuevoEstado ? { estado: nuevoEstado } : {}),
      });

      setIngreso((prev: any) => ({ ...prev, ...data }));
    } catch {
      if (newWindow) newWindow.close();
      setError(appI18n.t('ui.Checkout.could_not_notify_the_customer_via_whatsapp'));
    } finally {
      setNotificando(false);
    }
  };

  // Aprueba la orden y cambia estado a en_reparacion
  const handleAprobarOrden = async () => {
    try {
      setAprobando(true);
      setError('');
      await api.put(`/ingresos/${id}`, { estado: 'en_reparacion' });
      navigate(`/${slug}`);
    } catch {
      setError(appI18n.t('ui.Checkout.could_not_approve_the_order'));
    } finally {
      setAprobando(false);
    }
  };

  const tecnicosAsignados = ingreso?.taller_ingresos_tecnicos || [];
  const tieneTecnicos = tecnicosAsignados.length > 0;
  const tieneManoObra = items.some(item => item.tipo === 'mano_obra');
  const faltaTecnicoMO = tieneManoObra && !tieneTecnicos;
  const tecnicosIds = tecnicosAsignados.map((t: any) => t.taller_tecnicos?.id).filter(Boolean);

  // Entrega el vehículo (flujo final desde en_reparacion)
  const handleEntregar = async (force = false, kilometrajeIngresado?: number, pago?: DatosPago) => {
    if (faltaTecnicoMO && !force && !isEditMode) {
      setShowConfirmEntregarSinTecnico(true);
      return;
    }
    const requiereOdometro = !isEditMode && Boolean(ingreso?.aplica_renting && items.some(esCambioAceite));
    // Usa el kilometraje de la recepción; solo se pide si no se registró al ingresar
    const kilometrajeEntrega = requiereOdometro ? kilometrajeIngresado ?? kilometrajeRecepcion(ingreso) ?? undefined : undefined;
    if (requiereOdometro && kilometrajeEntrega === undefined) {
      setShowConfirmEntregarSinTecnico(false);
      setKmEntregaPendiente({ force });
      return;
    }
    if (!isEditMode && opcionesCaja.datos?.caja_desde && !pago) {
      setShowConfirmEntregarSinTecnico(false);
      setKmEntregaPendiente(null);
      setPagoPendiente({ km: kilometrajeEntrega });
      return;
    }
    try {
      setEntregando(true);
      setError('');
      if (isEditMode) {
        navigate(`/${slug}/historial/${id}`);
      } else {
        const res = await api.put(`/ingresos/${id}`, {
          items_factura: items,
          notas_factura: notasFactura,
          estado: 'entregado',
          kilometraje_entrega: kilometrajeEntrega,
          pagos: pago?.pagos, notas_pago: pago?.notas, operacion_pago_id: pago?.operacion_pago_id,
        });
        setPagoPendiente(null);

        if (res.data?.inventario_faltantes?.length) {
          await ask(appI18n.t("ui.Checkout.vehicle_delivered_stock_deduction_is_still_pending", { value1: res.data.inventario_faltantes.join(', ') }), false);
        }

        // Si la orden califica para Renting y no está sincronizada, abrir modal de confirmación
        if (res.data?.renting_info?.aplica_renting && !res.data?.renting_info?.ya_sincronizado) {
          setRentingModalData({
            placa: res.data.renting_info.prefill?.placa || vehiculo?.placa || '',
            date: res.data.renting_info.prefill?.date,
            description: res.data.renting_info.prefill?.description,
            kilometrajeEntrega,
            requiereOdometro,
            items: res.data.renting_info.prefill?.items || []
          });
          setShowRentingModal(true);
          return;
        }

        navigate(`/${slug}`);
      }
    } catch (error) {
      if (pago) throw error;
      setError(isAxiosError(error) ? localizedApiError(error.response?.data?.error, appI18n.t('ui.Checkout.could_not_mark_the_vehicle_as_delivered')) : appI18n.t('ui.Checkout.could_not_mark_the_vehicle_as_delivered'));
    } finally {
      setEntregando(false);
      setShowConfirmEntregarSinTecnico(false);
      setKmEntregaPendiente(null);
    }
  };

  const recorrido = useRecorrido('cobra-al-entregar', Boolean(ingreso && opcionesCaja.datos?.caja_desde)
    && !loading && !pagoPendiente && !kmEntregaPendiente && !showConfirmEntregarSinTecnico && !showRentingModal, setVistaGuia);

  if (loading) return <div className="p-8 flex items-center justify-center"><Loader2 className="animate-spin text-blue-500 w-8 h-8" /></div>;
  if (!ingreso) return <div className="p-8 text-center text-red-500">{t('checkout.ingreso_no_encontrado')}</div>;

  const vehiculo = ingreso.taller_vehiculos;
  const cliente = vehiculo?.taller_clientes;
  const diagnostico = ingreso.diagnostico_mecanico || {};
  const estadoActual = ingreso.estado;

  const faltantesBodega = productosBodega.filter(producto =>
    items.some(item => item.inventario_item_id === producto.id) && stockInsuficiente(producto, 0));
  const tieneItems = items.length > 0;

  // Puede notificar siempre que haya ítems (puede reenviar cuantas veces quiera)
  const puedeNotificar = tieneItems;
  // Puede aprobar cuando la orden fue guardada (cotización) o enviada (esperando_aprobacion)
  const puedeAprobar = ['cotizacion', 'esperando_aprobacion'].includes(estadoActual);
  // Puede entregar solo cuando la orden fue aprobada Y tiene ítems
  const puedeEntregar = estadoActual === 'en_reparacion' && tieneItems;

  return (
    <div className="max-w-4xl mx-auto space-y-8 pb-12">
      {dialog}
      <ModalConfirmacion isOpen={mostrarWhatsApp} title={appI18n.t("ui.Checkout.whatsapp_preview")} tipo="info" confirmText={appI18n.t("ui.Checkout.open_whatsapp")}
        onClose={() => setMostrarWhatsApp(false)} onConfirm={() => { setMostrarWhatsApp(false); void handleNotificarCliente(); }}>
        <pre className="max-h-[52vh] overflow-y-auto whitespace-pre-wrap rounded-lg bg-emerald-50 p-3 font-sans text-sm">{mostrarWhatsApp ? mensajeCotizacion() : ''}</pre>
      </ModalConfirmacion>
      {expenseDialog && (
        <ModalConfirmacion
          isOpen
          tipo={expenseDialog.action ? 'warning' : 'info'}
          title={appI18n.t(expenseDialog.titleKey)}
          confirmText={appI18n.t(expenseDialog.action ? 'ui.Checkout.unlink_expense' : 'ui.ModalConfirmacion.close_dialog')}
          cancelText={appI18n.t('ui.CRM.cancel')}
          onClose={() => setExpenseDialog(undefined)}
          onConfirm={() => {
            setExpenseDialog(undefined);
            void expenseDialog.action?.();
          }}
        />
      )}
      {/* Botones Header */}
      <div className="flex justify-between items-center print:hidden">
        <button onClick={() => navigate(`/${slug}`)} className="p-2 bg-slate-100 rounded-full hover:bg-slate-200 transition-colors">
          <ArrowLeft size={20} className="text-slate-700" />
        </button>
        <div data-recorrido="checkout-encabezado" className="flex gap-2 flex-wrap justify-end">
          {opcionesCaja.datos?.caja_desde && <AyudaRecorrido {...recorrido} />}

          {/* Entregar vehículo — solo cuando en_reparacion CON ítems (orden aprobada) */}
          {puedeEntregar && (
            <button
              data-recorrido="checkout-entregar"
              onClick={() => handleEntregar()}
              disabled={entregando}
              className="bg-emerald-600 hover:bg-emerald-700 text-white px-4 py-2 rounded-lg font-bold transition shadow-md disabled:opacity-50 flex items-center gap-2"
            >
              {entregando ? <Loader2 className="animate-spin" size={16} /> : <CheckSquare size={16} />}
              {t('checkout.btn_entregar')}
            </button>
          )}

          {/* Badge o Botón de Renting Flota Propia */}
          {estadoActual === 'entregado' && ingreso?.aplica_renting && (
            ingreso.renting_sync_at ? (
              <span className="bg-emerald-50 text-emerald-700 border border-emerald-200 px-3 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-xs">
                <CheckCircle2 size={16} className="text-emerald-600" />
                {appI18n.t("ui.Checkout.renting_expense_synced")}
              </span>
            ) : (
              <button
                type="button"
                onClick={() => {
                  const validItems = items
                    .filter(it => it.total > 0)
                    .map(it => ({ item: it.descripcion, category: esCambioAceite(it) ? CATEGORIA_CAMBIO_ACEITE : 'Mantenimiento', amount: it.total }));
                  setRentingModalData({
                    placa: vehiculo?.placa || '',
                    date: new Intl.DateTimeFormat('en-CA', { timeZone: 'America/Bogota' }).format(new Date()),
                    description: `[Taller Orden #${id}] ${ingreso.motivo_visita || ''}`.trim(),
                    kilometrajeEntrega: ingreso.kilometraje_entrega ?? kilometrajeRecepcion(ingreso) ?? undefined,
                    requiereOdometro: items.some(esCambioAceite),
                    items: validItems
                  });
                  setShowRentingModal(true);
                }}
                className="bg-amber-500 hover:bg-amber-600 text-slate-950 px-3.5 py-2 rounded-lg font-bold text-xs flex items-center gap-1.5 shadow-md transition-all cursor-pointer"
              >
                <AlertCircle size={16} className="text-slate-950" />
                {appI18n.t("ui.Checkout.renting_expense_pending_create_expense")}
              </button>
            )
          )}

          {/* Aprobar Orden — visible solo cuando hay ítems guardados */}
          {tieneItems && (
            <button
              onClick={handleAprobarOrden}
              disabled={!puedeAprobar || aprobando}
              title={!puedeAprobar ? appI18n.t('ui.Checkout.save_the_order_first') : ''}
              className={`px-4 py-2 rounded-lg font-bold transition shadow-md flex items-center gap-2 ${
                puedeAprobar
                  ? 'bg-indigo-600 hover:bg-indigo-700 text-white'
                  : 'bg-slate-100 text-slate-400 cursor-not-allowed'
              }`}
            >
              {aprobando ? <Loader2 className="animate-spin" size={16} /> : <ThumbsUp size={16} />}
              {t('checkout.btn_aprobar')}
            </button>
          )}

          {/* Notificar al cliente — solo cuando cotizacion está guardada */}
          <button
            onClick={() => setMostrarWhatsApp(true)}
            disabled={!puedeNotificar || notificando}
            title={!puedeNotificar ? appI18n.t('ui.Checkout.add_items_to_the_order_first') : ''}
            className={`px-4 py-2 rounded-lg font-bold transition shadow-md flex items-center gap-2 ${
              puedeNotificar
                ? 'bg-[#25D366] hover:bg-[#1ebd5a] text-white'
                : 'bg-slate-100 text-slate-400 cursor-not-allowed'
            }`}
          >
            {notificando ? <Loader2 className="animate-spin" size={16} /> : <MessageCircle size={16} />}
            {t('whatsapp.btn_notificar_cotizacion')}
          </button>

          {/* Editar Entrada */}
          <button
            onClick={() => setShowModalEditarIngreso(true)}
            className="bg-white border text-slate-700 px-4 py-2 rounded-lg font-medium shadow-sm hover:bg-slate-50 transition flex items-center gap-2 cursor-pointer"
            title={t('editar_ingreso.btn_editar_entrada', 'Editar Entrada')}
          >
            <FileEdit size={16} /> {t('editar_ingreso.btn_editar_entrada', 'Editar Entrada')}
          </button>

          {/* Imprimir */}
          <button onClick={() => window.print()} className="bg-white border text-slate-700 px-4 py-2 rounded-lg font-medium shadow-sm hover:bg-slate-50 transition flex items-center gap-2">
            <Printer size={16} /> {t('checkout.btn_print')}
          </button>

          {/* Guardar Orden — visible siempre (permite reabrir órdenes entregadas) */}
          <button
            onClick={handleGuardarOrden}
            disabled={saving}
            className="bg-slate-900 hover:bg-slate-800 text-white px-4 py-2 rounded-lg font-bold transition shadow-md disabled:opacity-50 flex items-center gap-2"
          >
            {saving ? <Loader2 className="animate-spin" size={16} /> : <CheckSquare size={16} />}
            {isEditMode ? t('checkout.btn_actualizar') : t('checkout.btn_guardar_orden')}
          </button>

        </div>
      </div>

      {/* Banner de estado */}
      {estadoActual === 'esperando_aprobacion' && (
        <div className="bg-amber-50 border border-amber-200 rounded-xl px-5 py-3 flex items-center gap-3 print:hidden">
          <MessageCircle size={18} className="text-amber-600 shrink-0" />
          <p className="text-sm text-amber-800 font-medium" dangerouslySetInnerHTML={{ __html: t('checkout.banner_esperando') }} />
        </div>
      )}

      {isEditMode && ingreso.inventario_faltantes?.length > 0 && (
        <p role="status" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
          {appI18n.t("ui.Checkout.stock_deduction_pending_for")} {ingreso.inventario_faltantes.join(', ')}{appI18n.t("ui.Checkout.after_recording_the_stock_receipt_save_the_order")}
        </p>
      )}
      {faltantesBodega.length > 0 && (
          <p role="status" className="mb-3 rounded-lg bg-amber-50 px-3 py-2 text-sm text-amber-900">
            {appI18n.t("ui.Checkout.insufficient_stock_on_hand_for")} {faltantesBodega.map(producto => producto.nombre).join(', ')}{appI18n.t("ui.Checkout.you_can_save_the_order_as_open")}
          </p>
        )}
        {error && <div className="bg-red-50 text-red-600 p-4 rounded-lg border border-red-200 print:hidden">{error}</div>}

      <div className="bg-white p-8 md:p-12 border border-slate-200 rounded-2xl shadow-sm print:shadow-none print:border-none print:p-0">
        {/* Factura Header */}
        <div className="flex justify-between items-start border-b-2 border-slate-800 pb-6 mb-8">
          <div>
            <h1 className="text-4xl font-black text-slate-900 tracking-tighter uppercase">{t('checkout.title')}</h1>
            <p className="text-slate-500 font-medium">{t('checkout.orden')}{ingreso.id.substring(0, 8).toUpperCase()}</p>
          </div>
          <div className="text-right">
            <h2 className="text-xl font-bold text-slate-800">{empresaNombre || 'TallerPro'}</h2>
          </div>
        </div>

        {/* Cliente y Vehículo */}
        <div className="flex flex-col md:flex-row justify-between items-start gap-4 mb-8 bg-slate-50 p-6 rounded-2xl border border-slate-200">
          <div>
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">{t('checkout.facturado_a')}</h3>
            <p className="font-bold text-slate-800 text-lg flex items-center gap-2">{cliente?.nombre_completo}</p>
            <div className="flex items-center gap-4 mt-1 text-slate-600 text-sm">
              <span className="flex items-center gap-1"><FileText size={14} className="text-slate-400" /> {cliente?.documento || 'N/A'}</span>
              <span className="flex items-center gap-1"><Phone size={14} className="text-slate-400" /> {cliente?.telefono || 'N/A'}</span>
            </div>
          </div>
          <div className="text-left md:text-right">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">{t('checkout.vehiculo')}</h3>
            <p className="font-black text-slate-900 text-3xl tracking-widest flex items-center md:justify-end gap-2">
              <Car size={24} className="text-indigo-600 hidden md:block" /> {vehiculo?.placa}
            </p>
            <p className="font-bold text-indigo-700 bg-indigo-100 px-3 py-1 rounded-lg inline-block mt-2 text-sm border border-indigo-200 shadow-sm">
              {vehiculo?.marca} {vehiculo?.linea} {vehiculo?.modelo_anio ? ` - ${vehiculo?.modelo_anio}` : ''}
            </p>
          </div>

          {/* Motivo de Entrada y Datos de Recepción */}
          <div className="border-t border-slate-200 mt-4 pt-4 w-full flex flex-col sm:flex-row items-start sm:items-center justify-between gap-3">
            <div className="space-y-1">
              <span className="text-xs font-bold text-slate-400 uppercase tracking-widest flex items-center gap-1.5">
                <FileText size={13} className="text-slate-400" /> {t('editar_ingreso.motivo_titulo', 'Motivo de Ingreso')}
              </span>
              <p className="font-semibold text-slate-800 text-sm">
                {ingreso.motivo_visita || t('editar_ingreso.no_especificado', 'No especificado')}
              </p>
              <div className="flex items-center gap-3 text-xs text-slate-500">
                {ingreso.kilometraje !== undefined && ingreso.kilometraje !== null && (
                  <span className="flex items-center gap-1">
                    <Gauge size={12} className="text-slate-400" />
                    {Number(ingreso.kilometraje).toLocaleString(regional.locale)} km
                  </span>
                )}
                {ingreso.nivel_gasolina && (
                  <span className="flex items-center gap-1">
                    <Fuel size={12} className="text-slate-400" />
                    {ingreso.nivel_gasolina}
                  </span>
                )}
              </div>
            </div>
            <button
              type="button"
              onClick={() => setShowModalEditarIngreso(true)}
              className="text-xs font-bold px-3 py-1.5 rounded-lg border border-slate-300 hover:border-indigo-400 bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 transition flex items-center gap-1.5 shadow-2xs cursor-pointer print:hidden"
            >
              <FileEdit size={13} /> {t('editar_ingreso.btn_editar_entrada', 'Editar Entrada')}
            </button>
          </div>
        </div>

        {/* Técnicos Asignados */}
        <div className="flex flex-col sm:flex-row sm:items-center justify-between gap-3 mb-8 bg-slate-50 px-6 py-4 rounded-2xl border border-slate-200 print:hidden">
          <div className="flex items-center gap-3">
            <div className={`p-2.5 rounded-xl ${tieneTecnicos ? 'bg-indigo-100 text-indigo-700' : 'bg-slate-200 text-slate-500'}`}>
              <Users size={20} />
            </div>
            <div>
              <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">{t('checkout.tecnico_asignado')}</h3>
              {tieneTecnicos ? (
                <div className="flex flex-wrap gap-2 mt-1">
                  {tecnicosAsignados.map((tItem: any, idx: number) => (
                    <span key={tItem.taller_tecnicos?.id || idx} className="bg-white text-indigo-900 border border-indigo-200 text-xs font-bold px-3 py-1 rounded-full flex items-center gap-1.5 shadow-xs">
                      <Wrench size={12} className="text-indigo-600" />
                      {tItem.taller_tecnicos?.nombre || appI18n.t('ui.Checkout.technician')}
                    </span>
                  ))}
                </div>
              ) : (
                <p className="text-sm text-slate-500 font-medium mt-0.5">
                  {appI18n.t("ui.Checkout.no_technicians_assigned_to_this_order")}
                </p>
              )}
            </div>
          </div>
          <button
            type="button"
            onClick={() => setShowModalTecnicos(true)}
            className="self-start sm:self-auto text-xs font-bold px-3.5 py-2 rounded-lg border border-slate-300 hover:border-indigo-400 bg-white hover:bg-indigo-50 text-slate-700 hover:text-indigo-700 transition flex items-center gap-1.5 shadow-sm cursor-pointer"
          >
            <Wrench size={14} />
            {tieneTecnicos ? appI18n.t('ui.Checkout.edit_assigned_technicians') : t('checkout.btn_asignar_tecnico')}
          </button>
        </div>

        {/* Warning: Mano de Obra sin técnico */}
        {faltaTecnicoMO && (
          <div className="mb-8 bg-amber-50 border border-amber-300 rounded-2xl p-5 shadow-sm print:hidden">
            <div className="flex flex-col sm:flex-row items-start sm:items-center justify-between gap-4">
              <div className="flex items-start gap-3">
                <div className="p-2 bg-amber-100 rounded-xl text-amber-700 shrink-0 mt-0.5">
                  <AlertTriangle size={20} />
                </div>
                <div>
                  <h4 className="text-sm font-bold text-amber-900">
                    {t('checkout.warning_mano_obra_sin_tecnico_titulo')}
                  </h4>
                  <p className="text-xs text-amber-800 mt-1 leading-relaxed">
                    {t('checkout.warning_mano_obra_sin_tecnico_desc')}
                  </p>
                </div>
              </div>
              <button
                type="button"
                onClick={() => setShowModalTecnicos(true)}
                className="whitespace-nowrap px-4 py-2 bg-amber-600 hover:bg-amber-700 text-white text-xs font-bold rounded-lg shadow-sm transition flex items-center gap-1.5 self-end sm:self-auto shrink-0 cursor-pointer"
              >
                <Wrench size={14} />
                {t('checkout.btn_asignar_tecnico')}
              </button>
            </div>
          </div>
        )}

        {/* Diagnóstico (read-only summary) */}
        {Object.keys(diagnostico).length > 0 && (
          <div className="mb-8">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest mb-3">{t('checkout.diagnostico_realizado')}</h3>
            <div className="bg-slate-50 border border-slate-200 rounded-xl p-5 space-y-3 text-sm">
              {Object.entries(diagnostico).map(([key, val]: any) => {
                if (!val || (val.estado === 'buen_estado' && !val.notas && !val.fallas_comunes?.length)) return null;
                return (
                  <div key={key} className="flex gap-3 pb-2 border-b border-slate-100 last:border-0">
                    <span className="font-semibold text-slate-700 capitalize w-36 shrink-0">{t(`diagnostico.sistemas.${key}`) || key.replace(/_/g, ' ')}</span>
                    <div>
                      <span className={`text-xs font-bold uppercase ${val.estado === 'danado' ? 'text-red-600' : val.estado === 'revisar' ? 'text-amber-600' : 'text-emerald-600'}`}>{t(`estado.${val.estado}`) || val.estado?.replace('_', ' ')}</span>
                      {val.fallas_comunes?.length > 0 && <p className="text-slate-500 text-xs mt-0.5">{val.fallas_comunes.join(' · ')}</p>}
                      {val.notas && <p className="text-slate-600 mt-0.5 italic text-xs">"{val.notas}"</p>}
                    </div>
                  </div>
                );
              })}
            </div>
          </div>
        )}

        {/* Items de Factura */}
        <div className="mb-8">
          <div className="flex items-center justify-between mb-3">
            <h3 className="text-xs font-bold text-slate-400 uppercase tracking-widest">{t('checkout.servicios_y_repuestos')}</h3>
            <button onClick={() => setShowForm(v => !v)} className="print:hidden flex items-center gap-1.5 bg-indigo-600 hover:bg-indigo-700 text-white text-xs font-bold px-3 py-1.5 rounded-lg transition">
              <Plus size={14} /> {t('checkout.btn_add_item')}
            </button>
          </div>

          {/* Form de nuevo ítem */}
          {ultimoAceite && <div className="px-4 pb-2 print:hidden">
            <button type="button" className="rounded-full bg-emerald-50 px-3 py-1.5 text-sm font-medium text-emerald-900 disabled:opacity-60"
              disabled={!ultimoAceite.producto || items.some(item => item.inventario_item_id === ultimoAceite.producto?.id)} onClick={agregarUltimoAceite}>
              {appI18n.t("ui.Checkout.last_oil_change")} {ultimoAceite.viscosidad || ultimoAceite.nombre} · {mostrarCuartos(Number(ultimoAceite.litros))}{ultimoAceite.fecha && ` · ${ultimoAceite.fecha.split('-').reverse().join('/')}`}
            </button>
            {ultimoAceite.sustituto && <p className="mt-1 text-xs text-slate-600">{appI18n.t("ui.Checkout.available_alternative")} {ultimoAceite.producto?.nombre}</p>}
            {!ultimoAceite.producto && <p className="mt-1 text-xs text-slate-600">{appI18n.t("ui.Checkout.no_alternative_available_with_the_same_viscosity")}</p>}
          </div>}
          {showForm && (
            <div className="mb-4 p-4 bg-indigo-50 border border-dashed border-indigo-200 rounded-xl space-y-3 print:hidden">
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => { setNuevoTipo('repuesto'); setSugerenciaAplicada(null); setSugerenciaIdx(-1); }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-sm font-semibold border transition ${nuevoTipo === 'repuesto' ? 'bg-blue-600 text-white border-blue-600' : 'bg-white text-slate-600 border-slate-200'}`}
                >
                  <Package size={14} /> {t('checkout.repuesto')}
                </button>
                <button
                  type="button"
                  onClick={() => { setNuevoTipo('mano_obra'); setSugerenciaAplicada(null); setSugerenciaIdx(-1); }}
                  className={`flex-1 flex items-center justify-center gap-1.5 py-2 rounded-lg text-sm font-semibold border transition ${nuevoTipo === 'mano_obra' ? 'bg-purple-600 text-white border-purple-600' : 'bg-white text-slate-600 border-slate-200'}`}
                >
                  <Wrench size={14} /> {t('checkout.mano_obra')}
                </button>
              </div>
              {nuevoTipo === 'repuesto' && !sugerenciaAplicada?.inventario && pareceManoObra(nuevoDesc) && (
                <div className="flex flex-wrap items-center gap-2 bg-amber-50 border border-amber-300 text-amber-800 rounded-lg px-3 py-2 text-xs">
                  <AlertTriangle size={14} className="shrink-0" />
                  <span className="flex-1">{appI18n.t("ui.Checkout.this_description_looks_like")} <b>{appI18n.t("ui.Checkout.labor_2")}</b>{appI18n.t("ui.Checkout.but_it_is_marked_as_a")} <b>{appI18n.t("ui.Checkout.part")}</b>.</span>
                  <button
                    type="button"
                    onClick={() => { setNuevoTipo('mano_obra'); setSugerenciaAplicada(null); setSugerenciaIdx(-1); }}
                    className="px-2.5 py-1 rounded-md bg-purple-600 text-white font-semibold hover:bg-purple-700"
                  >
                    {appI18n.t("ui.Checkout.change_to_labor")}
                  </button>
                </div>
              )}
              <div className="flex flex-col sm:flex-row gap-2">
                <div ref={autocompletarRef} className="relative w-full sm:flex-[2] min-w-0">
                  <input
                    type="text"
                    placeholder={t('checkout.desc_placeholder')}
                    value={nuevoDesc}
                    onChange={handleDescChange}
                    onFocus={() => setShowSugerencias(true)}
                    onKeyDown={handleDescKeyDown}
                    autoComplete="off"
                    className="w-full border border-slate-200 bg-white rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none"
                  />
                  {showSugerencias && sugerenciasFiltradas.length > 0 && (
                    <div className="absolute left-0 right-0 top-full mt-1 z-40 bg-white border border-slate-200 rounded-xl shadow-lg max-h-64 overflow-y-auto divide-y divide-slate-100">
                      {sugerenciasFiltradas.map((sug, idx) => (
                        <button
                          key={sug.inventario?.id ?? `${sug.tipo}-${sug.descripcion}`}
                          type="button"
                          onMouseDown={(e) => {
                            e.preventDefault();
                            seleccionarSugerencia(sug);
                          }}
                          className={`w-full text-left px-3 py-2 flex items-center justify-between gap-2 text-sm transition ${
                            idx === sugerenciaIdx ? 'bg-indigo-50 text-indigo-900' : 'hover:bg-slate-50 text-slate-800'
                          }`}
                        >
                          <div className="min-w-0 flex-1">
                            <div className="font-medium truncate">{sug.descripcion}</div>
                            <div className="flex items-center gap-1.5 text-[11px] text-slate-400">
                              {sug.vehiculo_match && ingreso?.taller_vehiculos?.linea && (
                                <span className="bg-indigo-100 text-indigo-700 font-semibold px-1.5 py-0.2 rounded">
                                  {ingreso.taller_vehiculos.linea}
                                </span>
                              )}
                              {sug.inventario ? (
                                <span>{sug.inventario.codigo} · {sug.inventario.viscosidad && `${sug.inventario.viscosidad} · `}{appI18n.t("ui.Checkout.stock_2")} {sug.inventario.tipo_producto === 'aceite' ? mostrarCuartos(sug.inventario.stock_actual * (sug.inventario.es_granel ? 1 : sug.inventario.contenido_litros ?? 0)) : `${sug.inventario.stock_actual} ${sug.inventario.unidad}`}</span>
                              ) : <span>{appI18n.t("ui.Checkout.used")} {appI18n.t("ui.Checkout.usage_count", { count: sug.ocurrencias_totales })}</span>}
                              {sug.precio_promedio !== sug.precio_sugerido && (
                                <span>{appI18n.t("ui.Checkout.avg")}{format.money(sug.precio_promedio)}</span>
                              )}
                            </div>
                          </div>
                          <span className="font-bold text-indigo-700 whitespace-nowrap">
                            {format.money(sug.precio_sugerido)}
                          </span>
                        </button>
                      ))}
                    </div>
                  )}
                </div>
                <select value={nuevoCategoria || ''} onChange={e => setNuevoCategoria((e.target.value as any) || null)} className="w-full sm:w-auto sm:flex-1 min-w-0 border border-slate-200 bg-white rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none">
                  <option value="">{t('checkout.crm_categoria_label')}</option>
                  <option value="aceite">{t('checkout.crm_aceite')}</option>
                  <option value="frenos">{t('checkout.crm_frenos')}</option>
                  <option value="aire">{t('checkout.crm_aire')}</option>
                  <option value="general">{t('checkout.crm_general')}</option>
                </select>
              </div>
              <div className="flex gap-2">
                <div className="flex-1">
                  <label className="text-xs text-slate-500 mb-0.5 block">{t('checkout.cantidad')}</label>
                  <input type="number" min={0.001} step={0.001} value={nuevoCant} onChange={e => setNuevoCant(Number(e.target.value))} className="w-full border border-slate-200 bg-white rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none" />
                  {granelNuevo && <>
                    <select aria-label={appI18n.t("ui.Checkout.oil_unit")} value={unidadCaptura} className="mt-1 w-full rounded-lg border border-slate-200 p-2 text-sm"
                      onChange={e => {
                        const unidad = e.target.value as UnidadVolumen;
                        setUnidadCaptura(unidad);
                        setNuevoPrecio(formatearPrecio((sugerenciaAplicada?.precio_sugerido ?? 0) * factorLitros[unidad]));
                      }}>
                      <option value="cuarto">{appI18n.t("ui.Checkout.quarts")}</option><option value="litro">{appI18n.t("ui.Checkout.liters")}</option><option value="galón">{appI18n.t("ui.Checkout.gallons")}</option>
                    </select>
                    <span className="text-xs text-slate-500">{cantidadNuevaStock.toLocaleString(regional.locale)} {appI18n.t("ui.Checkout.l_in_inventory")}</span>
                  </>}
                </div>
                <div className="flex-[2]">
                  <label className="text-xs text-slate-500 mb-0.5 block">{granelNuevo ? appI18n.t("ui.Checkout.price_per", { unit: appI18n.t(`ui.units.${unidadCaptura}`) }) : t('checkout.precio_unitario')}</label>
                  <input type="text" placeholder="0" value={nuevoPrecio} onChange={handlePrecioChange} className="w-full border border-slate-200 bg-white rounded-lg px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none" />
                  {sugerenciaAplicada?.inventario && stockInsuficiente(sugerenciaAplicada.inventario, cantidadNuevaStock) && (
                    <p role="status" className="mt-1 text-xs text-amber-800">{appI18n.t("ui.Checkout.insufficient_stock_on_hand_for_the_requested_quantity")}</p>
                  )}
                  {sugerenciaAplicada && !sugerenciaAplicada.inventario && (
                    <p className="text-[11px] text-indigo-600 mt-1">
                      {appI18n.t("ui.Checkout.suggested_price")}{sugerenciaAplicada.vehiculo_match && ingreso?.taller_vehiculos?.linea ? appI18n.t("ui.Checkout.for", { value1: ingreso.taller_vehiculos.linea }) : ''} ({appI18n.t("ui.Checkout.record_count", { count: sugerenciaAplicada.ocurrencias })}{appI18n.t("ui.Checkout.editable")}
                    </p>
                  )}
                </div>
                <div className="flex items-end pb-0.5">
                  <span className="text-sm font-bold text-slate-700 bg-slate-100 px-3 py-2 rounded-lg whitespace-nowrap">
                    = {format.money(calcularTotalLinea(nuevoCant, leerPrecio(nuevoPrecio)))}
                  </span>
                </div>
              </div>
              {(() => {
                const motivoDeshabilitado = !nuevoDesc.trim()
                  ? t('checkout.hint_desc_requerida')
                  : leerPrecio(nuevoPrecio) < 0
                    ? t('checkout.hint_precio_invalido')
                    : null;
                return (
                  <div className="space-y-1.5">
                    <div className="flex gap-2 justify-end">
                      <button onClick={() => setShowForm(false)} className="px-4 py-2 text-sm border border-slate-200 rounded-lg text-slate-600 hover:bg-slate-50">{t('diagnostico.btn_cancelar')}</button>
                      <button
                        onClick={agregarItem}
                        disabled={Boolean(motivoDeshabilitado)}
                        title={motivoDeshabilitado || undefined}
                        aria-describedby={motivoDeshabilitado ? 'checkout-add-item-hint' : undefined}
                        className={`px-4 py-2 text-sm font-bold rounded-lg transition ${
                          motivoDeshabilitado
                            ? 'bg-slate-200 text-slate-400 cursor-not-allowed'
                            : 'bg-indigo-600 text-white hover:bg-indigo-700'
                        }`}
                      >
                        {t('checkout.btn_add')}
                      </button>
                    </div>
                    {motivoDeshabilitado && (
                      <p id="checkout-add-item-hint" role="status" className="text-xs text-amber-700 flex items-center justify-end gap-1">
                        <AlertCircle size={13} className="shrink-0" />
                        <span>{motivoDeshabilitado}</span>
                      </p>
                    )}
                  </div>
                );
              })()}
            </div>
          )}

          {items.length > 0 ? (
            <div className="overflow-x-auto print:overflow-visible">
            <table className="w-full text-sm">
              <thead>
                <tr className="text-xs font-bold text-slate-400 uppercase border-b border-slate-200">
                  <th className="pb-2 text-left">{t('checkout.col_desc')}</th>
                  <th className="pb-2 text-center">{t('checkout.col_tipo')}</th>
                  <th className="pb-2 text-right">{t('checkout.col_cant')}</th>
                  <th className="pb-2 text-right">{t('checkout.col_precio')}</th>
                  <th className="pb-2 text-right">{t('checkout.col_total')}</th>
                  <th className="pb-2 print:hidden"></th>
                </tr>
              </thead>
              <tbody className="divide-y divide-slate-100">
                {items.map(item => (
                  <tr key={item.id} className={editingItemId === item.id ? 'bg-indigo-50/50' : ''}>
                    {editingItemId === item.id ? (
                      <>
                        <td className="py-2.5 px-2">
                          <div className="flex gap-2">
                            <input 
                              type="text" 
                              value={editDesc} 
                              onChange={handleEditDescChange}
                              className="w-full border border-indigo-200 bg-white rounded px-2 py-1 text-sm focus:ring-1 focus:ring-indigo-500 outline-none"
                            />
                            <select 
                              value={editCategoria || ''} 
                              onChange={e => setEditCategoria((e.target.value as any) || null)} 
                              className="w-24 border border-indigo-200 bg-white rounded px-2 py-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none"
                            >
                              <option value="">{t('checkout.crm_cat_placeholder')}</option>
                              <option value="aceite">{t('checkout.crm_aceite')}</option>
                              <option value="frenos">{t('checkout.crm_frenos')}</option>
                              <option value="aire">{t('checkout.crm_aire')}</option>
                              <option value="general">{t('checkout.crm_general')}</option>
                            </select>
                          </div>
                        </td>
                        <td className="py-2.5 text-center">
                          <select 
                            value={editTipo} 
                            onChange={e => setEditTipo(e.target.value as any)}
                            className="border border-indigo-200 bg-white rounded px-2 py-1 text-xs focus:ring-1 focus:ring-indigo-500 outline-none"
                          >
                            <option value="repuesto">{t('checkout.repuesto')}</option>
                            <option value="mano_obra">{t('checkout.mano_obra')}</option>
                          </select>
                        </td>
                        <td className="py-2.5 text-right px-2">
                          <input 
                            type="number" 
                            min={0.001} step={0.001}
                            value={editCant} 
                            onChange={e => setEditCant(Number(e.target.value))}
                            className="w-16 border border-indigo-200 bg-white rounded px-2 py-1 text-sm text-right focus:ring-1 focus:ring-indigo-500 outline-none"
                          />
                          {item.unidad_captura && <div className="text-xs text-slate-500">{pluralVolumen[item.unidad_captura]}</div>}
                        </td>
                        <td className="py-2.5 text-right px-2">
                          <input 
                            type="text" 
                            value={editPrecio} 
                            onChange={handleEditPrecioChange}
                            className="w-24 border border-indigo-200 bg-white rounded px-2 py-1 text-sm text-right focus:ring-1 focus:ring-indigo-500 outline-none"
                          />
                        </td>
                        <td className="py-2.5 text-right font-bold text-indigo-700 px-2">
                          {format.money(calcularTotalLinea(editCant, leerPrecio(editPrecio)))}
                        </td>
                        <td className="py-2.5 text-right print:hidden whitespace-nowrap">
                          <button onClick={saveEdit} className="text-emerald-600 hover:text-emerald-700 transition p-1 mr-1 bg-emerald-50 rounded"><Check size={14} /></button>
                          <button onClick={cancelEdit} className="text-slate-400 hover:text-slate-600 transition p-1 bg-slate-50 rounded"><X size={14} /></button>
                        </td>
                      </>
                    ) : (
                      <>
                        <td className="py-2.5 text-slate-800 font-medium px-2">
                          <div className="flex items-center gap-1.5">
                            <span>{item.descripcion}</span>
                            {item.tipo === 'repuesto' && pareceManoObra(item.descripcion) && (
                              <button
                                type="button"
                                onClick={() => {
                                  if (gastos.some(g => g.item_id === item.id)) {
                                    setExpenseDialog({ titleKey: 'ui.Checkout.this_item_has_a_linked_purchase_cost_unlink' });
                                    return;
                                  }
                                  setItems(prev => prev.map(i => (i.id === item.id ? { ...i, tipo: 'mano_obra' } : i)));
                                }}
                                className="print:hidden text-[10px] bg-amber-100 text-amber-800 border border-amber-300 px-1.5 py-0.5 rounded font-bold hover:bg-amber-200"
                                title={appI18n.t("ui.Checkout.looks_like_labor_but_is_marked_as_a")}
                              >
                                {appI18n.t("ui.Checkout.labor")}
                              </button>
                            )}
                            {item.categoria_crm && (
                              <span className="text-[10px] bg-amber-100 text-amber-700 px-1.5 py-0.5 rounded uppercase font-bold tracking-wider">
                                {item.categoria_crm}
                              </span>
                            )}
                            {/* Fix #6: Zona de justificación IA — solo repuestos, solo en pantalla */}
                            {item.tipo === 'repuesto' && (
                              <span className="print:hidden relative inline-flex items-center">
                                {item.justificacion ? (
                                  // Ítem con justificación: mostrar ℹ️ + popover al hacer clic
                                  <>
                                    <button
                                      onClick={() => setPopoverItemId(popoverItemId === item.id ? null : item.id)}
                                      className="text-indigo-400 hover:text-indigo-600 transition p-0.5 rounded"
                                      title={appI18n.t("ui.Checkout.view_explanation")}
                                    >
                                      <svg xmlns="http://www.w3.org/2000/svg" width="13" height="13" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><circle cx="12" cy="12" r="10"/><line x1="12" y1="16" x2="12" y2="12"/><line x1="12" y1="8" x2="12.01" y2="8"/></svg>
                                    </button>
                                    {popoverItemId === item.id && (
                                      <div
                                        className="absolute left-5 top-0 z-50 w-64 bg-white border border-indigo-200 rounded-xl shadow-xl p-3 text-xs text-slate-700 leading-relaxed"
                                        onClick={e => e.stopPropagation()}
                                        onMouseDown={e => e.stopPropagation()}
                                      >
                                        <div className="flex items-start justify-between gap-2 mb-1">
                                          <span className="font-bold text-indigo-700 text-[11px] uppercase tracking-wide">{t('checkout.ia_justificacion_titulo')}</span>
                                          <button onClick={() => setPopoverItemId(null)} className="text-slate-400 hover:text-slate-600 transition shrink-0">
                                            <svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" strokeWidth="2.5" strokeLinecap="round" strokeLinejoin="round"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>
                                          </button>
                                        </div>
                                        <p>{item.justificacion}</p>
                                        <button
                                          onClick={() => handleJustificarRepuesto(item)}
                                          disabled={justificandoItemId === item.id}
                                          className="mt-2 text-indigo-500 hover:text-indigo-700 transition text-[11px] font-medium disabled:opacity-50"
                                        >
                                          {justificandoItemId === item.id ? t('checkout.ia_regenerando') : t('checkout.ia_regenerar')}
                                        </button>
                                      </div>
                                    )}
                                  </>
                                ) : (
                                  // Sin justificación: botón ✨ para generar
                                  <button
                                    onClick={() => handleJustificarRepuesto(item)}
                                    disabled={justificandoItemId === item.id}
                                    title={appI18n.t("ui.Checkout.generate_explanation_with_ai")}
                                    className="flex items-center gap-0.5 text-[11px] font-medium text-slate-400 hover:text-indigo-500 transition disabled:opacity-50 ml-0.5"
                                  >
                                    {justificandoItemId === item.id
                                      ? <><Loader2 size={11} className="animate-spin" /><span>{t('checkout.ia_generando')}</span></>
                                      : <span>✨</span>
                                    }
                                  </button>
                                )}
                              </span>
                            )}
                          </div>

                          {/* Indicador de costo vinculado para repuestos */}
                          {canSeeFinance && item.tipo === 'repuesto' && (
                            <div className="mt-1 print:hidden flex items-center gap-2 text-xs">
                              {(() => {
                                const gastosItem = gastos.filter(g => g.item_id === item.id);
                                const costoTotal = gastosItem.reduce((acc, g) => acc + Number(g.monto || 0), 0);
                                const itemGuardado = ingreso?.items_factura?.some((saved: any) => saved.id === item.id);

                                if (gastosItem.length > 0) {
                                  const util = item.total - costoTotal;
                                  const margen = item.total > 0 ? ((util / item.total) * 100).toFixed(0) : '0';
                                  return (
                                    <div className="flex flex-wrap items-center gap-2">
                                      <span className="text-red-700 font-bold text-[11px] bg-red-50 border border-red-200 px-1.5 py-0.5 rounded">
                                        {appI18n.t("ui.Checkout.cost_2")}{format.money(costoTotal)}
                                      </span>
                                      <span className={`text-[11px] font-bold px-1.5 py-0.5 rounded ${
                                        util >= 0 ? 'text-emerald-700 bg-emerald-50 border border-emerald-200' : 'text-rose-700 bg-rose-50 border border-rose-200'
                                      }`}>
                                        {util >= 0 ? `+${margen}%` : `${margen}%`}
                                      </span>
                                      <button
                                        type="button"
                                        onClick={() => handleOpenModalGasto(item.id, item.descripcion, 'nuevo')}
                                        className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold underline"
                                        title={appI18n.t("ui.Checkout.record_an_additional_expense_for_this_item")}
                                      >
                                        {appI18n.t("ui.Checkout.expense")}
                                      </button>
                                    </div>
                                  );
                                }

                                return (
                                  <div className="flex items-center gap-1.5">
                                    <span className="text-[11px] text-slate-400 italic">
                                      {t('gastos.sin_costo_registrado')}
                                    </span>
                                    {itemGuardado ? (
                                      <div className="flex items-center gap-1 ml-1">
                                        <button
                                          type="button"
                                          onClick={() => handleOpenModalGasto(item.id, item.descripcion, 'nuevo')}
                                          className="text-[10px] text-indigo-600 hover:text-indigo-800 font-bold underline"
                                        >
                                          {appI18n.t("ui.Checkout.cost")}
                                        </button>
                                        <span className="text-slate-300">·</span>
                                        <button
                                          type="button"
                                          onClick={() => handleOpenModalGasto(item.id, item.descripcion, 'existente')}
                                          className="text-[10px] text-slate-500 hover:text-slate-700 font-medium underline"
                                        >
                                          {appI18n.t("ui.Checkout.link")}
                                        </button>
                                      </div>
                                    ) : (
                                      <span className="text-[10px] text-amber-600 italic">
                                        {appI18n.t("ui.Checkout.save_the_order_to_link_expenses")}
                                      </span>
                                    )}
                                  </div>
                                );
                              })()}
                            </div>
                          )}
                        </td>
                        <td className="py-2.5 text-center">
                          <span className={`text-xs px-2 py-0.5 rounded-full font-medium ${item.tipo === 'repuesto' ? 'bg-blue-50 text-blue-700' : 'bg-purple-50 text-purple-700'}`}>{item.tipo === 'repuesto' ? t('checkout.repuesto') : t('checkout.mano_obra')}</span>
                        </td>
                        <td className="py-2.5 text-right text-slate-600 px-2">{mostrarCantidad(item)}</td>
                        <td className="py-2.5 text-right text-slate-600 px-2">{format.money(item.precio_unitario_captura ?? item.precio_unitario)}{item.unidad_captura ? ` / ${item.unidad_captura}` : item.contenido_aceite_litros ? appI18n.t("ui.Checkout.container") : ''}</td>
                        <td className="py-2.5 text-right font-bold text-slate-800 px-2">{format.money(item.total)}</td>
                        <td className="py-2.5 text-right print:hidden whitespace-nowrap">
                          <button onClick={() => startEdit(item)} className="text-indigo-400 hover:text-indigo-600 transition p-1 mr-1"><Edit2 size={14} /></button>
                          <button onClick={() => eliminarItem(item.id)} className="text-red-400 hover:text-red-600 transition p-1"><Trash2 size={14} /></button>
                        </td>
                      </>
                    )}
                  </tr>
                ))}
              </tbody>
            </table>
            </div>
          ) : (
            <p className="text-slate-400 italic text-sm text-center py-4 border border-dashed border-slate-200 rounded-xl">{t('checkout.no_items')}</p>
          )}
        </div>

        {/* ── Desglose de Rentabilidad de Repuestos ── */}
        {canSeeFinance && <div className="mb-8 print:hidden">
          <RentabilidadRepuestos
            itemsFactura={items}
            gastos={gastos}
            estadoOrden={ingreso?.estado}
            savedItemIds={new Set<string>((ingreso?.items_factura || []).map((i: any) => i.id))}
            onOpenModalGasto={handleOpenModalGasto}
            onDesvincularGastoDeItem={handleDesvincularGastoDeItem}
            onDesvincularGastoDeOrden={handleDesvincularGastoDeOrden}
          />
        </div>}

        {/* Notas de Factura */}
        <div className="mb-8 print:hidden">
          <label className="block text-xs font-bold text-slate-400 uppercase tracking-widest mb-1">{t('checkout.notas_factura')}</label>
          <textarea
            className="w-full border border-slate-200 bg-slate-50 rounded-xl px-3 py-2 text-sm focus:ring-2 focus:ring-indigo-500 outline-none resize-none"
            rows={3}
            placeholder={t('checkout.notas_placeholder')}
            value={notasFactura}
            onChange={e => setNotasFactura(e.target.value)}
          />
        </div>
        {notasFactura && <p className="hidden print:block text-sm text-slate-500 italic mb-6 border-t border-slate-100 pt-3">{t('checkout.notas')} {notasFactura}</p>}

        {/* Totales */}
        <div className="flex flex-col items-end border-t-2 border-slate-100 pt-6">
          <div className="w-64">
            <div className="flex justify-between items-center">
              <span className="text-xl font-bold text-slate-800">{t('checkout.total')}</span>
              <span className="text-2xl font-black text-indigo-700">{format.money(total)}</span>
            </div>
          </div>
        </div>

        {/* Footer */}
        <div className="mt-12 text-center text-slate-400 text-sm">
          <p>{t('checkout.footer_1')}</p>
          <p>{t('checkout.footer_2')}{empresaNombre || 'TallerPro'}.</p>
        </div>
      </div>

      {/* Modal para registrar o vincular gastos a la orden/ítem */}
      {canSeeFinance && modalGastoOpen && (
        <ModalVincularGasto
          key={modalGastoItemId ? `item-${modalGastoItemId}` : 'general'}
          isOpen={modalGastoOpen}
          onClose={() => {
            setModalGastoOpen(false);
            setModalGastoItemId(null);
            setModalGastoItemDesc('');
          }}
          onSuccess={cargarGastos}
          ingresoId={id!}
          itemId={modalGastoItemId}
          itemDescripcion={modalGastoItemDesc}
          initialTab={modalGastoTab}
        />
      )}

      {/* Modal Asignar Técnicos */}
      {showModalTecnicos && id && (
        <ModalAsignarTecnicos
          ingresoId={id}
          tecnicosAsignadosIds={tecnicosIds}
          onClose={() => setShowModalTecnicos(false)}
          onSuccess={async () => {
            setShowModalTecnicos(false);
            await cargarIngreso();
          }}
        />
      )}

      {/* Modal Kilometraje de Entrega (cambio de aceite, flota Renting) */}
      {vistaGuia && <RegistrarPago saldo={total > 0 ? total : 800000} entrega vistaGuia cerrar={() => setVistaGuia(false)} />}
      {pagoPendiente && <RegistrarPago saldo={Math.max(0, Math.round((total - Number(ingreso.total_pagado ?? 0)) * 100) / 100)}
        entrega cerrar={() => setPagoPendiente(null)} guardar={pago => handleEntregar(true, pagoPendiente.km, pago)} />}
      {kmEntregaPendiente && (
        <ModalKilometrajeEntrega
          placa={vehiculo?.placa}
          loading={entregando}
          onCancel={() => setKmEntregaPendiente(null)}
          onConfirm={(km) => handleEntregar(kmEntregaPendiente.force, km)}
        />
      )}

      {/* Modal Confirmación de Entrega sin Técnico (Warning M.O.) */}
      {showConfirmEntregarSinTecnico && (
        <div className="fixed inset-0 bg-black/50 backdrop-blur-sm z-50 flex items-center justify-center p-4 print:hidden">
          <div className="bg-white rounded-2xl shadow-2xl w-full max-w-md p-6 space-y-4">
            <div className="flex items-center gap-3">
              <div className="p-2.5 bg-amber-100 rounded-full text-amber-600 shrink-0">
                <AlertTriangle size={24} />
              </div>
              <h3 className="font-bold text-slate-900 text-lg">
                {t('checkout.modal_entregar_sin_tecnico_titulo')}
              </h3>
            </div>
            <p className="text-slate-600 text-sm leading-relaxed">
              {t('checkout.modal_entregar_sin_tecnico_desc')}
            </p>
            <div className="flex flex-col gap-2 pt-2">
              <button
                type="button"
                onClick={() => {
                  setShowConfirmEntregarSinTecnico(false);
                  setShowModalTecnicos(true);
                }}
                className="w-full py-2.5 px-4 bg-indigo-600 hover:bg-indigo-700 text-white font-bold rounded-lg transition flex items-center justify-center gap-2 text-sm shadow-sm cursor-pointer"
              >
                <Wrench size={16} />
                {t('checkout.btn_asignar_ahora')}
              </button>
              <div className="flex gap-2">
                <button
                  type="button"
                  onClick={() => setShowConfirmEntregarSinTecnico(false)}
                  className="flex-1 py-2 px-3 border border-slate-200 rounded-lg text-slate-600 font-medium hover:bg-slate-50 transition text-sm cursor-pointer"
                >
                  {t('diagnostico.btn_cancelar')}
                </button>
                <button
                  type="button"
                  onClick={() => handleEntregar(true)}
                  disabled={entregando}
                  className="flex-1 py-2 px-3 bg-amber-600 hover:bg-amber-700 text-white font-semibold rounded-lg transition text-sm flex items-center justify-center gap-1.5 cursor-pointer disabled:opacity-50"
                >
                  {entregando ? <Loader2 size={14} className="animate-spin" /> : null}
                  {t('checkout.btn_entregar_de_todos_modos')}
                </button>
              </div>
            </div>
          </div>
        </div>
      )}

      {showModalEditarIngreso && id && (
        <ModalEditarIngreso
          ingresoId={id}
          onClose={() => setShowModalEditarIngreso(false)}
          onSuccess={() => {
            setShowModalEditarIngreso(false);
            cargarIngreso();
          }}
        />
      )}

      {showRentingModal && id && (
        <RentingSyncModal
          isOpen={showRentingModal}
          onClose={() => {
            setShowRentingModal(false);
            if (estadoActual === 'entregado') {
              cargarIngreso();
            } else {
              navigate(`/${slug}`);
            }
          }}
          ingresoId={id}
          placa={rentingModalData.placa}
          initialDate={rentingModalData.date}
          initialDescription={rentingModalData.description}
          initialItems={rentingModalData.items}
          kilometrajeEntrega={rentingModalData.kilometrajeEntrega}
          requiereOdometro={rentingModalData.requiereOdometro}
          onSuccess={() => {
            cargarIngreso();
            if (estadoActual !== 'entregado') {
              navigate(`/${slug}`);
            }
          }}
        />
      )}
    </div>
  );
};

export default Checkout;
