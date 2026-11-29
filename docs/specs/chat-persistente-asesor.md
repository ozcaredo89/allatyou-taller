# Spec — Chat persistente y asesor web

**Estado:** Vigente · **Fecha:** 2026-11-29 · **Ticket:** `TALLER-CHAT-ASESOR`
**Archivos:** `backend/src/routes/ai.routes.ts`, `backend/src/controllers/ai.controller.ts`, `frontend/src/components/PublicAIChatbot.tsx`, `frontend/src/App.tsx`

## 1. Objetivo y Reglas
* Persistir la conversación web y permitir que un asesor responda desde el panel.
* Cada lectura y escritura valida el taller. El panel requiere JWT y las rutas de IA conservan sus cuatro guardas.
* El token público tiene 32 bytes aleatorios, expira y solo se guarda su hash. La API pública no expone datos del propietario.

## 2. Base de Datos
* `backend/migrations/20261129_chat_persistente_asesor.sql` crea `taller_chat_sesiones` y `taller_chat_mensajes`.
* Sesión con empresa, hash único, vencimiento, estado, resumen, marcas de escalamiento y primera respuesta, contacto y vehículo confirmados y vínculos opcionales.
* Mensaje con sesión, empresa, autor, contenido y fecha. FK compuesta por sesión y empresa. Índices para bandeja y polling.

## 3. Contratos de API
* POST `/api/ai/public/chat` mantiene el contrato del widget y agrega token y estado. Devuelve 202 al registrar un mensaje con el bot pausado.
* GET `/api/ai/public/sesion/:token/mensajes?empresa_slug=&desde=` devuelve estado y mensajes públicos con 404 uniforme. Aplica límite propio y omite presupuesto de IA.
* POST /api/ai/public/sesion/:token/escalar y /mensajes reciben empresa_slug y contenido cuando corresponda. Conservan Turnstile y evitan el LLM.
* Panel JWT usa GET /api/ai/admin/bandeja, /:id y /coincidencias, POST /:id/responder y /cerrar, y PUT /:id/vinculo.

## 4. Frontend & Criterios
* La página pública `GET /chat/:slug` recupera el hilo tras recargar y consulta cada 5 s durante la atención humana. Textos y aviso legal dependen del taller.
* `/:slug/bandeja` muestra casos y tiempo de primera respuesta. Dos respuestas concurrentes fijan esa marca una sola vez.
* Probar token vencido, aislamiento, pausa del bot, polling sin LLM y primera respuesta registrada una sola vez.
