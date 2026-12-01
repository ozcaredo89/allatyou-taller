import InstallExpenseApp from '../components/InstallExpenseApp';
import { useEffect, useRef, useState } from 'react';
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

  const orderFields = <div className="space-y-2">
    <label className="block text-xs font-bold">{t('compras.plate')}
      <input className="w-full rounded border p-2" value={plate} maxLength={70} onChange={event => {
        setPlate(event.target.value); setOrder(''); setOrders([]); setSearched(false);
      }} />
    </label>
    <button type="button" disabled={!plate.trim()} onClick={() => void findOrders()}>{t('compras.findOrder')}</button>
    {searched && <label className="block text-xs font-bold">{t('compras.order')}
      <select className="w-full rounded border p-2" value={order} onChange={event => setOrder(event.target.value)}>
        <option value="">{t('compras.noOrder')}</option>
        {orders.map(item => <option key={item.id} value={item.id}>{formatting.dateTime(new Date(item.fecha_ingreso))}</option>)}
      </select>
    </label>}
  </div>;

  return <section className="mx-auto max-w-lg space-y-6">
    <h1 className="text-2xl font-bold">{t('compras.title')}</h1>
    <InstallExpenseApp />
    {message && <p role={message === 'error' ? 'alert' : 'status'}>{t('compras.' + message)}</p>}
    <form onSubmit={save} className="space-y-4 rounded-xl border bg-white p-4">
      {errorCuenta && <p role="alert">{t('ui.Caja.' + errorCuenta)}</p>}
      <CuentaOperacion caja={caja} fecha={draft.fecha} value={cuenta} onChange={setCuenta} />
      <ExpenseFields maxDate={caja.datos?.caja_desde ? caja.datos.hoy : undefined} value={draft} change={fields => setDraft(current => ({ ...current, ...fields }))} categories={categories} order={orderFields} />
      <ExpenseReceipt url={receipt} uploading={uploading} choose={uploadReceipt} capture remove={() => { setReceipt(''); setFile(null); }} />
      {file && <button type="button" disabled={inspection || busy} onClick={() => void readInvoice()}>{t('compras.readInvoice')}</button>}
      <button className="w-full rounded-lg bg-indigo-600 p-3 text-white" type="submit" disabled={busy || uploading || inspection}>{t('compras.save')}</button>
    </form>
    <h2 className="text-lg font-semibold">{t('compras.myExpenses')}</h2>
    {!expenses.length && <p>{t('compras.empty')}</p>}
    <ul className="space-y-2">
      {expenses.map(expense => <li key={expense.id} className="rounded border p-3">
        <p>{expense.descripcion} · {formatting.money(expense.monto)}</p>
        <p>{expense.fecha}{expense.placa_referencia && ' · ' + expense.placa_referencia}</p>
        {expense.comprobante_url && <a className="underline" href={expense.comprobante_url} target="_blank" rel="noreferrer">{t('gastos.ver_archivo')}</a>}
      </li>)}
    </ul>
  </section>;
}
