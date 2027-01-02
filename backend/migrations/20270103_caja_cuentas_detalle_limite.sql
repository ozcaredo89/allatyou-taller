-- El formulario limita la llave, número o datáfono a 120 caracteres; la base aplica el mismo tope.
DO $$
BEGIN
  IF to_regclass('public.taller_cuentas_dinero') IS NOT NULL AND NOT EXISTS (
    SELECT 1 FROM pg_constraint
    WHERE conrelid = 'public.taller_cuentas_dinero'::regclass AND conname = 'taller_cuentas_dinero_detalle_check'
  ) THEN
    ALTER TABLE public.taller_cuentas_dinero
      ADD CONSTRAINT taller_cuentas_dinero_detalle_check CHECK (char_length(detalle) <= 120);
  END IF;
END $$;
