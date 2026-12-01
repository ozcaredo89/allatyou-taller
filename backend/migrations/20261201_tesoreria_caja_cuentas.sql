ALTER TABLE taller_empresas ADD COLUMN IF NOT EXISTS caja_desde date;
CREATE OR REPLACE FUNCTION caja_hoy(p_empresa uuid,p_instante timestamptz DEFAULT now()) RETURNS date
LANGUAGE sql STABLE SECURITY DEFINER SET search_path=public,pg_temp AS $$
 SELECT (p_instante AT TIME ZONE timezone)::date FROM taller_empresas WHERE id=p_empresa
$$;
CREATE TABLE IF NOT EXISTS taller_cuentas_dinero (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL REFERENCES taller_empresas(id) ON DELETE CASCADE,
  nombre text NOT NULL CHECK (btrim(nombre) <> ''),
  tipo text NOT NULL CHECK (tipo IN ('efectivo','banco','billetera','otro')),
  titular text,
  saldo_inicial numeric(14,2) NOT NULL DEFAULT 0 CHECK (saldo_inicial::text NOT IN ('NaN','Infinity','-Infinity')),
  fecha_saldo_inicial date NOT NULL,
  color text,
  icono text,
  orden integer NOT NULL DEFAULT 0,
  es_predeterminada boolean NOT NULL DEFAULT false,
  activa boolean NOT NULL DEFAULT true,
  created_at timestamptz NOT NULL DEFAULT now(),
  UNIQUE (empresa_id, nombre),
  UNIQUE (empresa_id, id)
);
CREATE UNIQUE INDEX IF NOT EXISTS taller_cuentas_predeterminada
  ON taller_cuentas_dinero(empresa_id) WHERE es_predeterminada AND activa;

CREATE TABLE IF NOT EXISTS taller_movimientos_dinero (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  empresa_id uuid NOT NULL,
  cuenta_id uuid NOT NULL,
  tipo text NOT NULL CHECK (tipo IN ('entrada','salida')),
  monto numeric(14,2) NOT NULL CHECK (monto > 0 AND monto::text NOT IN ('NaN','Infinity')),
  fecha date NOT NULL,
  concepto text NOT NULL CHECK (btrim(concepto) <> ''),
  notas text,
  origen text NOT NULL CHECK (origen IN ('pago_orden','gasto','transferencia','ajuste','manual','liquidacion','venta_mostrador')),
  ingreso_id uuid,
  gasto_id uuid,
  inventario_id uuid UNIQUE,
  transferencia_id uuid,
  operacion_id uuid,
  creado_por text,
  anulado boolean NOT NULL DEFAULT false,
  anulado_motivo text,
  anulado_at timestamptz,
  created_at timestamptz NOT NULL DEFAULT now(),
  FOREIGN KEY (empresa_id, cuenta_id) REFERENCES taller_cuentas_dinero(empresa_id, id) ON DELETE CASCADE
);
CREATE INDEX IF NOT EXISTS taller_dinero_cuenta_fecha ON taller_movimientos_dinero(empresa_id, cuenta_id, fecha DESC);
CREATE INDEX IF NOT EXISTS taller_dinero_ingreso ON taller_movimientos_dinero(empresa_id, ingreso_id);
CREATE INDEX IF NOT EXISTS taller_dinero_gasto ON taller_movimientos_dinero(empresa_id, gasto_id);
CREATE UNIQUE INDEX IF NOT EXISTS taller_dinero_operacion_manual
  ON taller_movimientos_dinero(empresa_id, operacion_id, tipo)
  WHERE operacion_id IS NOT NULL AND origen IN ('manual','transferencia','ajuste');
CREATE INDEX IF NOT EXISTS taller_dinero_operacion ON taller_movimientos_dinero(empresa_id, ingreso_id, operacion_id);
ALTER TABLE taller_cuentas_dinero ENABLE ROW LEVEL SECURITY;
ALTER TABLE taller_movimientos_dinero ENABLE ROW LEVEL SECURITY;
REVOKE ALL ON taller_cuentas_dinero, taller_movimientos_dinero FROM PUBLIC, anon, authenticated;
GRANT SELECT, INSERT, UPDATE ON taller_cuentas_dinero, taller_movimientos_dinero TO service_role;

ALTER TABLE taller_ingresos
  ADD COLUMN IF NOT EXISTS entregado_at timestamptz,
  ADD COLUMN IF NOT EXISTS estado_pago text CHECK (estado_pago IN ('pendiente','parcial','pagado')),
  ADD COLUMN IF NOT EXISTS total_pagado numeric(14,2) NOT NULL DEFAULT 0,
  ADD COLUMN IF NOT EXISTS fecha_pago timestamptz,
  ADD COLUMN IF NOT EXISTS notas_pago text;
