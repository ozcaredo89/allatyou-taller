import { useRef, type ReactNode, type Ref } from 'react';
import { useTranslation } from 'react-i18next';
import { Loader2, Upload, X } from 'lucide-react';

export interface ExpenseDraft {
  fecha: string;
  categoria_id: string;
  descripcion: string;
  monto: string;
  proveedor: string;
  notas: string;
}

interface Props {
  value: ExpenseDraft;
  change: (fields: Partial<ExpenseDraft>) => void;
  categories: { id: string; nombre: string }[];
  descriptionRef?: Ref<HTMLInputElement>;
  amountText?: (value: string) => string;
  order?: ReactNode;
  maxDate?: string;
}

const input = 'w-full border border-slate-200 rounded-lg px-3 py-2 text-sm';
const label = 'block text-xs font-bold text-slate-500 mb-1';

export function ExpenseFields({ value, change, categories, descriptionRef, amountText, order, maxDate }: Props) {
  const { t } = useTranslation();
  return <>
    <div className="grid grid-cols-2 gap-3">
      <label className={label}>{t('gastos.label_fecha')} *
        <input type="date" max={maxDate} required value={value.fecha} onChange={e => change({ fecha: e.target.value })} className={input} />
      </label>
      <label className={label}>{t('gastos.label_categoria')}
        <select value={value.categoria_id} onChange={e => change({ categoria_id: e.target.value })} className={input}>
          <option value="">{t('gastos.sin_categoria')}</option>
          {categories.map(category => <option key={category.id} value={category.id}>{category.nombre}</option>)}
        </select>
      </label>
    </div>
    {order}
    <label className={label}>{t('gastos.label_descripcion')} *
      <input ref={descriptionRef} required value={value.descripcion} onChange={e => change({ descripcion: e.target.value })} placeholder={t('gastos.placeholder_descripcion')} className={input} />
    </label>
    <div className="grid grid-cols-2 gap-3">
      <label className={label}>{t('gastos.label_monto')} *
        <input required inputMode="decimal" value={value.monto} onChange={e => change({ monto: amountText ? amountText(e.target.value) : e.target.value })} placeholder="0" className={input} />
      </label>
      <label className={label}>{t('gastos.label_proveedor')}
        <input value={value.proveedor} onChange={e => change({ proveedor: e.target.value })} placeholder={t('gastos.placeholder_proveedor')} className={input} />
      </label>
    </div>
    <label className={label}>{t('gastos.label_notas')}
      <textarea value={value.notas} onChange={e => change({ notas: e.target.value })} rows={2} placeholder={t('gastos.placeholder_notas')} className={input} />
    </label>
  </>;
}

export function ExpenseReceipt({ url, uploading, choose, remove, capture = false }: {
  url: string;
  uploading: boolean;
  choose: (file: File) => void;
  remove: () => void;
  capture?: boolean;
}) {
  const { t } = useTranslation();
  const inputRef = useRef<HTMLInputElement>(null);
  return <div>
    <span className={label}>{t('gastos.label_comprobante')}</span>
    {url ? <div className="flex items-center gap-2 text-sm">
      <a href={url} target="_blank" rel="noreferrer" className="text-indigo-600 underline truncate">{t('gastos.ver_archivo')}</a>
      <button type="button" onClick={remove} className="text-red-500" aria-label={t('compras.removeReceipt')}><X size={14} /></button>
    </div> : <button type="button" onClick={() => inputRef.current?.click()} disabled={uploading}
      className="flex w-full items-center justify-center gap-2 rounded-xl border-2 border-dashed border-slate-200 px-4 py-3 text-sm">
      {uploading ? <Loader2 size={16} className="animate-spin" /> : <Upload size={16} />}
      {uploading ? t('gastos.subiendo') : t('gastos.btn_adjuntar')}
    </button>}
    <input ref={inputRef} type="file" accept={capture ? 'image/*' : 'image/*,application/pdf'} capture={capture ? 'environment' : undefined}
      className="hidden" onChange={e => {
        const file = e.currentTarget.files?.[0];
        if (file) choose(file);
        e.currentTarget.value = '';
      }} />
  </div>;
}
