export type Calendario = {
  dias: number[];
  mesPago: number;
  inicioSemana: number;
  inicioAnio: number;
  anterior: boolean;
};

export function calendarioValido(frecuencia: string, valor: unknown): valor is Calendario {
  if (!valor || typeof valor !== 'object') return false;
  const { dias, mesPago, inicioSemana, inicioAnio, anterior } = valor as Calendario;
  const entero = (n: number, min: number, max: number) => Number.isInteger(n) && n >= min && n <= max;
  if (!entero(mesPago, 1, 12) || !entero(inicioAnio, 1, 12) ||
      !entero(inicioSemana, 0, 6) || typeof anterior !== 'boolean' || !Array.isArray(dias)) return false;
  switch (frecuencia) {
    case 'diario': return dias.length === 0;
    case 'semanal': return dias.length === 1 && entero(dias[0], 0, 6);
    case 'quincenal':
      return dias.length === 2 && entero(dias[0], 1, 27) && entero(dias[1], dias[0] + 1, 31);
    case 'mensual':
    case 'anual': return dias.length === 1 && entero(dias[0], 1, 31);
    default: return false;
  }
}

export function fechaUTC(fecha: string): Date {
  return new Date(fecha + 'T00:00:00Z');
}

function iso(fecha: Date): string {
  return fecha.toISOString().slice(0, 10);
}

function diaMes(anio: number, mes: number, dia: number): Date {
  return new Date(Date.UTC(anio, mes, Math.min(dia, new Date(Date.UTC(anio, mes + 1, 0)).getUTCDate())));
}

function mover(fecha: Date, dias: number): Date {
  return new Date(Date.UTC(fecha.getUTCFullYear(), fecha.getUTCMonth(), fecha.getUTCDate() + dias));
}

export function vencimiento(frecuencia: string, calendario: Calendario, referencia: Date, direccion: 1 | -1): Date {
  const y = referencia.getUTCFullYear();
  const m = referencia.getUTCMonth();
  const { dias, mesPago } = calendario;
  if (frecuencia === 'diario') return referencia;
  if (frecuencia === 'semanal') {
    const distancia = ((dias[0] - referencia.getUTCDay()) * direccion + 7) % 7;
    return mover(referencia, distancia * direccion);
  }
  const candidatos = frecuencia === 'anual'
    ? [diaMes(y, mesPago - 1, dias[0]), diaMes(y + direccion, mesPago - 1, dias[0])]
    : [...dias.map(dia => diaMes(y, m, dia)), ...dias.map(dia => diaMes(y, m + direccion, dia))];
  const elegibles = candidatos.filter(fecha => (+fecha - +referencia) * direccion >= 0);
  return elegibles.sort((a, b) => (+a - +b) * direccion)[0];
}

export function cobertura(frecuencia: string, calendario: Calendario, fecha: string) {
  const dia = fechaUTC(fecha);
  const { anterior, inicioSemana, inicioAnio } = calendario;
  const y = dia.getUTCFullYear();
  const m = dia.getUTCMonth();
  let desde = dia;
  let siguiente = mover(dia, 1);

  switch (frecuencia) {
    case 'diario':
      if (anterior) { desde = mover(dia, -1); siguiente = dia; }
      break;
    case 'semanal':
      desde = mover(dia, -(dia.getUTCDay() - inicioSemana + 7) % 7 - (anterior ? 7 : 0));
      siguiente = mover(desde, 7);
      break;
    case 'quincenal':
      desde = mover(anterior ? vencimiento(frecuencia, calendario, mover(dia, -1), -1) : dia, 1);
      siguiente = mover(anterior ? dia : vencimiento(frecuencia, calendario, mover(dia, 1), 1), 1);
      break;
    case 'mensual':
      desde = diaMes(y, m - Number(anterior), 1);
      siguiente = diaMes(y, m + 1 - Number(anterior), 1);
      break;
    case 'anual': {
      const anio = y - Number(m < inicioAnio - 1) - Number(anterior);
      desde = diaMes(anio, inicioAnio - 1, 1);
      siguiente = diaMes(anio + 1, inicioAnio - 1, 1);
      break;
    }
  }
  const venceSiguiente = vencimiento(frecuencia, calendario, mover(dia, 1), 1);
  return {
    desde: iso(desde), hasta: iso(mover(siguiente, -1)), periodo: 'cubierto' as const,
    pagosDesde: fecha, pagosHasta: iso(mover(venceSiguiente, -1)),
  };
}

export type VigenciaCalendario = {
  inicio: string;
  fin?: string | null;
  desde?: string | null;
};

export function diaSiguiente(fecha: string): string {
  return iso(mover(fechaUTC(fecha), 1));
}

function primerVencimiento(frecuencia: string, calendario: Calendario, vigencia: VigenciaCalendario): Date {
  const desde = vigencia.desde;
  const inicio = desde && desde > vigencia.inicio ? desde : vigencia.inicio;
  let fecha = vencimiento(frecuencia, calendario, fechaUTC(inicio), 1);
  while (desde && cobertura(frecuencia, calendario, iso(fecha)).hasta < desde) {
    fecha = vencimiento(frecuencia, calendario, mover(fecha, 1), 1);
  }
  return fecha;
}

export function coberturaVigente(frecuencia: string, calendario: Calendario, fecha: string, vigencia: VigenciaCalendario) {
  const primerDia = iso(primerVencimiento(frecuencia, calendario, vigencia));
  if (fecha < primerDia || (vigencia.fin && fecha > vigencia.fin) ||
      iso(vencimiento(frecuencia, calendario, fechaUTC(fecha), 1)) !== fecha) return null;
  const periodo = cobertura(frecuencia, calendario, fecha);
  return { ...periodo, fechaProgramada: fecha, desdeNormal: periodo.desde,
    desde: vigencia.desde && fecha === primerDia ? vigencia.desde : periodo.desde };
}

