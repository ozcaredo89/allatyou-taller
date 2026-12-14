CREATE TABLE IF NOT EXISTS public.taller_blog (
 empresa_id uuid NOT NULL REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
 slug text NOT NULL,
 title text NOT NULL,
 body text NOT NULL,
 category int NOT NULL CHECK(category BETWEEN 0 AND 2),
 photos text[] NOT NULL DEFAULT '{}',
 published_at timestamptz,
 deleted boolean NOT NULL DEFAULT false,
 PRIMARY KEY (empresa_id,slug)
);
ALTER TABLE public.taller_blog ENABLE ROW LEVEL SECURITY;
