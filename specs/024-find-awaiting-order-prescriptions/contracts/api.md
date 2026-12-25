# Contratos de la API

Todas las rutas exigen los roles de operativa, como hoy. Los errores usan el formato común
`{ error: { code, mensaje, detalles } }`. Estados y reglas: [data-model.md](../data-model.md).

## `GET /api/pendientes` (se amplía)

Campo nuevo, con las recetas que tienen algo recibido primero y, en cada grupo, la más antigua delante:

```json
{
  "enEspera": [
    {
      "recetaId": "uuid",
      "numero": "R-0001",
      "fecha": "2026-12-01",
      "entregadaEnParte": true,
      "haLlegado": true,
      "lineas": [
        {
          "orden": 2,
          "cn": "570016",
          "nombre": "Nombre de la presentación",
          "faltanEnvases": 1,
          "faltanUnidadesForma": null,
          "situacion": "recibido"
        }
      ]
    }
  ]
}
```

- `numero` y `cn` pueden ser nulos.
- `fecha`: fecha de emisión; si no consta, la de alta en hora de Madrid.
- `nombre`: el de CIMAVet; si no hay código nacional, el texto de la receta.
- `faltanUnidadesForma`: solo en líneas entregadas por fracciones; en ese caso sustituye a los envases en pantalla.
- `situacion`: `recibido`, `pedido` o `sin_pedido`.
- Nunca incluye datos del tutor, ni siquiera si hay contacto.

## `GET /api/inicio` (mismo formato)

`pedidosRecibidosPendientesEntrega` pasa a ser el número de elementos de `enEspera` con `haLlegado = true`.

## `POST /api/pedidos` (cambia)

Sin `recetaLineaId` funciona como hoy. Con `recetaLineaId`:

- Las unidades las calcula el servidor (lo que falta); se ignora `unidades`.
- `cn` debe ser el prescrito en la línea, si la línea lo tiene.

| Respuesta                   | Cuándo                                               |
| --------------------------- | ---------------------------------------------------- |
| `201 { id, creado: true }`  | Pedido creado                                        |
| `200 { id, creado: false }` | La línea ya tenía un pedido abierto; se devuelve ese |
| `400 VALIDACION`            | `cn` distinto del prescrito                          |
| `404 NO_ENCONTRADO`         | La línea no existe                                   |
| `409 CONFLICTO`             | La línea ya está entregada                           |

## `POST /api/recetas/:id/lineas/:orden/dejar-de-esperar` (nueva)

Sin cuerpo. Cancela el pedido abierto y anota `espera_descartar` en la auditoría con el identificador de la línea.

| Respuesta           | Cuándo                                                    |
| ------------------- | --------------------------------------------------------- |
| `200 { ok: true }`  | Hecho; repetirla no cambia nada ni duplica la auditoría   |
| `404 NO_ENCONTRADO` | La receta o la línea no existen                           |
| `409 CONFLICTO`     | La línea no está a la espera (por ejemplo, ya se entregó) |

## `POST /api/recetas/:id/evaluar` (se amplía)

Cada línea añade `estado` (`EstadoLinea`, o nulo si aún no se ha guardado).

## Pantallas

- **Pendientes**: tarjeta «Recetas a la espera de pedido (n)», la primera, con campo de filtro con
  etiqueta y, por receta, «Abrir la receta». Por línea, «Ya no se espera» con confirmación. Textos distintos para lista
  vacía, filtro sin coincidencias y error de carga.
- **Inicio**: «Gestionar entregas» lleva a `/pendientes`, donde la tarjeta es lo primero que se ve. El aviso habla de recetas.
- **Resultado**: las líneas `DISPENSADA` muestran «Ya entregado», sin botones de entregar, sustituir ni pedir.
