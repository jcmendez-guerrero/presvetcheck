# Data Model: Albarán de retirada de medicamentos (018)

Todas las tablas nuevas son de **solo inserción** (trigger de la migración 0001 aplicado en `0024_retiradas.sql`).
Ninguna columna se actualiza después de insertar.

## retirada (cabecera)

| Campo | Tipo | Reglas |
| --- | --- | --- |
| id | uuid PK | |
| anio | integer | año de `confirmada_at` en Europe/Madrid |
| secuencia | integer | `max(secuencia)+1` del año bajo `pg_advisory_xact_lock`; `unique (anio, secuencia)` |
| numero | text | `RET-{anio}-{secuencia con 4 dígitos}`; único |
| fecha | date | fecha de la retirada (hoy al confirmar; la del fichero si es importada) |
| nota | text null | máx. 500 |
| importacion_id | uuid null → importacion | presente solo en las importadas |
| creada_por | text | actor (id de usuario, nunca nombre de cliente) |
| confirmada_at | timestamptz | |

Estado derivado: **anulada** si existe `retirada_anulacion`; si no, **vigente**. «Pendiente en Siweb360» es un estado
de línea (abajo), que la lista resume en la cabecera.

## retirada_linea

| Campo | Tipo | Reglas |
| --- | --- | --- |
| id | uuid PK | |
| retirada_id | uuid → retirada | |
| numero | integer | 1..n dentro de la retirada; `unique (retirada_id, numero)` |
| cn | text | existe en `cimavet_presentacion` (también dadas de baja) |
| nregistro | text | de CIMAVet (para psicótropos) |
| nombre | text | nombre de la presentación en CIMAVet, copiado al confirmar; no editable |
| lote | text | obligatorio, recortado |
| caducidad | date | obligatoria; día `00` o mes/año → último día del mes |
| unidades | integer | > 0 (envases) |
| motivo | text | `MOTIVOS_RETIRADA`: CADUCADO, ALERTA_SANITARIA, DEVOLUCION_PROVEEDOR, ROTURA, ROBO_PERDIDA, OTRO |
| referencia_alerta | text null | obligatoria si ALERTA_SANITARIA |
| nota | text null | obligatoria si OTRO |
| distribuidor_id | uuid null → distribuidor | proveedor conocido |
| proveedor_texto | text null | proveedor de una entrada importada sin distribuidor; null + distribuidor null = «Desconocido» |
| origen_datos | text | `entradas` (caducidad y proveedor del registro de entradas) o `manual` |
| actualizar_stock | boolean | la casilla; siempre `false` en importadas |
| aviso_stock | text null | `STOCK_INSUFICIENTE` o `STOCK_NO_CONSULTADO` |
| stock_leido | integer null | unidades del lote en Siweb360 al añadir la línea |

Reglas de documento (validadas en `packages/domain/src/retirada.ts` y repetidas en la API):

- al menos una línea;
- si alguna línea es DEVOLUCION_PROVEEDOR, todas las líneas tienen el mismo proveedor conocido (`RETIRADA_PROVEEDOR_MIXTO`
  / `RETIRADA_PROVEEDOR_OBLIGATORIO`);
- CN desconocido en CIMAVet → `RETIRADA_CN_DESCONOCIDO`.

Estado de línea derivado:

- **Vinculada**: sus `movimiento_justificacion` vigentes `AUTO_RETIRADA` (automáticas o hechas a mano con
  `VINCULO_RETIRADA`) suman todas sus unidades. Con una parte, sigue pendiente por el resto.
- **Enviada**: casilla marcada y fila del outbox `sent` (y luego vinculada por clave).
- **Pendiente en Siweb360**: casilla desmarcada (o escritura desactivada) sin vínculo y `confirmada_at + N días` pasado;
  o casilla marcada con outbox `failed` / `needs_reconciliation`.
- Importadas: ni vinculación ni pendiente.

## retirada_anulacion

| Campo | Tipo | Reglas |
| --- | --- | --- |
| id | uuid PK | |
| retirada_id | uuid → retirada | `unique`: una retirada se anula una vez |
| motivo | text | obligatorio |
| actor | text | |
| at | timestamptz | fecha de la «ANULACIÓN BAJA» en los registros |
| importacion_id | uuid null | si viene de anular la importación entera |

## Cambios en tablas existentes

- `movimiento_justificacion`: columna `retirada_linea_id uuid null → retirada_linea`; tipo nuevo `AUTO_RETIRADA`. Migración 0025:
  `retirada_unidades` (unidades del movimiento que son de esa línea) y `principal_id` (un movimiento que cubre varias
  líneas: las demás filas apuntan a la principal, y sustituir esa las sustituye a todas).
- `importacion.tipo`: admite `retiradas`.
- `outbox`: operación nueva `stock_adjustment_withdrawal`, clave `MMX-RET-{retiradaId}-L{n}`; payload
  `{ variant_id, quantity (<0), mode: 'delta', reason, batch_number, expiry_date, notes }`.

## Proyecciones (sin tabla)

- **Baja** (`packages/reports/src/entradas.ts`): + `caducidad: string | null`, `proveedor: string | null`,
  `origen: 'retirada' | 'justificacion' | 'importado'`. Una línea de retirada vigente → BAJA en `fecha`; anulada →
  además ANULACIÓN BAJA en `retirada_anulacion.at`.
- **Lote conocido** (relleno, R7): `{ lote, caducidad, proveedores: [{ distribuidorId | texto, nombre }] }` por CN.

## Transiciones

```text
(borrador en la UI) --confirmar--> VIGENTE --anular--> ANULADA
línea VIGENTE: sin vínculo --conciliación--> VINCULADA
               sin vínculo + N días --> PENDIENTE EN SIWEB360 --conciliación--> VINCULADA
```

El borrador solo vive en la UI; no se guarda nada hasta confirmar.

## Retención (`retention-sweep`, migración 0027)

A los 5 años de su `fecha`, la retirada se elimina con sus líneas, su anulación y los `siweb_movimiento` vinculados (con
sus justificaciones). Se conserva entera mientras algo de eso tenga menos de 5 años, mientras su salida aún se pueda
enviar o reenviar (outbox `pending`, `needs_reconciliation` o `failed`), o mientras no acabe el año de su número (en una
importada es el de la importación: borrarla antes permitiría repetir el número).

Los `siweb_movimiento` sin retirada vinculada, y sus justificaciones, no se purgan (decisión del 2026-12-20).
