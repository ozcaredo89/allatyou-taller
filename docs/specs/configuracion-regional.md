# Spec — Configuración regional por taller

**Estado:** Vigente · **Fecha:** 2026-11-29 · **Ticket:** `TALLER-REGIONAL`
**Archivos:** `backend/src/routes/auth.routes.ts`, `backend/src/utils/dateUtils.ts`, `backend/src/controllers/ingresos.controller.ts`, `backend/src/controllers/gastos.controller.ts`

## 1. Objetivo y Reglas
* Configurar zona horaria, idioma y moneda del taller. Mantener el presupuesto de IA en Bogotá.
* Consultas de negocio aisladas por `empresa_id`. Configuración autenticada por ID de taller en sesión.

## 2. Base de Datos · backend/migrations/20261129_configuracion_regional.sql
```sql
ALTER TABLE taller_empresas
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Bogota' CHECK (timezone IN ('America/Bogota', 'Asia/Dubai')),
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es-CO' CHECK (locale IN ('es-CO', 'en-AE')),
  ADD COLUMN IF NOT EXISTS moneda text NOT NULL DEFAULT 'COP' CHECK (moneda IN ('COP', 'AED'));
```

## 3. Contratos de API
* GET /api/auth/regional y GET /api/auth/regional/public/:slug devuelven `{ timezone, locale, moneda }`. PUT /api/auth/regional de administrador acepta esos campos.
* PUT devuelve 400 para valores inválidos y 409 si cambia la moneda con registros monetarios.
* Gastos conservan la fecha calendario del taller y ambos reportes financieros aplican su zona horaria. Activos calcula minutos transcurridos.

## 4. Frontend & Criterios
* `frontend/src/pages/Configuracion.tsx`, `Checkout.tsx`, `Dashboard.tsx`, `Reportes.tsx`, `Gastos.tsx` y landing pública.
* Dubái usa inglés y AED. Los valores por defecto de Colombia se conservan. Verificar medianoche local y rechazo de cambio de moneda.