ALTER TABLE taller_gastos
  ADD COLUMN IF NOT EXISTS cuenta_id uuid,
  ADD COLUMN IF NOT EXISTS caja_creado_por text;
DO $$ BEGIN
 IF NOT EXISTS (SELECT 1 FROM pg_constraint WHERE conrelid='taller_gastos'::regclass AND conname='taller_gastos_cuenta_empresa_fk') THEN
   ALTER TABLE taller_gastos ADD CONSTRAINT taller_gastos_cuenta_empresa_fk
     FOREIGN KEY (empresa_id,cuenta_id) REFERENCES taller_cuentas_dinero(empresa_id,id);
 END IF;
END $$;

CREATE OR REPLACE FUNCTION caja_fijar_inicio(p_empresa uuid,p_fecha date) RETURNS date
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE anterior date;
BEGIN
 SELECT caja_desde INTO STRICT anterior FROM taller_empresas WHERE id=p_empresa FOR UPDATE;
 IF anterior IS NULL OR p_fecha IS NULL OR p_fecha>caja_hoy(p_empresa) THEN
   RAISE EXCEPTION 'caja_fecha_invalida' USING ERRCODE='22023';
 END IF;
 IF anterior IS DISTINCT FROM p_fecha THEN
   PERFORM id FROM taller_cuentas_dinero WHERE empresa_id=p_empresa ORDER BY id FOR UPDATE;
   IF EXISTS (SELECT 1 FROM taller_movimientos_dinero WHERE empresa_id=p_empresa)
   THEN
     RAISE EXCEPTION 'caja_corte_bloqueado' USING ERRCODE='22023';
   END IF;
   UPDATE taller_cuentas_dinero SET fecha_saldo_inicial=greatest(fecha_saldo_inicial,p_fecha) WHERE empresa_id=p_empresa;
   UPDATE taller_empresas SET caja_desde=p_fecha WHERE id=p_empresa;
   UPDATE taller_ingresos i SET estado_pago=CASE
     WHEN (i.entregado_at AT TIME ZONE e.timezone)::date>=p_fecha THEN 'pendiente' ELSE NULL END
   FROM taller_empresas e WHERE e.id=p_empresa AND i.empresa_id=e.id AND i.estado='entregado'
     AND i.entregado_at >= (SELECT min(created_at) FROM taller_cuentas_dinero WHERE empresa_id=p_empresa);
 END IF;
 RETURN p_fecha;
END $$;

CREATE OR REPLACE FUNCTION caja_total(p_items jsonb) RETURNS numeric
LANGUAGE sql IMMUTABLE SET search_path = public, pg_temp AS $$
  SELECT round(coalesce(sum(CASE WHEN i->>'total' ~ '^-?[0-9]+([.][0-9]+)?$' THEN (i->>'total')::numeric ELSE 0 END), 0), 2)
  FROM jsonb_array_elements(CASE WHEN jsonb_typeof(p_items) = 'array' THEN p_items ELSE '[]' END) i
$$;

CREATE OR REPLACE VIEW taller_cuentas_saldos AS
  SELECT c.*, c.saldo_inicial + coalesce(sum(
    CASE WHEN m.tipo = 'entrada' THEN m.monto ELSE -m.monto END
  ), 0) AS saldo
  FROM taller_cuentas_dinero c LEFT JOIN taller_movimientos_dinero m
    ON m.empresa_id = c.empresa_id AND m.cuenta_id = c.id AND NOT m.anulado
    AND m.fecha >= c.fecha_saldo_inicial
  GROUP BY c.id;

CREATE OR REPLACE VIEW taller_caja_movimientos AS
  SELECT m.*, c.nombre AS cuenta, v.placa,
    c.saldo_inicial + sum(CASE WHEN m.anulado OR m.fecha < c.fecha_saldo_inicial THEN 0
      WHEN m.tipo = 'entrada' THEN m.monto ELSE -m.monto END)
    OVER (PARTITION BY m.empresa_id, m.cuenta_id ORDER BY m.fecha, m.created_at, m.id) AS saldo_acumulado
  FROM taller_movimientos_dinero m
  JOIN taller_cuentas_dinero c ON c.empresa_id = m.empresa_id AND c.id = m.cuenta_id
  LEFT JOIN taller_ingresos i ON i.empresa_id = m.empresa_id AND i.id = m.ingreso_id
  LEFT JOIN taller_vehiculos v ON v.empresa_id = i.empresa_id AND v.id = i.vehiculo_id;

