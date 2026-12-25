-- Migración 0031: informe anual de existencias (specs/030, ADR-23). La preparación y sus líneas admiten cambios; las
-- versiones definitivas (informe_anual) son de solo inserción. No inserta datos del establecimiento.
CREATE TABLE IF NOT EXISTS "establecimiento" (
  "id" integer PRIMARY KEY DEFAULT 1 NOT NULL,
  "nombre" text NOT NULL,
  "nif" text NOT NULL,
  "direccion" text NOT NULL,
  "poblacion" text NOT NULL,
  "actualizado_por" text NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "establecimiento_una_fila_check" CHECK ("id" = 1),
  CONSTRAINT "establecimiento_datos_check" CHECK
    (trim("nombre") <> '' AND trim("nif") <> '' AND trim("direccion") <> '' AND trim("poblacion") <> '')
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "informe_anual_preparacion" (
  "anio" integer PRIMARY KEY NOT NULL,
  "lista_estado" text DEFAULT 'sin_lista' NOT NULL,
  "lista_iniciada_at" timestamp with time zone,
  "lista_at" timestamp with time zone,
  "lista_omitidos" integer DEFAULT 0 NOT NULL,
  "iniciales" integer,
  "iniciales_motivo" text,
  "explicacion" text,
  "explicacion_diferencia" integer,
  "terminada_at" timestamp with time zone,
  "terminada_por" text,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "informe_anual_preparacion_anio_check" CHECK ("anio" BETWEEN 1000 AND 9999),
  CONSTRAINT "informe_anual_preparacion_lista_check" CHECK
    ("lista_estado" IN ('sin_lista', 'leyendo', 'completa', 'error') AND "lista_omitidos" >= 0),
  CONSTRAINT "informe_anual_preparacion_iniciales_check" CHECK (
    ("iniciales" IS NULL AND "iniciales_motivo" IS NULL)
    OR ("iniciales" IS NOT NULL AND "iniciales" >= 0 AND length(trim(coalesce("iniciales_motivo", ''))) > 0)
  ),
  CONSTRAINT "informe_anual_preparacion_explicacion_check" CHECK (length("explicacion") <= 2000),
  CONSTRAINT "informe_anual_preparacion_terminada_check" CHECK (("terminada_at" IS NULL) = ("terminada_por" IS NULL))
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "informe_anual_linea" (
  "id" uuid PRIMARY KEY NOT NULL,
  "anio" integer NOT NULL REFERENCES "informe_anual_preparacion"("anio"),
  "clave" text NOT NULL,
  "origen" text NOT NULL,
  "variant_id" bigint,
  "cn" text,
  "nombre" text NOT NULL,
  "lote_siweb" text,
  "caducidad_siweb" date,
  "unidades_siweb" integer,
  "aviso" text,
  "saldo_registro" integer,
  "saldo_incompleto" boolean DEFAULT false NOT NULL,
  "ajuste_lista" integer DEFAULT 0 NOT NULL,
  "lote" text,
  "caducidad" date,
  "unidades" integer,
  "no_es_medicamento" boolean DEFAULT false NOT NULL,
  "ajuste" integer,
  "unidades_cierre" integer,
  "referencia_confirmada" integer,
  "motivo" text,
  "nota" text,
  "confirmada_por" text,
  "confirmada_at" timestamp with time zone,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL,
  "updated_at" timestamp with time zone DEFAULT now() NOT NULL,
  CONSTRAINT "informe_anual_linea_anio_clave_unique" UNIQUE ("anio", "clave"),
  CONSTRAINT "informe_anual_linea_origen_check" CHECK ("origen" IN ('siweb', 'registro', 'manual')),
  CONSTRAINT "informe_anual_linea_aviso_check" CHECK
    ("aviso" IN ('SIN_RELACIONAR', 'SIN_LOTE', 'SIN_CADUCIDAD', 'ILIMITADO', 'NEGATIVO')),
  CONSTRAINT "informe_anual_linea_unidades_check" CHECK ("unidades" >= 0),
  CONSTRAINT "informe_anual_linea_nota_check" CHECK ("motivo" <> 'OTRO' OR length(trim(coalesce("nota", ''))) > 0),
  CONSTRAINT "informe_anual_linea_confirmada_check" CHECK (
    ("confirmada_at" IS NULL) = ("confirmada_por" IS NULL)
    AND ("confirmada_at" IS NULL OR "no_es_medicamento" OR ("lote" IS NOT NULL AND "caducidad" IS NOT NULL
      AND "unidades" IS NOT NULL AND "ajuste" IS NOT NULL AND "unidades_cierre" IS NOT NULL
      AND "unidades_cierre" = "unidades" + "ajuste"))
  )
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "informe_anual" (
  "id" uuid PRIMARY KEY NOT NULL,
  "anio" integer NOT NULL,
  "version" integer NOT NULL,
  "motivo_correccion" text,
  "criterios" integer NOT NULL,
  "existencias" integer NOT NULL,
  "datos" jsonb NOT NULL,
  "creado_por" text NOT NULL,
  "creado_at" timestamp with time zone NOT NULL,
  CONSTRAINT "informe_anual_anio_version_unique" UNIQUE ("anio", "version"),
  CONSTRAINT "informe_anual_anio_check" CHECK ("anio" BETWEEN 1000 AND 9999),
  CONSTRAINT "informe_anual_version_check" CHECK (
    ("version" = 1 AND "motivo_correccion" IS NULL)
    OR ("version" > 1 AND length(trim(coalesce("motivo_correccion", ''))) > 0)
  )
);
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" ADD COLUMN IF NOT EXISTS "dispensada_el" date;
--> statement-breakpoint
ALTER TABLE "movimiento_justificacion" ADD CONSTRAINT "movimiento_justificacion_dispensada_el_check" CHECK (
  "dispensada_el" IS NULL
  OR ("tipo" = 'MOTIVO' AND "motivo" = 'DEVOLUCION_CLIENTE' AND "dispensacion_id" IS NULL)
);
--> statement-breakpoint
ALTER TABLE "retirada_linea" ADD COLUMN IF NOT EXISTS "devuelto_por_cliente" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
-- La de 0027 más informe_anual: conserva las reglas de las demás tablas.
CREATE OR REPLACE FUNCTION mmx_append_only() RETURNS trigger AS $$
BEGIN
  -- Condiciones anidadas: cada tabla tiene su fecha (audit_event nunca se purga).
  IF TG_OP = 'DELETE' THEN
    IF TG_TABLE_NAME IN ('dispensacion', 'recepcion_ajuste') THEN
      IF mmx_purga_permitida(OLD.created_at) THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME = 'retirada' THEN
      -- El día entero tiene que haber pasado hace más de 5 años.
      IF mmx_purga_permitida((OLD.fecha + 1)::timestamptz) THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME = 'retirada_linea' THEN
      IF mmx_purga_permitida((SELECT (r.fecha + 1)::timestamptz FROM retirada r WHERE r.id = OLD.retirada_id)) THEN
        RETURN OLD;
      END IF;
    ELSIF TG_TABLE_NAME IN ('retirada_anulacion', 'movimiento_justificacion') THEN
      IF mmx_purga_permitida(OLD.at) THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME = 'siweb_movimiento' THEN
      IF mmx_purga_permitida(OLD.created_at_siweb) THEN RETURN OLD; END IF;
    ELSIF TG_TABLE_NAME = 'informe_anual' THEN
      -- El año del informe tiene que haber acabado, en Madrid, hace más de 5 años.
      IF mmx_purga_permitida(make_date(OLD.anio + 1, 1, 1)::timestamp AT TIME ZONE 'Europe/Madrid') THEN
        RETURN OLD;
      END IF;
    END IF;
  END IF;
  RAISE EXCEPTION 'La tabla % es de solo inserción: las correcciones se hacen con un contramovimiento', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
CREATE TRIGGER informe_anual_append_only BEFORE UPDATE OR DELETE ON informe_anual
  FOR EACH ROW EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
CREATE TRIGGER informe_anual_no_truncate BEFORE TRUNCATE ON informe_anual
  FOR EACH STATEMENT EXECUTE FUNCTION mmx_append_only();
--> statement-breakpoint
-- Como mmx_purgar_retiradas: mmx_app no tiene DELETE sobre informe_anual, solo ejecuta esta función. Nunca borra un año
-- que acabó hace menos de 5.
CREATE OR REPLACE FUNCTION mmx_purgar_informes_anuales(limite timestamptz) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lim timestamptz := least(limite, now() - interval '5 years');
  v_anios integer[];
  v_versiones integer;
BEGIN
  PERFORM set_config('mmx.purga_retencion', 'on', true);
  SELECT coalesce(array_agg(a.anio), '{}') INTO v_anios
    FROM (SELECT anio FROM informe_anual UNION SELECT anio FROM informe_anual_preparacion) a
    WHERE make_date(a.anio + 1, 1, 1)::timestamp AT TIME ZONE 'Europe/Madrid' < v_lim;
  DELETE FROM informe_anual WHERE anio = ANY (v_anios);
  GET DIAGNOSTICS v_versiones = ROW_COUNT;
  DELETE FROM informe_anual_linea WHERE anio = ANY (v_anios);
  DELETE FROM informe_anual_preparacion WHERE anio = ANY (v_anios);
  RETURN jsonb_build_object('informes', cardinality(v_anios), 'versiones', v_versiones, 'limite', v_lim);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mmx_purgar_informes_anuales(timestamptz) FROM public;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mmx_app') THEN
    GRANT EXECUTE ON FUNCTION mmx_purgar_informes_anuales(timestamptz) TO mmx_app;
    GRANT SELECT, INSERT ON informe_anual TO mmx_app;
    REVOKE UPDATE, DELETE, TRUNCATE ON informe_anual FROM mmx_app;
    GRANT SELECT, INSERT, UPDATE ON establecimiento, informe_anual_preparacion TO mmx_app;
    REVOKE DELETE, TRUNCATE ON establecimiento, informe_anual_preparacion FROM mmx_app;
    GRANT SELECT, INSERT, UPDATE, DELETE ON informe_anual_linea TO mmx_app;
  END IF;
END $$;
