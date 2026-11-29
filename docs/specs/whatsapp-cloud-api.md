# Spec — WhatsApp Cloud API

**Estado:** Propuesto · **Fecha:** 2026-11-29 · **Ticket:** `TALLER-WHATSAPP`
**Código previsto:** `backend/src/routes/whatsapp.routes.ts`, `backend/src/services/whatsapp.service.ts`, `frontend/src/pages/BandejaAsesor.tsx`

## 1. Objetivo y reglas
- Dar de alta por taller una cuenta WABA y asignar cada `phone_number_id` a un solo `empresa_id`. El webhook resuelve el taller por el ID remitido por Meta.
- Guardar el token de acceso cifrado en backend. La clave de cifrado, el App Secret y el token de verificación proceden de variables de entorno.
- Reutilizar la bandeja del asesor y mantener los filtros de taller en lecturas, envíos y estados.

## 2. Base de datos prevista
- `taller_whatsapp_canales` con `empresa_id`, WABA ID, `phone_number_id UNIQUE`, credencial cifrada y activo.
- `taller_whatsapp_eventos` con taller, canal, ID del mensaje de Meta, estado, intentos, último error y fechas. Dedupe por canal, ID y tipo de evento.
- Extender `taller_chat_sesiones` con canal y referencia del contacto. Vincular mensajes a la sesión y guardar identificador de Meta para conciliar entrega.

## 3. Contratos de API previstos
- `GET /api/whatsapp/webhook` valida el token de verificación y devuelve el desafío. `POST` verifica `X-Hub-Signature-256` sobre el cuerpo original antes de procesar.
- `POST` admite texto e imágenes. Confirma recepción tras persistir el evento. Procesa por separado y deduplica reenvíos. Descarga medios autorizados con el token del canal.
- `POST /api/ai/admin/bandeja/:id/responder` conserva JWT y taller. Envía por Cloud API para sesiones de WhatsApp y conserva el identificador de respuesta.
- Permitir texto libre dentro de las 24 horas desde el último mensaje del cliente. Fuera de la ventana exigir plantilla aprobada y registrar categoría.

## 4. Frontend y criterios
- En la bandeja mostrar pendiente, enviado, entregado, leído o fallido. Registrar y mostrar reintentos y consumo por taller, categoría y período.
- Cerrar al recibir texto o imagen del número de prueba, responder desde AllAtYou y observar un estado de entrega informado por Meta.
- Probar firma inválida, reenvío duplicado, asociación a otro taller, plantilla obligatoria y conciliación de estado.
- [Inicio de Cloud API](https://developers.facebook.com/documentation/business-messaging/whatsapp/get-started) · [Tarifas de Meta](https://developers.facebook.com/documentation/business-messaging/whatsapp/pricing)
