import { useCallback, useEffect, useRef, useState } from 'react';
import { flushSync } from 'react-dom';
import { useLocation } from 'react-router-dom';
import { useTranslation } from 'react-i18next';
import type { Driver } from 'driver.js';
import 'driver.js/dist/driver.css';
import './recorridos.css';
import { useAuth } from '../context/AuthContext';
import api from '../services/api';
import { pasosDe } from './recorridos';
import type { RecorridoId } from './recorridos';

const vistos = new Map<string, boolean>();
const objetivo = (id: string) => document.querySelector(`[data-recorrido="${id}"]`);

export function useRecorrido(id: RecorridoId, habilitado = true, mostrarVista?: (visible: boolean) => void) {
  const { t } = useTranslation();
  const { empresaId, email } = useAuth();
  const { pathname } = useLocation();
  const ruta = `/recorridos/${id}`;
  const usuario = empresaId && email ? JSON.stringify([empresaId, email.trim().toLowerCase(), id]) : null;
  const activo = useRef<Driver | null>(null);
  const generacion = useRef(0);
  const iniciando = useRef(false);
  const [error, setError] = useState(false);

  const guardarVisto = useCallback(() => {
    if (!usuario || vistos.get(usuario) === true) return;
    vistos.set(usuario, false);
    void api.put(ruta).then(() => { vistos.set(usuario, true); }).catch(() => undefined);
  }, [ruta, usuario]);

  useEffect(() => () => {
    generacion.current++;
    iniciando.current = false;
    const driver = activo.current;
    activo.current = null;
    if (driver) {
      driver.destroy();
      mostrarVista?.(false);
    }
  }, [pathname, usuario, id, mostrarVista]);

  const iniciar = useCallback(async (manual = true, signal?: AbortSignal) => {
    if (!habilitado || activo.current || iniciando.current || signal?.aborted) return;
    const intento = generacion.current;
    iniciando.current = true;
    setError(false);
    try {
      const { driver } = await import('driver.js');
      if (intento !== generacion.current || signal?.aborted || (!manual && usuario && vistos.has(usuario))) return;
      const pasos = pasosDe(id);
      if (!objetivo(pasos[0].objetivo) && !(pasos[0].alternativa && objetivo(pasos[0].alternativa))) return;

      const cambiarPaso = (avance: number, tour: Driver) => {
        const actual = tour.getActiveIndex() ?? 0;
        const siguiente = pasos[actual + avance];
        if (!siguiente) return;
        if (Boolean(siguiente.vista) !== Boolean(pasos[actual].vista)) {
          flushSync(() => mostrarVista?.(Boolean(siguiente.vista)));
        }
        if (avance > 0) tour.moveNext();
        else tour.movePrevious();
      };

      const tour = driver({
        steps: pasos.map(paso => ({
          element: () => objetivo(paso.objetivo) ?? (paso.alternativa ? objetivo(paso.alternativa) : null) ?? document.body,
          popover: {
            title: t(`recorridos.${paso.texto}.titulo`),
            description: t(`recorridos.${paso.texto}.descripcion`),
          },
        })),
        animate: !window.matchMedia('(prefers-reduced-motion: reduce)').matches,
        disableActiveInteraction: true,
        overlayClickBehavior: 'none',
        popoverClass: 'recorrido-taller',
        showButtons: ['next', 'previous'],
        showProgress: true,
        progressText: t('recorridos.progreso', { actual: '{{current}}', total: '{{total}}' }),
        nextBtnText: t('recorridos.siguiente'),
        prevBtnText: t('recorridos.anterior'),
        doneBtnText: t('recorridos.listo'),
        onNextClick: (_element, _step, { driver: actual }) => cambiarPaso(1, actual),
        onPrevClick: (_element, _step, { driver: actual }) => cambiarPaso(-1, actual),
        onDoneClick: (_element, _step, { driver: actual }) => actual.destroy(),
        onPopoverRender: (popover, { driver: actual }) => {
          const saltar = document.createElement('button');
          saltar.type = 'button';
          saltar.className = 'recorrido-saltar';
          saltar.textContent = t('recorridos.saltar');
          saltar.addEventListener('click', () => actual.destroy());
          popover.footerButtons.prepend(saltar);
        },
        onHighlighted: (_element, _step, { driver: actual }) => {
          if (actual.isFirstStep()) guardarVisto();
        },
        onDestroyed: () => {
          if (activo.current !== tour) return;
          activo.current = null;
          mostrarVista?.(false);
        },
      });
      activo.current = tour;
      tour.drive();
    } catch {
      if (manual && intento === generacion.current) setError(true);
    } finally {
      if (intento === generacion.current) iniciando.current = false;
    }
  }, [guardarVisto, habilitado, id, mostrarVista, t, usuario]);

  useEffect(() => {
    if (!habilitado || !usuario) return;
    if (vistos.has(usuario)) {
      guardarVisto();
      return;
    }

    const controller = new AbortController();
    void api.get<{ visto: boolean }>(ruta, { signal: controller.signal }).then(({ data }) => {
      if (controller.signal.aborted) return;
      if (data.visto) vistos.set(usuario, true);
      else void iniciar(false, controller.signal);
    }).catch(() => undefined);
    return () => controller.abort();
  }, [guardarVisto, habilitado, iniciar, pathname, ruta, usuario]);

  return { abrir: () => void iniciar(), error };
}
