-- Migración 0028: espera de pedido por línea de receta (specs/024). Solo añade; se puede repetir.
ALTER TABLE "receta_linea" ADD COLUMN IF NOT EXISTS "espera_desde" timestamp with time zone;
--> statement-breakpoint
ALTER TABLE "receta_linea" ADD COLUMN IF NOT EXISTS "espera_descartada_at" timestamp with time zone;
--> statement-breakpoint
-- Recupera las recetas que ya estaban esperando sin que ninguna pantalla las mostrara.
UPDATE "receta_linea" l SET "espera_desde" = l."updated_at"
  FROM "receta" r
  WHERE r."id" = l."receta_id" AND r."origen" <> 'manual'
    AND l."estado" = 'PENDIENTE' AND l."decision" = 'PEDIR' AND l."espera_desde" IS NULL;
