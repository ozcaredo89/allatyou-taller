import InstallExpenseApp from '../components/InstallExpenseApp';
import { useEffect, useRef, useState } from 'react';
import { AlertCircle, CheckCircle2, Loader2, Receipt, ScanLine, Search, Sparkles } from 'lucide-react';
import { useTranslation } from 'react-i18next';
import { CuentaOperacion, errorCaja, useOpcionesCaja } from '../components/CajaComun';
import { ExpenseFields, ExpenseReceipt, type ExpenseDraft } from '../components/ExpenseFields';
import api from '../services/api';
import { bogotaToday } from '../utils/dateUtils';
import { regionalFormat, useRegional } from '../utils/regional';

interface Category { id: string; nombre: string }
interface Order { id: string; fecha_ingreso: string }
interface Expense { id: string; fecha: string; descripcion: string; monto: number; comprobante_url: string | null; placa_referencia: string | null }
interface Invoice { proveedor?: string; fecha?: string; total?: number; categoria?: string }

export default function Compras() {
  const { t } = useTranslation();
  const { regional } = useRegional();
  const formatting = regionalFormat(regional, 2);
  const [draft, setDraft] = useState<ExpenseDraft>(() => ({
    fecha: bogotaToday(undefined, regional.timezone), categoria_id: '', descripcion: '', monto: '', proveedor: '', notas: '',
  }));
  const [categories, setCategories] = useState<Category[]>([]);
  const [expenses, setExpenses] = useState<Expense[]>([]);
  const [plate, setPlate] = useState('');
  const [orders, setOrders] = useState<Order[]>([]);
  const [order, setOrder] = useState('');
  const [receipt, setReceipt] = useState('');
  const [file, setFile] = useState<File | null>(null);
  const [busy, setBusy] = useState(false);
  const [uploading, setUploading] = useState(false);
  const [inspection, setInspection] = useState(false);
  const [searched, setSearched] = useState(false);
  const [message, setMessage] = useState<'error' | 'saved' | 'review' | null>(null);
  const key = useRef<string | null>(null);
  const caja = useOpcionesCaja();
  const [cuenta, setCuenta] = useState<string | undefined>();
  const [errorCuenta, setErrorCuenta] = useState('');

  useEffect(() => {
    let active = true;
    Promise.all([api.get<Category[]>('/gastos/categorias'), api.get<{ gastos: Expense[] }>('/gastos', { params: { mios: true } })])
      .then(([categoryResult, expenseResult]) => {
        if (!active) return;
        setCategories(categoryResult.data);
        setExpenses(expenseResult.data.gastos);
      }).catch(() => { if (active) setMessage('error'); });
    return () => { active = false; };
  }, []);

  async function uploadReceipt(image: File) {
    setUploading(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.set('archivo', image);
      const { data } = await api.post<{ url: string }>('/upload', form);
      setReceipt(data.url);
      setFile(image);
    } catch { setMessage('error'); } finally { setUploading(false); }
  }

  async function readInvoice() {
    if (!file || inspection) return;
    setInspection(true);
    setMessage(null);
    try {
      const form = new FormData();
      form.set('imagen', file);
      const { data } = await api.post<{ campos: Invoice }>('/ai/ocr/factura', form);
      const invoice = data.campos;
      const category = categories.find(item => item.nombre.toLowerCase() === invoice.categoria?.toLowerCase());
      setDraft(current => ({
        ...current,
        proveedor: invoice.proveedor || current.proveedor,
        fecha: invoice.fecha && /^\d{4}-\d{2}-\d{2}$/.test(invoice.fecha) ? invoice.fecha : current.fecha,
        monto: invoice.total && Number.isFinite(Number(invoice.total)) ? String(invoice.total) : current.monto,
        categoria_id: category?.id ?? current.categoria_id,
      }));
      setMessage('review');
    } catch { setMessage('error'); } finally { setInspection(false); }
  }

  async function findOrders() {
    if (!plate.trim()) return;
    setMessage(null);
    try {
      const { data } = await api.get<Order[]>('/gastos/ordenes-compra', { params: { placa: plate } });
      setOrders(data);
      setSearched(true);
    } catch { setMessage('error'); }
  }

  async function save(event: React.FormEvent) {
    event.preventDefault();
    if (busy || uploading || inspection) return;
    setBusy(true);
    setMessage(null);
    try {
      setErrorCuenta('');
      key.current ??= crypto.randomUUID();
      const { data } = await api.post<Expense>('/gastos', {
        ...draft, cuenta_id: (cuenta ?? caja.habitual) || null, monto: Number(draft.monto.trim().replace(',', '.')), comprobante_url: receipt || null,
        ingreso_id: order || null, placa_referencia: plate.trim(), idempotency_key: key.current,
      });
      setExpenses(current => [data, ...current.filter(expense => expense.id !== data.id)]);
      key.current = null;
      setDraft({ fecha: bogotaToday(undefined, regional.timezone), categoria_id: '', descripcion: '', monto: '', proveedor: '', notas: '' });
      setPlate('');
      setOrder('');
      setOrders([]);
      setSearched(false);
      setReceipt('');
      setFile(null);
      setMessage('saved');
    } catch (error) {
      const codigo = errorCaja(error);
      if (codigo !== 'no_disponible') setErrorCuenta(codigo);
      else setMessage('error');
    } finally { setBusy(false); }
  }

  const orderFields = <div className="space-y-2 rounded-2xl border border-slate-100 bg-slate-50 p-3">
    <div className="flex items-end gap-2">
      <label className="block flex-1 text-xs font-bold text-slate-500">{t('compras.plate')}
        <input className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 font-mono text-sm font-black uppercase tracking-widest text-slate-900"
          value={plate} maxLength={70} onChange={event => {
            setPlate(event.target.value); setOrder(''); setOrders([]); setSearched(false);
          }} />
      </label>
      <button type="button" disabled={!plate.trim()} onClick={() => void findOrders()}
        className="flex items-center gap-1.5 rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm font-semibold text-slate-700 hover:bg-slate-100 disabled:opacity-50">
        <Search size={15} aria-hidden="true" />{t('compras.findOrder')}
      </button>
    </div>
    {searched && <label className="block text-xs font-bold text-slate-500">{t('compras.order')}
      <select className="mt-1 w-full rounded-xl border border-slate-200 bg-white px-3 py-2 text-sm text-slate-900" value={order} onChange={event => setOrder(event.target.value)}>
        <option value="">{t('compras.noOrder')}</option>
        {orders.map(item => <option key={item.id} value={item.id}>{formatting.dateTime(new Date(item.fecha_ingreso))}</option>)}
      </select>
    </label>}
  </div>;

  const banner = message === 'error'
    ? 'border-red-200 bg-red-50 text-red-700'
    : message === 'saved' ? 'border-emerald-200 bg-emerald-50 text-emerald-700' : 'border-indigo-200 bg-indigo-50 text-indigo-700';

  return <section className="mx-auto max-w-lg space-y-5 pb-8">
    <header className="space-y-1">
      <div className="flex items-center gap-2">
        <span className="flex h-10 w-10 items-center justify-center rounded-xl bg-indigo-600 text-white"><ScanLine size={20} aria-hidden="true" /></span>
        <h1 className="text-3xl font-bold tracking-tight text-slate-900">{t('compras.title')}</h1>
      </div>
      <p className="text-sm text-slate-500">{t('compras.subtitle')}</p>
    </header>
    <InstallExpenseApp />
    {message && <p role={message === 'error' ? 'alert' : 'status'} className={`flex items-center gap-2 rounded-xl border px-3 py-2 text-sm font-medium ${banner}`}>
      {message === 'saved' ? <CheckCircle2 size={16} aria-hidden="true" /> : message === 'review' ? <Sparkles size={16} aria-hidden="true" /> : <AlertCircle size={16} aria-hidden="true" />}
      {t('compras.' + message)}
    </p>}
    <form onSubmit={save} className="space-y-4 rounded-2xl border border-slate-200 bg-white p-4 shadow-sm">
      <div className="space-y-2">
        <ExpenseReceipt url={receipt} uploading={uploading} choose={uploadReceipt} capture remove={() => { setReceipt(''); setFile(null); }} />
        {file && <button type="button" disabled={inspection || busy} onClick={() => void readInvoice()}
          className="flex w-full items-center justify-center gap-2 rounded-xl bg-gradient-to-r from-indigo-600 to-violet-600 px-4 py-3 text-sm font-bold text-white shadow-sm disabled:opacity-60">
          {inspection ? <Loader2 size={16} className="animate-spin" aria-hidden="true" /> : <Sparkles size={16} aria-hidden="true" />}
          {t('compras.readInvoice')}
        </button>}
      </div>
      {errorCuenta && <p role="alert" className="rounded-xl border border-red-200 bg-red-50 px-3 py-2 text-sm text-red-700">{t('ui.Caja.' + errorCuenta)}</p>}
      <CuentaOperacion caja={caja} fecha={draft.fecha} value={cuenta} onChange={setCuenta} />
      <ExpenseFields maxDate={caja.datos?.caja_desde ? caja.datos.hoy : undefined} value={draft} change={fields => setDraft(current => ({ ...current, ...fields }))} categories={categories} order={orderFields} />
      <button className="flex w-full items-center justify-center gap-2 rounded-xl bg-indigo-600 px-4 py-3 text-sm font-bold text-white shadow-sm hover:bg-indigo-700 disabled:opacity-60"
        type="submit" disabled={busy || uploading || inspection}>
        {busy && <Loader2 size={16} className="animate-spin" aria-hidden="true" />}{t('compras.save')}
      </button>
    </form>
    <h2 className="text-lg font-bold tracking-tight text-slate-900">{t('compras.myExpenses')}</h2>
    {!expenses.length && <p className="rounded-2xl border border-dashed border-slate-200 p-4 text-center text-sm text-slate-500">{t('compras.empty')}</p>}
    <ul className="space-y-2">
      {expenses.map(expense => <li key={expense.id} className="flex items-start justify-between gap-3 rounded-2xl border border-slate-200 bg-white p-3 shadow-sm">
        <div className="min-w-0 space-y-1">
          <p className="truncate text-sm font-semibold text-slate-900">{expense.descripcion}</p>
          <p className="flex flex-wrap items-center gap-2 text-xs text-slate-500">
            {expense.fecha}
            {expense.placa_referencia && <span className="rounded-md border border-slate-300 px-1.5 font-mono font-black uppercase tracking-widest text-slate-700">{expense.placa_referencia}</span>}
          </p>
          {expense.comprobante_url && <a className="inline-flex items-center gap-1 text-xs font-medium text-indigo-600 hover:underline" href={expense.comprobante_url} target="_blank" rel="noreferrer">
            <Receipt size={13} aria-hidden="true" />{t('gastos.ver_archivo')}
          </a>}
        </div>
        <p className="shrink-0 text-sm font-bold text-slate-900">{formatting.money(expense.monto)}</p>
      </li>)}
    </ul>
  </section>;
}
