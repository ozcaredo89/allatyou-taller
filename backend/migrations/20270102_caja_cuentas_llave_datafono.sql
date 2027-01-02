-- Agrega campo detalle (llave, teléfono o datáfono) y tipo datafono a taller_cuentas_dinero

ALTER TABLE taller_cuentas_dinero
  ADD COLUMN IF NOT EXISTS detalle text;

ALTER TABLE taller_cuentas_dinero
  DROP CONSTRAINT IF EXISTS taller_cuentas_dinero_tipo_check;
ALTER TABLE taller_cuentas_dinero
  ADD CONSTRAINT taller_cuentas_dinero_tipo_check
  CHECK (tipo IN ('efectivo','banco','billetera','datafono','otro'));

DROP VIEW IF EXISTS taller_cuentas_saldos;
CREATE VIEW taller_cuentas_saldos AS
  SELECT c.*, c.saldo_inicial + coalesce(sum(
    CASE WHEN m.tipo = 'entrada' THEN m.monto ELSE -m.monto END
  ), 0) AS saldo
  FROM taller_cuentas_dinero c LEFT JOIN taller_movimientos_dinero m
    ON m.empresa_id = c.empresa_id AND m.cuenta_id = c.id AND NOT m.anulado
    AND m.fecha >= c.fecha_saldo_inicial
  GROUP BY c.id;

REVOKE ALL ON taller_cuentas_saldos FROM PUBLIC, anon, authenticated;
GRANT SELECT ON taller_cuentas_saldos TO service_role;

CREATE OR REPLACE FUNCTION caja_guardar_cuenta(p_empresa uuid, p_id uuid, p_datos jsonb) RETURNS taller_cuentas_dinero
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE cuenta taller_cuentas_dinero; inicio date; hoy date;
BEGIN
  SELECT caja_desde INTO STRICT inicio FROM taller_empresas WHERE id=p_empresa FOR UPDATE;
  hoy:=caja_hoy(p_empresa);
  PERFORM id FROM taller_cuentas_dinero WHERE empresa_id = p_empresa ORDER BY id FOR UPDATE;
  IF coalesce((p_datos->>'es_predeterminada')::boolean, false) THEN
    UPDATE taller_cuentas_dinero SET es_predeterminada = false
    WHERE empresa_id = p_empresa AND es_predeterminada AND id IS DISTINCT FROM p_id;
  END IF;
  IF p_id IS NOT NULL THEN
    SELECT * INTO STRICT cuenta FROM taller_cuentas_dinero WHERE empresa_id = p_empresa AND id = p_id FOR UPDATE;
  ELSE
    cuenta := jsonb_populate_record(NULL::taller_cuentas_dinero, jsonb_build_object(
      'saldo_inicial', 0, 'fecha_saldo_inicial', hoy,
      'orden', 0, 'es_predeterminada', false, 'activa', true));
  END IF;
  cuenta := jsonb_populate_record(cuenta, p_datos);
  IF p_id IS NULL AND inicio IS NULL THEN
    inicio:=coalesce((p_datos->>'caja_desde')::date,hoy);
    IF inicio>hoy THEN RAISE EXCEPTION 'caja_fecha_invalida' USING ERRCODE='22023'; END IF;
    UPDATE taller_empresas SET caja_desde=inicio WHERE id=p_empresa;
  END IF;
  IF cuenta.fecha_saldo_inicial IS NULL OR cuenta.fecha_saldo_inicial NOT BETWEEN inicio AND hoy THEN
    RAISE EXCEPTION 'caja_fecha_invalida' USING ERRCODE='22023';
  END IF;
  IF p_id IS NULL THEN
    INSERT INTO taller_cuentas_dinero (empresa_id,nombre,tipo,titular,detalle,saldo_inicial,fecha_saldo_inicial,color,icono,orden,es_predeterminada)
      VALUES (p_empresa,btrim(cuenta.nombre),cuenta.tipo,nullif(btrim(cuenta.titular),''),nullif(btrim(cuenta.detalle),''),cuenta.saldo_inicial,cuenta.fecha_saldo_inicial,
        cuenta.color,cuenta.icono,cuenta.orden,cuenta.es_predeterminada OR NOT EXISTS (
          SELECT 1 FROM taller_cuentas_dinero WHERE empresa_id = p_empresa AND activa))
      RETURNING * INTO cuenta;
  ELSE
    UPDATE taller_cuentas_dinero SET nombre=btrim(cuenta.nombre),tipo=cuenta.tipo,titular=nullif(btrim(cuenta.titular),''),
      detalle=nullif(btrim(cuenta.detalle),''),saldo_inicial=cuenta.saldo_inicial,fecha_saldo_inicial=cuenta.fecha_saldo_inicial,
      color=cuenta.color,icono=cuenta.icono,orden=cuenta.orden,
      es_predeterminada=cuenta.es_predeterminada AND cuenta.activa,activa=cuenta.activa
    WHERE empresa_id=p_empresa AND id=p_id RETURNING * INTO cuenta;
  END IF;
  RETURN cuenta;
END $$;

REVOKE ALL ON FUNCTION caja_guardar_cuenta(uuid, uuid, jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION caja_guardar_cuenta(uuid, uuid, jsonb) TO service_role;
