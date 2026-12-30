DO $$
DECLARE c record;
BEGIN
  IF to_regclass('public.taller_inventario_items') IS NOT NULL THEN
    FOR c IN
      SELECT conname FROM pg_constraint
      WHERE conrelid = 'public.taller_inventario_items'::regclass
        AND contype = 'c'
        AND pg_get_constraintdef(oid) LIKE '%base_aceite%'
    LOOP
      EXECUTE format('ALTER TABLE public.taller_inventario_items DROP CONSTRAINT %I', c.conname);
    END LOOP;
    ALTER TABLE public.taller_inventario_items
      ADD CONSTRAINT taller_inventario_items_base_aceite_check
      CHECK (base_aceite IS NULL OR base_aceite IN ('mineral', 'semisintetico', 'sintetico', 'full_sintetico', 'atf'));
  END IF;
END $$;

CREATE TABLE IF NOT EXISTS public.taller_herramientas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
  codigo text NOT NULL,
  nombre text NOT NULL,
  marca text,
  cantidad int NOT NULL DEFAULT 1 CHECK (cantidad >= 0),
  estado text NOT NULL DEFAULT 'operativa' CHECK (estado IN ('operativa', 'mantenimiento', 'baja')),
  ubicacion text,
  valor_estimado numeric(12,2) NOT NULL DEFAULT 0 CHECK (valor_estimado >= 0),
  notas text,
  created_at timestamptz NOT NULL DEFAULT now(),
  updated_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, codigo)
);
CREATE INDEX IF NOT EXISTS idx_taller_herramientas_empresa ON public.taller_herramientas (empresa_id, nombre);
ALTER TABLE public.taller_herramientas ENABLE ROW LEVEL SECURITY;
