import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';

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

  if (prompt) return <button type="button" className="underline" onClick={async () => {
    try { await prompt.prompt(); } finally { promptEvent = undefined; setPrompt(undefined); }
  }}>{t('perfiles.install')}</button>;

  const ios = /iPad|iPhone|iPod/.test(navigator.userAgent) ||
    (navigator.platform === 'MacIntel' && navigator.maxTouchPoints > 1);
  const standalone = matchMedia('(display-mode: standalone)').matches ||
    (navigator as Navigator & { standalone?: boolean }).standalone;
  return ios && !standalone ? <p className="text-sm text-slate-600">{t('perfiles.ios')}</p> : null;
}
