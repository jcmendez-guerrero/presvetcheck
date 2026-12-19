# Contracts: Albarán de retirada (018)

Esquemas zod en `packages/shared/src/schemas/retirada.ts`; los tipos se infieren de ellos. Errores con `DomainError`
y `code` estable; la UI traduce cada código.

## GET /api/retiradas/lotes?cn={cn}

Rol: `operativa` + `admin`. Relleno de una línea.

```ts
200 {
  cn: string;
  nombre: string;           // CIMAVet
  psicotropo: boolean;
  lotes: { lote: string; caducidad: string /* YYYY-MM-DD */; proveedores: { id: string | null; nombre: string }[] }[];
  stock: { lote: string; unidades: number }[] | null;   // null → Siweb360 no respondió
}
404 RETIRADA_CN_DESCONOCIDO
```

## POST /api/retiradas

Rol: `operativa` + `admin`. Confirma la retirada en una transacción: numera, inserta, audita y, por cada línea con
`actualizarStock` y modo `entries_and_withdrawals`, encola el ajuste.

```ts
body {
  nota?: string;
  lineas: {
    cn: string; lote: string; caducidad: string; unidades: number;   // entero > 0
    motivo: 'CADUCADO' | 'ALERTA_SANITARIA' | 'DEVOLUCION_PROVEEDOR' | 'ROTURA' | 'ROBO_PERDIDA' | 'OTRO';
    referenciaAlerta?: string; nota?: string;
    proveedor: { distribuidorId: string } | { texto: string } | null;  // null = Desconocido
    actualizarStock: boolean;
  }[];  // min 1
}
201 { id: string; numero: string; escrituraStock: 'encolada' | 'desactivada' | 'no_marcada'; recordatorios: { cn, lote, unidades }[] }
400 VALIDACION | RETIRADA_REFERENCIA_ALERTA | RETIRADA_NOTA_OBLIGATORIA | RETIRADA_PROVEEDOR_OBLIGATORIO | RETIRADA_PROVEEDOR_MIXTO
404 RETIRADA_CN_DESCONOCIDO
```

El nombre, `nregistro`, origen de datos y aviso de stock los calcula el servidor; el cliente no los envía.

## GET /api/retiradas?desde&hasta&motivo&proveedor&cn&lote

Rol: `lecturaRegistros`. Lista con `{ id, numero, fecha, estado: 'vigente' | 'anulada', pendienteSiweb: boolean,
importada: boolean, lineas: number, motivos: string[], proveedores: string[] }`.

## GET /api/retiradas/:id

Rol: `lecturaRegistros`. Cabecera + líneas (con estado de línea y aviso de stock) + anulación. Lo usa la vista de
impresión.

## POST /api/retiradas/:id/anular

Rol: `operativa` + `admin`. `body { motivo: string }`. Inserta `retirada_anulacion` y auditoría. No encola nada en
Siweb360; responde `{ recordatorios: { cn, lote, unidades }[] }` con las líneas cuya salida escribió la app.
`409 RETIRADA_YA_ANULADA`.

## Importación (endpoints existentes)

`POST /api/importaciones/vista-previa`, `POST /api/importaciones`, `POST /api/importaciones/:id/anular` admiten
`tipo = 'retiradas'` (rol `veterinaria_responsable`, `admin`). Columnas de la plantilla: FECHA, CÓDIGO NACIONAL, LOTE,
CADUCIDAD, UNIDADES, MOTIVO, PROVEEDOR, REFERENCIA ALERTA, NOTA. MOTIVO acepta el texto visible («Alerta sanitaria»)
o el código.

## Registros (endpoints existentes)

`GET /api/registros/bajas` y el reporte semanal: columnas `FECHA, MOVIMIENTO, CÓDIGO NACIONAL, MEDICAMENTO, LOTE,
CADUCIDAD, UNIDADES, MOTIVO, PROVEEDOR, NOTA, REFERENCIA`.

## Outbox → Siweb360

`POST /api/public/inventory/stock/adjustments` (`docs/ref/siweb360-openapi.json`):

```json
{ "variant_id": 123, "warehouse_id": 1, "quantity": -2, "mode": "delta", "reason": "expiry",
  "batch_number": "L2345", "expiry_date": "2026-11-30", "notes": "MMX-RET-<uuid>-L1" }
```

Reason por motivo: CADUCADO `expiry`, ROTURA `damage`, ROBO_PERDIDA `theft`, DEVOLUCION_PROVEEDOR `return_supplier`,
ALERTA_SANITARIA y OTRO `adjustment_negative`. 409 (stock ilimitado) → `failed` con `SIWEB_STOCK_ILIMITADO`; timeout →
`needs_reconciliation`, sin reintento.
