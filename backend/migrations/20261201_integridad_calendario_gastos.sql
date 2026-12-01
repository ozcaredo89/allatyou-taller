ALTER TABLE taller_gastos_recurrentes
  ADD COLUMN IF NOT EXISTS ultimo_periodo_hasta date,
  ADD COLUMN IF NOT EXISTS calendario_desde date,
  ADD COLUMN IF NOT EXISTS ultimo_vencimiento_calendario date;

CREATE INDEX IF NOT EXISTS taller_gastos_plantilla_vencimiento_idx
  ON taller_gastos (empresa_id, plantilla_id, vencimiento_programado)
  WHERE vencimiento_programado IS NOT NULL;

CREATE OR REPLACE FUNCTION taller_recalcular_vencimiento_gasto()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  empresa_anterior taller_gastos.empresa_id%TYPE;
  plantilla_anterior taller_gastos.plantilla_id%TYPE;
  empresa_nueva taller_gastos.empresa_id%TYPE;
  plantilla_nueva taller_gastos.plantilla_id%TYPE;
  plantilla record;
BEGIN
  IF TG_OP <> 'INSERT' AND OLD.vencimiento_programado IS NOT NULL THEN
    empresa_anterior := OLD.empresa_id;
    plantilla_anterior := OLD.plantilla_id;
  END IF;
  IF TG_OP <> 'DELETE' AND NEW.vencimiento_programado IS NOT NULL THEN
    empresa_nueva := NEW.empresa_id;
    plantilla_nueva := NEW.plantilla_id;
  END IF;

  FOR plantilla IN
    SELECT id, empresa_id, calendario_desde FROM taller_gastos_recurrentes
    WHERE (id = plantilla_anterior AND empresa_id = empresa_anterior)
       OR (id = plantilla_nueva AND empresa_id = empresa_nueva)
    ORDER BY empresa_id, id
    FOR NO KEY UPDATE
  LOOP
    UPDATE taller_gastos_recurrentes
    SET (ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario) = (
      SELECT MAX(vencimiento_programado), MAX(periodo_hasta),
        MAX(vencimiento_programado) FILTER (WHERE plantilla.calendario_desde IS NULL OR periodo_desde >= plantilla.calendario_desde)
      FROM taller_gastos
      WHERE empresa_id = plantilla.empresa_id AND plantilla_id = plantilla.id
        AND vencimiento_programado IS NOT NULL
    )
    WHERE id = plantilla.id AND empresa_id = plantilla.empresa_id;
  END LOOP;
  RETURN NULL;
END;
$$;

DROP TRIGGER IF EXISTS taller_gastos_avanzar_vencimiento ON taller_gastos;
DROP TRIGGER IF EXISTS taller_gastos_recalcular_vencimiento ON taller_gastos;
CREATE TRIGGER taller_gastos_recalcular_vencimiento
  AFTER INSERT OR DELETE OR UPDATE OF vencimiento_programado, plantilla_id, empresa_id, periodo_hasta
  ON taller_gastos FOR EACH ROW
  EXECUTE FUNCTION taller_recalcular_vencimiento_gasto();

UPDATE taller_gastos_recurrentes AS plantilla
SET (ultimo_vencimiento, ultimo_periodo_hasta, ultimo_vencimiento_calendario) = (
  SELECT MAX(gasto.vencimiento_programado), MAX(gasto.periodo_hasta),
    MAX(gasto.vencimiento_programado) FILTER (WHERE plantilla.calendario_desde IS NULL OR gasto.periodo_desde >= plantilla.calendario_desde)
  FROM taller_gastos AS gasto
  WHERE gasto.empresa_id = plantilla.empresa_id AND gasto.plantilla_id = plantilla.id
    AND gasto.vencimiento_programado IS NOT NULL
);

CREATE OR REPLACE FUNCTION taller_validar_cobertura_gasto()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
DECLARE
  corte date;
BEGIN
  SELECT calendario_desde INTO corte
  FROM taller_gastos_recurrentes
  WHERE id = NEW.plantilla_id AND empresa_id = NEW.empresa_id
  FOR NO KEY UPDATE;

  IF corte IS NOT NULL AND (NEW.vencimiento_programado < corte OR NEW.periodo_desde < corte) THEN
    RAISE EXCEPTION 'VENCIMIENTO_GASTO_INVALIDO';
  END IF;
  IF EXISTS (
    SELECT 1 FROM taller_gastos AS gasto
    WHERE gasto.empresa_id = NEW.empresa_id AND gasto.plantilla_id = NEW.plantilla_id
      AND gasto.periodo_desde <= NEW.periodo_hasta AND gasto.periodo_hasta >= NEW.periodo_desde
      AND (gasto.periodo_desde <> NEW.periodo_desde OR gasto.periodo_hasta <> NEW.periodo_hasta)
  ) THEN
    RAISE EXCEPTION 'GASTO_PERIODO_SOLAPADO';
  END IF;
  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS taller_gastos_validar_cobertura ON taller_gastos;
CREATE TRIGGER taller_gastos_validar_cobertura
  BEFORE INSERT ON taller_gastos FOR EACH ROW
  WHEN (NEW.vencimiento_programado IS NOT NULL AND NEW.plantilla_id IS NOT NULL)
  EXECUTE FUNCTION taller_validar_cobertura_gasto();
