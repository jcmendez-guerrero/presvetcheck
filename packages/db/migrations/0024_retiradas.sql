-- Migración 0024: retiradas de medicamentos con albarán (specs/018). Tablas de solo inserción; la anulación es una
-- fila nueva en retirada_anulacion. movimiento_justificacion admite AUTO_RETIRADA vinculado a una línea de retirada.
CREATE TABLE IF NOT EXISTS "retirada" (
  "id" uuid PRIMARY KEY NOT NULL,
  "anio" integer NOT NULL,
  "secuencia" integer NOT NULL,
  "numero" text NOT NULL,
  "fecha" date NOT NULL,
  "nota" text,
  "importacion_id" uuid REFERENCES "importacion"("id"),
  "creada_por" text NOT NULL,
  "confirmada_at" timestamp with time zone NOT NULL,
  CONSTRAINT "retirada_numero_unique" UNIQUE ("numero"),
  CONSTRAINT "retirada_anio_secuencia_unique" UNIQUE ("anio", "secuencia"),
  CONSTRAINT "retirada_secuencia_check" CHECK ("secuencia" > 0)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retirada_fecha_index" ON "retirada" USING btree ("fecha");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retirada_importacion_id_index" ON "retirada" USING btree ("importacion_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "retirada_linea" (
  "id" uuid PRIMARY KEY NOT NULL,
  "retirada_id" uuid NOT NULL REFERENCES "retirada"("id"),
  "numero" integer NOT NULL,
  "cn" text NOT NULL,
  "nregistro" text,
  "nombre" text NOT NULL,
  "lote" text NOT NULL,
  "caducidad" date NOT NULL,
  "unidades" integer NOT NULL,
  "motivo" text NOT NULL,
  "referencia_alerta" text,
  "nota" text,
  "distribuidor_id" uuid REFERENCES "distribuidor"("id"),
  "proveedor_texto" text,
  "origen_datos" text NOT NULL,
  "actualizar_stock" boolean NOT NULL,
  "aviso_stock" text,
  "stock_leido" integer,
  CONSTRAINT "retirada_linea_retirada_id_numero_unique" UNIQUE ("retirada_id", "numero"),
  CONSTRAINT "retirada_linea_unidades_check" CHECK ("unidades" > 0),
  CONSTRAINT "retirada_linea_motivo_check" CHECK ("motivo" IN
    ('CADUCADO', 'ALERTA_SANITARIA', 'DEVOLUCION_PROVEEDOR', 'ROTURA', 'ROBO_PERDIDA', 'OTRO')),
  CONSTRAINT "retirada_linea_alerta_check" CHECK
    ("motivo" <> 'ALERTA_SANITARIA' OR length(trim(coalesce("referencia_alerta", ''))) > 0),
  CONSTRAINT "retirada_linea_nota_check" CHECK ("motivo" <> 'OTRO' OR length(trim(coalesce("nota", ''))) > 0),
  CONSTRAINT "retirada_linea_origen_check" CHECK ("origen_datos" IN ('entradas', 'manual'))
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "retirada_linea_cn_lote_index" ON "retirada_linea" USING btree ("cn", "lote");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "retirada_anulacion" (
  "id" uuid PRIMARY KEY NOT NULL,
  "retirada_id" uuid NOT NULL REFERENCES "retirada"("id"),
  "motivo" text NOT NULL,
  "actor" text NOT NULL,
  "at" timestamp with time zone NOT NULL,
  "importacion_id" uuid,
  CONSTRAINT "retirada_anulacion_retirada_id_unique" UNIQUE ("retirada_id")
);
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" ADD COLUMN IF NOT EXISTS "retirada_linea_id" uuid REFERENCES "retirada_linea"("id");
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" DROP CONSTRAINT IF EXISTS "movimiento_justificacion_tipo_check";
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" ADD CONSTRAINT "movimiento_justificacion_tipo_check" CHECK (
  ("tipo" IN ('AUTO_RECEPCION', 'VINCULO_RECEPCION') AND "recepcion_linea_id" IS NOT NULL)
  OR ("tipo" IN ('AUTO_VENTA', 'VINCULO_DISPENSACION') AND "dispensacion_id" IS NOT NULL)
  OR ("tipo" = 'AUTO_RETIRADA' AND "retirada_linea_id" IS NOT NULL)
  OR ("tipo" = 'MOTIVO' AND "motivo" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "movimiento_justificacion_retirada_linea_id_index" ON "movimiento_justificacion" USING btree ("retirada_linea_id");
--> statement-breakpoint
CREATE TRIGGER retirada_append_only BEFORE UPDATE OR DELETE ON retirada
  FOR EACH ROW EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER retirada_no_truncate BEFORE TRUNCATE ON retirada
  FOR EACH STATEMENT EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER retirada_linea_append_only BEFORE UPDATE OR DELETE ON retirada_linea
  FOR EACH ROW EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER retirada_linea_no_truncate BEFORE TRUNCATE ON retirada_linea
  FOR EACH STATEMENT EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER retirada_anulacion_append_only BEFORE UPDATE OR DELETE ON retirada_anulacion
  FOR EACH ROW EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER retirada_anulacion_no_truncate BEFORE TRUNCATE ON retirada_anulacion
  FOR EACH STATEMENT EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
DO $$
DECLARE
  t text;
BEGIN
  IF NOT EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mmx_app') THEN
    RETURN;
  END IF;
  FOREACH t IN ARRAY ARRAY['retirada', 'retirada_linea', 'retirada_anulacion'] LOOP
    EXECUTE format('GRANT SELECT, INSERT ON public.%I TO mmx_app', t);
    EXECUTE format('REVOKE UPDATE, DELETE, TRUNCATE ON public.%I FROM mmx_app', t);
  END LOOP;
END $$;
