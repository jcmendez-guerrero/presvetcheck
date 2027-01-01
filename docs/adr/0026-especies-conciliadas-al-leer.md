# ADR-26 · Las especies ya registradas se concilian al leer

- **Estado:** propuesta (2026-12-29); las listas de especies dependen de D-21
- **Especificación:** `specs/037-cimavet-standard-species/`

## Contexto

Las salidas guardaban la especie como texto libre: «Perro», «Perros» y «CANINA» se contaban como tres especies. Esas tablas
son de solo inserción, así que no se pueden corregir.

## Decisión

- Una salida nueva guarda el código de CIMAVet (`dispensacion.especie_ids`) además del nombre oficial.
- El texto de las salidas anteriores e importadas no se toca. Al leerlas se busca su especie en el diccionario de CIMAVet,
  después en los sinónimos de `config/rules/especies.v1.yaml` y, por último, en las asignaciones de la veterinaria
  responsable. Si no se identifica, se muestra el texto original.
- Las asignaciones van en `especie_conciliacion`, también de solo inserción. Vale la última de cada texto.
- Las exportaciones llevan el texto guardado en una columna interna, `ESPECIE (TEXTO ORIGINAL)`.

## Alternativas

- **Rellenar el código con una migración**: lo impiden el trigger de solo inserción y la constitución.
- **Conciliar en SQL**: habría que escribir la correspondencia dos veces, porque las recetas también la usan.

## Consecuencias

- Una asignación nueva o corregida se aplica a todo el histórico, también a exportaciones de periodos pasados. El texto
  original y el historial de asignaciones permiten explicar la diferencia.
- Cada consulta del registro carga el diccionario de especies (unas 370 filas).