CREATE OR REPLACE VIEW taller_caja_por_cobrar AS
  SELECT i.empresa_id, i.id, v.placa, caja_total(i.items_factura) - i.total_pagado AS pendiente
  FROM taller_ingresos i LEFT JOIN taller_vehiculos v ON v.empresa_id = i.empresa_id AND v.id = i.vehiculo_id
  WHERE i.estado = 'entregado' AND i.estado_pago <> 'pagado' AND caja_total(i.items_factura) > i.total_pagado;

REVOKE ALL ON taller_cuentas_saldos, taller_caja_movimientos, taller_caja_por_cobrar FROM PUBLIC, anon, authenticated;
GRANT SELECT ON taller_cuentas_saldos, taller_caja_movimientos, taller_caja_por_cobrar TO service_role;

CREATE OR REPLACE FUNCTION caja_resumen(p_empresa uuid, p_desde date, p_hasta date, p_cuenta uuid) RETURNS jsonb
LANGUAGE sql STABLE SET search_path = public, pg_temp AS $$
  SELECT jsonb_build_object(
    'entradas', coalesce(sum(monto) FILTER (WHERE tipo = 'entrada'), 0),
    'salidas', coalesce(sum(monto) FILTER (WHERE tipo = 'salida'), 0))
  FROM taller_movimientos_dinero
  WHERE empresa_id = p_empresa AND NOT anulado AND origen <> 'transferencia'
    AND (p_desde IS NULL OR fecha >= p_desde) AND (p_hasta IS NULL OR fecha <= p_hasta)
    AND (p_cuenta IS NULL OR cuenta_id = p_cuenta)
$$;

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
    INSERT INTO taller_cuentas_dinero (empresa_id,nombre,tipo,titular,saldo_inicial,fecha_saldo_inicial,color,icono,orden,es_predeterminada)
      VALUES (p_empresa,btrim(cuenta.nombre),cuenta.tipo,cuenta.titular,cuenta.saldo_inicial,cuenta.fecha_saldo_inicial,
        cuenta.color,cuenta.icono,cuenta.orden,cuenta.es_predeterminada OR NOT EXISTS (
          SELECT 1 FROM taller_cuentas_dinero WHERE empresa_id = p_empresa AND activa))
      RETURNING * INTO cuenta;
  ELSE
    UPDATE taller_cuentas_dinero SET nombre=btrim(cuenta.nombre),tipo=cuenta.tipo,titular=cuenta.titular,
      saldo_inicial=cuenta.saldo_inicial,fecha_saldo_inicial=cuenta.fecha_saldo_inicial,color=cuenta.color,icono=cuenta.icono,
      orden=cuenta.orden,es_predeterminada=cuenta.es_predeterminada AND cuenta.activa,activa=cuenta.activa
    WHERE empresa_id=p_empresa AND id=p_id RETURNING * INTO cuenta;
  END IF;
  RETURN cuenta;
END $$;

CREATE OR REPLACE FUNCTION caja_validar_cuenta(p_empresa uuid, p_cuenta uuid, p_fecha date) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
BEGIN
  PERFORM 1 FROM taller_cuentas_dinero
    WHERE empresa_id = p_empresa AND id = p_cuenta AND activa AND fecha_saldo_inicial <= p_fecha
    AND EXISTS (SELECT 1 FROM taller_empresas e WHERE e.id=p_empresa AND e.caja_desde<=p_fecha) FOR SHARE;
  IF NOT FOUND THEN RAISE EXCEPTION 'caja_seleccionar_cuenta' USING ERRCODE = '22023'; END IF;
END $$;

