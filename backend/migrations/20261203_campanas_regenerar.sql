-- Hasta 3 redacciones con IA por campaña (antes: una sola).
ALTER TABLE public.taller_campanas
  ADD COLUMN IF NOT EXISTS redaccion_intentos int NOT NULL DEFAULT 0;

UPDATE public.taller_campanas
  SET redaccion_intentos = 1
  WHERE redaccion_solicitada_en IS NOT NULL AND redaccion_intentos = 0;
