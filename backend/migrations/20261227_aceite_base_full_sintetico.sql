DO $$
DECLARE c record;
BEGIN
  IF to_regclass('public.taller_inventario_items') IS NULL THEN
    RETURN;
  END IF;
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
    CHECK (base_aceite IS NULL OR base_aceite IN ('mineral', 'semisintetico', 'sintetico', 'full_sintetico'));
END $$;
