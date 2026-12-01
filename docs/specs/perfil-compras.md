# Spec — Perfiles y registro de gastos

**Estado:** Vigente · **Fecha:** 2026-12-01 · **Ticket:** `TALLER-PERFILES`
**Archivos:** `backend/src/middlewares/auth.middleware.ts`, `backend/src/controllers/auth.controller.ts`, `backend/src/controllers/gastos.controller.ts`, `frontend/src/pages/{Equipo,Compras,Login}.tsx`

## 1. Permisos
- Admin administra equipo, roles y configuración. Las acciones administrativas verifican membresía vigente y taller.
- Técnico conserva las funciones operativas. Gastos, liquidaciones, leads, informes financieros y de rentabilidad y asistente gerencial requieren admin. TODO: definir permisos operativos finales.
- Compras conserva la lista blanca de `backend/src/utils/comprasPermisos.ts` y la vista exclusiva.
- Tokens legacy equivalen a admin durante su vigencia. Las acciones administrativas igual exigen el perfil vigente en la base.

## 2. Base de datos
- `backend/migrations/20261201_perfiles_usuario.sql` migra miembro a admin, define admin como default y separa el OTP de login del de recuperación.
- `backend/migrations/20261201_proteger_ultimo_admin.sql` serializa retiros de admins verificados por taller y devuelve 409 al intentar retirar al último.
- `registrado_por` e índice único por empresa y clave preservan gastos históricos.

## 3. Contratos de API
- POST `/api/auth/equipo` y PATCH `/api/auth/equipo/:id/rol` aceptan admin, tecnico o compras. Crear, aprobar y cambiar rol requieren admin.
- POST `/api/auth/request-otp` y `/verify-otp` reciben empresa y correo. El código individual vence y se consume una vez. Compras usa contraseña.
- GET `/api/gastos?mios=true` filtra por empresa y usuario. POST usa UUID y responde 200 en reintentos del mismo autor.

## 4. Frontend
- Admin y Compras abren `/:slug/compras`. El formulario reutiliza campos y siempre envía UUID. Equipo copia el enlace de login de Compras.
- `/registrar-gasto` usa rol y último taller. Manifest y service worker sin caché de API. Login solo envía OTP desde su botón.
- Caja y saldo quedan pendientes.
