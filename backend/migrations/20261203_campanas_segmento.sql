CREATE TABLE IF NOT EXISTS public.taller_campanas (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL,
  segmento jsonb NOT NULL,
  mensaje text NOT NULL CHECK (char_length(mensaje) <= 400),
  copy_redes text CHECK (char_length(copy_redes) <= 300),
  estado text NOT NULL DEFAULT 'borrador' CHECK (estado IN ('borrador','aprobada','enviada','cancelada')),
  redaccion_solicitada_en timestamptz,
  redaccion_ia boolean NOT NULL DEFAULT false,
  aprobada_por uuid REFERENCES public.taller_empresas_correos(id) ON DELETE SET NULL,
  aprobada_en timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, empresa_id)
);

CREATE TABLE IF NOT EXISTS public.taller_campanas_destinatarios (
  campana_id uuid NOT NULL,
  empresa_id uuid NOT NULL,
  cliente_id uuid NOT NULL,
  vehiculo_id uuid NOT NULL,
  telefono text NOT NULL,
  estado text NOT NULL DEFAULT 'pendiente' CHECK (estado IN ('pendiente','enviado','descartado')),
  enviado_en timestamptz,
  PRIMARY KEY (campana_id, cliente_id),
  FOREIGN KEY (campana_id, empresa_id) REFERENCES public.taller_campanas(id, empresa_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS taller_campanas_historial_idx ON public.taller_campanas(empresa_id, created_at DESC);
CREATE INDEX IF NOT EXISTS taller_campanas_envio_idx ON public.taller_campanas_destinatarios(empresa_id, campana_id);
CREATE INDEX IF NOT EXISTS taller_campanas_redaccion_idx ON public.taller_campanas(empresa_id, redaccion_solicitada_en);
CREATE INDEX IF NOT EXISTS taller_ingresos_segmento_idx ON public.taller_ingresos(empresa_id, vehiculo_id, fecha_ingreso DESC);
CREATE INDEX IF NOT EXISTS taller_vehiculos_cliente_segmento_idx ON public.taller_vehiculos(empresa_id, cliente_id);
REVOKE ALL ON public.taller_campanas, public.taller_campanas_destinatarios FROM PUBLIC, anon, authenticated;
