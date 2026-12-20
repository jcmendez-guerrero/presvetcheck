# Contract: pantallas

## «Ver DNI completo» (tabla de Registros)

- Acción de fila, solo para administración y solo si la salida tiene DNI.
- Sin doble factor, la acción abre un aviso: «Para ver el DNI completo tienes que entrar con doble factor».
- Diálogo con `role="dialog"`, `useFocusTrap` y cierre con Escape:
  - Motivo legal (lista), Referencia, Organismo o destinatario y, si el motivo lo exige, Explicación.
  - Aviso fijo: «No escribas nombres, DNI ni otros datos personales. Esta consulta queda registrada.»
  - Botón «Ver DNI completo», desactivado mientras se envía. Los errores salen junto a su campo.
- Resultado: «Propietario» y «Persona que retiró el medicamento», cada uno con su DNI si consta, y «Se ocultará en m:ss».
  El aviso para lectores de pantalla se da al mostrar y al ocultar, no cada segundo.
- A los 2 minutos se borra y aparece «El DNI se ha vuelto a ocultar». Cerrar o cambiar de pantalla también lo borra.

## «DNI completo por obligación legal» (tarjeta en Registros)

Administración ve las dos partes; la veterinaria responsable, solo la lista; el resto no ve la tarjeta.

- **Exportar**: usa el periodo de la pantalla, más código nacional y lote opcionales, y los mismos campos de
  justificación. «Comprobar» enseña «Se incluirán N salidas con M DNI»; después, «Descargar Excel», «Descargar CSV» y
  «Cancelar». Cambiar un filtro obliga a comprobar otra vez.
- **Consultas de DNI**: tabla del periodo con fecha y hora, persona, resultado, motivo, referencia, destinatario, alcance
  y número de DNI. Vacía: «No hay consultas en este periodo.»

## Datos del titular (revisión y «Completar el registro»)

- Con la receta ya dispensada, el campo enseña `****5678Z` y la ayuda «Oculto porque la receta ya se ha dispensado. Para
  cambiarlo, escribe el documento entero.»
- La máscara sin tocar no da aviso de letra incorrecta.
- Si no es DNI ni NIE: «No es un DNI ni un NIE: se guarda como pasaporte u otro documento.»

## Tipo de documento (venta y psicótropos)

Lista «DNI», «NIE» o «Pasaporte u otro documento» junto al número. El error sale junto al campo.

## Reporte semanal

Hoja «9 Consultas de DNI»: consultas, exportaciones e intentos denegados de la semana, con su número. Sale siempre,
también a cero.
