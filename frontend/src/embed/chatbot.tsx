import { createRef } from 'react';
import { createRoot } from 'react-dom/client';
import { createInstance } from 'i18next';
import { I18nextProvider } from 'react-i18next';
import { PublicAIChatbot, type ChatbotControls } from '../components/PublicAIChatbot';
import es from '../locales/es/translation.json';
import en from '../locales/en/translation.json';
import { EmbedTurnstile } from './turnstile';

const browser = window as Window & {
  abrirChatbotIA?: () => void;
  AllAtYouChat?: ChatbotControls;
};
const script = document.currentScript instanceof HTMLScriptElement
  ? document.currentScript
  : document.querySelector<HTMLScriptElement>('script[data-empresa-slug][src*="/embed/chatbot.js"]');

function translations(locale: typeof es | typeof en) {
  return { translation: { ui: { PublicAIChatbot: locale.ui.PublicAIChatbot }, asesor: locale.asesor, ocr: locale.ocr } };
}

if (script?.dataset.empresaSlug && !document.querySelector('allatyou-chat')) {
  const i18n = createInstance();
  const controls = createRef<ChatbotControls>();
  let openOnMount = false;
  const actions = {
    open() { openOnMount = true; controls.current?.open(); },
    close() { openOnMount = false; controls.current?.close(); },
  };
  browser.AllAtYouChat = actions;
  browser.abrirChatbotIA = actions.open;
  const { empresaSlug, workshopName, phone, primaryColor, turnstileSitekey, apiUrl } = script.dataset;

  function mount() {
    const host = document.createElement('allatyou-chat');
    host.style.setProperty('all', 'initial', 'important');
    const shadow = host.attachShadow({ mode: 'open' });
    const style = document.createElement('style');
    style.textContent = `
      #widget { font: 16px/1.5 system-ui, sans-serif; color: #1e293b; direction: ltr; }
      *, *::before, *::after { box-sizing: border-box; }
      button, input, select, textarea { font: inherit; }
    `;
    const container = document.createElement('div');
    container.id = 'widget';
    shadow.append(style, container);
    document.body.append(host);

    void i18n.init({
      resources: { es: translations(es), en: translations(en) },
      lng: 'es',
      fallbackLng: 'es',
      interpolation: { escapeValue: false },
    }).then(() => createRoot(container).render(
      <I18nextProvider i18n={i18n}>
        <PublicAIChatbot ref={value => {
          controls.current = value;
          if (value && openOnMount) value.open();
        }} empresaSlug={empresaSlug!} workshopName={workshopName} phoneNumber={phone}
          primaryColor={primaryColor} turnstileSiteKey={turnstileSitekey}
          apiUrl={apiUrl?.replace(/\/+$/, '')} Challenge={EmbedTurnstile} />
      </I18nextProvider>
    ));
  }

  if (document.body) mount();
  else document.addEventListener('DOMContentLoaded', mount, { once: true });
}
