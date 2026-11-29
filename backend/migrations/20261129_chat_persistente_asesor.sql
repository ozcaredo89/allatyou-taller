CREATE TABLE IF NOT EXISTS public.taller_chat_sesiones (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
  token_hash text NOT NULL UNIQUE,
  expira_en timestamptz NOT NULL,
  estado text NOT NULL DEFAULT 'bot' CHECK (estado IN ('bot', 'escalado', 'humano', 'cerrado')),
  resumen text,
  escalado_en timestamptz,
  primera_respuesta_humana_en timestamptz,
  contacto jsonb NOT NULL DEFAULT '{}',
  vehiculo jsonb NOT NULL DEFAULT '{}',
  cliente_id uuid REFERENCES public.taller_clientes(id) ON DELETE SET NULL,
  vehiculo_id uuid REFERENCES public.taller_vehiculos(id) ON DELETE SET NULL,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (id, empresa_id)
);

CREATE TABLE IF NOT EXISTS public.taller_chat_mensajes (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  sesion_id uuid NOT NULL,
  empresa_id uuid NOT NULL,
  autor text NOT NULL CHECK (autor IN ('cliente', 'bot', 'asesor')),
  contenido text NOT NULL CHECK (char_length(contenido) BETWEEN 1 AND 4000),
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (sesion_id, empresa_id)
    REFERENCES public.taller_chat_sesiones(id, empresa_id) ON DELETE CASCADE
);

CREATE INDEX IF NOT EXISTS taller_chat_bandeja_idx
  ON public.taller_chat_sesiones(empresa_id, estado, escalado_en DESC);
CREATE INDEX IF NOT EXISTS taller_chat_mensajes_sesion_idx
  ON public.taller_chat_mensajes(empresa_id, sesion_id, created_at, id);

CREATE OR REPLACE FUNCTION public.taller_chat_responder(
  p_empresa_id uuid, p_sesion_id uuid, p_contenido text
) RETURNS SETOF public.taller_chat_mensajes LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  respuesta_en timestamptz := statement_timestamp();
BEGIN
  UPDATE public.taller_chat_sesiones
    SET estado = 'humano',
        primera_respuesta_humana_en = coalesce(primera_respuesta_humana_en, respuesta_en)
    WHERE empresa_id = p_empresa_id AND id = p_sesion_id AND estado IN ('escalado', 'humano');
  IF FOUND THEN
    RETURN QUERY INSERT INTO public.taller_chat_mensajes
      (empresa_id, sesion_id, autor, contenido, created_at)
      VALUES (p_empresa_id, p_sesion_id, 'asesor', p_contenido, respuesta_en)
      RETURNING *;
  END IF;
END;
$$;

REVOKE ALL ON public.taller_chat_sesiones, public.taller_chat_mensajes
  FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.taller_chat_responder(uuid, uuid, text)
  FROM PUBLIC, anon, authenticated;