CREATE OR REPLACE FUNCTION caja_gasto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path = public, pg_temp AS $$
BEGIN
  IF TG_OP = 'UPDATE' THEN
    IF (NEW.empresa_id,NEW.cuenta_id,NEW.fecha,NEW.monto,NEW.descripcion,NEW.notas)
      IS NOT DISTINCT FROM (OLD.empresa_id,OLD.cuenta_id,OLD.fecha,OLD.monto,OLD.descripcion,OLD.notas) THEN RETURN NEW; END IF;
    IF (NEW.empresa_id,NEW.cuenta_id,NEW.fecha,NEW.monto) IS NOT DISTINCT FROM (OLD.empresa_id,OLD.cuenta_id,OLD.fecha,OLD.monto) THEN
      UPDATE taller_movimientos_dinero SET concepto=NEW.descripcion, notas=NEW.notas
        WHERE empresa_id=OLD.empresa_id AND gasto_id=OLD.id AND NOT anulado;
      RETURN NEW;
    END IF;
  END IF;
  IF TG_OP <> 'INSERT' THEN
    IF TG_OP = 'UPDATE' THEN
      PERFORM id FROM taller_cuentas_dinero WHERE empresa_id=OLD.empresa_id AND id IN (OLD.cuenta_id, NEW.cuenta_id)
        ORDER BY id FOR SHARE;
    ELSE
      PERFORM id FROM taller_cuentas_dinero WHERE empresa_id=OLD.empresa_id AND id=OLD.cuenta_id FOR SHARE;
    END IF;
    UPDATE taller_movimientos_dinero SET anulado=true, anulado_at=now(),
      anulado_motivo=CASE WHEN TG_OP='DELETE' THEN 'gasto_eliminado' ELSE 'gasto_editado' END
      WHERE empresa_id=OLD.empresa_id AND gasto_id=OLD.id AND NOT anulado;
    IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  END IF;
  IF NEW.cuenta_id IS NOT NULL THEN
    PERFORM caja_validar_cuenta(NEW.empresa_id, NEW.cuenta_id, NEW.fecha);
    INSERT INTO taller_movimientos_dinero (empresa_id,cuenta_id,tipo,monto,fecha,concepto,notas,origen,gasto_id,creado_por)
      VALUES (NEW.empresa_id,NEW.cuenta_id,'salida',NEW.monto,NEW.fecha,NEW.descripcion,NEW.notas,'gasto',NEW.id,
        coalesce(NEW.caja_creado_por, nullif(current_setting('app.caja_usuario', true), '')));
  END IF;
  RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS caja_gasto ON taller_gastos;
CREATE TRIGGER caja_gasto AFTER INSERT OR UPDATE OR DELETE ON taller_gastos FOR EACH ROW EXECUTE FUNCTION caja_gasto();

CREATE OR REPLACE FUNCTION caja_estado_pago() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE total numeric:=caja_total(NEW.items_factura); inicio date; zona text;
BEGIN
 IF NEW.estado='entregado' AND (TG_OP='INSERT' OR OLD.estado IS DISTINCT FROM 'entregado') THEN
   NEW.entregado_at:=now();
   SELECT caja_desde,timezone INTO inicio,zona FROM taller_empresas WHERE id=NEW.empresa_id FOR SHARE;
   IF inicio IS NOT NULL AND (NEW.entregado_at AT TIME ZONE zona)::date>=inicio THEN
     NEW.estado_pago:='pendiente';
   END IF;
 END IF;
 IF NEW.estado_pago IS NOT NULL THEN
   NEW.estado_pago:=CASE WHEN NEW.total_pagado>0 AND NEW.total_pagado>=total THEN 'pagado'
     WHEN NEW.total_pagado>0 THEN 'parcial' ELSE 'pendiente' END;
 END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS caja_estado_pago ON taller_ingresos;
CREATE TRIGGER caja_estado_pago BEFORE INSERT OR UPDATE OF estado,items_factura,total_pagado ON taller_ingresos
 FOR EACH ROW EXECUTE FUNCTION caja_estado_pago();

CREATE OR REPLACE FUNCTION caja_actualizar_pago(p_empresa uuid, p_ingreso uuid) RETURNS void
LANGUAGE sql SET search_path = public, pg_temp AS $$
  UPDATE taller_ingresos i SET total_pagado = m.total, fecha_pago = m.fecha
  FROM (SELECT coalesce(sum(monto),0) total, max(created_at) fecha FROM taller_movimientos_dinero
    WHERE empresa_id=p_empresa AND ingreso_id=p_ingreso AND origen='pago_orden' AND NOT anulado) m
  WHERE i.empresa_id=p_empresa AND i.id=p_ingreso
$$;

CREATE OR REPLACE FUNCTION caja_abonar(p_empresa uuid, p_ingreso uuid, p_pagos jsonb, p_notas text, p_usuario text, p_operacion uuid)
RETURNS void LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE
  orden taller_ingresos;
  pago record;
  hoy date := caja_hoy(p_empresa);
  importe numeric := 0;
