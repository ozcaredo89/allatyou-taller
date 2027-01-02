# Ficha — Caja y Cuentas

**Leer si:** cambian los saldos, cobros, gastos o recorridos · **Actualizada:** 2027-01-02 · **Ticket:** TALLER-CAJA

## Archivos

- Backend — `cuentas.controller.ts`, `cuentas.routes.ts`, `recorridos.routes.ts`, `ingresos.updateIngreso`.
- SQL — `caja_guardar_cuenta`, `caja_fijar_inicio`, `caja_cambiar_orden`, `caja_abonar`, `caja_preparar_gasto`, `caja_gasto`.
- Más SQL — `caja_movimiento_inventario`, `caja_liquidar_comisiones`, `caja_registrar_movimiento`, `caja_anular`.
- Frontend — `pages/Caja`, `components/{ConfigurarCuentas,RegistrarPago,CajaComun}`, `recorridos/recorridos.ts`.

## Contratos

- Admin gestiona cuentas, movimientos, saldo, por cobrar, detalle de pagos, abonos, reapertura con pagos y anulación de ventas.
- Técnico puede cobrar al entregar y registrar movimientos de inventario con una cuenta. Compras puede elegir cuenta de origen.
- `GET /api/cuentas/opciones` expone cuentas activas y el corte a los perfiles operativos, sin saldos.
- `GET/PUT /api/recorridos/:recorrido` guarda qué guía vio cada usuario por taller.

## Reglas

- La primera cuenta activa `caja_desde` en fecha del taller. Se edita hasta el primer movimiento de Caja.
- Orden entregada antes del corte conserva `estado_pago=NULL`. Un recurrente genera salida cuando se registra el pago real.
- El libro conserva cada movimiento. Anular un gasto, pago o venta repone el saldo mediante anulación del movimiento.
- Transferencias enlazan dos movimientos y quedan fuera de Entró/Salió. Fecha y moneda siguen la configuración regional.
- Tipos de cuenta: efectivo, banco, billetera, datáfono u otra. `detalle` guarda llave, celular o datáfono (máx. 120). "Agregar rápido" crea Nequi, Daviplata, Davivienda o Bold y reactiva la cuenta si está archivada.
