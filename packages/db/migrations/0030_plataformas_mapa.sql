-- Migración 0030: plataformas de receta electrónica reconocidas por el MAPA, listado de 29/07/2026 (D-14).
-- No cambia las que administración ya verificó a mano (reconocida_mapa distinta de null).
INSERT INTO "plataforma_receta_electronica"
  ("id", "nombre", "patrones_deteccion", "reconocida_mapa", "url_verificacion", "verificada_por", "verificada_at")
SELECT v.id, v.nombre, v.patrones::jsonb, true,
  'https://www.mapa.gob.es/dam/mapa/contenido/ganaderia/temas/sanidad-animal-e-higiene-ganadera/higiene-ganadera/medicamentos-veterinarios/listado-plataformas-de-receta-electr-nica-veterinaria_29_07_2026.pdf',
  'Listado MAPA 29/07/2026', now()
FROM (VALUES
  ('ads-bovino-lorca', 'ADS Bovino Lorca – Puerto Lumbreras', NULL),
  ('asasivet', 'ASA@SIVET', NULL),
  ('evet-aira', 'evet.aira.es', NULL),
  ('generarecetas', 'GeneraRecetas', '["generarecetas"]'),
  ('gesgando', 'GESGANDO', NULL),
  ('gestionavet', 'GESTIONAVET', NULL),
  ('vnt-visual-net', 'Gestión Recetas Electrónicas Veterinarias VNT (Visual Net)', NULL),
  ('koolvet', 'KOOLVET', NULL),
  ('nodovet', 'NODOVET', NULL),
  ('prescrivet', 'Prescrivet', '["prescrivet", "prescrivet.es"]'),
  ('prescriptia', 'PrescriptIA', NULL),
  ('recetas-vet', 'recetas.vet', '["recetas.vet"]'),
  ('recevet', 'Recevet', '["recevet"]'),
  ('redganaderacaspe', 'redganaderacaspe.com', NULL),
  ('revepa', 'REVEPA', NULL),
  ('cobadu', 'S. Coop. Ltda. Bajo Duero, COBADÚ', NULL),
  ('signatura-net-guissona', 'Signatura Net de Corporación Alimentaria Guissona, S.A.', NULL),
  ('vetcontrol-ereceta', 'VetControl eReceta', NULL)
) AS v(id, nombre, patrones)
ON CONFLICT ("id") DO UPDATE SET
  "reconocida_mapa" = excluded."reconocida_mapa",
  "url_verificacion" = excluded."url_verificacion",
  "verificada_por" = excluded."verificada_por",
  "verificada_at" = excluded."verificada_at",
  "updated_at" = now()
WHERE "plataforma_receta_electronica"."reconocida_mapa" IS NULL;