BEGIN
  SELECT * INTO STRICT orden FROM taller_ingresos WHERE empresa_id=p_empresa AND id=p_ingreso FOR UPDATE;
  IF p_operacion IS NOT NULL AND EXISTS (SELECT 1 FROM taller_movimientos_dinero
    WHERE empresa_id=p_empresa AND ingreso_id=p_ingreso AND operacion_id=p_operacion) THEN RETURN; END IF;
  IF orden.estado <> 'entregado' OR orden.estado_pago IS NULL OR p_pagos IS NULL OR jsonb_typeof(p_pagos) <> 'array' THEN
    RAISE EXCEPTION 'Caja: pago inválido' USING ERRCODE='22023';
  END IF;
  IF jsonb_array_length(p_pagos) NOT BETWEEN 1 AND 50 THEN RAISE EXCEPTION 'Caja: agrega una cuenta' USING ERRCODE='22023'; END IF;
  FOR pago IN SELECT * FROM jsonb_to_recordset(p_pagos) AS x(cuenta_id uuid, monto numeric) ORDER BY cuenta_id LOOP
    IF pago.monto IS NULL OR pago.monto <= 0 OR pago.monto <> round(pago.monto,2) OR pago.monto::text IN ('Infinity','NaN') THEN
      RAISE EXCEPTION 'Caja: monto inválido' USING ERRCODE='22023';
    END IF;
    PERFORM caja_validar_cuenta(p_empresa,pago.cuenta_id,hoy);
    importe := importe + pago.monto;
  END LOOP;
  IF importe > caja_total(orden.items_factura) - orden.total_pagado THEN
    RAISE EXCEPTION 'Caja: el pago excede el saldo pendiente' USING ERRCODE='22023';
  END IF;
  INSERT INTO taller_movimientos_dinero (empresa_id,cuenta_id,tipo,monto,fecha,concepto,notas,origen,ingreso_id,creado_por,operacion_id)
    SELECT p_empresa,cuenta_id,'entrada',monto,hoy,'pago_orden',p_notas,'pago_orden',p_ingreso,p_usuario,p_operacion
    FROM jsonb_to_recordset(p_pagos) AS x(cuenta_id uuid, monto numeric);
  PERFORM caja_actualizar_pago(p_empresa,p_ingreso);
  UPDATE taller_ingresos SET notas_pago=coalesce(p_notas,notas_pago) WHERE empresa_id=p_empresa AND id=p_ingreso;
END $$;

CREATE OR REPLACE FUNCTION caja_cambiar_orden(p_empresa uuid,p_orden uuid,p_cambios jsonb,p_usuario text,
  p_estado_anterior text,p_version_anterior timestamptz,p_inventario boolean,p_pagos jsonb,p_notas text,p_operacion uuid,p_anular boolean,p_admin boolean)
RETURNS text[] LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE anterior taller_ingresos; siguiente taller_ingresos; asignaciones text; faltantes text[] := ARRAY[]::text[];
BEGIN
  SELECT * INTO STRICT anterior FROM taller_ingresos WHERE empresa_id=p_empresa AND id=p_orden FOR UPDATE;
  IF anterior.estado::text IS DISTINCT FROM p_estado_anterior OR anterior.updated_at IS DISTINCT FROM p_version_anterior THEN
    RAISE EXCEPTION 'La orden cambió. Actualiza la página antes de continuar.' USING ERRCODE='40001';
  END IF;
  siguiente := jsonb_populate_record(anterior,p_cambios);
  IF anterior.estado='entregado' AND siguiente.estado<>'entregado' AND anterior.total_pagado>0 AND NOT coalesce(p_admin,false) THEN
    RAISE EXCEPTION 'caja_reabrir_admin' USING ERRCODE='42501';
  END IF;
  IF anterior.estado='entregado' AND siguiente.estado<>'entregado' AND anterior.total_pagado>0 AND p_anular IS NULL THEN
    RAISE EXCEPTION 'Caja: confirma si deseas anular los pagos' USING ERRCODE='22023';
  END IF;
  IF p_inventario THEN
    faltantes := actualizar_orden_inventario_operativo(p_empresa,p_orden,p_cambios,p_usuario,p_estado_anterior,p_version_anterior);
  ELSE
    SELECT string_agg(format('%1$I = ($1).%1$I', k), ', ') INTO asignaciones FROM jsonb_object_keys(p_cambios) k;
    EXECUTE format('UPDATE taller_ingresos SET %s WHERE empresa_id=$2 AND id=$3',asignaciones) USING siguiente,p_empresa,p_orden;
  END IF;
  IF p_pagos IS NOT NULL AND p_pagos <> '[]'::jsonb AND anterior.estado <> 'entregado' THEN
    PERFORM caja_abonar(p_empresa,p_orden,p_pagos,p_notas,p_usuario,p_operacion);
  END IF;
  IF p_notas IS NOT NULL AND anterior.estado<>'entregado' AND siguiente.estado='entregado' THEN
    UPDATE taller_ingresos SET notas_pago=nullif(p_notas,'') WHERE empresa_id=p_empresa AND id=p_orden;
  END IF;
  IF p_anular AND anterior.estado='entregado' AND siguiente.estado<>'entregado' THEN
    PERFORM c.id FROM taller_cuentas_dinero c WHERE c.empresa_id=p_empresa AND EXISTS (
      SELECT 1 FROM taller_movimientos_dinero m WHERE m.empresa_id=p_empresa AND m.ingreso_id=p_orden
      AND m.cuenta_id=c.id AND NOT m.anulado) ORDER BY c.id FOR SHARE;
    UPDATE taller_movimientos_dinero SET anulado=true,anulado_at=now(),anulado_motivo='entrega_anulada'
      WHERE empresa_id=p_empresa AND ingreso_id=p_orden AND origen='pago_orden' AND NOT anulado;
    PERFORM caja_actualizar_pago(p_empresa,p_orden);
  END IF;
  RETURN faltantes;
