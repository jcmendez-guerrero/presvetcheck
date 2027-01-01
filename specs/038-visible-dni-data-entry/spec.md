# Feature Specification: DNI visible al introducir los datos y enmascarado después

**Feature Branch**: `claude/mystifying-goodall-c52763` (feature `038-visible-dni-data-entry`)

**Created**: 2026-12-29

**Status**: Draft

**Input**: User description: "El DNI se enmascara en cualquier concepto incluso cuando se están introduciendo los
datos, este comportamiento no es correcto ya que el DNI tiene que ser visible en la introducción de datos pero no luego
en los informes"

## Contexto

`specs/023` decidió que el DNI del titular se enseña enmascarado (`****5678Z`) en la ficha de la receta **desde la
primera dispensación**. Pero en animales de compañía lo normal es dispensar primero y completar después los «Datos del
registro», entre ellos el DNI. Así, el DNI leído de la receta se oculta justo antes del paso en el que la persona tiene
que compararlo con el original, y no puede saber si está bien.

| Momento                                                   | Qué pasa hoy                           | Qué debe pasar |
| --------------------------------------------------------- | -------------------------------------- | -------------- |
| Revisar la receta antes de dispensar                      | Completo                               | Igual          |
| **Completar los datos del registro después de dispensar** | **Enmascarado: no se puede comprobar** | **Completo**   |
| Abrir la ficha con el registro ya completado              | Enmascarado                            | Igual          |
| Escribir el DNI en una venta o al entregar un psicótropo  | Completo mientras se escribe           | Igual          |
| Registros, exportaciones y reportes                       | Enmascarado                            | Igual          |

El cambio consiste en que el DNI se oculte **cuando termina la introducción de datos**, no cuando se dispensa.

En esta especificación:

- «DNI» incluye el NIE y cualquier otro documento de identidad guardado en su lugar.
- **Registro pendiente**: receta dispensada, entera o en parte, cuyos datos del registro se dejaron para después y aún
  no se han completado.

## Clarifications

### Session 2026-12-29

- Q: ¿Se oculta el DNI en la ficha al completar el registro, o se ve siempre y solo se oculta en los informes? → A: Se
  oculta al completar el registro. Para corregirlo después hay que escribir el documento entero.

## User Scenarios & Testing _(mandatory)_

### User Story 1 - Comprobar el DNI al completar el registro (Priority: P1)

Una persona del mostrador dispensa una receta y deja los datos del registro para después. Más tarde abre la receta desde
los registros pendientes, ve el DNI completo que leyó la app, lo compara con la receta original, corrige una cifra y
guarda.

**Why this priority**: es el fallo comunicado. Sin ver el DNI, los errores de lectura pasan al registro oficial.

**Independent Test**: dispensar una receta con DNI dejando el registro para después, abrirla y comprobar que el DNI se ve
entero, se puede corregir una sola cifra y se guarda el valor corregido.

**Acceptance Scenarios**:

1. **Given** una receta con el registro pendiente y un DNI leído o escrito antes, **When** una persona con acceso a las
   recetas abre su ficha, **Then** ve el DNI completo en el campo del titular.
2. **Given** esa ficha, **When** corrige una cifra y guarda, **Then** se guarda el DNI corregido sin tener que escribirlo
   entero de nuevo.
3. **Given** esa ficha, **When** completa otros datos y guarda sin tocar el DNI, **Then** el DNI se conserva igual.
4. **Given** un DNI con la letra incorrecta, **When** se muestra en la ficha, **Then** la app avisa como antes de
   dispensar, para que se corrija.
5. **Given** una receta dispensada en parte con el registro pendiente, **When** se abre, **Then** el DNI se ve completo.

---

### User Story 2 - El DNI se oculta al terminar la introducción de datos (Priority: P1)

Cuando la persona guarda el registro completado, el DNI deja de hacer falta en pantalla. Quien abra después esa receta,
o cualquier registro o informe, lo ve enmascarado.

**Why this priority**: es la otra mitad de la petición. Sin ella, el cambio debilitaría la protección del DNI.

**Independent Test**: completar el registro de una receta, volver a abrirla y descargar el registro de salidas con datos
del propietario; comprobar que en ningún sitio sale el DNI completo.

**Acceptance Scenarios**:

1. **Given** una receta con el registro pendiente, **When** se guarda el registro completado y se vuelve a abrir la
   ficha, **Then** el DNI está enmascarado para todos los roles, también en el texto leído y en los demás campos.
2. **Given** una receta dispensada sin datos pendientes, **When** se abre, **Then** el DNI está enmascarado, como hoy.
3. **Given** una receta con el registro pendiente, **When** se consulta o exporta el registro de salidas o se genera un
   reporte, **Then** el DNI sale enmascarado, aunque en la ficha aún se vea completo.
4. **Given** una ficha con el DNI enmascarado, **When** alguien guarda sin tocarlo, **Then** el DNI original se conserva;
   **When** escribe un documento nuevo entero, **Then** lo sustituye.

---

### User Story 3 - Ver lo que se escribe en cualquier formulario (Priority: P2)

Al escribir un DNI en la venta sin receta u online, en la entrega de un psicótropo, en el alta manual o en la oposición a
las estadísticas, la persona ve todas las cifras hasta que guarda.

**Why this priority**: hoy ya funciona; se fija como regla para que ningún cambio futuro lo rompa.

**Independent Test**: escribir un DNI en cada formulario y comprobar que se lee entero antes de guardar.

**Acceptance Scenarios**:

