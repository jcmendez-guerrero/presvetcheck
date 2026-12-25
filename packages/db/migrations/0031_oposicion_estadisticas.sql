-- Migración 0031: clientes que se oponen a las estadísticas del panel de análisis (specs/026, FR-033).
-- Solo huellas (HMAC), sin datos legibles. Una fila por dato que identifica a la persona. Solo añade; se puede repetir.
CREATE TABLE IF NOT EXISTS "oposicion_estadisticas" (
  "huella" text PRIMARY KEY NOT NULL,
  "persona_id" uuid NOT NULL,
  "created_at" timestamp with time zone DEFAULT now() NOT NULL
);
--> statement-breakpoint
CREATE TABLE IF NOT EXISTS "oposicion_dato" (
  "dato_id" uuid PRIMARY KEY NOT NULL,
  "persona_id" uuid NOT NULL
);