export function opcionesVencimiento(frecuencia: string, calendario: Calendario, fecha: string, vigencia: VigenciaCalendario) {
  const referencia = fechaUTC(fecha);
  const anterior = vencimiento(frecuencia, calendario, referencia, -1);
  const primerDia = primerVencimiento(frecuencia, calendario, vigencia);
  const siguiente = vencimiento(frecuencia, calendario, +referencia < +primerDia
    ? primerDia : iso(anterior) === fecha ? mover(referencia, 1) : referencia, 1);
  function opcion(candidata: Date) {
    const periodo = coberturaVigente(frecuencia, calendario, iso(candidata), vigencia);
    return periodo && { fecha: periodo.fechaProgramada, desde: periodo.desde, hasta: periodo.hasta };
  }
  return { anterior: opcion(anterior), siguiente: opcion(siguiente) };
}

export function vencimientoAnterior(frecuencia: string, calendario: Calendario, fecha: string, vigencia: VigenciaCalendario) {
  const anterior = vencimiento(frecuencia, calendario, mover(fechaUTC(fecha), -1), -1);
  return coberturaVigente(frecuencia, calendario, iso(anterior), vigencia);
}

export function proximoVencimiento(
  frecuencia: string, calendario: Calendario, inicio: string, ultimoRegistro?: string | null,
  ultimoVencimiento?: string | null, desde?: string | null
): Date {
  const primero = primerVencimiento(frecuencia, calendario, { inicio, desde });
  const ultimo = ultimoVencimiento || (desde ? null : ultimoRegistro);
  return ultimo && ultimo >= iso(primero)
    ? vencimiento(frecuencia, calendario, mover(fechaUTC(ultimo), 1), 1)
    : primero;
}

export function coberturasEnRango(
  frecuencia: string, calendario: Calendario, desde: string, hasta: string, inicio?: string | null, fin?: string | null, calendarioDesde?: string | null
) {
  const maxDias = frecuencia === 'anual' ? 366 : frecuencia === 'mensual' || frecuencia === 'quincenal' ? 31 :
    frecuencia === 'semanal' ? 7 : 1;
  const minimo = iso(mover(fechaUTC(desde), -maxDias));
  const maximo = iso(mover(fechaUTC(hasta), maxDias * (calendario.anterior ? 2 : 1)));
  const resultados: NonNullable<ReturnType<typeof coberturaVigente>>[] = [];
  const limite = fin && fin < maximo ? fin : maximo;
  const vigencia = { inicio: inicio || minimo, fin, desde: calendarioDesde };
  const primero = primerVencimiento(frecuencia, calendario, vigencia);
  let proxima = vencimiento(frecuencia, calendario, iso(primero) > minimo ? primero : fechaUTC(minimo), 1);
  while (iso(proxima) <= limite) {
    const periodo = coberturaVigente(frecuencia, calendario, iso(proxima), vigencia);
    if (periodo && periodo.desde <= hasta && periodo.hasta >= desde) resultados.push(periodo);
    proxima = vencimiento(frecuencia, calendario, mover(proxima, 1), 1);
  }
  return resultados;
}

export function calcularProximaFecha(plantilla: any): Date | null {
  if (plantilla.fecha_inicio && calendarioValido(plantilla.frecuencia, plantilla.calendario_pago)) {
    const proxima = proximoVencimiento(plantilla.frecuencia, plantilla.calendario_pago, plantilla.fecha_inicio,
      plantilla.ultimo_registro, plantilla.calendario_desde ? plantilla.ultimo_vencimiento_calendario : plantilla.ultimo_vencimiento,
      plantilla.calendario_desde);
    return plantilla.fecha_fin && proxima.toISOString().slice(0, 10) > plantilla.fecha_fin ? null : proxima;
  }
  const ultimoPago = plantilla.ultimo_vencimiento > (plantilla.ultimo_registro || '')
    ? plantilla.ultimo_vencimiento : plantilla.ultimo_registro;
  const baseStr = (ultimoPago || plantilla.fecha_inicio || '').split('T')[0];
  if (!baseStr || !/^\d{4}-\d{2}-\d{2}$/.test(baseStr)) return null;

  const [y, m, d] = baseStr.split('-').map(Number);

  switch (plantilla.frecuencia) {
    case 'diario': {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + 1);
      return dt;
    }
    case 'semanal': {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + 7);
      return dt;
    }
    case 'quincenal': {
      const dt = new Date(Date.UTC(y, m - 1, d));
      dt.setUTCDate(dt.getUTCDate() + 15);
      return dt;
    }
    case 'mensual': {
      let targetY = y;
      let targetM = m + 1; // siguiente mes (1-12)
      if (targetM > 12) {
        targetM = 1;
        targetY += 1;
      }
      // Días que tiene el mes destino
      const diasEnMesDestino = new Date(Date.UTC(targetY, targetM, 0)).getUTCDate();
      const targetDia = plantilla.dia_del_mes
        ? Math.min(Number(plantilla.dia_del_mes), diasEnMesDestino)
        : Math.min(d, diasEnMesDestino);
      return new Date(Date.UTC(targetY, targetM - 1, targetDia));
    }
    case 'anual': {
      const targetY = y + 1;
      const diasEnMesDestino = new Date(Date.UTC(targetY, m, 0)).getUTCDate();
      const targetDia = Math.min(d, diasEnMesDestino);
      return new Date(Date.UTC(targetY, m - 1, targetDia));
    }
    default:
      return null;
  }
}