END $$;

CREATE OR REPLACE FUNCTION caja_registrar_movimiento(p_empresa uuid,p_cuenta uuid,p_destino uuid,p_tipo text,
  p_monto numeric,p_concepto text,p_notas text,p_usuario text,p_operacion uuid,p_saldo_esperado numeric) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE hoy date := caja_hoy(p_empresa); diferencia numeric; saldo_actual numeric; grupo uuid;
BEGIN
  PERFORM c.id FROM taller_cuentas_dinero c
    WHERE c.empresa_id=p_empresa AND c.id IN (p_cuenta,p_destino) ORDER BY c.id FOR UPDATE;
  IF p_operacion IS NOT NULL AND EXISTS (SELECT 1 FROM taller_movimientos_dinero
    WHERE empresa_id=p_empresa AND operacion_id=p_operacion AND origen IN ('manual','ajuste','transferencia')) THEN RETURN; END IF;
  PERFORM caja_validar_cuenta(p_empresa,p_cuenta,hoy);
  IF p_monto IS NULL OR p_monto < 0 OR p_monto <> round(p_monto,2) OR p_monto::text IN ('NaN','Infinity') THEN
    RAISE EXCEPTION 'Caja: monto inválido' USING ERRCODE='22023';
  END IF;
  IF p_tipo='ajuste' THEN
    SELECT saldo INTO saldo_actual FROM taller_cuentas_saldos WHERE empresa_id=p_empresa AND id=p_cuenta;
    IF p_saldo_esperado IS NOT NULL AND saldo_actual <> p_saldo_esperado THEN
      RAISE EXCEPTION 'Caja: saldo cambió' USING ERRCODE='40001';
    END IF;
    diferencia := p_monto - saldo_actual;
    IF diferencia=0 THEN RETURN; END IF;
    IF nullif(btrim(p_notas), '') IS NULL THEN RAISE EXCEPTION 'Caja: agrega una nota' USING ERRCODE='22023'; END IF;
    INSERT INTO taller_movimientos_dinero (empresa_id,cuenta_id,tipo,monto,fecha,concepto,notas,origen,creado_por,operacion_id)
      VALUES (p_empresa,p_cuenta,CASE WHEN diferencia>0 THEN 'entrada' ELSE 'salida' END,
        abs(diferencia),hoy,'ajuste',p_notas,'ajuste',p_usuario,p_operacion);
  ELSIF p_tipo='transferencia' AND p_destino IS DISTINCT FROM p_cuenta AND p_monto>0 THEN
    PERFORM caja_validar_cuenta(p_empresa,p_destino,hoy);
    grupo := gen_random_uuid();
    INSERT INTO taller_movimientos_dinero (empresa_id,cuenta_id,tipo,monto,fecha,concepto,notas,origen,transferencia_id,creado_por,operacion_id)
      VALUES (p_empresa,p_cuenta,'salida',p_monto,hoy,'transferencia',p_notas,'transferencia',grupo,p_usuario,p_operacion),
             (p_empresa,p_destino,'entrada',p_monto,hoy,'transferencia',p_notas,'transferencia',grupo,p_usuario,p_operacion);
  ELSIF p_tipo IN ('entrada','salida') AND p_monto>0 AND nullif(btrim(p_concepto),'') IS NOT NULL THEN
    INSERT INTO taller_movimientos_dinero (empresa_id,cuenta_id,tipo,monto,fecha,concepto,notas,origen,creado_por,operacion_id)
      VALUES (p_empresa,p_cuenta,p_tipo,p_monto,hoy,btrim(p_concepto),p_notas,'manual',p_usuario,p_operacion);
  ELSE RAISE EXCEPTION 'Caja: movimiento inválido' USING ERRCODE='22023'; END IF;
