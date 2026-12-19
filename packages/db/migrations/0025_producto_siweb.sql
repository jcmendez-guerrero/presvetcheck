-- Migración 0025: «otros productos» de una recepción enlazados con Siweb360 (specs/019). Solo añade.
-- Las recepciones anteriores quedan con productos_siweb = false: sus productos ya se dieron de alta a mano.
ALTER TABLE "recepcion" ADD COLUMN IF NOT EXISTS "productos_siweb" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "recepcion_linea" ADD COLUMN IF NOT EXISTS "siweb_sku" text;
--> statement-breakpoint
ALTER TABLE "recepcion_linea" ADD COLUMN IF NOT EXISTS "iva_origen" text;
--> statement-breakpoint
ALTER TABLE "recepcion_linea" ADD COLUMN IF NOT EXISTS "iva_revisar" boolean DEFAULT false NOT NULL;
--> statement-breakpoint
ALTER TABLE "siweb_tarea" ALTER COLUMN "cn" DROP NOT NULL;
--> statement-breakpoint
ALTER TABLE "siweb_tarea" ADD COLUMN IF NOT EXISTS "variant_id" integer;
--> statement-breakpoint
-- Una sola tarea pendiente por producto (y por código de barras).
CREATE UNIQUE INDEX IF NOT EXISTS "siweb_tarea_producto_pendiente_idx"
  ON "siweb_tarea" ("tipo", "variant_id", (coalesce("propuesta"->>'ean', '')))
  WHERE "estado" = 'pendiente' AND "tipo" IN ('codigo_barras', 'iva');
--> statement-breakpoint
-- El origen del IVA y su marca de revisión tampoco cambian tras finalizar (misma función que en 0004, con 2 columnas más).
CREATE OR REPLACE FUNCTION mmx_recepcion_linea_guard() RETURNS trigger AS $$
DECLARE
  v_estado text;
BEGIN
  IF TG_OP = 'DELETE' THEN
    IF mmx_purga_permitida(OLD.created_at) THEN RETURN OLD; END IF;
  END IF;
  SELECT estado INTO v_estado FROM recepcion WHERE id = OLD.recepcion_id;
  IF v_estado IS DISTINCT FROM 'ABIERTA' THEN
    IF TG_OP = 'DELETE' THEN
      RAISE EXCEPTION 'recepcion_linea finalizada: no se puede borrar' USING ERRCODE = 'restrict_violation';
    END IF;
    IF (NEW.recepcion_id, NEW.numero, NEW.tipo, NEW.cn, NEW.nregistro, NEW.nombre_farmaco, NEW.principio_activo_txt,
        NEW.forma_txt, NEW.lote, NEW.caducidad, NEW.unidades, NEW.seriales, NEW.gtin, NEW.precio_neto_compra,
        NEW.iva_pct, NEW.iva_origen, NEW.iva_revisar, NEW.re_pct, NEW.precio_coste, NEW.origen_datos, NEW.empleado, NEW.created_at)
       IS DISTINCT FROM
       (OLD.recepcion_id, OLD.numero, OLD.tipo, OLD.cn, OLD.nregistro, OLD.nombre_farmaco, OLD.principio_activo_txt,
        OLD.forma_txt, OLD.lote, OLD.caducidad, OLD.unidades, OLD.seriales, OLD.gtin, OLD.precio_neto_compra,
        OLD.iva_pct, OLD.iva_origen, OLD.iva_revisar, OLD.re_pct, OLD.precio_coste, OLD.origen_datos, OLD.empleado, OLD.created_at) THEN
      RAISE EXCEPTION 'recepcion_linea finalizada: los datos registrados no se pueden modificar' USING ERRCODE = 'restrict_violation';
    END IF;
  END IF;
  IF TG_OP = 'DELETE' THEN RETURN OLD; END IF;
  RETURN NEW;
END;
$$ LANGUAGE plpgsql;
