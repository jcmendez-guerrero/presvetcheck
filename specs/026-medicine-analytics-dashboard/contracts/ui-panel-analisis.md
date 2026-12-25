# Contract: pantalla `/analisis`

Menú: «Análisis», en «Registros y Consultas», solo con rol permitido y panel activado. Ancho completo.

## Orden

1. Barra: periodo, filtros y etiquetas de los activos, cada una con «Quitar», y «Quitar todos».
2. Cuatro cifras: recetas atendidas, envases dispensados, recibidos y retirados, con su variación. Dos descargas, porque
   admiten filtros distintos: «Descargar salidas» y «Descargar entradas y retiradas».
3. Evolución, con las mismas dos descargas.
4. Más recetados · Más dispensados, y porcentajes de sustitución y de antibióticos.
5. Especies · Localidades de los clientes · Localidades de los centros veterinarios.
6. Entradas, salidas y retiradas por medicamento · Proveedores · Motivos de retirada.
7. Clientes que no quieren estar en las estadísticas: nombre, teléfono y DNI, con «Registrar oposición» y «Retirar oposición».

En tableta y móvil, una columna y ninguna barra de desplazamiento horizontal en la página.

## Bloque

Título, una frase de definición, cobertura si procede, tabla con barras (diez filas + «Otros»), «Ver todos» y «Descargar».
Las filas de medicamento y especie son botones que aplican el filtro.

| Estado               | Se ve                                                                                         |
| -------------------- | --------------------------------------------------------------------------------------------- |
| Cargando             | `Cargando` del sistema                                                                        |
| Sin datos            | «No hay datos en este periodo»                                                                |
| Error                | Mensaje y «Reintentar»; los otros grupos siguen                                               |
| Error al actualizar  | Lo mismo, y siguen las cifras anteriores                                                      |
| Filtro sin efecto    | «El filtro de … no se aplica aquí»                                                            |
| Filtro sin datos     | Etiqueta «Filtro sin datos en este periodo», con «Quitar»                                     |
| Periodo en curso     | «Periodo en curso», si termina hoy                                                            |
| Localidades ocultas  | «Hay localidades que no se muestran para no identificar a nadie»                              |
| Localidad sin mínimo | «No hay datos suficientes para mostrarlos sin identificar a nadie» en el bloque o en el aviso |
| Sin mes completo     | «Elige al menos un mes completo para ver las localidades»                                     |

## Textos fijos

- Más recetados: «Lo que indicó el veterinario, contado por recetas.»
- Más dispensados: «Lo que se entregó, contado por envases. Las entregas sueltas no suman envases.»
- Envases dispensados, si las hay: «N entregas sueltas no suman envases.» y «N salidas importadas sin envases contables.» Si
  hay de estas últimas en el periodo anterior: «El periodo anterior tiene N; la variación puede no ser exacta.»
- Medicamento sin código: «Sin código nacional».
- Cobertura: «Dato conocido en el X % de las recetas»; en localidades, «Localidad conocida en el X % de las entregas».
- Localidades: «Cada medicamento entregado cuenta como una entrega.»
- Localidades de los centros: «Recetas según la localidad del centro que las emitió.»
- Filas protegidas: «Agrupados por privacidad».
- Especies: «Solo salidas con receta.»
- Entradas, salidas y retiradas: «Esta diferencia no es el stock actual.»

## Comportamiento

- Localidad del cliente y del centro son listas; ponerlas quita los demás filtros, y al revés. Con ellas, la variación dice «Sin
  comparación con este filtro» y se indican los meses completos usados.
- Periodo y filtros en la URL, validados al entrar como en Recepciones. Sin nombres: solo claves.
- Actualidad: se muestra «Datos del DD/MM/AAAA a las HH:MM»; al volver tras más de 15 minutos se consulta de nuevo.
- Variación: texto y signo («+12 %», «Sin datos anteriores»), sin verde ni rojo: subir no es bueno ni malo por sí mismo.
- Barras decorativas para el lector de pantalla; la cifra es el dato. Evolución con tabla desplegable. Foco visible,
  botones de 44 px y cambios anunciados con `aria-live`.
