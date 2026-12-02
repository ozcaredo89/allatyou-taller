ALTER TABLE taller_chat_sesiones
  ADD COLUMN IF NOT EXISTS ingreso_id uuid REFERENCES taller_ingresos(id) ON DELETE SET NULL;

ALTER TABLE taller_ingresos ALTER COLUMN kilometraje DROP NOT NULL;
