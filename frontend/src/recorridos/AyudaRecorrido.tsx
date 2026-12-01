import { useTranslation } from 'react-i18next';

export default function AyudaRecorrido({ abrir, error }: { abrir: () => void; error: boolean }) {
  const { t } = useTranslation();
  return <span className="relative inline-flex print:hidden">
    <button type="button" onClick={abrir} title={t('recorridos.ayuda')} aria-label={t('recorridos.ayuda')}
      className="inline-grid size-10 shrink-0 place-items-center rounded-xl border border-slate-200 bg-white text-lg font-bold text-indigo-700 hover:bg-indigo-50 focus-visible:outline-2 focus-visible:outline-indigo-600">
      ?
    </button>
    {error && <span role="alert" className="absolute right-0 top-full z-40 mt-1 w-52 rounded-lg border border-red-200 bg-white p-2 text-xs text-red-700 shadow">
      {t('recorridos.error')}
    </span>}
  </span>;
}
