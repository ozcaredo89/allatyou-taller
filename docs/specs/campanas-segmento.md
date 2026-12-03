# Ficha — Campañas CRM por segmento

- Backend: `campanas.controller.ts`, `campanasSegmento.ts`, `crm.routes.ts`. UI: `CRM.tsx` → `CampanasSegmento.tsx`.
- Migración `20261203_campanas_segmento.sql`: `taller_campanas` y `taller_campanas_destinatarios` son privadas, aisladas por taller.
- `/api/crm/campanas/*` requiere sesión y rol admin; la aprobación registra el ID del miembro autenticado.
- `POST /segmento/vista-previa`: filtros de vehículo, visita, servicio y reactivación. Fechas inclusivas en zona del taller. Deduplica por cliente y excluye bajas y teléfonos vacíos.
- `GET /sugerencias`: tres marcas con más clientes elegibles atendidos en los últimos 30 días, con servicio predominante.
- `POST /borrador`: reserva un intento por UUID de campaña; límite por taller y presupuesto compartido fail-closed. Si no hay IA, devuelve plantilla editable.
- Gemini recibe nombre, locale y moneda del taller, objetivo y agregados acotados; nunca filas, teléfonos, nombres ni placas de clientes.
- `POST /` guarda texto editado (400 caracteres) y copy opcional (300). `POST /:id/aprobar` recalcula e inserta todos los destinatarios en una transacción idempotente.
- `GET /` devuelve el historial. `GET /:id` recupera el borrador o la lista congelada. Baja o cambio de teléfono invalida la apertura.
- `POST /:id/destinatarios/:clienteId/enviado` registra una apertura de WhatsApp por persona. La entrega se hace desde WhatsApp.
- TODO WhatsApp Cloud API: «Enviar a todos» reutilizará el segmento aprobado y una plantilla aprobada por Meta.
