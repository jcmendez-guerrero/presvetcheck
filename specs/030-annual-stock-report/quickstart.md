# Quickstart: validar el informe anual

Contratos en [contracts/api.md](contracts/api.md) y [contracts/ui.md](contracts/ui.md); reglas en [data-model.md](data-model.md).

## Preparación

```bash
pnpm i
pnpm db:migrate
pnpm db:seed
pnpm dev
```

Con `AUTH_MODE=dev` y sin `SIWEB_TOKEN`, el stock es el de demostración. Usa datos inventados para el establecimiento.

## Pruebas automáticas

```bash
pnpm lint && pnpm typecheck && pnpm test
pnpm test:int
```

| Qué debe quedar probado                                                            | Dónde                                         |
| ---------------------------------------------------------------------------------- | --------------------------------------------- |
| Todas las filas de «Reglas», fracciones, textos, devoluciones y anulaciones        | `packages/domain/test/informe-anual.test.ts`  |
| Las cifras son iguales a las sumas de los registros del mismo año (SC-002, SC-008) | `packages/reports/test/registros.int.test.ts` |
| Inventario: sin lote, sin relacionar, negativo, ilimitado, 5xx y tiempo agotado    | `packages/siweb/test/inventario.test.ts`      |
| Roles, justificaciones, lista, terminar, definitivo, huella y versiones            | `apps/api/test/informe-anual.test.ts`         |
| `informe_anual` no admite cambios ni borrado antes de 5 años; después se purga     | `packages/db/test/postgres.int.test.ts`       |
| Recorrido completo y documento impreso                                             | `apps/web/e2e/informe-anual.spec.ts`          |

## Escenarios

Los que cierran un año necesitan un reloj posterior al 31 de diciembre: se prueban con el reloj inyectado de los tests.

1. **Balance** (US1): 150 entradas, 40 dispensadas con 1 devuelta por error, 3 caducadas, 2 rotas, 1 por alerta y 4 a proveedor.
   → 0, 150, 50 y 100; no conformes 3, 2, 1, 4 y 1, total 11.
2. **Siweb360 sin confirmar**: una salida de 1 unidad no cambia nada y genera aviso. Al confirmarla como «Rotura» → +1 en salidas y +1
   en rotos.
3. **Fracciones**: dos entregas de la misma caja → 1 en salidas, y el apartado indica 2 entregas y 1 caja. Sin serie → 2 cajas y aviso.
   Una importación con «4 jeringas» → 1 en salidas y aviso.
4. **Devolución de un año anterior**: +1 entrada, +1 salida y +1 en error de dispensación; el total no cambia. Su retirada marcada como
   devuelta no suma.
5. **Confirmación** (US2): Siweb360 tiene A = 5 y B = 10. Confirmar B; en A escribir 3 sin motivo → rechazado; con motivo → 13
   existencias.
6. **Ajuste**: 2 unidades dispensadas el 2 de enero y 8 confirmadas el día 3 → 10 a 31 de diciembre. Otra venta y actualizar la lista →
   la línea sigue confirmada. Una bajada en Siweb360 sin registro → «Por revisar».
7. **Diferencias**: total 104 y existencias 102 → «EXISTEN DIFERENCIAS», faltan 2 y explicación obligatoria.
8. **Definitivo** (US3): añadir un movimiento con fecha del año cerrado → la versión guardada no cambia y la pantalla avisa. Una
   corrección sin motivo se rechaza; con motivo crea la versión 2. El año siguiente propone las existencias confirmadas.
9. **Permisos**: con rol de empleado, sin menú y 403 en todos los endpoints. Con administración, se puede confirmar un movimiento
   de Siweb360 desde el informe.
10. **Borrado**: el informe de 2026 sigue el 31 de diciembre de 2031 y se borra desde el 1 de enero de 2032.

## Comprobación manual

- Imprimir desde Chrome y Safari: solo sale el documento, en A4, y la marca «BORRADOR» aparece mientras no sea definitivo.
- Comparar el documento con el modelo del garante, apartado por apartado.
- Con las existencias confirmadas, medir el tiempo hasta tener el informe listo para firmar: menos de 5 minutos (SC-001).
- Con Siweb360 real, solo lectura y fuera de los tests: medir cuánto tarda la lista y comparar 5 lotes con lo que muestra Siweb360.
