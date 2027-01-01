# Contract: pantallas

## Recorrido de un lote (`/trazabilidad?cn=&lote=`)

1. **Columna «Persona destinataria»** en Movimientos, solo con lote: nombre; debajo, teléfono (enlace `tel:`) o dirección,
   y «Código REGA …». Sin datos: «Persona no identificada». Con nombre pero sin contacto: «Sin datos de contacto».
   Entradas, bajas y retiradas: «—».
2. **«Personas a avisar»**, sobre Movimientos: «N entregas localizables (X envases)» y «M sin localizar (Y envases)», con
   «y envases fraccionados» si procede, y el botón «Descargar lista de personas a avisar». Texto: «Cada consulta queda
   registrada.»
3. **«Incluir destinatarios en el informe»**, casilla junto a Imprimir y Descargar Excel, sin marcar; se desmarca tras
   cada uso. Impreso con ella: «Contiene datos personales» en la cabecera.
4. Mientras carga: «Cargando…» en la columna. Si falla: el recorrido se ve entero, con el aviso «No se han podido cargar
   las personas destinatarias.» y «Reintentar»; la casilla y la lista quedan desactivadas.
5. La columna y el bloque 2 no se imprimen nunca (`print:hidden`), salvo con «Imprimir», la casilla marcada y el apunte
   guardado; al cerrar la impresión vuelven a ocultarse.
6. **«Borrar contacto»**, en las entregas borrables, solo para administración y la veterinaria responsable. Pide
   confirmar: «Se borrará para siempre el contacto de esta venta, en todos sus envases. La venta no cambia.»

El recorrido de un medicamento completo no cambia y no llama a la ruta nueva.

## Consultas de destinatarios

Junto a «Consultas de DNI», para administración y la veterinaria responsable: filtro de fechas y tabla con fecha y hora,
persona, acción, código nacional, lote y entregas.

## Venta sin receta en la tienda (`/venta?canal=presencial`)

Tarjeta «3. Contacto del cliente (voluntario)» con «Nombre» y «Teléfono». Texto: «Solo si el cliente quiere. Sirve para
avisarle si se retira el lote.» Con uno solo relleno: «Escribe el nombre y el teléfono, o deja los dos vacíos» y
«Confirmar venta» desactivado. El pedido online no cambia.
