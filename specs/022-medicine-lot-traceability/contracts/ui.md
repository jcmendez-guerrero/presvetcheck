# Contracts: Pantalla de trazabilidad (022)

## Rutas y navegación

- `/trazabilidad`: buscador. `/trazabilidad?cn=…&lote=…`: recorrido de un lote; `?cn=…`, de todo el medicamento; que se puede enlazar y recargar.
- El texto buscado no va en la dirección.
- Entrada «Trazabilidad» en «Registros y Consultas» del menú y en el buscador de páginas, para los tres perfiles.

## Buscador

`CampoEscaneo` con etiqueta «Escanea el envase o escribe lote, código nacional, medicamento, proveedor, albarán, receta
o retirada», y fechas opcionales. Estados: buscando, resultados, sin resultados, error con «Reintentar».

| Caso                            | Texto                                                                                                                          |
| ------------------------------- | ------------------------------------------------------------------------------------------------------------------------------ |
| Sin resultados                  | «No consta en los registros conservados (desde el dd/mm/aaaa). Prueba con el lote, el código nacional o el número de albarán.» |
| Más de 50                       | «Hay más resultados. Escribe algo más concreto.»                                                                               |
| Resultado sin lote o sin código | «Sin lote: está en el recorrido del medicamento» / «Sin código nacional: no se puede seguir su recorrido»                      |

## Recorrido, en este orden

1. **Cabecera**: medicamento, código nacional, lote, caducidad, registros desde, generado por y fecha.
2. **Avisos**, con texto e icono.
3. **Mapa**: orígenes → lote → destinos.
4. **Movimientos**: tabla con fecha, movimiento, unidades, proveedor o motivo, referencia (con enlace si procede) y
   persona.
5. **Contactos**, fuera de la impresión.

Acciones: «Imprimir», «Descargar Excel», «Otra búsqueda».

| Aviso                   | Texto                                                                                         |
| ----------------------- | --------------------------------------------------------------------------------------------- |
| `SIN_ENTRADA`           | «No consta la entrada en los registros conservados. No se puede saber de qué proveedor vino.» |
| `SALDO_NEGATIVO`        | «Han salido N envases más de los que constan como entrados.»                                  |
| `CADUCIDADES_DISTINTAS` | «Este lote aparece con caducidades distintas: …»                                              |
| `MOVIMIENTOS_SIN_LOTE`  | «Hay N movimientos de este medicamento sin lote; no están en este recorrido.»                 |

## Recorrido de un medicamento (sin lote)

Los resultados van agrupados por medicamento, con el enlace «Ver el medicamento completo». Escanear un envase sin lote
lo abre directamente. Igual que el de un lote, con una tabla «Lotes» (caducidad, entradas, altas, salidas, bajas y saldo,
con enlace a cada lote y «No consta la entrada» donde falte), la fila «Sin lote» al final y el lote en cada movimiento.
No lleva los avisos `CADUCIDADES_DISTINTAS` ni `MOVIMIENTOS_SIN_LOTE`: la tabla ya lo muestra.

## Mapa

- Cada tarjeta lleva nombre y unidades en texto. Sin entrada: tarjeta «No consta la entrada», de borde discontinuo.
- Destinos: con receta, sin receta (presencial), sin receta (online), retiradas, otras bajas y «Queda según los
  registros», con la nota «No es el stock actual».
- Pulsar un destino filtra la tabla (`aria-pressed`); pulsarlo otra vez quita el filtro. La tabla anuncia «N de M
  movimientos».
- Al imprimir, la tabla sale siempre completa aunque haya un filtro puesto.

## Contactos

1. Botón «Ver a quién se entregó» y elección del motivo, con el texto «Esta consulta queda registrada con tu nombre».
2. Tabla: fecha, unidades, nombre y teléfono; «Sin datos de contacto» donde falten, y el total sin localizar.
3. «Descargar lista» vuelve a llamar a la API y genera otra entrada de auditoría.

Los contactos no se guardan en la caché de consultas: desaparecen al salir del recorrido o cambiar de lote.
