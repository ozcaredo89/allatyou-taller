# Widget embebible

**Ticket** `TALLER-WIDGET-EMBED`

Incluye un `<script defer src="https://taller.allatyou.com/embed/chatbot.js">` por página. Usa la URL absoluta también en Eurofrenos, cuyo middleware reescribe rutas propias.

| Atributo | Contrato |
|---|---|
| `data-empresa-slug` | Obligatorio. Slug del taller y ámbito de sesión. |
| `data-workshop-name` | Nombre visible del taller. |
| `data-phone` | Número de WhatsApp con prefijo internacional. |
| `data-primary-color` | Color principal en hexadecimal. |
| `data-turnstile-sitekey` | Clave pública de Turnstile habilitada para el dominio anfitrión. |
| `data-api-url` | URL absoluta de la API, incluido `/api`. |

- API global `window.AllAtYouChat.open()` y `window.AllAtYouChat.close()`. `window.abrirChatbotIA()` abre el mismo widget.
- `src/embed/chatbot.tsx` monta `PublicAIChatbot` en Shadow DOM. El i18n local usa los catálogos ES y EN sin modificar el idioma del documento.
- Turnstile reutiliza el API o el script existente y monta el desafío invisible en el documento anfitrión.
- La sesión se guarda en `localStorage` del dominio anfitrión como `taller_chat:<slug>`. Cotización, escalamiento y polling comparten los endpoints públicos existentes.
- `npm run build:embed` genera `dist/embed/chatbot.js` como IIFE único con estilos y traducciones del chat. `npm run build` lo ejecuta después del build de la SPA.
