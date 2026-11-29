ALTER TABLE public.taller_empresas
  ADD COLUMN IF NOT EXISTS timezone text NOT NULL DEFAULT 'America/Bogota'
    CHECK (timezone IN ('America/Bogota', 'Asia/Dubai')),
  ADD COLUMN IF NOT EXISTS locale text NOT NULL DEFAULT 'es-CO'
    CHECK (locale IN ('es-CO', 'en-AE')),
  ADD COLUMN IF NOT EXISTS moneda text NOT NULL DEFAULT 'COP'
    CHECK (moneda IN ('COP', 'AED'));
