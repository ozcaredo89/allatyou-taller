ALTER TABLE public.taller_empresas_correos DROP CONSTRAINT IF EXISTS taller_empresas_correos_rol_check;
UPDATE public.taller_empresas_correos SET rol = 'admin' WHERE rol = 'miembro';
ALTER TABLE public.taller_empresas_correos
  ALTER COLUMN rol SET DEFAULT 'admin',
  ADD CONSTRAINT taller_empresas_correos_rol_check CHECK (rol IN ('admin', 'tecnico', 'compras')),
  ADD COLUMN IF NOT EXISTS login_otp text,
  ADD COLUMN IF NOT EXISTS login_otp_expira_en timestamptz;
