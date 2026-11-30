import { useState } from 'react';
import { useTranslation } from 'react-i18next';

const avisoVersion = '2026-11-29';
const fields = ['vin', 'marca', 'linea', 'modelo', 'motor', 'placa_emirato', 'placa_codigo', 'placa_numero'] as const;
type Fields = Partial<Record<typeof fields[number], string>>;

interface Props {
  apiUrl: string;
  slug: string;
  session: string;
  language: 'es' | 'en';
  turnstileToken: string | null;
  resetTurnstile: () => void;
}

export default function MulkiyaScan({ apiUrl, slug, session, language, turnstileToken, resetTurnstile }: Props) {
  const { t } = useTranslation(undefined, { lng: language });
  const [accepted, setAccepted] = useState(false);
  const [file, setFile] = useState<File | null>(null);
  const [data, setData] = useState<Fields | null>(null);
  const [missing, setMissing] = useState<string[]>([]);
  const [status, setStatus] = useState<'saved' | 'error' | null>(null);
  const [busy, setBusy] = useState(false);

  async function submit(confirm: boolean) {
    if (!accepted || busy || (confirm ? !data : !file)) return;
    setBusy(true);
    setStatus(null);
    setMissing([]);
    const headers: Record<string, string> = {};
    if (turnstileToken) headers['cf-turnstile-token'] = turnstileToken;
    try {
      const common = { empresa_slug: slug, sesion_token: session, aviso_version: avisoVersion };
      let body: FormData | string;
      if (confirm) {
        headers['Content-Type'] = 'application/json';
        body = JSON.stringify({ ...common, campos: data });
      } else {
        body = new FormData();
        for (const [key, value] of Object.entries(common)) body.set(key, value);
        body.set('imagen', file!);
      }
      const path = confirm ? 'confirmar' : 'mulkiya';
      const response = await fetch(`${apiUrl}/ai/public/ocr/${path}?empresa_slug=${encodeURIComponent(slug)}`, { method: 'POST', headers, body });
      if (!response.ok) throw new Error();
      const result = await response.json();
      const normalized = Object.fromEntries(fields.map(field => [field, String(result.campos?.[field] ?? '')]));
      setData(normalized);
      if (!confirm) setFile(null);
      if (confirm) {
        const pending = Array.isArray(result.faltantes) ? result.faltantes : [];
        setMissing(pending);
        if (!pending.length) setStatus('saved');
      }
    } catch {
      setStatus('error');
      if (!confirm) setData(current => current ?? {});
    } finally {
      setBusy(false);
      resetTurnstile();
    }
  }

  return <details className="ocr-scan">
    <summary>{t('ocr.title')}</summary>
    <label><input type="checkbox" checked={accepted} onChange={event => setAccepted(event.target.checked)} /> {t('ocr.notice')}</label>
    {accepted && <>
      <label>{t('ocr.photo')} <input type="file" accept="image/jpeg,image/png,image/webp" capture="environment" onChange={event => setFile(event.target.files?.[0] ?? null)} /></label>
      <button type="button" disabled={busy || !file} onClick={() => void submit(false)}>{t('ocr.scan')}</button>
      {!data && <button type="button" disabled={busy} onClick={() => setData({})}>{t('ocr.manual')}</button>}
    </>}
    {accepted && data && <>
      <div className="ocr-fields">
        {fields.map(field => <label key={field}>{t('ocr.fields.' + field)}
          <input value={data[field] ?? ''} maxLength={field === 'vin' ? 17 : 160} onChange={event => setData({ ...data, [field]: event.target.value })} />
        </label>)}
      </div>
      <button type="button" disabled={busy} onClick={() => void submit(true)}>{t('ocr.confirm')}</button>
    </>}
    {busy && <p role="status">{t('ocr.loading')}</p>}
    {missing.length > 0 && <p role="status">{t('ocr.missing', { fields: missing.map(field => t('ocr.fields.' + field)).join(', ') })}</p>}
    {status === 'saved' && <p role="status">{t('ocr.saved')}</p>}
    {status === 'error' && <p role="alert">{t('ocr.error')}</p>}
  </details>;
}
