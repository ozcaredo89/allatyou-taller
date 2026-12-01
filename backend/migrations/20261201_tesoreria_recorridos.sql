CREATE TABLE IF NOT EXISTS public.taller_recorridos_vistos (
  empresa_id uuid NOT NULL REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
  usuario_id uuid NOT NULL,
  recorrido text NOT NULL CHECK (recorrido ~ '^[a-z0-9-]{1,64}$'),
  visto_at timestamptz NOT NULL DEFAULT now(),
  PRIMARY KEY (empresa_id, usuario_id, recorrido)
);

ALTER TABLE public.taller_recorridos_vistos ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON public.taller_recorridos_vistos FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT ON public.taller_recorridos_vistos TO service_role;
