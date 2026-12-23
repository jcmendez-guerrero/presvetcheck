-- Migración 0030: plataformas de receta electrónica reconocidas por el MAPA, listado de 29/07/2026 (D-14).
-- No cambia las que administración ya verificó a mano (reconocida_mapa distinta de null).
INSERT INTO "plataforma_receta_electronica"
  ("id", "nombre", "patrones_deteccion", "reconocida_mapa", "url_verificacion", "verificada_por", "verificada_at")
SELECT v.id, v.nombre, v.patrones::jsonb AS patrones_deteccion, true AS reconocida_mapa,
  'https://www.mapa.gob.es/dam/mapa/contenido/ganaderia/temas/sanidad-animal-e-higiene-ganadera/higiene-ganadera/medicamentos-veterinarios/listado-plataformas-de-receta-electr-nica-veterinaria_29_07_2026.pdf' AS url_verificacion,
  'Listado MAPA 29/07/2026' AS verificada_por, now() AS verificada_at
FROM (VALUES
  ('ads-bovino-lorca', 'ADS Bovino Lorca – Puerto Lumbreras', null),
  ('asasivet', 'ASA@SIVET', null),
  ('evet-aira', 'evet.aira.es', null),
  ('generarecetas', 'GeneraRecetas', '["generarecetas"]'),
  ('gesgando', 'GESGANDO', null),
  ('gestionavet', 'GESTIONAVET', null),
  ('vnt-visual-net', 'Gestión Recetas Electrónicas Veterinarias VNT (Visual Net)', null),
  ('koolvet', 'KOOLVET', null),
  ('nodovet', 'NODOVET', null),
  ('prescrivet', 'Prescrivet', '["prescrivet", "prescrivet.es"]'),
  ('prescriptia', 'PrescriptIA', null),
  ('recetas-vet', 'recetas.vet', '["recetas.vet"]'),
  ('recevet', 'Recevet', '["recevet"]'),
  ('redganaderacaspe', 'redganaderacaspe.com', null),
  ('revepa', 'REVEPA', null),
  ('cobadu', 'S. Coop. Ltda. Bajo Duero, COBADÚ', null),
  ('signatura-net-guissona', 'Signatura Net de Corporación Alimentaria Guissona, S.A.', null),
  ('vetcontrol-ereceta', 'VetControl eReceta', null)
) AS v(id, nombre, patrones)
ON CONFLICT ("id") DO UPDATE SET
  "reconocida_mapa" = excluded."reconocida_mapa",
  "url_verificacion" = excluded."url_verificacion",
  "verificada_por" = excluded."verificada_por",
  "verificada_at" = excluded."verificada_at",
  "updated_at" = now()
WHERE "plataforma_receta_electronica"."reconocida_mapa" IS null;
