import { useEffect, useState } from 'react';
import { useTranslation } from 'react-i18next';
import api from '../services/api';
import { displayLocale } from '../i18n';

export type CalendarioPago = {
  dias: number[];
  mesPago: number;
  inicioSemana: number;
  inicioAnio: number;
  anterior: boolean;
};

type VistaCalendario = { fecha: string; desde: string; hasta: string };

export function calendarioInicial(frecuencia: string, dia = 1, diaSemana = 1, mesPago = 1): CalendarioPago {
  const dias = frecuencia === 'diario' ? [] : frecuencia === 'semanal' ? [diaSemana] :
    frecuencia === 'quincenal' ? [15, 31] : [dia];
  return { dias, mesPago, inicioSemana: 1, inicioAnio: 1, anterior: frecuencia === 'quincenal' };
}

export function useVistaCalendario(frecuencia: string, calendario: CalendarioPago | null, fecha: string, exacta: boolean,
  vigencia?: { inicio?: string; fin?: string | null; calendario_desde?: string | null }) {
  const solicitud = calendario && fecha ? JSON.stringify({ frecuencia, calendario_pago: calendario, fecha, exacta, ...vigencia }) : '';
  const [resultado, setResultado] = useState<{ solicitud: string; vista?: VistaCalendario; error?: string }>();
  useEffect(() => {
    if (!solicitud) return;
    const controller = new AbortController();
    const timer = window.setTimeout(async () => {
      try {
        const { data } = await api.post<VistaCalendario>('/gastos/recurrentes/calendario/preview', JSON.parse(solicitud), {
          signal: controller.signal,
        });
        if (!controller.signal.aborted) setResultado({ solicitud, vista: data });
      } catch {
        if (!controller.signal.aborted) setResultado({ solicitud, error: exacta ? 'vencimiento_invalido' : 'calendario_invalido' });
      }
    }, 200);
    return () => { clearTimeout(timer); controller.abort(); };
  }, [solicitud, exacta]);
  return resultado?.solicitud === solicitud ? resultado : undefined;
}

export function CamposCalendario({ frecuencia, valor, cambiar }: {
  frecuencia: string;
  valor: CalendarioPago;
  cambiar: (valor: CalendarioPago) => void;
}) {
  const { t } = useTranslation();
  const dias = Array.from({ length: 7 }, (_, i) => new Intl.DateTimeFormat(displayLocale(), {
    weekday: 'long', timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, 0, 4 + i))));
  const meses = Array.from({ length: 12 }, (_, i) => new Intl.DateTimeFormat(displayLocale(), {
    month: 'long', timeZone: 'UTC',
  }).format(new Date(Date.UTC(2026, i, 1))));
  const opcionesMes = meses.map((nombre, i) => ({ nombre, valor: i + 1 }));
  const opcionesSemana = dias.map((nombre, i) => ({ nombre, valor: i }));
  const select = (clave: string, actual: number, opciones: { valor: number; nombre: string }[],
    onChange: (nuevo: number) => void, key = clave) => (
    <label key={key} className="text-xs font-bold text-slate-500">
      {t('gastos.calendario.' + clave)}
      <select className="w-full border border-slate-200 rounded-lg px-3 py-2 mt-1"
        value={actual} onChange={e => onChange(Number(e.target.value))}>
        {opciones.map(o => <option key={o.valor} value={o.valor}>{o.nombre}</option>)}
      </select>
    </label>
  );

  return (
    <div className="grid grid-cols-1 sm:grid-cols-2 gap-3">
      {frecuencia === 'semanal' ? select('dia_pago', valor.dias[0], opcionesSemana,
        dia => cambiar({ ...valor, dias: [dia] })) : valor.dias.map((dia, i) => select(
        i === 0 ? 'dia_pago' : 'segundo_pago', dia,
        Array.from({ length: frecuencia === 'quincenal' && i === 0 ? 27 : 31 }, (_, n) => ({
          valor: n + 1, nombre: n === 30 ? t('gastos.calendario.ultimo_dia') : String(n + 1),
        })),
        nuevo => cambiar({ ...valor, dias: valor.dias.map((d, j) => i === j ? nuevo : d) }),
      ))}
      {frecuencia === 'anual' && select('mes_pago', valor.mesPago, opcionesMes, mesPago => cambiar({ ...valor, mesPago }))}
      {select('cobertura', Number(valor.anterior), [
        { valor: 0, nombre: t('gastos.calendario.actual') },
        { valor: 1, nombre: t('gastos.calendario.anterior') },
      ], anterior => cambiar({ ...valor, anterior: Boolean(anterior) }))}
      {frecuencia === 'semanal' && select('inicio_semana', valor.inicioSemana, opcionesSemana,
        inicioSemana => cambiar({ ...valor, inicioSemana }))}
      {frecuencia === 'anual' && select('inicio_anio', valor.inicioAnio, opcionesMes,
        inicioAnio => cambiar({ ...valor, inicioAnio }))}
    </div>
  );
}
