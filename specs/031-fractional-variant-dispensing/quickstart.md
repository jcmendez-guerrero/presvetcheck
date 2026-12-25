# Quickstart: comprobar la dispensación de fracciones

Guía de validación. Los detalles están en [contracts/](./contracts) y [data-model.md](./data-model.md).

## Preparación

```bash
pnpm i
```

```bash
pnpm dev
```

En local se usan existencias de demostración (`fixtures/siweb/demo-stock.json`), que esta función amplía con la caja y dos
fracciones de un medicamento fraccionable. Ninguna prueba llama a Siweb360 ni a CIMAVet. Los fixtures llevan lotes, precios
y cantidades inventados.

## Pruebas automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
```

```bash
pnpm test:int
```

```bash
pnpm test:e2e
```

| Qué se prueba             | Dónde                                                                      | Casos mínimos                                                                                                                         |
| ------------------------- | -------------------------------------------------------------------------- | ------------------------------------------------------------------------------------------------------------------------------------- |
| Reconocer caja y fracción | `packages/domain/test/`                                                    | Los cuatro nombres reales, con la errata «comprimdos»; `-V1` sin «Fraccionada» → desconocido; tallas de otros artículos → no afecta   |
| Código nacional en el SKU | `packages/domain/test/`                                                    | `CN591970.06`, `CN591970.06-V1`, `CN591979.9-V2` y los formatos que ya se admitían                                                    |
| Validar la cantidad       | `packages/domain/test/fraccion.test.ts`                                    | Cada fila de la tabla de [R7](./research.md#r7-validar-la-cantidad)                                                                   |
| Decisión                  | `packages/domain/test/decision.test.ts`                                    | 0 cajas con fracciones; caducadas; no autorizada; no consta; con equivalente; `omitirFraccion`; fracciones no leídas                  |
| Relación y existencias    | `packages/siweb/test/`, `apps/api/test/stock-siweb.test.ts`                | Caja ya relacionada; sin relación; sin producto de caja; fracción guardada como caja; decisión manual respetada; índice no disponible |
| Registro                  | `apps/api/test/flujos.test.ts`                                             | Todos los errores del [contrato](./contracts/api-fracciones.md); dos lotes; cierre sin pedido; segunda entrega rechazada; anulación   |
| Entregas pasadas          | `apps/api/test/dispensacion-*.test.ts`                                     | Alta manual y formación con fracción                                                                                                  |
| Tickets                   | `packages/siweb/test/ventas.test.ts`, `apps/api/test/conciliacion.test.ts` | Venta de blíster el mismo día que una de caja: solo se empareja la caja                                                               |
| Inserción únicamente      | `packages/db/test/postgres.int.test.ts`                                    | La migración no cambia filas y `dispensacion` sigue sin admitir `UPDATE` ni `DELETE`                                                  |
| Pantalla                  | `apps/web/e2e/`                                                            | Recorrido A completo y tamaño móvil                                                                                                   |

Dos pruebas actuales de `flujos.test.ts` cambian a propósito: 7 comprimidos de una fracción de 14 y una receta sin
unidades pasan de rechazarse a admitirse con aviso.

## Recorridos a mano

**A. No queda la caja**

1. Evalúa una receta de 1 caja con 0 cajas, 2 blísteres y 10 comprimidos.
2. Se ve «Dispensar en fracción» y los dos formatos por separado, sin «Pedir» ni «Sustituir».
3. Registra 1 blíster, con motivo y acuerdo.
4. El registro de salidas muestra 1 blíster en fracción y 0 cajas; la receta queda cerrada.
5. Intenta dispensar otra vez: se rechaza.

**B. El propietario no quiere la fracción**: en el paso 2 pulsa «El propietario no quiere la fracción». Aparece la opción
que daría la app sin fracciones.

**B2. Unidades sueltas**: registra 10 comprimidos sueltos con «1 blíster de 10 comprimidos» autorizado. Se permite y aparece
el aviso de fracción distinta.

**C. Dos formatos**: registra 1 blíster y 4 comprimidos en la misma operación. Se crean dos salidas y aparece el aviso de
cantidad distinta de la autorizada. La entrega sale en la hoja «4d» del reporte semanal.

**D. Con cajas**: dispensa una caja completa. El recorrido es igual que antes.

**E. Producto dudoso**: con un producto `-V1` sin «Fraccionada», la app pregunta qué es y no usa sus existencias hasta
que se indica.

## Antes de activar en producción

- Comprobar en la evaluación que ZENRELIA 15 mg muestra sus dos formatos sin cambiar nada en Siweb360 (SC-006).
- Con una venta de prueba de una fracción, comprobar qué nombre lleva en el ticket antes de publicar (riesgo de
  [R10](./research.md#r10-conciliación-de-tickets)).
- Tener la respuesta de la veterinaria responsable a los dos puntos de D-20.
