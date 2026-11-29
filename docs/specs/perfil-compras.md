# Spec — Perfil Compras

**Estado:** Vigente · **Fecha:** 2026-11-29 · **Ticket:** `TALLER-COMPRAS`
**Archivos:** `backend/src/middlewares/auth.middleware.ts`, `backend/src/controllers/auth.controller.ts`, `backend/src/controllers/gastos.controller.ts`, `frontend/src/pages/Equipo.tsx`, `frontend/src/pages/Compras.tsx`

## 1. Objetivo y Reglas
* Un usuario Compras inicia sesión con su contraseña, registra comprobantes y consulta sus propios gastos.
* El JWT firma rol e ID de miembro. Compras tiene una lista cerrada de rutas y no recibe el OTP compartido.
* Los gastos filtran `empresa_id` y, para Compras, `registrado_por`.

## 2. Base de Datos
* `backend/migrations/20261129_perfil_compras.sql` agrega rol con default `miembro`, `registrado_por` opcional e `idempotency_key` opcional.
* Índice único por empresa y clave, e índice de lectura de gastos por empresa y comprador.

## 3. Contratos de API
* POST `/api/auth/equipo` acepta opcionalmente rol `compras`. Conserva el flujo de aprobación.
* GET `/api/gastos` lista gastos propios para Compras. POST acepta UUID `idempotency_key` y devuelve 201 al crear o 200 al reintentar con la misma clave.
* GET `/api/gastos/ordenes-compra?placa=` devuelve solo órdenes del taller y placa exacta para vincular.

## 4. Frontend & Criterios
* `/:slug/compras` reutiliza los campos de gasto, admite comprobante y OCR opcional. Admin conserva su vista de Gastos.
* Probar permiso denegado fuera de Compras, aislamiento y dos envíos con la misma clave.
* Caja y saldo quedan pendientes.
