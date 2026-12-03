ALTER TABLE public.taller_chat_sesiones
  ADD COLUMN IF NOT EXISTS tomado_por uuid REFERENCES public.taller_empresas_correos(id) ON DELETE SET NULL,
  ADD COLUMN IF NOT EXISTS origen_escalamiento text CHECK (origen_escalamiento IN ('cliente', 'asesor'));

UPDATE public.taller_chat_sesiones SET origen_escalamiento = 'cliente'
WHERE escalado_en IS NOT NULL AND origen_escalamiento IS NULL;

CREATE INDEX IF NOT EXISTS taller_chat_vencimiento_idx
  ON public.taller_chat_sesiones(empresa_id, expira_en);

CREATE TABLE IF NOT EXISTS public.taller_chat_limpieza (
  empresa_id uuid PRIMARY KEY REFERENCES public.taller_empresas(id) ON DELETE CASCADE,
  ejecutada_en timestamptz NOT NULL
);

CREATE OR REPLACE FUNCTION public.taller_chat_cerrar_vencidas(p_empresa_id uuid)
RETURNS void LANGUAGE sql SET search_path = public AS $$
  WITH turno AS (
    INSERT INTO taller_chat_limpieza AS l (empresa_id, ejecutada_en)
    VALUES (p_empresa_id, now())
    ON CONFLICT (empresa_id) DO UPDATE SET ejecutada_en = excluded.ejecutada_en
    WHERE l.ejecutada_en <= now() - interval '1 hour'
    RETURNING empresa_id
  )
  UPDATE taller_chat_sesiones s SET estado = 'cerrado'
  FROM turno WHERE s.empresa_id = turno.empresa_id AND s.estado = 'bot'
    AND s.escalado_en IS NULL AND s.expira_en < now() - interval '30 days';
$$;

CREATE OR REPLACE FUNCTION public.taller_chat_tomar(p_empresa_id uuid, p_sesion_id uuid, p_asesor_id uuid)
RETURNS TABLE (estado text, tomado_por uuid, asesor_email text)
LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  sesion taller_chat_sesiones%ROWTYPE;
  idioma text;
BEGIN
  SELECT s.* INTO sesion FROM taller_chat_sesiones s
  WHERE s.empresa_id = p_empresa_id AND s.id = p_sesion_id
    AND s.expira_en > now() AND s.estado <> 'cerrado'
    AND EXISTS (SELECT 1 FROM taller_empresas_correos u WHERE u.empresa_id = p_empresa_id AND u.id = p_asesor_id)
  FOR UPDATE;
  IF NOT FOUND THEN RETURN; END IF;

  IF sesion.estado = 'bot' OR sesion.tomado_por IS NULL THEN
    UPDATE taller_chat_sesiones s SET
      estado = CASE WHEN sesion.estado = 'bot' THEN 'humano' ELSE sesion.estado END,
      escalado_en = CASE WHEN sesion.estado = 'bot' THEN coalesce(sesion.escalado_en, now()) ELSE sesion.escalado_en END,
      origen_escalamiento = CASE WHEN sesion.estado = 'bot' THEN coalesce(sesion.origen_escalamiento, 'asesor') ELSE sesion.origen_escalamiento END,
      tomado_por = CASE WHEN sesion.estado = 'bot' THEN p_asesor_id ELSE coalesce(sesion.tomado_por, p_asesor_id) END
    WHERE s.empresa_id = p_empresa_id AND s.id = p_sesion_id;
    SELECT locale INTO idioma FROM taller_empresas WHERE id = p_empresa_id;
    INSERT INTO taller_chat_mensajes (empresa_id, sesion_id, autor, contenido)
    VALUES (p_empresa_id, p_sesion_id, 'asesor', CASE WHEN idioma = 'en-AE'
      THEN 'An advisor joined the conversation.' ELSE 'Un asesor se unió a la conversación.' END);
  END IF;

  RETURN QUERY SELECT s.estado, s.tomado_por, u.email::text
  FROM taller_chat_sesiones s LEFT JOIN taller_empresas_correos u
    ON u.empresa_id = s.empresa_id AND u.id = s.tomado_por
  WHERE s.empresa_id = p_empresa_id AND s.id = p_sesion_id;
END;
$$;

CREATE OR REPLACE FUNCTION public.taller_chat_responder(
  p_empresa_id uuid, p_sesion_id uuid, p_contenido text, p_asesor_id uuid
) RETURNS SETOF public.taller_chat_mensajes LANGUAGE plpgsql SET search_path = public AS $$
DECLARE
  respuesta_en timestamptz := statement_timestamp();
BEGIN
  UPDATE taller_chat_sesiones s
    SET estado = 'humano',
        primera_respuesta_humana_en = coalesce(s.primera_respuesta_humana_en, respuesta_en),
        expira_en = greatest(s.expira_en, now() + interval '7 days'),
        tomado_por = coalesce(s.tomado_por, (SELECT id FROM taller_empresas_correos
          WHERE empresa_id = p_empresa_id AND id = p_asesor_id))
    WHERE s.empresa_id = p_empresa_id AND s.id = p_sesion_id
      AND s.estado IN ('escalado', 'humano') AND s.expira_en > now();
  IF FOUND THEN
    RETURN QUERY INSERT INTO taller_chat_mensajes
      (empresa_id, sesion_id, autor, contenido, created_at)
      VALUES (p_empresa_id, p_sesion_id, 'asesor', p_contenido, respuesta_en)
      RETURNING *;
  END IF;
END;
$$;

CREATE OR REPLACE FUNCTION public.taller_chat_responder(
  p_empresa_id uuid, p_sesion_id uuid, p_contenido text
) RETURNS SETOF public.taller_chat_mensajes LANGUAGE sql SET search_path = public AS $$
  SELECT * FROM taller_chat_responder(p_empresa_id, p_sesion_id, p_contenido, NULL::uuid);
$$;

REVOKE ALL ON public.taller_chat_limpieza FROM PUBLIC, anon, authenticated;
REVOKE ALL ON FUNCTION public.taller_chat_cerrar_vencidas(uuid),
  public.taller_chat_tomar(uuid, uuid, uuid),
  public.taller_chat_responder(uuid, uuid, text, uuid) FROM PUBLIC, anon, authenticated;
