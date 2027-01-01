-- Migración 0035: especies de destino según CIMAVet (specs/037). Solo añade: las salidas ya registradas no cambian.
ALTER TABLE "cimavet_maestra" ADD COLUMN IF NOT EXISTS "vigente" boolean DEFAULT true NOT NULL;
--> statement-breakpoint
ALTER TABLE "dispensacion" ADD COLUMN IF NOT EXISTS "especie_ids" integer[];
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "especie_conciliacion" (
  "id" uuid PRIMARY KEY NOT NULL,
  "seq" bigint GENERATED ALWAYS AS IDENTITY NOT NULL,
  "texto_norm" text NOT NULL,
  "especie_id" integer,
  "creado_por" text NOT NULL,
  "created_at" timestamp with time zone NOT NULL,
  CONSTRAINT "especie_conciliacion_texto_check" CHECK (length("texto_norm") BETWEEN 1 AND 200)
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "especie_conciliacion_texto_norm_seq_index" ON "especie_conciliacion" USING btree ("texto_norm", "seq");
--> statement-breakpoint
CREATE TRIGGER especie_conciliacion_append_only BEFORE UPDATE OR DELETE ON especie_conciliacion
  FOR EACH ROW EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER especie_conciliacion_no_truncate BEFORE TRUNCATE ON especie_conciliacion
  FOR EACH STATEMENT EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mmx_app') THEN
    GRANT SELECT, INSERT ON public.especie_conciliacion TO mmx_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON public.especie_conciliacion FROM mmx_app;
  END IF;
END $$;
