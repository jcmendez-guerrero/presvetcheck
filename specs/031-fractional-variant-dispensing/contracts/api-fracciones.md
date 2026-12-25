# Contrato de API: fracciones

Esquemas zod en `packages/shared` o en `apps/api/src/schemas.ts`, junto a los que amplían. Roles: los actuales de cada
ruta.

## `POST /api/recetas/:id/evaluar`

Petición: campo opcional `sinFraccion: number[]`, con los números de línea en los que el propietario no quiere la fracción.
Se anota en el `audit_event` de la evaluación; al iniciar una sustitución habiendo fracciones, también en el suyo.

Respuesta por línea: `decision` admite `DISPENSAR_FRACCION` y `evidencias.fraccion` sigue
[el modelo](../data-model.md#evidencia-del-motor-evidenciasfraccion). Sustituye al campo `fraccion` de la línea.

```json
{
  "decision": "DISPENSAR_FRACCION",
  "motivos": [{ "code": "FRACCION_SIN_ENVASE_COMPLETO", "severidad": "AVISO" }],
  "evidencias": {
    "cn": "591970",
    "fraccion": {
      "autorizada": true,
      "texto": "3 fracciones de 10 comprimidos (1 blister)",
      "prescritas": 30,
      "unidadesCaja": 30,
      "porClasificar": 0,
      "formatos": [
        {
          "variantId": 102,
          "sku": "LAB-0001-CN591970.06-V2",
          "formato": "blíster 10 comprimidos",
          "contenido": 10,
          "disponible": 2,
          "lotes": {}
        }
      ]
    }
  }
}
```

## `POST /api/dispensaciones`

Con `fraccion`, cada elemento de `envases` es una parte de la entrega: un lote de un formato.

```json
{
  "conReceta": true,
  "lineaOrden": 1,
  "cn": "591970",
  "envases": [
    {
      "lote": "LOTE-A",
      "caducidad": "2028-01-31",
      "unidades": 1,
      "varianteFraccion": 102,
      "metodoCaptura": "manual"
    },
    {
      "lote": "LOTE-B",
      "caducidad": "2028-01-31",
      "unidades": 4,
      "varianteFraccion": 101,
      "metodoCaptura": "manual"
    }
  ],
  "fraccion": { "motivo": "tratamiento", "acuerdoPropietario": true, "confirmaNoSupera": false }
}
```

| Campo                         | Regla                                                                                                                 |
| ----------------------------- | --------------------------------------------------------------------------------------------------------------------- |
| `envases[].unidades`          | Cantidad en unidades del formato                                                                                      |
| `envases[].varianteFraccion`  | Producto de fracción del código nacional; null = tomada de una caja, en unidades de dosificación. Solo con `fraccion` |
| `fraccion.motivo`             | `tratamiento` o `propietario`                                                                                         |
| `fraccion.acuerdoPropietario` | Solo se acepta `true`                                                                                                 |
| `fraccion.confirmaNoSupera`   | Obligatorio en `true` si las unidades no se pueden comparar; no sirve para psicótropos                                |

El campo anterior `fraccion.unidadesForma` se admite mientras se desarrolla la función y se retira antes de publicar; solo lo
usaba la web, que se despliega a la vez.

- **Con `fraccion`**: la línea debe estar en `DISPENSAR` o `DISPENSAR_FRACCION`. El tope de cajas no se aplica; la cantidad
  la valida el dominio. Caducidad, serie, código escaneado, psicótropos y forzado se validan como hoy.
- **Lote recomendado**: el del formato de cada parte. Si es otro, hace falta el motivo, como con las cajas.
- **Sin `fraccion`**: se evalúa omitiendo la fracción, por lo que el resultado es el de hoy.
- **Respuesta**: una dispensación por parte. `recordatorioTpv` añade `sku` y `formato`, para cobrar el producto correcto.

| Situación                                           | HTTP      | `code`                    | `detalles.motivo`                           |
| --------------------------------------------------- | --------- | ------------------------- | ------------------------------------------- |
| Falta motivo, acuerdo o cantidad                    | 400       | Error de validación común |                                             |
| No autorizada / no consta                           | 422       | `FRACCION_NO_VALIDA`      | `NO_FRACCIONABLE` / `SIN_DATO_AUTORIZACION` |
| Supera lo recetado pendiente                        | 422       | `FRACCION_NO_VALIDA`      | `SUPERA_PRESCRITAS`                         |
| No comparable y sin confirmar                       | 422       | `FRACCION_NO_VALIDA`      | `CONFIRMAR_CANTIDAD`                        |
| Parte de una caja que llega a la caja completa      | 422       | `FRACCION_NO_VALIDA`      | `SUPERA_ENVASE`                             |
| Psicótropo por encima de un envase, o no comparable | El actual | `DISPENSACION_BLOQUEADA`  | `codigos`: `PSICOTROPO_MAS_DE_UN_ENVASE`    |
| El producto no es fracción de ese código nacional   | 422       | `FRACCION_NO_VALIDA`      | `PRODUCTO_NO_ES_FRACCION`                   |
| Parte de una caja cuando no constan cajas           | 422       | `FRACCION_NO_VALIDA`      | `SIN_CAJAS`                                 |
| Sustituto o cambio de formato                       | 422       | `FRACCION_NO_VALIDA`      | `SOLO_PRESCRITA`                            |
| La línea ya está dispensada                         | 409       | `CONFLICTO`               |                                             |

**Alta manual**: no autorizada, no consta, supera lo recetado, no comparable y psicótropos no se rechazan; la entrega se
registra con el aviso correspondiente. El resto de la tabla se aplica igual.

No se escribe nada en Siweb360.

## `POST /api/inventario/movimientos/retrospectivo`

Petición: `variantId` opcional. Con él se consultan las ventas de ese producto de fracción; sin él, las de las cajas. Con
varios formatos se hace una consulta por producto. Las partes tomadas de una caja siguen R9 de [research.md](../research.md).

## `GET /api/stock/:cn/fefo`

La respuesta, que usa la pantalla de revisión, añade `fracciones`: `null` si no hay, o `estado` y
`formatos[]` con cantidad y primer lote que caduca. La propuesta de cajas no cambia.

## Relación de productos

| Ruta                                   | Cambio                                                                                                 |
| -------------------------------------- | ------------------------------------------------------------------------------------------------------ |
| `POST /api/admin/mapeo-siweb/resolver` | Añade `productos[]`: `variantId`, `sku`, `nombre`, `tipo` (null si no se sabe), `formato`, `contenido` |
| `PUT /api/admin/mapeo-siweb`           | Admite `tipo` (`caja` por defecto), `formato` y `contenido`; `formato` es obligatorio si es fracción   |

`PUT` mueve el producto entre las dos tablas en una transacción y escribe `audit_event` con el antes y el después.
Relacionar como caja, sin `tipo`, un producto clasificado como fracción devuelve `VALIDACION`.
