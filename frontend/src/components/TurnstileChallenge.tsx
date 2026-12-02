import { useEffect, useImperativeHandle, useRef } from 'react';
import type { ChatbotChallengeProps } from './PublicAIChatbot';

interface TurnstileApi {
  render(element: HTMLElement, options: {
    sitekey: string;
    theme: 'light';
    callback: (token: string) => void;
    'error-callback': () => void;
    'expired-callback': () => void;
  }): string;
  reset(id: string): void;
  remove(id: string): void;
}

const browser = window as Window & { turnstile?: TurnstileApi };
const scriptUrl = 'https://challenges.cloudflare.com/turnstile/v0/api.js';
let loading: Promise<TurnstileApi> | undefined;

function loadTurnstile(): Promise<TurnstileApi> {
  if (loading) return loading;
  loading = new Promise((resolve, reject) => {
    function scriptLoaded() {
      const api = browser.turnstile;
      if (typeof api?.render === 'function') resolve(api);
      else reject(new Error('Turnstile did not initialize.'));
    }
    if (typeof browser.turnstile?.render === 'function') {
      scriptLoaded();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src^="${scriptUrl}"]`);
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', scriptLoaded, { once: true });
    script.addEventListener('error', () => reject(new Error('Turnstile could not load.')), { once: true });
    if (!existing) {
      script.src = `${scriptUrl}?render=explicit`;
      script.async = true;
      document.head.append(script);
    }
  });
  return loading;
}

/**
 * Turnstile en modo administrado, fuera de pantalla.
 * Cloudflare no ejecuta el reto dentro de un contenedor con display:none ni dentro de
 * un Shadow DOM, así que el contenedor vive en el documento principal, visible para el
 * navegador pero desplazado fuera del viewport (mismo enfoque del chatbot anterior).
 */
export function TurnstileChallenge({ siteKey, onToken, ref }: ChatbotChallengeProps) {
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  useImperativeHandle(ref, () => ({
    reset() {
      const current = widget.current;
      if (current) current.api.reset(current.id);
    },
  }), []);

  useEffect(() => {
    const element = document.createElement('div');
    element.setAttribute('aria-hidden', 'true');
    Object.assign(element.style, {
      position: 'fixed', left: '-9999px', top: '0', opacity: '0', pointerEvents: 'none',
    });
    document.body.append(element);
    let active = true;
    void loadTurnstile().then(api => {
      if (!active) return;
      const id = api.render(element, {
        sitekey: siteKey,
        theme: 'light',
        callback: token => onToken(token),
        'expired-callback': () => onToken(null),
        'error-callback': () => onToken(null),
      });
      widget.current = { api, id };
    }).catch(() => { if (active) onToken(null); });

    return () => {
      active = false;
      const current = widget.current;
      if (current) current.api.remove(current.id);
      widget.current = null;
      element.remove();
    };
  }, [siteKey, onToken]);

  return null;
}
