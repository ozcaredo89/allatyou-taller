# Ficha — Campañas CRM por segmento

- Backend: `campanas.controller.ts`, `campanasSegmento.ts`, `crm.routes.ts`. UI: `CRM.tsx` → `CampanasSegmento.tsx`.
- Migración `20261203_campanas_segmento.sql`: `taller_campanas` y `taller_campanas_destinatarios` son privadas, aisladas por taller.
- `/api/crm/campanas/*` requiere sesión y rol admin; la aprobación registra el ID del miembro autenticado.
- `POST /segmento/vista-previa`: filtros de vehículo, visita, servicio y reactivación. Fechas inclusivas en zona del taller. Deduplica por cliente y excluye bajas y teléfonos vacíos.
- `GET /sugerencias`: tres marcas con más clientes elegibles atendidos en los últimos 30 días, con servicio predominante.
- `POST /borrador`: una llamada redacta `mensaje` (WhatsApp) y `copy_redes` (post público). Hasta 3 redacciones por campaña (`redaccion_intentos`, migración `20261203_campanas_segmento_regenerar.sql`) y 10 por taller cada 10 min; presupuesto compartido fail-closed. Sin IA devuelve plantillas editables de ambos. Responde `restantes`.
- Validación de la IA: números sí; moneda, códigos de moneda y porcentajes no (los descuentos van en `{oferta}`). `copy_redes` solo admite `{taller}` y `{oferta}`.
- Variables canónicas `{nombre} {vehiculo} {taller} {oferta}`; la UI las muestra traducidas (`campanas.tokens`, p. ej. `{name}` en inglés).
- Gemini recibe nombre, locale y moneda del taller, objetivo y agregados acotados; nunca filas, teléfonos, nombres ni placas de clientes.
- `POST /` guarda texto editado (400 caracteres) y copy opcional (300) ya sin `{oferta}`. `POST /:id/aprobar` recalcula e inserta todos los destinatarios en una transacción idempotente.
- `GET /` devuelve el historial. `GET /:id` recupera el borrador o la lista congelada. Baja o cambio de teléfono invalida la apertura.
- `POST /:id/destinatarios/:clienteId/enviado` registra una apertura de WhatsApp por persona. La entrega se hace desde WhatsApp.
- TODO WhatsApp Cloud API: «Enviar a todos» reutilizará el segmento aprobado y una plantilla aprobada por Meta.
