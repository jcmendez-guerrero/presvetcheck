-- Migración 0023: marca las recepciones finalizadas con la regla del coste de proveedor (specs/016, FR-014).
-- Las anteriores quedan en false y no envían su coste al completar un alta. Reversible: DROP COLUMN.
ALTER TABLE "recepcion" ADD COLUMN IF NOT EXISTS "coste_proveedor" boolean DEFAULT false NOT NULL;
