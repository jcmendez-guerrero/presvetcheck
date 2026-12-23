# ADR-21 · Veterinarios y clínicas como proveedores en Siweb360

- **Estado:** propuesta (pendiente de aprobación de JC)
- **Especificación:** `specs/027-siweb-vet-providers/`

## Contexto

Las recetas traen los datos del veterinario y de su clínica, pero en Siweb360 no constaban y el personal los copiaba a
mano. La API permite crear y actualizar contactos, pero no borrarlos, y no documenta todo lo que devuelve. No hay un campo
para el número de colegiado ni para la relación entre un veterinario y su clínica.

## Decisión

- **Outbox, aparte del stock.** Cada alta o cambio es una fila `siweb_sincronizar_contacto` sin datos personales: los
  valores se leen de la ficha al enviar. La envía `ContactosService`; el despachador de stock y su bandeja la ignoran.
- **Dos interruptores y una prueba.** Hacen falta `SIWEB_CONTACTS_WRITE`, `SIWEB_STOCK_WRITE_MODE` distinto de `off` y una
  prueba de contactos superada desde Administración. La prueba deja un único contacto `TEST-PRESVETCHECK`.
- **Alta en dos pasos.** `POST` con lo mínimo y `PUT` con el resto. El identificador se guarda en cuanto se conoce, así
  que un fallo posterior completa el mismo contacto. Ante una respuesta dudosa no se repite el alta: se busca y, si no
  está claro, decide una persona.
- **La relación va en las notas**, en un bloque con marcas y JSON propio. Lo que haya fuera de las marcas no se toca. Si
  el bloque está dañado, o Siweb360 deja de devolver `notas`, no se escribe.
- **No se pisa lo que ya hay.** Se rellenan huecos; lo distinto abre una diferencia que resuelve una persona. Un
  contacto que ya existía conserva su tipo.
- **El documento manda.** Lo que se rellena desde la ficha queda marcado como «No consta en la receta»: las reglas lo
  siguen dando por ausente y el registro de salidas lo deja vacío.

## Consecuencias

- Cada veterinario y cada clínica aparece como proveedor en Siweb360. No se ofrece como distribuidor en las recepciones.
- `PUT` cambia `tipo_relacion` pero no `tipos_relacion`, que no está documentado como modificable: algún contacto puede
  verse también como cliente. Solo se corrige en su ficha de Siweb360. Sin comprobar: qué deja el `POST`, y si guardar
  la ficha allí lo devuelve a cliente.
- Un contacto creado por error no se puede borrar desde la app.
- Los datos profesionales de veterinarios pasan a otro sistema: el registro de actividades de tratamiento se actualiza
  antes de encender el interruptor.