END $$;

CREATE OR REPLACE FUNCTION caja_anular(p_empresa uuid,p_id uuid,p_motivo text) RETURNS void
LANGUAGE plpgsql SET search_path = public, pg_temp AS $$
DECLARE movimiento taller_movimientos_dinero;
BEGIN
  SELECT * INTO STRICT movimiento FROM taller_movimientos_dinero WHERE empresa_id=p_empresa AND id=p_id;
  IF nullif(btrim(p_motivo),'') IS NULL OR movimiento.origen IN ('gasto','venta_mostrador') THEN
    RAISE EXCEPTION 'Caja: motivo o movimiento inválido' USING ERRCODE='22023';
  END IF;
  IF movimiento.ingreso_id IS NOT NULL THEN
    PERFORM 1 FROM taller_ingresos WHERE empresa_id=p_empresa AND id=movimiento.ingreso_id FOR UPDATE;
  END IF;
  PERFORM c.id FROM taller_cuentas_dinero c WHERE c.empresa_id=p_empresa AND EXISTS (
    SELECT 1 FROM taller_movimientos_dinero m WHERE m.empresa_id=p_empresa AND m.cuenta_id=c.id
    AND (m.id=p_id OR m.transferencia_id=movimiento.transferencia_id)) ORDER BY c.id FOR SHARE;
  UPDATE taller_movimientos_dinero SET anulado=true,anulado_at=now(),anulado_motivo=btrim(p_motivo)
    WHERE empresa_id=p_empresa AND NOT anulado AND (id=p_id OR transferencia_id=movimiento.transferencia_id);
  IF movimiento.ingreso_id IS NOT NULL THEN PERFORM caja_actualizar_pago(p_empresa,movimiento.ingreso_id); END IF;
END $$;

CREATE OR REPLACE FUNCTION caja_preparar_gasto() RETURNS trigger
LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,pg_temp AS $$
DECLARE inicio date; hoy date;
BEGIN
 SELECT caja_desde INTO inicio FROM taller_empresas WHERE id=NEW.empresa_id FOR SHARE;
 IF inicio IS NULL THEN NEW.cuenta_id:=NULL; RETURN NEW; END IF;
 hoy:=caja_hoy(NEW.empresa_id);
 IF current_setting('app.caja_compra',true)='si' THEN
   NEW.fecha:=hoy;
   NEW.cuenta_id:=nullif(current_setting('app.caja_cuenta_compra',true),'')::uuid;
 END IF;
 IF NEW.fecha>hoy THEN RAISE EXCEPTION 'caja_fecha_invalida' USING ERRCODE='22023'; END IF;
 IF current_setting('app.caja_liquidacion',true)='si' THEN
   NEW.cuenta_id:=nullif(current_setting('app.caja_cuenta_compra',true),'')::uuid;
 END IF;
 IF NEW.fecha<inicio THEN NEW.cuenta_id:=NULL;
 ELSE PERFORM caja_validar_cuenta(NEW.empresa_id,NEW.cuenta_id,NEW.fecha); END IF;
 RETURN NEW;
END $$;
DROP TRIGGER IF EXISTS caja_preparar_gasto ON taller_gastos;
CREATE TRIGGER caja_preparar_gasto BEFORE INSERT OR UPDATE OF fecha,cuenta_id,monto ON taller_gastos
 FOR EACH ROW EXECUTE FUNCTION caja_preparar_gasto();

CREATE OR REPLACE FUNCTION caja_movimiento_inventario(p_empresa uuid,p_item uuid,p_tipo text,p_datos jsonb,p_usuario text)
RETURNS jsonb LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
 movimiento jsonb; inicio date; hoy date; cuenta uuid; monto numeric; identificador uuid;
 compra boolean := p_tipo='ENTRADA' AND coalesce((p_datos->>'registrar_gasto')::boolean,false);
 compra_anterior text := current_setting('app.caja_compra',true);
 cuenta_anterior text := current_setting('app.caja_cuenta_compra',true);
 usuario_anterior text := current_setting('app.caja_usuario',true);
