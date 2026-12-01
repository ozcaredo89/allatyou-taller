export function calcularPeriodoPago(frecuencia: string, fecha: string) {
  const [anio, mes, dia] = fecha.split('-').map(Number);

  switch (frecuencia) {
    case 'diario':
      return { desde: fecha, hasta: fecha, periodo: 'el mismo día' };
    case 'semanal': {
      const diaSemana = new Date(Date.UTC(anio, mes - 1, dia)).getUTCDay();
      const lunes = dia - (diaSemana + 6) % 7;
      return {
        desde: fechaCalendario(anio, mes - 1, lunes),
        hasta: fechaCalendario(anio, mes - 1, lunes + 6),
        periodo: 'la misma semana',
      };
    }
    case 'quincenal':
      return {
        desde: fechaCalendario(anio, mes - 1, dia < 15 ? 1 : 15),
        hasta: dia < 15 ? fechaCalendario(anio, mes - 1, 14) : fechaCalendario(anio, mes, 0),
        periodo: 'la misma quincena',
      };
    case 'mensual':
      return {
        desde: fechaCalendario(anio, mes - 1, 1),
        hasta: fechaCalendario(anio, mes, 0),
        periodo: 'el mismo mes',
      };
    case 'anual':
      return {
        desde: fechaCalendario(anio, 0, 1),
        hasta: fechaCalendario(anio, 11, 31),
        periodo: 'el mismo año',
      };
    default:
      throw new Error('Frecuencia de gasto recurrente no válida.');
  }
}

function fechaCalendario(anio: number, mes: number, dia: number): string {
  return new Date(Date.UTC(anio, mes, dia)).toISOString().slice(0, 10);
}
