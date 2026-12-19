-- Migración 0025: un movimiento de Siweb360 puede cubrir varias líneas de retirada (specs/018, T087). La primera fila
-- es la principal y las demás apuntan a ella: sustituir la principal sustituye a todas. retirada_unidades son las
-- unidades del movimiento que corresponden a esa línea (null = todas las del movimiento).
ALTER TABLE "movimiento_justificacion" ADD COLUMN IF NOT EXISTS "retirada_unidades" integer CHECK ("retirada_unidades" > 0);
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" ADD COLUMN IF NOT EXISTS "principal_id" uuid REFERENCES "movimiento_justificacion"("id");
