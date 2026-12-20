-- Migración 0027: retención de las retiradas (SPEC §9.2, specs/018). Pasados 5 años, retention-sweep las elimina con
-- sus líneas, su anulación y los movimientos de Siweb360 vinculados a ellas (con sus justificaciones).
-- Misma guarda que en 0004: marca de purga de la sesión y filas de más de 5 años. El resto sigue siendo de solo inserción.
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
    END IF;
  END IF;
  RAISE EXCEPTION 'La tabla % es de solo inserción: las correcciones se hacen con un contramovimiento', TG_TABLE_NAME
    USING ERRCODE = 'restrict_violation';
END;
$$ LANGUAGE plpgsql;
--> statement-breakpoint
-- Como mmx_purgar_registros: el rol de la aplicación NO tiene DELETE sobre estas tablas, solo puede ejecutar esta
-- función. Nunca borra con menos de 5 años. Lo vinculado se borra junto o se conserva junto: quitar solo el movimiento
-- dejaría la retirada como pendiente, y quitar solo la justificación, el movimiento como sin justificar.
CREATE OR REPLACE FUNCTION mmx_purgar_retiradas(limite timestamptz) RETURNS jsonb
  LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE
  v_lim timestamptz := least(limite, now() - interval '5 years');
  v_ret uuid[];
  v_mov bigint[];
BEGIN
  PERFORM set_config('mmx.purga_retencion', 'on', true);
  WITH RECURSIVE enlace AS (
    SELECT DISTINCT l.retirada_id, j.movimiento_id
      FROM movimiento_justificacion j JOIN retirada_linea l ON l.id = j.retirada_linea_id
  ), vivo (retirada_id, movimiento_id) AS (
    -- Las importadas llevan número del año en que se importan: hasta que acabe, borrarlas permitiría repetirlo.
    SELECT r.id, NULL::bigint FROM retirada r
      WHERE (r.fecha + 1)::timestamptz >= v_lim
        OR r.anio >= extract(year FROM now() AT TIME ZONE 'Europe/Madrid')
        OR EXISTS (SELECT 1 FROM retirada_anulacion a WHERE a.retirada_id = r.id AND a.at >= v_lim)
        -- Su salida aún se puede enviar (en cola, dudosa o fallida): sin la retirada, nada explicaría ese envío.
        OR EXISTS (SELECT 1 FROM outbox o JOIN retirada_linea l ON l.id = o.entidad_id
                    WHERE l.retirada_id = r.id AND o.operation = 'stock_adjustment_withdrawal'
                      AND o.status IN ('pending', 'needs_reconciliation', 'failed'))
    UNION
    SELECT NULL::uuid, m.id FROM siweb_movimiento m
      WHERE m.id IN (SELECT movimiento_id FROM enlace)
        AND (m.created_at_siweb >= v_lim
        OR EXISTS (SELECT 1 FROM movimiento_justificacion j WHERE j.movimiento_id = m.id AND j.at >= v_lim))
    UNION
    SELECT CASE WHEN v.retirada_id IS NULL THEN e.retirada_id END,
            CASE WHEN v.movimiento_id IS NULL THEN e.movimiento_id END
      FROM vivo v JOIN enlace e ON e.retirada_id = v.retirada_id OR e.movimiento_id = v.movimiento_id
  )
  SELECT coalesce(array_agg(r.id), '{}') INTO v_ret FROM retirada r
    WHERE NOT EXISTS (SELECT 1 FROM vivo v WHERE v.retirada_id = r.id);
  SELECT coalesce(array_agg(DISTINCT j.movimiento_id), '{}') INTO v_mov
    FROM movimiento_justificacion j JOIN retirada_linea l ON l.id = j.retirada_linea_id
    WHERE l.retirada_id = ANY (v_ret);
  DELETE FROM movimiento_justificacion WHERE movimiento_id = ANY (v_mov);
  DELETE FROM siweb_movimiento WHERE id = ANY (v_mov);
  DELETE FROM retirada_anulacion WHERE retirada_id = ANY (v_ret);
  DELETE FROM retirada_linea WHERE retirada_id = ANY (v_ret);
  DELETE FROM retirada WHERE id = ANY (v_ret);
  RETURN jsonb_build_object('retiradas', cardinality(v_ret), 'movimientos', cardinality(v_mov), 'limite', v_lim);
END;
$$;
--> statement-breakpoint
REVOKE ALL ON FUNCTION mmx_purgar_retiradas(timestamptz) FROM public;
--> statement-breakpoint
DO $$ BEGIN
  IF EXISTS (SELECT 1 FROM pg_roles WHERE rolname = 'mmx_app') THEN
    GRANT EXECUTE ON FUNCTION mmx_purgar_retiradas(timestamptz) TO mmx_app;
  END IF;
END $$;
