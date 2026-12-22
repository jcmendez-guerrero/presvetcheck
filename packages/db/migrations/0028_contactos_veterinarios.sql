-- Migración 0028: veterinarios y clínicas como proveedores en Siweb360 (specs/027). Solo añade columnas y tablas. La
-- clave de las fichas antiguas se rellena al llegar una receta suya: dos escritas de otra forma harían fallar el índice.
ALTER TABLE "veterinario"
  ADD COLUMN IF NOT EXISTS "clave" text,
  ADD COLUMN IF NOT EXISTS "ultima_receta" date,
  ADD COLUMN IF NOT EXISTS "siweb_contact_id" integer,
  ADD COLUMN IF NOT EXISTS "siweb_creado_por_app" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "siweb_estado" text DEFAULT 'sin_registrar' NOT NULL,
  ADD COLUMN IF NOT EXISTS "siweb_motivo" text,
  ADD COLUMN IF NOT EXISTS "siweb_copia" jsonb,
  ADD COLUMN IF NOT EXISTS "siweb_leido_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "siweb_notas_at" timestamp with time zone,
  ADD COLUMN IF NOT EXISTS "siweb_notas_pendientes" boolean DEFAULT false NOT NULL,
  ADD COLUMN IF NOT EXISTS "siweb_revision" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "veterinario_clave_index" ON "veterinario" USING btree ("clave");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "veterinario_siweb_contact_id_index" ON "veterinario" USING btree ("siweb_contact_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "clinica" (
  "id" uuid PRIMARY KEY NOT NULL,
  "nombre" text NOT NULL,
  "nombre_clave" text NOT NULL,
  "cif" text,
  "direccion" text,
  "ciudad" text,
  "provincia" text,
  "codigo_postal" text,
  "telefono" text,
  "email" text,
  "siweb_contact_id" integer,
  "siweb_creado_por_app" boolean DEFAULT false NOT NULL,
  "siweb_estado" text DEFAULT 'sin_registrar' NOT NULL,
  "siweb_motivo" text,
  "siweb_copia" jsonb,
  "siweb_leido_at" timestamp with time zone,
  "siweb_notas_at" timestamp with time zone,
  "siweb_notas_pendientes" boolean DEFAULT false NOT NULL,
  "siweb_revision" integer DEFAULT 0 NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "clinica_nombre_clave_index" ON "clinica" USING btree ("nombre_clave");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "clinica_cif_index" ON "clinica" USING btree ("cif");
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "clinica_siweb_contact_id_index" ON "clinica" USING btree ("siweb_contact_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "veterinario_clinica" (
  "id" uuid PRIMARY KEY NOT NULL,
  "veterinario_id" uuid NOT NULL REFERENCES "veterinario"("id") ON DELETE CASCADE,
  "clinica_id" uuid NOT NULL REFERENCES "clinica"("id"),
  "desde" date NOT NULL,
  "hasta" date,
  "origen" text NOT NULL,
  "receta_id" uuid REFERENCES "receta"("id") ON DELETE SET NULL,
  "creada_por" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "veterinario_clinica_fechas_check" CHECK ("hasta" IS NULL OR "hasta" >= "desde")
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "veterinario_clinica_vigente" ON "veterinario_clinica" USING btree ("veterinario_id", "clinica_id") WHERE "hasta" IS NULL;
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "veterinario_clinica_clinica_id_index" ON "veterinario_clinica" USING btree ("clinica_id");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contacto_diferencia" (
  "id" uuid PRIMARY KEY NOT NULL,
  "entidad" text NOT NULL,
  "entidad_id" uuid NOT NULL,
  "campo" text NOT NULL,
  "valor_conocido" text,
  "valor_nuevo" text NOT NULL,
  "valor_clave" text NOT NULL,
  "clinica_id" uuid REFERENCES "clinica"("id") ON DELETE CASCADE,
  "origen" text NOT NULL,
  "receta_id" uuid REFERENCES "receta"("id") ON DELETE SET NULL,
  "estado" text DEFAULT 'abierta' NOT NULL,
  "decision" text,
  "resuelta_por" text,
  "resuelta_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "contacto_diferencia_abierta" ON "contacto_diferencia" USING btree ("entidad", "entidad_id", "campo", "valor_clave") WHERE "estado" = 'abierta';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacto_diferencia_estado_index" ON "contacto_diferencia" USING btree ("estado");
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "contacto_conciliacion" (
  "id" uuid PRIMARY KEY NOT NULL,
  "origen" text NOT NULL,
  "iniciada_por" text NOT NULL,
  "inicio" timestamp with time zone NOT NULL,
  "fin" timestamp with time zone,
  "estado" text NOT NULL,
  "resumen" jsonb
);
--> statement-breakpoint
CREATE UNIQUE INDEX IF NOT EXISTS "contacto_conciliacion_en_curso" ON "contacto_conciliacion" USING btree ("estado") WHERE "estado" = 'en_curso';
--> statement-breakpoint
CREATE INDEX IF NOT EXISTS "contacto_conciliacion_inicio_index" ON "contacto_conciliacion" USING btree ("inicio");
