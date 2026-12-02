import { useEffect, useImperativeHandle, useRef } from 'react';
import type { ChatbotChallengeProps } from '../components/PublicAIChatbot';

interface TurnstileApi {
  ready(callback: () => void): void;
  render(element: HTMLElement, options: {
    sitekey: string;
    theme: 'light';
    size: 'invisible';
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
    function ready() {
      const api = browser.turnstile;
      if (api) api.ready(() => resolve(api));
      else reject(new Error('Turnstile did not initialize.'));
    }
    if (browser.turnstile) {
      ready();
      return;
    }
    const existing = document.querySelector<HTMLScriptElement>(`script[src^="${scriptUrl}"]`);
    const script = existing ?? document.createElement('script');
    script.addEventListener('load', ready, { once: true });
    script.addEventListener('error', () => reject(new Error('Turnstile could not load.')), { once: true });
    if (!existing) {
      script.src = `${scriptUrl}?render=explicit`;
      script.async = true;
      document.head.append(script);
    }
  });
  return loading;
}

export function EmbedTurnstile({ siteKey, onToken, ref }: ChatbotChallengeProps) {
  const widget = useRef<{ api: TurnstileApi; id: string } | null>(null);
  useImperativeHandle(ref, () => ({
    reset() {
      const current = widget.current;
      if (current) current.api.reset(current.id);
    },
  }), []);

  useEffect(() => {
    // Cloudflare puede buscar el iframe en el documento principal al renovar el token.
    const element = document.createElement('div');
    element.hidden = true;
    document.body.append(element);
    let active = true;
    void loadTurnstile().then(api => {
      if (!active) return;
      const id = api.render(element, {
        sitekey: siteKey,
        theme: 'light',
        size: 'invisible',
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