BEGIN
 SELECT caja_desde INTO STRICT inicio FROM taller_empresas WHERE id=p_empresa FOR SHARE;
 hoy:=caja_hoy(p_empresa);
 IF compra THEN
   PERFORM set_config('app.caja_compra','si',true);
   PERFORM set_config('app.caja_cuenta_compra',coalesce(p_datos->>'cuenta_id',''),true);
   PERFORM set_config('app.caja_usuario',coalesce(p_usuario,''),true);
 END IF;
 SELECT to_jsonb(m) INTO movimiento FROM registrar_movimiento_inventario(p_empresa,p_item,p_tipo,p_datos,p_usuario) m;
 IF compra THEN
   PERFORM set_config('app.caja_compra',coalesce(compra_anterior,''),true);
   PERFORM set_config('app.caja_cuenta_compra',coalesce(cuenta_anterior,''),true);
   PERFORM set_config('app.caja_usuario',coalesce(usuario_anterior,''),true);
 END IF;
 identificador:=(movimiento->>'id')::uuid;
 monto:=coalesce((movimiento->>'importe_venta')::numeric,round(-(movimiento->>'cantidad')::numeric*(movimiento->>'precio_unitario')::numeric,2));
 IF inicio IS NOT NULL AND p_tipo='SALIDA_VENTA' AND monto>0 AND (movimiento->>'created_at')::timestamptz=now() AND NOT EXISTS (
   SELECT 1 FROM taller_movimientos_dinero WHERE empresa_id=p_empresa AND inventario_id=identificador) THEN
   cuenta:=(p_datos->>'cuenta_id')::uuid;
   PERFORM caja_validar_cuenta(p_empresa,cuenta,hoy);
   INSERT INTO taller_movimientos_dinero(empresa_id,cuenta_id,tipo,monto,fecha,concepto,origen,inventario_id,creado_por)
     VALUES(p_empresa,cuenta,'entrada',monto,hoy,'venta_mostrador','venta_mostrador',identificador,p_usuario);
 ELSIF p_tipo='ANULACION' THEN
   PERFORM c.id FROM taller_cuentas_dinero c JOIN taller_movimientos_dinero m
     ON m.empresa_id=c.empresa_id AND m.cuenta_id=c.id
     WHERE c.empresa_id=p_empresa AND m.inventario_id=(movimiento->>'anula_movimiento_id')::uuid FOR SHARE OF c;
   UPDATE taller_movimientos_dinero SET anulado=true,anulado_at=now(),anulado_motivo='venta_anulada'
    WHERE empresa_id=p_empresa AND inventario_id=(movimiento->>'anula_movimiento_id')::uuid AND NOT anulado;
 END IF;
 RETURN movimiento;
END $$;

CREATE OR REPLACE FUNCTION caja_liquidar_comisiones(p_empresa uuid,p_tecnico uuid,p_filas uuid[],p_fecha date,
  p_notas text,p_categoria uuid,p_lote uuid,p_cuenta uuid,p_usuario text) RETURNS uuid
LANGUAGE plpgsql SET search_path=public,pg_temp AS $$
DECLARE
  gasto uuid;
  liquidacion_anterior text := current_setting('app.caja_liquidacion',true);
  cuenta_anterior text := current_setting('app.caja_cuenta_compra',true);
  usuario_anterior text := current_setting('app.caja_usuario',true);
BEGIN
  PERFORM set_config('app.caja_liquidacion','si',true);
  PERFORM set_config('app.caja_cuenta_compra',coalesce(p_cuenta::text,''),true);
  PERFORM set_config('app.caja_usuario',coalesce(p_usuario,''),true);
  gasto := liquidar_comisiones_tecnico(p_empresa,p_tecnico,p_filas,coalesce(p_fecha,caja_hoy(p_empresa)),p_notas,p_categoria,p_lote);
  PERFORM set_config('app.caja_liquidacion',coalesce(liquidacion_anterior,''),true);
  PERFORM set_config('app.caja_cuenta_compra',coalesce(cuenta_anterior,''),true);
  PERFORM set_config('app.caja_usuario',coalesce(usuario_anterior,''),true);
  RETURN gasto;
END $$;

-- Las funciones con acceso al libro se ejecutan exclusivamente desde el backend.
DO $$
DECLARE funcion regprocedure;
BEGIN
  FOR funcion IN SELECT p.oid::regprocedure FROM pg_proc p JOIN pg_namespace n ON n.oid=p.pronamespace
    WHERE n.nspname='public' AND left(p.proname,5)='caja_'
  LOOP
    EXECUTE format('REVOKE ALL ON FUNCTION %s FROM PUBLIC, anon, authenticated',funcion);
    EXECUTE format('GRANT EXECUTE ON FUNCTION %s TO service_role',funcion);
  END LOOP;
END $$;
