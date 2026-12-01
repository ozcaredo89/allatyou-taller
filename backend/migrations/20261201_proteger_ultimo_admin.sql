CREATE TABLE IF NOT EXISTS public.taller_admin_guardas (
  empresa_id uuid PRIMARY KEY REFERENCES public.taller_empresas(id) ON DELETE CASCADE
);
REVOKE ALL ON public.taller_admin_guardas FROM PUBLIC, anon, authenticated;

CREATE OR REPLACE FUNCTION public.proteger_ultimo_admin()
RETURNS trigger
LANGUAGE plpgsql
SECURITY DEFINER
SET search_path = pg_catalog
AS $$
BEGIN
  -- Permitir el borrado en cascada al eliminar el taller completo.
  IF NOT EXISTS (SELECT 1 FROM public.taller_empresas WHERE id = OLD.empresa_id) THEN
    RETURN NULL;
  END IF;

  -- La escritura serializa los retiros de administradores del mismo taller.
  INSERT INTO public.taller_admin_guardas (empresa_id) VALUES (OLD.empresa_id)
    ON CONFLICT (empresa_id) DO UPDATE SET empresa_id = EXCLUDED.empresa_id;

  IF NOT EXISTS (
    SELECT 1 FROM public.taller_empresas_correos
    WHERE empresa_id = OLD.empresa_id AND rol = 'admin' AND is_verified IS TRUE
  ) THEN
    RAISE EXCEPTION USING ERRCODE = 'PT409', MESSAGE = 'ultimo_admin_verificado';
  END IF;
  RETURN NULL;
END;
$$;

REVOKE ALL ON FUNCTION public.proteger_ultimo_admin() FROM PUBLIC, anon, authenticated;

DROP TRIGGER IF EXISTS proteger_ultimo_admin_actualizacion ON public.taller_empresas_correos;
CREATE TRIGGER proteger_ultimo_admin_actualizacion
AFTER UPDATE OF rol, is_verified, empresa_id ON public.taller_empresas_correos
FOR EACH ROW WHEN (
  OLD.rol = 'admin' AND OLD.is_verified IS TRUE
  AND (NEW.rol IS DISTINCT FROM 'admin' OR NEW.is_verified IS NOT TRUE OR NEW.empresa_id IS DISTINCT FROM OLD.empresa_id)
)
EXECUTE FUNCTION public.proteger_ultimo_admin();

DROP TRIGGER IF EXISTS proteger_ultimo_admin_eliminacion ON public.taller_empresas_correos;
CREATE TRIGGER proteger_ultimo_admin_eliminacion
AFTER DELETE ON public.taller_empresas_correos
FOR EACH ROW WHEN (OLD.rol = 'admin' AND OLD.is_verified IS TRUE)
EXECUTE FUNCTION public.proteger_ultimo_admin();
