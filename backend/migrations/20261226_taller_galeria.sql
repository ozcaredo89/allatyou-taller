CREATE TABLE IF NOT EXISTS public.taller_galeria (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
  title text NOT NULL DEFAULT '',
  photo text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
CREATE INDEX IF NOT EXISTS idx_taller_galeria_empresa ON public.taller_galeria (empresa_id, created_at DESC);
ALTER TABLE public.taller_galeria ENABLE ROW LEVEL SECURITY;
