# Ficha — Gastos recurrentes

**Leer si:** la tarea toca vencimientos, confirmación de pagos, cobertura o prorrateo · **Actualizada:** 2026-12-01

## Archivos
- Backend — `gastos.controller.ts` → `obtenerPeriodoPago`, `filtroPeriodo`, `createGasto`, `updateGasto`, `deleteGasto`, `updateRecurrente`, `calcularProximaFecha`.
- Fechas — `utils/gastosCalendario.ts` → `vencimiento`, `cobertura`, `coberturaVigente`, `proximoVencimiento`, `coberturasEnRango`.
- Frontend — `pages/Gastos.tsx` → `handleConfirmarRecurrente`, `mensajeCalendario`. `components/CalendarioGasto.tsx` → `useVistaCalendario`.
- Datos — `20261201_calendario_gastos_recurrentes.sql` y `20261201_integridad_calendario_gastos.sql` → `taller_gastos`, `taller_gastos_recurrentes`.

## Contratos
- `POST /api/gastos` — con calendario requiere `vencimiento_programado`. `VENCIMIENTO_REQUERIDO` devuelve períodos anterior y siguiente.
- `POST /api/gastos` — `PERIODO_ANTERIOR_PENDIENTE` permite elegir el anterior, el actual o ambos. Ambos se insertan en una operación.
- `PUT /api/gastos/recurrentes/:id` — `CALENDARIO_CONFIRMACION_REQUERIDA` informa el corte. `confirmar_calendario_hasta` confirma esa fecha. `calendario_pago: null` quita el calendario y vuelve a validar por frecuencia.

## Reglas de negocio
- Cada pago conserva su fecha real, vencimiento y cobertura inclusiva. La detección de duplicados compara rangos solapados por plantilla y taller. Los errores de conflicto incluyen pago, rango y estado del calendario.
- Diario por fecha, semanal por inicio configurado, quincenal por los dos vencimientos, mensual por mes calendario, anual por ciclo de 12 meses.
- Editar un calendario aplica solo hacia adelante. El primer período nuevo comienza al día siguiente de la última cobertura registrada. Los pagos previos conservan su rango.
- `ultimo_vencimiento` y `ultimo_periodo_hasta` reflejan los máximos por plantilla y taller. Cambios de vínculo o vencimiento y borrados recalculan ambos y quedan en NULL si no hay pagos programados. El calendario vigente usa además su propio máximo desde el corte.

## Trampas / no tocar
- Febrero ajusta el vencimiento al último día disponible. La primera provisión tras el corte escala por días reales ÷ días normales del mismo vencimiento. Los pagos reales conservan el monto.
- Pagos viejos sin rango usan su fecha efectiva. la quincena antigua detecta duplicados a menos de diez días.
- No avances `ultimo_vencimiento` con la fecha real de pago. Conserva el corte del calendario aunque después se borre un pago.
