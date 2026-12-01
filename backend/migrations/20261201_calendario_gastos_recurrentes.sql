ALTER TABLE taller_gastos_recurrentes
  ADD COLUMN IF NOT EXISTS calendario_pago jsonb,
  ADD COLUMN IF NOT EXISTS ultimo_vencimiento date;

ALTER TABLE taller_gastos
  ADD COLUMN IF NOT EXISTS vencimiento_programado date,
  ADD COLUMN IF NOT EXISTS periodo_desde date,
  ADD COLUMN IF NOT EXISTS periodo_hasta date;

CREATE UNIQUE INDEX IF NOT EXISTS taller_gastos_periodo_monto_unique
  ON taller_gastos (empresa_id, plantilla_id, periodo_desde, periodo_hasta, monto)
  WHERE periodo_desde IS NOT NULL AND periodo_hasta IS NOT NULL;

CREATE OR REPLACE FUNCTION taller_avanzar_vencimiento_gasto()
RETURNS trigger
LANGUAGE plpgsql
SET search_path = public
AS $$
BEGIN
  UPDATE taller_gastos_recurrentes
  SET ultimo_vencimiento = NEW.vencimiento_programado
  WHERE id = NEW.plantilla_id
    AND empresa_id = NEW.empresa_id
    AND (ultimo_vencimiento IS NULL OR ultimo_vencimiento < NEW.vencimiento_programado);

  RETURN NEW;
END;
$$;

DROP TRIGGER IF EXISTS taller_gastos_avanzar_vencimiento ON taller_gastos;
CREATE TRIGGER taller_gastos_avanzar_vencimiento
  AFTER INSERT ON taller_gastos
  FOR EACH ROW
  WHEN (NEW.vencimiento_programado IS NOT NULL AND NEW.plantilla_id IS NOT NULL)
  EXECUTE FUNCTION taller_avanzar_vencimiento_gasto();
