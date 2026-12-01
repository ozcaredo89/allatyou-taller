interface Paso {
  objetivo: string;
  alternativa?: string;
  texto: string;
  vista?: boolean;
}

export const recorridos = {
  'configura-tus-cuentas': [
    { objetivo: 'cuentas-nueva', texto: 'configuracion.cuenta' },
    { objetivo: 'cuentas-predeterminada', texto: 'configuracion.predeterminada', vista: true },
    { objetivo: 'cuentas-saldo-inicial', texto: 'configuracion.saldo_inicial', vista: true },
  ],
  'cobra-al-entregar': [
    { objetivo: 'checkout-entregar', alternativa: 'checkout-encabezado', texto: 'checkout.entregar' },
    { objetivo: 'pago-cuenta', texto: 'checkout.cuenta', vista: true },
    { objetivo: 'pago-dividir', texto: 'checkout.dividir', vista: true },
    { objetivo: 'pago-pendiente', texto: 'checkout.pendiente', vista: true },
  ],
  'tu-caja': [
    { objetivo: 'caja-saldos', alternativa: 'caja-encabezado', texto: 'caja.saldos' },
    { objetivo: 'caja-movimientos', texto: 'caja.movimientos' },
    { objetivo: 'caja-transferencia', texto: 'caja.transferencia' },
    { objetivo: 'caja-ajuste', texto: 'caja.ajuste' },
  ],
} satisfies Record<string, Paso[]>;

export type RecorridoId = keyof typeof recorridos;
export function pasosDe(id: RecorridoId): Paso[] {
  return recorridos[id];
}
