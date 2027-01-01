CREATE TABLE "cliente_api" (
  "app_id" uuid PRIMARY KEY NOT NULL,
  "clave" text NOT NULL,
  "nombre" text NOT NULL,
  "tipo" text NOT NULL,
  "responsable" text NOT NULL,
  "finalidad" text NOT NULL,
  "permisos" text[] DEFAULT '{}' NOT NULL,
  "limite_minuto" integer DEFAULT 120 NOT NULL,
  "activo" boolean DEFAULT true NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "cliente_api_clave_valida" CHECK ("clave" ~ '^[a-z0-9-]{3,40}$' AND "clave" <> 'desconocido'),
  CONSTRAINT "cliente_api_tipo_valido" CHECK ("tipo" IN ('agente', 'servicio')),
  CONSTRAINT "cliente_api_limite_valido" CHECK ("limite_minuto" BETWEEN 1 AND 1000)
);
--> statement-breakpoint
CREATE UNIQUE INDEX "cliente_api_clave_index" ON "cliente_api" USING btree ("clave");
--> statement-breakpoint
CREATE TABLE "acceso_api" (
  "id" uuid PRIMARY KEY NOT NULL,
  "at" timestamp with time zone NOT NULL,
  "origen" text NOT NULL,
  "cliente" text,
  "persona" text,
  "operacion" text NOT NULL,
  "entidad_id" text,
  "estado" integer NOT NULL,
  "datos_titular" boolean NOT NULL,
  CONSTRAINT "acceso_api_origen_valido" CHECK ("origen" IN ('persona', 'agente', 'servicio'))
);
--> statement-breakpoint
CREATE INDEX "acceso_api_cliente_at_index" ON "acceso_api" USING btree ("cliente","at");
--> statement-breakpoint
CREATE INDEX "acceso_api_entidad_id_index" ON "acceso_api" USING btree ("entidad_id");
--> statement-breakpoint
CREATE INDEX "acceso_api_at_index" ON "acceso_api" USING btree ("at");
--> statement-breakpoint
CREATE TABLE "idempotencia_api" (
  "cliente" text NOT NULL,
  "persona" text DEFAULT '' NOT NULL,
  "clave" text NOT NULL,
  "huella" text NOT NULL,
  "estado" integer,
  "respuesta" jsonb,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "idempotencia_api_cliente_persona_clave_pk" PRIMARY KEY("cliente","persona","clave")
);
--> statement-breakpoint
ALTER TABLE "recepcion" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
ALTER TABLE "pedido_pendiente" ADD COLUMN "version" integer DEFAULT 0 NOT NULL;
--> statement-breakpoint
-- El rastro de acceso es de solo inserción. El único borrado admitido es el de la retención de 1 año, como en el
-- asistente (migración 0016): la sesión activa mmx.purga_retencion y la fila tiene más de 1 año según el servidor.
CREATE OR REPLACE FUNCTION mmx_acceso_api_solo_insercion() RETURNS trigger AS $$
BEGIN
  IF TG_OP = 'DELETE' AND coalesce(current_setting('mmx.purga_retencion', true), '') = 'on'
      AND OLD.at < now() - interval '1 year' THEN
    RETURN OLD;
  END IF;
  RAISE EXCEPTION 'La tabla % es de solo inserción', TG_TABLE_NAME USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER acceso_api_solo_insercion BEFORE UPDATE OR DELETE ON acceso_api
  FOR EACH ROW EXECUTE FUNCTION mmx_acceso_api_solo_insercion();
--> statement-breakpoint
CREATE TRIGGER acceso_api_no_truncate BEFORE TRUNCATE ON acceso_api
  FOR EACH STATEMENT EXECUTE FUNCTION mmx_acceso_api_solo_insercion();
--> statement-breakpoint
-- El borrado de accesos lo filtra el trigger (solo retención). Un cliente se da de baja con activo = false.
DO $$
BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mmx_app') THEN
    REVOKE UPDATE, TRUNCATE ON acceso_api FROM mmx_app;
    REVOKE DELETE, TRUNCATE ON cliente_api FROM mmx_app;
  END IF;
END $$;
