h2. Metadatos — TALLER-CAJA

* *Tipo:* Story
* *Módulos:* Backend, Frontend y Database
* *Archivos:* `backend/migrations/20261201_tesoreria_*.sql`, `backend/src/controllers/cuentas.controller.ts`, `frontend/src/pages/Caja.tsx`

h2. Objetivo

Registrar entradas y salidas por cuenta desde un corte configurable, con saldos, cobros y gastos ajustados al rol de cada usuario.

h2. Cambios

* Caja con saldos, transferencias, cuadre, CSV y órdenes por cobrar.
* Cobro al entregar, abonos y cuentas de origen en gastos, compras e inventario.
* Recorridos en español e inglés guardados por taller y usuario.

h2. Verificación

* Suites `test:caja`, `test:inventario` y `test:e2e`.
