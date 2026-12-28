-- Migración 0034: vincular un movimiento de Siweb360 a una salida importada (specs/035). Sin clave foránea, como los
-- demás vínculos: la retención borra la salida a los 5 años y la justificación se conserva.
ALTER TABLE "movimiento_justificacion" ADD COLUMN IF NOT EXISTS "salida_importada_id" uuid;
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" DROP CONSTRAINT IF EXISTS "movimiento_justificacion_tipo_check";
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" ADD CONSTRAINT "movimiento_justificacion_tipo_check" CHECK (
  ("tipo" IN ('AUTO_RECEPCION', 'VINCULO_RECEPCION') AND "recepcion_linea_id" IS NOT NULL)
  OR ("tipo" IN ('AUTO_VENTA', 'VINCULO_DISPENSACION') AND "dispensacion_id" IS NOT NULL)
  OR ("tipo" = 'AUTO_RETIRADA' AND "retirada_linea_id" IS NOT NULL)
  OR ("tipo" = 'VINCULO_SALIDA_IMPORTADA' AND "salida_importada_id" IS NOT NULL)
  OR ("tipo" = 'MOTIVO' AND "motivo" IS NOT NULL)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "movimiento_justificacion_salida_importada_id_index" ON "movimiento_justificacion" USING btree ("salida_importada_id");
