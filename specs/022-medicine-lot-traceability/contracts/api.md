# Contracts: API de trazabilidad (022)

Roles de los cuatro endpoints: `ROLES.lecturaRegistros` (empleado, veterinaria responsable, administración). Todas las
respuestas llevan `Cache-Control: no-store`. Los tipos están en [data-model.md](../data-model.md).

## POST /api/trazabilidad/buscar

Solo lectura. Es POST para que el texto no quede en la dirección (research R7).

```ts
body { q: string /* 2–100, sin espacios alrededor */; desde?: IsoDate; hasta?: IsoDate }
200  { resultados: ResultadoBusqueda[] /* máx. 50 */; hayMas: boolean; registrosDesde: IsoDate | null }
400  VALIDACION   // q corta o larga, fecha no válida, hasta < desde
```

Orden: último movimiento más reciente primero. Sin coincidencias devuelve 200 con la lista vacía.

## GET /api/trazabilidad/recorrido

```ts
query { cn: /^\d{6,7}$/; lote?: string /* 1–100; sin él, todo el medicamento */; formato?: 'json' | 'xlsx' /* json */ }
200 json  Recorrido
200 xlsx  trazabilidad-{cn}[-{lote}].xlsx
400 VALIDACION
404 NO_ENCONTRADO   // ningún movimiento de ese medicamento (y lote)
```

En el nombre del fichero, todo lo que no sea letra, cifra o guion se cambia por `_`: el lote es texto libre y va en una
cabecera HTTP.

Excel: **Resumen** (medicamento, lote, caducidades, totales, saldo, avisos, registros desde, generado por y cuándo),
**Lotes** (solo sin `lote`: totales y saldo de cada uno), **Entradas** (con las altas), **Salidas** y **Bajas**. Nunca lleva datos del propietario.

## POST /api/trazabilidad/contactos

Datos personales. Escribe la auditoría antes de responder, en cada llamada.

```ts
body {
  cn: string; lote: string;
  motivo: 'ALERTA_SANITARIA' | 'REQUERIMIENTO_AUTORIDAD' | 'RECLAMACION_PROVEEDOR' | 'PROBLEMA_CALIDAD';
  formato?: 'json' | 'xlsx';
}
200 json { contactos: Contacto[]; sinContacto: { entregas: number; unidades: number } }
200 xlsx contactos-{cn}-{lote}-{AAAA-MM-DD}.xlsx
400 VALIDACION      // sin motivo o con uno que no está en la lista
404 NO_ENCONTRADO   // se comprueba antes de auditar
```

La respuesta no incluye DNI ni dirección, ni siquiera enmascarados.

## POST /api/scan/parse

Existente, sin cambios.
