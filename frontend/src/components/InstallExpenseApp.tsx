import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import { Download } from 'lucide-react';

interface InstallPrompt extends Event {
  prompt: () => Promise<unknown>;
}

let promptEvent: InstallPrompt | undefined;

window.addEventListener('beforeinstallprompt', event => {
  event.preventDefault();
  promptEvent = event as InstallPrompt;
});

export default function InstallExpenseApp() {
  const { t } = useTranslation();
  const [prompt, setPrompt] = useState(promptEvent);
  useEffect(() => {
    const available = () => setPrompt(promptEvent);
    const installed = () => { promptEvent = undefined; setPrompt(undefined); };
    window.addEventListener('beforeinstallprompt', available);
    window.addEventListener('appinstalled', installed);
    return () => {
      window.removeEventListener('beforeinstallprompt', available);
      window.removeEventListener('appinstalled', installed);
    };
  }, []);

  if (prompt) return <button type="button" onClick={async () => {
    try { await prompt.prompt(); } finally { promptEvent = undefined; setPrompt(undefined); }
  }} className="flex w-full items-center justify-center gap-2 rounded-xl border border-indigo-200 bg-indigo-50 px-4 py-2.5 text-sm font-bold text-indigo-700 hover:bg-indigo-100">
    <Download size={16} aria-hidden="true" />{t('perfiles.install')}
  </button>;

  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  return ios && !standalone ? <p className="rounded-xl border border-indigo-100 bg-indigo-50 px-3 py-2 text-sm text-indigo-700">{t('perfiles.ios')}</p> : null;
}
