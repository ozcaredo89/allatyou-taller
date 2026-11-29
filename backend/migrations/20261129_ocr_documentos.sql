ALTER TABLE public.taller_vehiculos
  ADD COLUMN IF NOT EXISTS vin text,
  ADD COLUMN IF NOT EXISTS placa_emirato text,
  ADD COLUMN IF NOT EXISTS placa_codigo text,
  ADD COLUMN IF NOT EXISTS placa_numero text;

CREATE INDEX IF NOT EXISTS taller_vehiculos_empresa_vin_idx
  ON public.taller_vehiculos(empresa_id, vin) WHERE vin IS NOT NULL;
