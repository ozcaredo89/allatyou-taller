ALTER TABLE public.taller_empresas_correos
  ADD COLUMN IF NOT EXISTS rol text NOT NULL DEFAULT 'miembro'
    CHECK (rol IN ('miembro', 'compras'));

ALTER TABLE public.taller_gastos
  ADD COLUMN IF NOT EXISTS registrado_por uuid REFERENCES public.taller_empresas_correos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS idempotency_key uuid,
  ADD COLUMN IF NOT EXISTS placa_referencia text;

CREATE UNIQUE INDEX IF NOT EXISTS taller_gastos_empresa_idempotencia_idx
  ON public.taller_gastos(empresa_id, idempotency_key);

CREATE INDEX IF NOT EXISTS taller_gastos_empresa_comprador_idx
  ON public.taller_gastos(empresa_id, registrado_por, fecha DESC);
