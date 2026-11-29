# Spec — OCR de documentos

**Estado:** Vigente · **Fecha:** 2026-11-29 · **Ticket:** `TALLER-OCR`
**Archivos:** `backend/src/services/ocr.adapter.ts`, `backend/src/controllers/ocr.controller.ts`, `backend/src/routes/ai.routes.ts`, `frontend/src/components/PublicAIChatbot.tsx`

## 1. Objetivo y Reglas
* Extraer datos de Mulkiya y factura con Gemini y pedir confirmación. Separar lectura, enriquecimiento y escritura.
* Validar MIME, firma y tamaño. Las imágenes de OCR no se persisten. Cobro y corte en Bogotá mediante el flujo existente.
* Confirmar solo en la sesión del mismo taller. Comparar VIN con inventario de vehículos del taller antes de consultar vPIC.

## 2. Base de Datos
* `backend/migrations/20261129_ocr_documentos.sql` agrega `vin`, `placa_emirato`, `placa_codigo` y `placa_numero` opcionales a `taller_vehiculos`.
* Placa normalizada sigue en `placa`. La sesión guarda campos confirmados, sin imagen.

## 3. Contratos de API
* POST `/api/ai/public/ocr/mulkiya` recibe imagen multipart, slug, token y versión de aviso. Turnstile, límite, taller y presupuesto.
* POST `/api/ai/ocr/factura` recibe imagen multipart bajo JWT y presupuesto. Devuelve campos, confianza y texto.
* POST `/api/ai/public/ocr/confirmar` recibe el token, vehículo corregido y versión. Responde con campos faltantes.

## 4. Frontend & Criterios
* La landing acepta archivo o cámara y permite corregir antes de confirmar.
* Una caída de vPIC conserva la captura manual. Cualquier precio automático sale del catálogo estructurado del taller.
* Probar formato, corrección, vPIC caído y aislamiento con proveedor simulado.