1. **Given** cualquier formulario que pide un DNI, **When** la persona lo escribe, **Then** lo ve completo hasta guardar.
2. **Given** una receta dispensada con el campo del DNI vacío, **When** escribe uno, **Then** lo ve completo mientras lo
   escribe.

### Edge Cases

- **El registro no se completa nunca**: el DNI sigue visible en esa ficha, igual que en una receta sin dispensar. La
  receta sigue en la lista de registros pendientes.
- **Dos personas con la misma ficha abierta**: si una completa el registro, la otra puede seguir viendo el DNI que ya
  tenía en pantalla hasta que recargue. Al guardar, su DNI completo se acepta como un valor normal.
- **La pantalla sigue abierta tras guardar** para leer los avisos sobre el veterinario: el DNI que la persona acaba de
  comprobar sigue a la vista hasta que sale. Al volver a abrir la ficha, sale enmascarado.
- **Se anula la dispensación**, en parte o entera: no cambia la regla. Con el registro pendiente se ve completo, también
  al volver a revisar la receta y mientras se guarda el borrador; con el registro completado, enmascarado.
- **Alguien intenta marcar otra vez como pendiente un registro que ya no lo está**: la app no lo acepta y el DNI sigue
  enmascarado, aunque la dispensación se haya anulado.
- **DNI escrito en otro campo** (nombre, indicación…) o en el texto leído: se ve con el registro pendiente, para poder
  corregirlo, y se tapa después.
- **La ficha se abrió enmascarada antes de este cambio** y se guarda con la máscara: se conserva el DNI original.
- **Error al guardar**: el formulario mantiene lo escrito a la vista; el mensaje de error no contiene el DNI.

## Requirements _(mandatory)_

### Functional Requirements

**Mientras se introducen los datos**

- **FR-001**: La ficha de una receta con el registro pendiente MUST enseñar el DNI del titular completo a los roles que
  hoy pueden abrirla y completarla.
- **FR-002**: En esa ficha MUST poder corregirse el DNI sin volver a escribirlo entero, con los mismos avisos de formato
  y letra que antes de dispensar.
- **FR-003**: En esa ficha, el texto leído de la receta y los demás campos MUST verse sin tapar, para poder compararlos.
- **FR-004**: Todo formulario que pida un DNI MUST mostrarlo completo mientras se escribe y hasta que se guarda.

**Al terminar**

- **FR-005**: El DNI MUST enmascararse en la ficha para todos los roles en cuanto la receta está dispensada, entera o en
  parte, y no tiene el registro pendiente. Desde entonces el DNI completo MUST NOT entregarse a la pantalla, y ni anular
  la dispensación ni volver a confirmar la receta MUST destaparlo.
- **FR-006**: Con la ficha enmascarada, guardar sin tocar el DNI MUST conservar el original, y un documento nuevo entero
  MUST sustituirlo. La máscara MUST NOT guardarse nunca como DNI.
- **FR-007**: La ayuda del campo y la ayuda de la app MUST explicar que el DNI se oculta al completar el registro, no al
  dispensar.

**Sin cambios**

- **FR-008**: Registros, exportaciones normales, reportes, listas y el asistente MUST seguir sin mostrar nunca el DNI
  completo, también con el registro pendiente.
- **FR-009**: La consulta y la exportación justificadas del DNI completo (`specs/023`) MUST NOT cambiar.
- **FR-010**: El DNI MUST NOT aparecer en registros técnicos, mensajes de error, telemetría ni auditoría.

### Key Entities

- **Receta**: tiene el DNI del titular, si se ha dispensado y si su registro está pendiente o completado. No necesita
  datos nuevos: hoy ya se sabe si el registro está pendiente.

## Success Criteria _(mandatory)_

### Measurable Outcomes

- **SC-001**: En el 100 % de las recetas con el registro pendiente, el DNI se puede comparar con el original sin salir de
  la ficha.
- **SC-002**: Corregir una cifra del DNI al completar el registro lleva menos de 15 segundos.
- **SC-003**: Ninguna ficha dispensada sin registro pendiente entrega el DNI completo, con ningún rol, salvo en la imagen
  original de la receta.
- **SC-004**: Los registros, exportaciones y reportes dan el mismo resultado que antes del cambio.
- **SC-005**: Ningún DNI guardado se pierde ni se sustituye por su máscara al guardar una ficha.

## Assumptions

- **La introducción de datos termina al completar el registro.** Si después se detecta un error, se escribe el documento
  nuevo entero, como hoy. Así la ficha no deja el DNI a la vista de forma permanente.
- **Los roles no cambian**: ven el DNI completo quienes ya pueden abrir la receta y completar su registro.
- **Ver el DNI durante la introducción de datos no deja apunte**, igual que antes de dispensar: es parte del trabajo, no
  una consulta por motivo legal.
- **Recetas ya guardadas**: la regla se aplica también a las que hoy tienen el registro pendiente.

### Fuera de alcance

- Cambiar el formato de la máscara o los datos que salen en los informes.
- Ocultar el DNI en la imagen original de la receta.
- Poner un plazo máximo para completar el registro.

### Dependencias

- Sustituye en parte a `specs/023`: FR-013, SC-007, la aclaración del 2026-12-19 y el escenario 7 de su primera historia.
  La implementación debe actualizar también `SPEC.md` §4.7, que describe la regla anterior.
- El cambio amplía el tiempo en que el DNI está a la vista del personal. Quien lleva la protección de datos debe
  conocerlo, junto con la validación aún pendiente de `specs/023`.
