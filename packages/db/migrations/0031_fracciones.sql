-- Migración 0031: productos de fracción de Siweb360 y detalle de las salidas en fracción (specs/031). Solo añade.
CREATE TABLE IF NOT EXISTS "siweb_variante_formato" (
  "id" uuid PRIMARY KEY NOT NULL,
  "cn" text NOT NULL,
  "variant_id" integer NOT NULL,
  "product_id" integer,
  "sku" text,
  "nombre" text,
  "tipo" text NOT NULL,
  "formato" text,
  "contenido" integer,
  "metodo" text NOT NULL,
  "verificado_por" text NOT NULL,
  "verificado_at" timestamp with time zone NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "siweb_variante_formato_tipo_check" CHECK ("tipo" IN ('caja', 'fraccion')),
  CONSTRAINT "siweb_variante_formato_formato_check" CHECK ("tipo" = 'caja' OR "formato" IS NOT NULL),
  CONSTRAINT "siweb_variante_formato_contenido_check" CHECK ("contenido" IS NULL OR "contenido" > 0)
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "siweb_variante_formato_variant_id_index" ON "siweb_variante_formato" USING btree ("variant_id");
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "siweb_variante_formato_cn_index" ON "siweb_variante_formato" USING btree ("cn");
--> statement-breakpoint
ALTER TABLE "dispensacion" ADD COLUMN IF NOT EXISTS "fraccion" jsonb;
