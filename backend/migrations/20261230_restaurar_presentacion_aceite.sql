-- 20261229_herramientas_y_atf.sql volvió a borrar toda restricción que mencionara base_aceite,
-- incluida inventario_presentacion_aceite. Se restaura tal cual (los datos ya la cumplen).
DO $$
BEGIN
  IF to_regclass('public.taller_inventario_items') IS NULL THEN
    RETURN;
  END IF;
  IF NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.taller_inventario_items'::regclass AND conname = 'inventario_presentacion_aceite'
  ) THEN
    ALTER TABLE public.taller_inventario_items ADD CONSTRAINT inventario_presentacion_aceite CHECK (
      (tipo_producto = 'repuesto' AND NOT es_granel AND viscosidad IS NULL AND base_aceite IS NULL
        AND marca IS NULL AND especificacion IS NULL AND contenido_litros IS NULL)
      OR (tipo_producto = 'aceite' AND (
        (es_granel AND unidad = 'litro' AND contenido_litros IS NULL)
        OR (NOT es_granel AND unidad = 'und' AND contenido_litros IS NOT NULL
            AND contenido_litros > 0 AND contenido_litros < 'Infinity'::numeric)
      ))
    );
  END IF;
END $$;
