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

## 3. Contratos de API
* POST `/api/ai/public/chat` mantiene el contrato del widget y agrega token y estado. Devuelve 202 al registrar un mensaje con el bot pausado.
* GET `/api/ai/public/sesion/:token/mensajes?empresa_slug=&desde=` devuelve estado y mensajes públicos con 404 uniforme. Aplica límite propio y omite presupuesto de IA.
* POST /api/ai/public/sesion/:token/escalar y /mensajes reciben empresa_slug y contenido cuando corresponda. Conservan Turnstile y evitan el LLM.
* GET /api/ai/admin/bandeja lista hasta 100 sesiones abiertas con mensajes del cliente, incluyendo `bot`. Devuelve primer contacto como resumen de respaldo, último mensaje de hasta 120 caracteres, fechas y vínculos. Pendientes primero por escalamiento ascendente.
* GET /api/ai/admin/bandeja/resumen devuelve `pendientes`, `sin_escalar_hoy`, `tiempo_promedio_respuesta_seg`, `peor_tiempo_respuesta_seg` y `respondidas_hoy`. Los tiempos usan la fecha de primera respuesta en la zona del taller y son nulos sin muestras.
* Panel JWT usa GET /:id y /coincidencias, POST /:id/responder y /cerrar, y PUT /:id/vinculo bajo /api/ai/admin/bandeja. Responder sigue disponible tras escalar. Cerrar admite cualquier sesión abierta.
* GET /api/ai/admin/bandeja/:id incluye `ingreso_id` y `placa_vinculada`.
* POST /api/ai/admin/bandeja/:id/ingreso admite admin y técnico. Recibe `motivo_visita`, `idempotency_key` UUID y opcionalmente `kilometraje` y `nivel_gasolina`.
* Responde 201 con `{ ingreso_id, estado: 'recepcion' }`, 200 con la orden si ya estaba vinculada, 409 `vinculo_requerido` o 409 `ingreso_activo` con su ID.
* `20261201_chat_ingreso.sql` agrega la FK con `ON DELETE SET NULL` y admite kilometraje desconocido. Una transacción bloquea sesión y vehículo y registra orden, bitácora y mensaje localizado. Nuevo Ingreso comparte el bloqueo del vehículo.

## 4. Frontend & Criterios
* La página pública `GET /chat/:slug` recupera el hilo tras recargar y consulta cada 5 s durante la atención humana. Textos y aviso legal dependen del taller.
* `/:slug/bandeja` muestra casos y tiempo de primera respuesta. Dos respuestas concurrentes fijan esa marca una sola vez.
* Solo el asesor inicia el ingreso desde el modal con el resumen editable. Los reintentos sobre la sesión devuelven la misma orden. El cliente recupera la confirmación desde el chat.
